#!/usr/bin/env node
/**
 * apply.mjs — next-intl message files and locale handling (no locale routing).
 *
 * Usage: node .claude/skills/config-i18n/scripts/apply.mjs [--add <locale>]
 *
 * Reads `locales`, `defaultLocale` and `displayName` from skills.config.json (fails if unset).
 * --add <locale>  normalizes the locale, appends it to `locales` in the config, then applies.
 */
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  normalizeLocale,
  readProjectAnswers,
  requireProjectAnswer,
  writeProjectAnswers,
} from '../../utils/project-answers.mjs';
import { loadSkillConfig } from '../../utils/resolve-skill-config.mjs';
import { createSkillRunLogger } from '../../utils/skill-run-log.mjs';
import { projectInstallArgs } from '../../utils/version-check.mjs';

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS_DIR = path.join(SKILL_DIR, 'assets');
const KIT_MESSAGES_DIR = path.join(ASSETS_DIR, 'messages');
const KIT_I18N_DIR = path.join(ASSETS_DIR, 'src', 'i18n');
const KIT_I18N_FILES = ['request.ts', 'resolve-locale.ts', 'locale.actions.ts'];
const DISPLAY_NAME_PLACEHOLDER = '__DISPLAY_NAME__';
const RESERVED_IDENTIFIERS = new Set(['in', 'do', 'if']);
// Installed at the range the project already declares, else the version /new-project decided.
export const I18N_PACKAGES = ['next-intl'];

export function renderLocalesModule(locales, defaultLocale) {
  const list = locales.map((locale) => `'${locale}'`).join(', ');
  return [
    `export const LOCALES = [${list}] as const;`,
    `export const DEFAULT_LOCALE = '${defaultLocale}';`,
    "export const LOCALE_COOKIE = 'NEXT_LOCALE';",
    'export type AppLocale = (typeof LOCALES)[number];',
    '',
  ].join('\n');
}

function toIdentifier(locale) {
  const [first, ...rest] = locale.split('-');
  const name = first.toLowerCase() + rest.map((part) => part.toUpperCase()).join('');
  return RESERVED_IDENTIFIERS.has(name) ? `${name}Messages` : name;
}

export function renderMessagesRegistry(locales) {
  const imports = locales.map((locale) => `import ${toIdentifier(locale)} from '../../messages/${locale}.json';`);
  const entries = locales.map((locale) => {
    const id = toIdentifier(locale);
    return locale === id ? `  ${id},` : `  '${locale}': ${id},`;
  });
  return [...imports, '', 'export const MESSAGES = {', ...entries, '};', ''].join('\n');
}

export function patchNextConfig(source) {
  if (source.includes('withNextIntl(')) return source;

  const match = /export\s+default\s+/.exec(source);
  if (!match) throw new Error('Cannot find "export default" in next.config');

  const before = source.slice(0, match.index);
  const expression = source.slice(match.index + match[0].length).replace(/;?\s*$/, '');
  return [
    "import createNextIntlPlugin from 'next-intl/plugin';",
    '',
    `${before}const withNextIntl = createNextIntlPlugin();`,
    '',
    `export default withNextIntl(${expression});`,
    '',
  ].join('\n');
}

async function readIfExists(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

// Text that next-intl parses as an ICU message prints literally: an apostrophe is doubled and
// each `{`, `}`, `<`, `>` is quoted (`'{'`), so a name like `Club {one}` is not an argument.
export function escapeIcuLiteral(text) {
  return String(text).replace(/'/g, "''").replace(/[{}<>]/g, (char) => `'${char}'`);
}

async function renderKitMessages(locale, displayName) {
  const data = JSON.parse(await fs.readFile(path.join(KIT_MESSAGES_DIR, `${locale}.json`), 'utf8'));
  if (data.metadata?.title === DISPLAY_NAME_PLACEHOLDER) data.metadata.title = escapeIcuLiteral(displayName);
  return `${JSON.stringify(data, null, 2)}\n`;
}

async function kitShips(locale) {
  return (await readIfExists(path.join(KIT_MESSAGES_DIR, `${locale}.json`))) !== null;
}

function runCommand(rootDir) {
  return (command) =>
    new Promise((resolve, reject) => {
      const [bin, ...args] = command;
      const child = spawn(bin, args, { cwd: rootDir, stdio: 'inherit' });
      child.on('error', reject);
      child.on('exit', (code) =>
        code === 0 ? resolve() : reject(new Error(`${command.join(' ')} exited with code ${code}`)),
      );
    });
}

async function nextConfigPath(frontendDir) {
  for (const name of ['next.config.ts', 'next.config.mjs', 'next.config.js']) {
    const candidate = path.join(frontendDir, name);
    if ((await readIfExists(candidate)) !== null) return candidate;
  }
  throw new Error(`Cannot find next.config in ${frontendDir}`);
}

export async function applyI18n({ rootDir, frontendDir, locales, defaultLocale, displayName, run, logger }) {
  const exec = run ?? runCommand(rootDir);
  const created = [];
  const kept = [];
  const needsTranslation = [];
  const relative = (target) => path.relative(frontendDir, target).replace(/\\/g, '/');

  async function writeFile(target, content) {
    const previous = await readIfExists(target);
    if (previous === content) return;
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, 'utf8');
    if (previous === null) created.push(relative(target));
    logger?.file(previous === null ? 'create' : 'update', target);
  }

  const messagesDir = path.join(frontendDir, 'messages');
  await fs.mkdir(messagesDir, { recursive: true });
  const messagesWereEmpty = (await fs.readdir(messagesDir)).every((name) => !name.endsWith('.json'));

  for (const locale of locales) {
    const target = path.join(messagesDir, `${locale}.json`);
    if ((await readIfExists(target)) !== null) {
      kept.push(relative(target));
      logger?.file('preserve', target);
      continue;
    }

    if (messagesWereEmpty && (await kitShips(locale))) {
      await writeFile(target, await renderKitMessages(locale, displayName));
      continue;
    }

    const candidates = [
      { name: 'en', file: path.join(messagesDir, 'en.json') },
      { name: defaultLocale, file: path.join(messagesDir, `${defaultLocale}.json`) },
    ];
    let source = null;
    let content = null;
    for (const candidate of candidates) {
      content = await readIfExists(candidate.file);
      if (content !== null) {
        source = `messages/${candidate.name}.json`;
        break;
      }
    }
    if (content === null) {
      source = 'the kit en.json';
      content = await renderKitMessages('en', displayName);
    }
    await writeFile(target, content);
    needsTranslation.push(locale);
    const message = `translate messages/${locale}.json from ${source}`;
    console.log(`[AI] ${message}`);
    logger?.ai(message);
  }

  const i18nDir = path.join(frontendDir, 'src', 'i18n');
  for (const name of KIT_I18N_FILES) {
    await writeFile(path.join(i18nDir, name), await fs.readFile(path.join(KIT_I18N_DIR, name), 'utf8'));
  }
  await writeFile(path.join(i18nDir, 'locales.ts'), renderLocalesModule(locales, defaultLocale));
  await writeFile(path.join(i18nDir, 'messages.ts'), renderMessagesRegistry(locales));

  const packageJson = JSON.parse(await fs.readFile(path.join(frontendDir, 'package.json'), 'utf8'));
  const hasNextIntl = Boolean(packageJson.dependencies?.['next-intl'] ?? packageJson.devDependencies?.['next-intl']);
  if (!hasNextIntl) {
    for (const args of await projectInstallArgs(rootDir, ['next-intl'])) {
      const command = ['npm', 'install', ...args, '--workspace', path.relative(rootDir, frontendDir)];
      logger?.command(command[0], command.slice(1));
      await exec(command);
    }
  }

  const configPath = await nextConfigPath(frontendDir);
  const configSource = await fs.readFile(configPath, 'utf8');
  const patched = patchNextConfig(configSource);
  if (patched !== configSource) {
    await fs.writeFile(configPath, patched, 'utf8');
    logger?.file('update', configPath);
  }

  return { created, kept, needsTranslation };
}

function parseArgs(argv) {
  const addIndex = argv.indexOf('--add');
  if (addIndex === -1) return {};
  const value = argv[addIndex + 1];
  if (!value || value.startsWith('--')) throw new Error('--add needs a locale, e.g. --add es');
  return { add: value };
}

export function resolveLocaleAnswers(locales, defaultLocale) {
  if (!Array.isArray(locales)) throw new Error('locales must be a list');
  const normalized = [...new Set(locales.map((locale) => normalizeLocale(locale)))];
  const normalizedDefault = normalizeLocale(defaultLocale);
  if (!normalized.includes(normalizedDefault)) {
    throw new Error(`defaultLocale "${normalizedDefault}" is not in locales (${normalized.join(', ')})`);
  }
  return { locales: normalized, defaultLocale: normalizedDefault };
}

async function addLocaleToConfig(rootDir, input) {
  const locale = normalizeLocale(input);
  const answers = await readProjectAnswers(rootDir);
  for (const field of ['displayName', 'locales', 'defaultLocale']) await requireProjectAnswer(rootDir, field);
  const { locales } = resolveLocaleAnswers(answers.locales, answers.defaultLocale);
  if (locales.includes(locale)) return;
  await writeProjectAnswers(rootDir, { ...answers, locales: [...locales, locale] });
}

async function main() {
  const rootDir = process.cwd();
  const logger = await createSkillRunLogger({ rootDir, skillName: 'config-i18n' });
  try {
    const { add } = parseArgs(process.argv.slice(2));
    if (add) await addLocaleToConfig(rootDir, add);

    const { locales, defaultLocale } = resolveLocaleAnswers(
      await requireProjectAnswer(rootDir, 'locales'),
      await requireProjectAnswer(rootDir, 'defaultLocale'),
    );
    const displayName = await requireProjectAnswer(rootDir, 'displayName');
    const { defaults } = await loadSkillConfig(rootDir);
    const frontendDir = path.join(rootDir, defaults.frontendAppPath);

    const result = await applyI18n({ rootDir, frontendDir, locales, defaultLocale, displayName, logger });
    console.log(`[config-i18n] created: ${result.created.join(', ') || 'nothing'}`);
    console.log(`[config-i18n] kept: ${result.kept.join(', ') || 'nothing'}`);
    if (result.needsTranslation.length > 0) {
      console.log(`[config-i18n] needs translation: ${result.needsTranslation.join(', ')}`);
    }
    await logger.success();
  } catch (error) {
    await logger.failure(error);
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`[config-i18n] ${error.message}`);
    process.exit(1);
  });
}

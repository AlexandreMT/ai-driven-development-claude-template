#!/usr/bin/env node
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadSkillConfig } from '../../utils/resolve-skill-config.mjs';
import { formatWrittenFiles } from '../../utils/format-written-files.mjs';

const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_THEME_PATH = path.join(skillDir, 'assets', 'default-theme.json');

export const COLOR_TOKENS = [
  'background',
  'foreground',
  'card',
  'card-foreground',
  'popover',
  'popover-foreground',
  'primary',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'muted',
  'muted-foreground',
  'accent',
  'accent-foreground',
  'destructive',
  'destructive-foreground',
  'border',
  'input',
  'ring',
  'chart-1',
  'chart-2',
  'chart-3',
  'chart-4',
  'chart-5',
  'sidebar',
  'sidebar-foreground',
  'sidebar-primary',
  'sidebar-primary-foreground',
  'sidebar-accent',
  'sidebar-accent-foreground',
  'sidebar-border',
  'sidebar-ring',
];
const MODES = ['dark', 'light'];
const FONT_ROLES = ['sans', 'mono'];
// `display` is optional: it is never defaulted, and without it the theme has no display font.
const OPTIONAL_FONT_ROLES = ['display'];
const FONT_WEIGHT = /^[1-9]00$/;
const FONT_STYLES = ['normal', 'italic'];
const FONT_AXIS = /^[A-Za-z]{4}$/;
const MARKER_START = '/* theme:start */';
const MARKER_END = '/* theme:end */';
const TAILWIND_IMPORT = '@import "tailwindcss";';

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isSet = (value) => typeof value === 'string' && value.trim() !== '';

// A value lands inside a CSS declaration: it must not be able to close it.
function checkValue(key, value) {
  if (/[;{}]|\/\*|\*\//.test(value)) throw new Error(`${key} is not a valid CSS value: "${value}"`);
  return value.trim();
}

/**
 * Fills a theme from the contract. Every token the input does not set keeps the
 * default and is listed in `defaulted` (`mode`, `fonts.sans`, `radius`, `colors.<token>`, ...).
 */
export function normalizeTheme(input, defaults) {
  const source = isRecord(input) ? input : {};
  const defaulted = [];
  const pick = (key, value, fallback) => {
    if (isSet(value)) return checkValue(key, value);
    defaulted.push(key);
    return fallback;
  };

  if (source.mode !== undefined && !MODES.includes(source.mode)) {
    throw new Error(`mode must be "dark" or "light" (got ${JSON.stringify(source.mode)})`);
  }
  if (source.mode === undefined) defaulted.push('mode');
  const mode = source.mode ?? defaults.mode;

  const fontsInput = isRecord(source.fonts) ? source.fonts : {};
  const fonts = Object.fromEntries(
    FONT_ROLES.map((role) => [role, pick(`fonts.${role}`, fontsInput[role], defaults.fonts[role])]),
  );
  if (isSet(fontsInput.display)) fonts.display = checkValue('fonts.display', fontsInput.display);
  const roles = [...FONT_ROLES, ...OPTIONAL_FONT_ROLES].filter((role) => fonts[role] !== undefined);
  for (const role of roles) fontImportName(fonts[role]);
  // A family that is not a variable font needs its weights (next/font fails the build without them).
  const lists = [
    ['Weights', (value) => FONT_WEIGHT.test(value), 'weights like ["400", "700"]'],
    ['Styles', (value) => FONT_STYLES.includes(value), 'styles from ["normal", "italic"]'],
    ['Axes', (value) => FONT_AXIS.test(value), 'four-letter axes like ["opsz"]'],
  ];
  for (const role of roles) {
    for (const [suffix, isValid, description] of lists) {
      const key = `${role}${suffix}`;
      const list = fontsInput[key];
      if (list === undefined) continue;
      if (
        !Array.isArray(list) ||
        list.length === 0 ||
        !list.every((item) => typeof item === 'string' && isValid(item))
      ) {
        throw new Error(`fonts.${key} must be a list of ${description} (got ${JSON.stringify(list)})`);
      }
      fonts[key] = list;
    }
  }

  const radius = pick('radius', source.radius, defaults.radius);

  const colorsInput = isRecord(source.colors) ? source.colors : {};
  for (const key of Object.keys(colorsInput)) {
    if (!COLOR_TOKENS.includes(key)) throw new Error(`unknown token colors.${key}; see references/theme-contract.md`);
  }
  const colors = Object.fromEntries(
    COLOR_TOKENS.map((token) => [token, pick(`colors.${token}`, colorsInput[token], defaults.colors[token])]),
  );

  return { theme: { mode, fonts, radius, colors }, defaulted };
}

/** The marked CSS block: token values on `:root`, Tailwind mappings in `@theme inline`. */
export function renderTokenBlock(theme) {
  return [
    MARKER_START,
    '/* Written by config-theme from the theme contract: edit the theme JSON and re-run it instead. */',
    ':root {',
    `  color-scheme: ${theme.mode};`,
    ...COLOR_TOKENS.map((token) => `  --${token}: ${theme.colors[token]};`),
    `  --radius: ${theme.radius};`,
    '}',
    '',
    '@theme inline {',
    ...COLOR_TOKENS.map((token) => `  --color-${token}: var(--${token});`),
    '  --radius-sm: calc(var(--radius) - 4px);',
    '  --radius-md: calc(var(--radius) - 2px);',
    '  --radius-lg: var(--radius);',
    '  --radius-xl: calc(var(--radius) + 4px);',
    // next/font defines --font-sans/--font-mono on <html> (see theme.ts); `inline`
    // makes font-sans/font-mono use var(--font-sans) directly.
    '  --font-sans: var(--font-sans);',
    '  --font-mono: var(--font-mono);',
    ...(theme.fonts.display ? ['  --font-display: var(--font-display);'] : []),
    '}',
    MARKER_END,
  ].join('\n');
}

/** Replaces the marked block; without markers, inserts it right after the Tailwind import. */
export function replaceTokenBlock(css, block) {
  const start = css.indexOf(MARKER_START);
  const end = css.indexOf(MARKER_END);
  if (start !== -1 && end > start) {
    return css.slice(0, start) + block + css.slice(end + MARKER_END.length);
  }

  const importAt = css.indexOf(TAILWIND_IMPORT);
  if (importAt === -1) {
    throw new Error(`globals.css has no theme markers and no ${TAILWIND_IMPORT} line to insert them after`);
  }
  const insertAt = importAt + TAILWIND_IMPORT.length;
  return `${css.slice(0, insertAt)}\n${block}${css.slice(insertAt)}`;
}

/** next/font/google export name of a Google Fonts family: `Geist Mono` → `Geist_Mono`. */
export function fontImportName(family) {
  const name = String(family).trim().replace(/\s+/g, '_');
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) {
    throw new Error(`"${family}" is not a Google Fonts family that next/font/google can import`);
  }
  return name;
}

/** `src/app/theme.ts`: the font loaders and the class the root layout puts on `<html>`. */
export function renderThemeModule(theme) {
  const roles = [...FONT_ROLES, ...OPTIONAL_FONT_ROLES].filter((role) => theme.fonts[role] !== undefined);
  const imports = [...new Set(roles.map((role) => fontImportName(theme.fonts[role])))].join(', ');
  const themeClassName = theme.mode === 'dark' ? `'dark ' + fontClassName` : 'fontClassName';

  const list = (name, values) => (values ? ` ${name}: [${values.map((value) => `'${value}'`).join(', ')}],` : '');
  const loader = (role) => {
    const { fonts } = theme;
    const options = `subsets: ['latin'],${list('weight', fonts[`${role}Weights`])}${list('style', fonts[`${role}Styles`])}${list('axes', fonts[`${role}Axes`])}`;
    return `const font${role[0].toUpperCase()}${role.slice(1)} = ${fontImportName(fonts[role])}({ ${options} variable: '--font-${role}' });`;
  };
  const classes = roles.map((role) => `\${font${role[0].toUpperCase()}${role.slice(1)}.variable}`).join(' ');

  return [
    '// Written by config-theme (.claude/skills/config-theme): re-run it instead of editing this file.',
    `import { ${imports} } from 'next/font/google';`,
    '',
    ...roles.map(loader),
    '',
    `const fontClassName = \`${classes}\`;`,
    '',
    `export const themeClassName = ${themeClassName};`,
    '',
  ].join('\n');
}

// A POSIX single-quoted shell word: nothing inside is expanded; `'` becomes `'\''`.
const shellQuote = (text) => `'${String(text).replace(/'/g, "'\\''")}'`;

export function renderStyleSource({ source, date, defaulted }) {
  const kept =
    defaulted.length > 0 ? defaulted.map((key) => `- \`${key}\``) : ['- none: every token came from the source'];
  return [
    '# Style source',
    '',
    `- Source: ${source}`,
    `- Derived on: ${date}`,
    '- Theme file: `.claude/skills/.env/theme.json`',
    '',
    '## Tokens that kept the kit default',
    '',
    ...kept,
    '',
    '## Re-derive',
    '',
    'Read the source again, update the theme file, then run from the project root:',
    '',
    '```bash',
    `node .claude/skills/config-theme/scripts/apply-theme.mjs --theme .claude/skills/.env/theme.json --source ${shellQuote(source)}`,
    '```',
    '',
  ].join('\n');
}

async function readJson(filePath) {
  let raw;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`theme file not found: ${filePath}`);
    throw error;
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`invalid JSON in ${filePath}: ${error.message}`);
  }
}

export async function applyTheme({ rootDir, themePath, source }) {
  const defaults = await readJson(DEFAULT_THEME_PATH);
  const { theme, defaulted } = normalizeTheme(await readJson(path.resolve(rootDir, themePath)), defaults);
  const { frontendAppPath } = (await loadSkillConfig(rootDir)).defaults;
  const appDir = path.join(rootDir, frontendAppPath, 'src', 'app');
  const globalsPath = path.join(appDir, 'globals.css');

  let css;
  try {
    css = await fs.readFile(globalsPath, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    throw new Error(`${path.relative(rootDir, globalsPath)} not found; run config-shared-frontend first`);
  }

  await fs.writeFile(globalsPath, replaceTokenBlock(css, renderTokenBlock(theme)));
  const themeModulePath = path.join(appDir, 'theme.ts');
  await fs.writeFile(themeModulePath, renderThemeModule(theme));
  // A loader with styles and axes outgrows printWidth; keep the generated file as `npm run format` leaves it.
  formatWrittenFiles(rootDir, [themeModulePath]);

  if (source !== undefined) {
    const date = new Date().toISOString().slice(0, 10);
    await fs.mkdir(path.join(rootDir, '.docs', 'design-system'), { recursive: true });
    await fs.writeFile(
      path.join(rootDir, '.docs', 'design-system', 'style-source.md'),
      renderStyleSource({ source, date, defaulted }),
    );
  }

  return { theme, defaulted, appDir };
}

async function main() {
  const { values } = parseArgs({
    options: { theme: { type: 'string' }, source: { type: 'string' }, 'source-file': { type: 'string' } },
  });
  if (!values.theme) throw new Error('usage: apply-theme.mjs --theme <file> [--source <text> | --source-file <file>]');
  if (values.source !== undefined && values['source-file'] !== undefined)
    throw new Error('pass --source or --source-file, not both');
  // --source-file keeps free text out of the shell: the agent writes it with its Write tool.
  const rawSource =
    values['source-file'] !== undefined ? await fs.readFile(values['source-file'], 'utf8') : values.source;
  const source = rawSource?.trim();
  if (source === '') throw new Error('the theme source must not be empty');

  const rootDir = process.cwd();
  const { theme, defaulted, appDir } = await applyTheme({ rootDir, themePath: values.theme, source });

  const relativeAppDir = path.relative(rootDir, appDir);
  console.log(
    `[config-theme] ${theme.mode} theme written to ${relativeAppDir}/globals.css and ${relativeAppDir}/theme.ts`,
  );
  console.log(
    defaulted.length > 0
      ? `[config-theme] kept the kit default for: ${defaulted.join(', ')}`
      : '[config-theme] every token came from the theme file',
  );
  if (source !== undefined) console.log('[config-theme] source recorded in .docs/design-system/style-source.md');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`[config-theme] ${error.message}`);
    process.exit(1);
  });
}

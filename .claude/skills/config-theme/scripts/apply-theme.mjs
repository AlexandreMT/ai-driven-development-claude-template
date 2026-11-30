#!/usr/bin/env node
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadSkillConfig } from '../../utils/resolve-skill-config.mjs';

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
const FONT_WEIGHT = /^[1-9]00$/;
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
  for (const role of FONT_ROLES) fontImportName(fonts[role]);
  // A family that is not a variable font needs its weights (next/font fails the build without them).
  for (const role of FONT_ROLES) {
    const key = `${role}Weights`;
    const weights = fontsInput[key];
    if (weights === undefined) continue;
    if (!Array.isArray(weights) || weights.length === 0 || !weights.every((weight) => typeof weight === 'string' && FONT_WEIGHT.test(weight))) {
      throw new Error(`fonts.${key} must be a list of weights like ["400", "700"] (got ${JSON.stringify(weights)})`);
    }
    fonts[key] = weights;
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
  const sans = fontImportName(theme.fonts.sans);
  const mono = fontImportName(theme.fonts.mono);
  const imports = [...new Set([sans, mono])].join(', ');
  const themeClassName = theme.mode === 'dark' ? `'dark ' + fontClassName` : 'fontClassName';

  const weight = (weights) => (weights ? ` weight: [${weights.map((value) => `'${value}'`).join(', ')}],` : '');

  return [
    '// Written by config-theme (.claude/skills/config-theme): re-run it instead of editing this file.',
    `import { ${imports} } from 'next/font/google';`,
    '',
    `const fontSans = ${sans}({ subsets: ['latin'],${weight(theme.fonts.sansWeights)} variable: '--font-sans' });`,
    `const fontMono = ${mono}({ subsets: ['latin'],${weight(theme.fonts.monoWeights)} variable: '--font-mono' });`,
    '',
    'const fontClassName = `${fontSans.variable} ${fontMono.variable}`;',
    '',
    `export const themeClassName = ${themeClassName};`,
    '',
  ].join('\n');
}

// A POSIX single-quoted shell word: nothing inside is expanded; `'` becomes `'\''`.
const shellQuote = (text) => `'${String(text).replace(/'/g, "'\\''")}'`;

export function renderStyleSource({ source, date, defaulted }) {
  const kept = defaulted.length > 0 ? defaulted.map((key) => `- \`${key}\``) : ['- none: every token came from the source'];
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
  await fs.writeFile(path.join(appDir, 'theme.ts'), renderThemeModule(theme));

  if (source !== undefined) {
    const date = new Date().toISOString().slice(0, 10);
    await fs.mkdir(path.join(rootDir, '.docs', 'design-system'), { recursive: true });
    await fs.writeFile(path.join(rootDir, '.docs', 'design-system', 'style-source.md'), renderStyleSource({ source, date, defaulted }));
  }

  return { theme, defaulted, appDir };
}

async function main() {
  const { values } = parseArgs({ options: { theme: { type: 'string' }, source: { type: 'string' }, 'source-file': { type: 'string' } } });
  if (!values.theme) throw new Error('usage: apply-theme.mjs --theme <file> [--source <text> | --source-file <file>]');
  if (values.source !== undefined && values['source-file'] !== undefined) throw new Error('pass --source or --source-file, not both');
  // --source-file keeps free text out of the shell: the agent writes it with its Write tool.
  const rawSource = values['source-file'] !== undefined ? await fs.readFile(values['source-file'], 'utf8') : values.source;
  const source = rawSource?.trim();
  if (source === '') throw new Error('the theme source must not be empty');

  const rootDir = process.cwd();
  const { theme, defaulted, appDir } = await applyTheme({ rootDir, themePath: values.theme, source });

  const relativeAppDir = path.relative(rootDir, appDir);
  console.log(`[config-theme] ${theme.mode} theme written to ${relativeAppDir}/globals.css and ${relativeAppDir}/theme.ts`);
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

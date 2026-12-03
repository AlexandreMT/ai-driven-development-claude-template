import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  fontImportName,
  normalizeTheme,
  renderStyleSource,
  renderThemeModule,
  renderTokenBlock,
  replaceTokenBlock,
} from '../scripts/apply-theme.mjs';

const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = path.join(skillDir, 'scripts', 'apply-theme.mjs');
const defaultThemePath = path.join(skillDir, 'assets', 'default-theme.json');
const sharedFrontendAssets = path.resolve(skillDir, '..', 'config-shared-frontend', 'assets');
const defaults = JSON.parse(await fs.readFile(defaultThemePath, 'utf8'));

const COLOR_TOKENS = [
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
const TAILWIND_PALETTES =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white';

async function listFiles(dir, pattern) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const target = path.join(dir, entry.name);
      if (entry.isDirectory()) return listFiles(target, pattern);
      return pattern.test(entry.name) ? [target] : [];
    }),
  );
  return nested.flat();
}

const read = (file) => fs.readFile(file, 'utf8');
const runCli = promisify(execFile);

test('missing tokens keep defaults and are listed', () => {
  const { theme, defaulted } = normalizeTheme({ mode: 'light', colors: { primary: 'oklch(0.6 0.2 250)' } }, defaults);
  assert.equal(theme.colors.primary, 'oklch(0.6 0.2 250)');
  assert.equal(theme.colors.background, defaults.colors.background);
  assert.ok(defaulted.includes('colors.background') && !defaulted.includes('colors.primary'));
});

test('invalid mode is rejected', () => {
  assert.throws(() => normalizeTheme({ mode: 'auto' }, defaults), /mode must be "dark" or "light"/);
});

test('an unknown color token and a value that breaks the CSS block are rejected', () => {
  assert.throws(() => normalizeTheme({ colors: { 'card-fg': '#fff' } }, defaults), /unknown token colors\.card-fg/);
  assert.throws(() => normalizeTheme({ colors: { primary: 'red; } body {' } }, defaults), /colors\.primary/);
});

test('the default theme fills every contract token', () => {
  const { defaulted } = normalizeTheme(defaults, defaults);
  assert.deepEqual(defaulted, []);
  assert.deepEqual(Object.keys(defaults.colors).sort(), [...COLOR_TOKENS].sort());
  assert.equal(defaults.mode, 'dark');
  assert.deepEqual(defaults.fonts, { sans: 'Geist', mono: 'Geist Mono' });
  assert.equal(defaults.radius, '0.625rem');
});

test('the token block declares and maps every contract token', () => {
  const block = renderTokenBlock(defaults);
  assert.match(block, /^\/\* theme:start \*\/\n/);
  assert.match(block, /\n\/\* theme:end \*\/$/);
  assert.match(block, /color-scheme: dark;/);
  for (const token of COLOR_TOKENS) {
    assert.ok(block.includes(`  --${token}: ${defaults.colors[token]};`), `--${token}`);
    assert.ok(block.includes(`  --color-${token}: var(--${token});`), `--color-${token}`);
  }
  assert.match(block, /--radius: 0\.625rem;/);
  for (const size of ['sm', 'md', 'lg', 'xl']) assert.match(block, new RegExp(`--radius-${size}: `));
  assert.match(block, /--font-sans: var\(--font-sans\);/);
  assert.match(block, /--font-mono: var\(--font-mono\);/);
});

test('re-deriving keeps CSS outside the markers', () => {
  const css = '@import "tailwindcss";\n/* theme:start */\nold\n/* theme:end */\n.custom { color: red; }\n';
  const out = replaceTokenBlock(css, renderTokenBlock(defaults));
  assert.match(out, /\.custom \{ color: red; \}/);
  assert.doesNotMatch(out, /\nold\n/);
  assert.equal(replaceTokenBlock(out, renderTokenBlock(defaults)), out);
});

test('without markers the block goes right after the tailwind import', () => {
  const css = '@import "tailwindcss";\n\nbody { margin: 0; }\n';
  const out = replaceTokenBlock(css, renderTokenBlock(defaults));
  assert.ok(out.startsWith('@import "tailwindcss";\n/* theme:start */\n'));
  assert.ok(out.endsWith('/* theme:end */\n\nbody { margin: 0; }\n'));
  assert.equal(replaceTokenBlock(out, renderTokenBlock(defaults)), out);
  assert.throws(() => replaceTokenBlock('body {}\n', renderTokenBlock(defaults)), /@import "tailwindcss";/);
});

test('light mode has no dark class and light color-scheme', () => {
  const t = normalizeTheme({ mode: 'light' }, defaults).theme;
  assert.match(renderTokenBlock(t), /color-scheme: light/);
  assert.doesNotMatch(renderThemeModule(t), /'dark /);
});

test('dark mode prefixes the dark class and both font variables', () => {
  const module = renderThemeModule(defaults);
  assert.match(module, /variable: '--font-sans'/);
  assert.match(module, /variable: '--font-mono'/);
  assert.match(module, /export const themeClassName = 'dark ' \+ fontClassName;/);
  assert.match(module, /const fontClassName = `\$\{fontSans\.variable\} \$\{fontMono\.variable\}`;/);
});

test('font families with spaces map to next/font import names', () => {
  assert.equal(fontImportName('Geist Mono'), 'Geist_Mono');
  assert.match(renderThemeModule(defaults), /import \{ Geist, Geist_Mono \} from 'next\/font\/google'/);
});

test('the same family for sans and mono is imported once', () => {
  const t = normalizeTheme({ fonts: { sans: 'IBM Plex Mono', mono: 'IBM Plex Mono' } }, defaults).theme;
  assert.match(renderThemeModule(t), /import \{ IBM_Plex_Mono \} from 'next\/font\/google'/);
});

test('shared frontend assets use only contract tokens', async () => {
  for (const f of await listFiles(sharedFrontendAssets, /\.(tsx?|css)$/))
    assert.doesNotMatch(
      await read(f),
      /\b(bg|text|border|from|to|via|ring|fill|stroke)-(zinc|black|white|rose|amber|emerald|slate|gray|neutral)\b|rgba\(/,
      f,
    );
});

test('shared frontend assets use no Tailwind palette color at all', async () => {
  const palette = new RegExp(`\\b[a-z]+-(${TAILWIND_PALETTES})(-\\d+)?(/|\\b)(?!-)`);
  for (const f of await listFiles(sharedFrontendAssets, /\.(tsx?|css)$/)) {
    const source = (await read(f)).replace(/\bfont-black\b/g, '');
    assert.doesNotMatch(source, palette, f);
    assert.doesNotMatch(source, /--font-geist-/, f);
  }
});

test('the globals template carries empty theme markers right after the tailwind import', async () => {
  const css = await read(path.join(sharedFrontendAssets, 'app', 'globals.template.css'));
  assert.ok(css.startsWith('@import "tailwindcss";\n/* theme:start */\n/* theme:end */\n'));
  assert.doesNotMatch(css, /--background: /);
});

test('CLI with --source writes .docs/design-system/style-source.md listing defaulted tokens', async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'config-theme-'));
  const appDir = path.join(rootDir, 'apps', 'frontend', 'src', 'app');
  await fs.mkdir(appDir, { recursive: true });
  const template = await read(path.join(sharedFrontendAssets, 'app', 'globals.template.css'));
  await fs.writeFile(path.join(appDir, 'globals.css'), template);
  const themePath = path.join(rootDir, 'theme.json');
  await fs.writeFile(themePath, JSON.stringify({ mode: 'light', colors: { primary: 'oklch(0.6 0.2 250)' } }));

  const { stdout } = await runCli('node', [cliPath, '--theme', themePath, '--source', 'Figma file Brand v2'], {
    cwd: rootDir,
  });

  const styleSource = await read(path.join(rootDir, '.docs', 'design-system', 'style-source.md'));
  assert.match(styleSource, /Figma file Brand v2/);
  assert.match(styleSource, /colors\.background/);
  assert.doesNotMatch(styleSource, /`colors\.primary`/);
  assert.match(stdout, /colors\.background/);

  const globals = await read(path.join(appDir, 'globals.css'));
  assert.match(globals, /--primary: oklch\(0\.6 0\.2 250\);/);
  assert.match(globals, /color-scheme: light;/);
  assert.ok(globals.endsWith(template.slice(template.indexOf('/* theme:end */') + '/* theme:end */'.length)));
  const themeModule = await read(path.join(appDir, 'theme.ts'));
  assert.match(themeModule, /export const themeClassName = fontClassName;/);
});

test('CLI without --source writes no style-source file', async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'config-theme-'));
  const appDir = path.join(rootDir, 'apps', 'frontend', 'src', 'app');
  await fs.mkdir(appDir, { recursive: true });
  await fs.writeFile(path.join(appDir, 'globals.css'), '@import "tailwindcss";\n');

  await runCli('node', [cliPath, '--theme', defaultThemePath], { cwd: rootDir });

  await assert.rejects(fs.access(path.join(rootDir, '.docs', 'design-system', 'style-source.md')));
  assert.match(await read(path.join(appDir, 'theme.ts')), /'dark ' \+ fontClassName/);
});

test('CLI fails clearly when globals.css is missing', async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'config-theme-'));
  await assert.rejects(
    runCli('node', [cliPath, '--theme', defaultThemePath], { cwd: rootDir }),
    (error) => /globals\.css not found/.test(error.stderr) && error.code === 1,
  );
});

test('the re-derive command single-quotes the source, so no shell expands it', () => {
  const doc = renderStyleSource({ source: 'Bob\'s site $(touch x) `id` "q"', date: '2026-11-27', defaulted: [] });
  assert.match(doc, /--source 'Bob'\\''s site \$\(touch x\) `id` "q"'\n/);
});

test('CLI reads the source text from --source-file', async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'config-theme-'));
  const appDir = path.join(rootDir, 'apps', 'frontend', 'src', 'app');
  await fs.mkdir(appDir, { recursive: true });
  await fs.writeFile(path.join(appDir, 'globals.css'), '@import "tailwindcss";\n');
  const sourceFile = path.join(rootDir, 'source.txt');
  await fs.writeFile(sourceFile, 'The "Brand" folder; $(whoami)\n');
  await runCli('node', [cliPath, '--theme', defaultThemePath, '--source-file', sourceFile], { cwd: rootDir });
  assert.match(
    await read(path.join(rootDir, '.docs', 'design-system', 'style-source.md')),
    /- Source: The "Brand" folder; \$\(whoami\)\n/,
  );
  await assert.rejects(
    runCli('node', [cliPath, '--theme', defaultThemePath, '--source-file', sourceFile, '--source', 'x'], {
      cwd: rootDir,
    }),
    (error) => /--source or --source-file, not both/.test(error.stderr),
  );
});

test('a non-variable family gets the weights the theme lists', () => {
  const { theme, defaulted } = normalizeTheme(
    { fonts: { sans: 'Roboto', sansWeights: ['400', '700'], mono: 'Roboto Mono' } },
    defaults,
  );
  assert.deepEqual(theme.fonts.sansWeights, ['400', '700']);
  assert.equal(defaulted.includes('fonts.sansWeights'), false);
  const module = renderThemeModule(theme);
  assert.match(
    module,
    /const fontSans = Roboto\(\{ subsets: \['latin'\], weight: \['400', '700'\], variable: '--font-sans' \}\);/,
  );
  assert.match(module, /const fontMono = Roboto_Mono\(\{ subsets: \['latin'\], variable: '--font-mono' \}\);/);
});

test('font weights must be a list of weights like "400"', () => {
  assert.throws(() => normalizeTheme({ fonts: { monoWeights: '400' } }, defaults), /fonts\.monoWeights must be a list/);
  assert.throws(
    () => normalizeTheme({ fonts: { monoWeights: ['bold'] } }, defaults),
    /fonts\.monoWeights must be a list/,
  );
});

test('without fonts.display the output is the same as before and nothing is defaulted for it', () => {
  const { theme, defaulted } = normalizeTheme({ fonts: { sans: 'Karla' } }, defaults);
  assert.equal(theme.fonts.display, undefined);
  assert.ok(!defaulted.some((key) => key.startsWith('fonts.display')));
  assert.doesNotMatch(renderThemeModule(theme), /fontDisplay|--font-display/);
  assert.doesNotMatch(renderTokenBlock(theme), /--font-display/);
});

test('fonts.display adds a loader with styles and axes, its class and the Tailwind mapping', () => {
  const { theme } = normalizeTheme(
    { fonts: { sans: 'Karla', display: 'Fraunces', displayStyles: ['normal', 'italic'], displayAxes: ['opsz'] } },
    defaults,
  );
  const module = renderThemeModule(theme);
  assert.match(module, /import \{ Karla, Geist_Mono, Fraunces \} from 'next\/font\/google'/);
  assert.match(
    module,
    /const fontDisplay = Fraunces\(\{ subsets: \['latin'\], style: \['normal', 'italic'\], axes: \['opsz'\], variable: '--font-display' \}\);/,
  );
  assert.match(
    module,
    /fontClassName = `\$\{fontSans\.variable\} \$\{fontMono\.variable\} \$\{fontDisplay\.variable\}`/,
  );
  assert.match(renderTokenBlock(theme), /--font-display: var\(--font-display\);/);
});

test('font styles and axes must be valid lists', () => {
  assert.throws(
    () => normalizeTheme({ fonts: { display: 'Fraunces', displayStyles: ['bold'] } }, defaults),
    /fonts\.displayStyles/,
  );
  assert.throws(
    () => normalizeTheme({ fonts: { display: 'Fraunces', displayAxes: [] } }, defaults),
    /fonts\.displayAxes/,
  );
});

test('a non-variable display family gets its weights', () => {
  const { theme } = normalizeTheme(
    { fonts: { display: 'Playfair Display SC', displayWeights: ['400', '700'] } },
    defaults,
  );
  assert.match(renderThemeModule(theme), /Playfair_Display_SC\(\{ subsets: \['latin'\], weight: \['400', '700'\],/);
});

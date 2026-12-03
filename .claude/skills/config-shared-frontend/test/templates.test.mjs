import assert from 'node:assert/strict';
import { existsSync, promises as fs, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { FRONTEND_UI_PACKAGES, installFrontendPackages, mergeGlobalsCss, renderAppName } from '../scripts/apply.mjs';

const skillDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = join(skillDir, 'assets');
const messagesDir = join(skillDir, '..', 'config-i18n', 'assets', 'messages');

async function listFiles(dir, pattern) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const target = join(dir, entry.name);
      if (entry.isDirectory()) return listFiles(target, pattern);
      return pattern.test(entry.name) ? [target] : [];
    }),
  );
  return nested.flat();
}

const read = (file) => fs.readFile(file, 'utf8');
const messages = (locale) => JSON.parse(readFileSync(join(messagesDir, `${locale}.json`), 'utf8'));
const hasKey = (tree, key) =>
  typeof key.split('.').reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), tree) ===
  'string';
const toErrorKey = (code) => code.replace(/[.-]/g, '_').toUpperCase();

const files = await listFiles(assetsDir, /\.(tsx?|css)$/);

test('no Portuguese text left in templates', async () => {
  for (const f of files) assert.doesNotMatch(await read(f), /[ãõçáéíóúâêô]/i, f);
});

test('every t() and labelKey key exists in both kit message files', async () => {
  const keys = new Set();
  for (const f of files) {
    for (const m of (await read(f)).matchAll(/\bt(?:\.rich)?\(\s*'([^']+)'|labelKey: '([^']+)'/g)) keys.add(m[1] ?? m[2]);
  }
  assert.ok(keys.size > 30, `only ${keys.size} keys found`);
  for (const loc of ['pt-BR', 'en']) for (const k of keys) assert.ok(hasKey(messages(loc), k), `${loc} missing ${k}`);
});

test('every getMessage() code exists under errors in both kit message files', async () => {
  const codes = new Set();
  for (const f of files) for (const m of (await read(f)).matchAll(/getMessage\(\s*'([^']+)'/g)) codes.add(m[1]);
  assert.ok(codes.size > 0);
  for (const loc of ['pt-BR', 'en']) {
    for (const code of codes) assert.ok(toErrorKey(code) in messages(loc).errors, `${loc} missing errors.${code}`);
  }
});

test('no message uses angle brackets outside rich-text tags', () => {
  for (const loc of ['pt-BR', 'en']) {
    for (const value of Object.values(messages(loc).errors)) assert.doesNotMatch(value, /[<>]/, value);
  }
});

test('no namespace argument to useTranslations/getTranslations', async () => {
  for (const f of files) assert.doesNotMatch(await read(f), /(useTranslations|getTranslations)\(\s*['{]/, f);
});

test('month-period wording and currency formatting are gone', async () => {
  for (const f of files) assert.doesNotMatch(await read(f), /meses|currency:/, f);
});

test('the old per-locale TS message files are gone', () => {
  assert.equal(existsSync(join(assetsDir, 'shared/i18n/messages.pt.ts')), false);
  assert.equal(existsSync(join(assetsDir, 'shared/i18n/messages.en.ts')), false);
});

test('the root layout template wires next-intl and the theme class', async () => {
  const layout = await read(join(assetsDir, 'app/layout.template.tsx'));
  assert.match(layout, /<html lang=\{await getLocale\(\)\} className=\{themeClassName\}>/);
  assert.match(layout, /<NextIntlClientProvider>/);
  assert.match(layout, /from '@\/app\/theme'/);
  assert.match(layout, /t\('metadata\.title'\)/);
});

test('the root layout allows blocking routes, since the locale cookie is read on every request', async () => {
  // Cache Components (create-next-app default) otherwise fails the build on cookies() outside <Suspense>.
  const layout = await read(join(assetsDir, 'app/layout.template.tsx'));
  assert.match(layout, /^export const instant = false;$/m);
});

test('the locale switcher hides itself with a single locale', async () => {
  const switcher = await read(join(assetsDir, 'shared/components/ui/locale-switcher.component.tsx'));
  assert.match(switcher, /if \(LOCALES\.length < 2\) return null;/);
  assert.match(switcher, /await setLocale\(/);
  assert.match(switcher, /router\.refresh\(\)/);
});

test('APP_NAME survives quotes in the display name', () => {
  assert.equal(renderAppName("const APP_NAME = 'x';", "Café d'Ana"), 'const APP_NAME = "Café d\'Ana";');
  assert.equal(renderAppName("const APP_NAME = 'x';", 'A $& B'), 'const APP_NAME = "A $& B";');
});

const EMPTY_THEME_BLOCK = /\/\* theme:start \*\/\n\/\* theme:end \*\//;
const EMPTY_PROJECT_BLOCK = /\/\* project:start \*\/\n\/\* project:end \*\//;
const globalsTemplate = () => read(join(assetsDir, 'app', 'globals.template.css'));

test('the globals template has an empty theme block and an empty project block', async () => {
  const template = await globalsTemplate();
  assert.match(template, EMPTY_THEME_BLOCK);
  assert.match(template, EMPTY_PROJECT_BLOCK);
});

test('a re-run keeps the theme block and the project block of an existing globals.css', async () => {
  const template = await globalsTemplate();
  const theme = '/* theme:start */\n:root { --background: oklch(0.97 0.01 90); }\n/* theme:end */';
  const project = '/* project:start */\n:root { --brand: oklch(0.36 0.12 20); }\n/* project:end */';
  const existing = `@import "tailwindcss";\n${theme}\n.stale { color: red; }\n${project}\n`;
  const merged = mergeGlobalsCss(template, existing);
  assert.equal(merged, template.replace(EMPTY_THEME_BLOCK, theme).replace(EMPTY_PROJECT_BLOCK, project));
  assert.doesNotMatch(merged, /\.stale/);
});

test('a new globals.css, or one without the blocks, is the template', async () => {
  const template = await globalsTemplate();
  assert.equal(mergeGlobalsCss(template, undefined), template);
  assert.equal(mergeGlobalsCss(template, 'body { color: red; }\n'), template);
});

test('kept CSS is copied as it is, even with replacement patterns such as $&', async () => {
  const project = '/* project:start */\n.a::after { content: "$&"; }\n/* project:end */';
  assert.ok(mergeGlobalsCss(await globalsTemplate(), project).includes(project));
});

async function frontendFixture(frontendPackage) {
  const rootDir = await fs.mkdtemp(join(os.tmpdir(), 'shared-frontend-'));
  const decided = Object.fromEntries(FRONTEND_UI_PACKAGES.filter((name) => name !== 'clsx').map((name, index) => [name, `1.${index}.0`]));
  await fs.mkdir(join(rootDir, '.claude/skills/.env'), { recursive: true });
  // lucide-react is kept below its latest release.
  await fs.writeFile(join(rootDir, '.claude/skills/.env/version-check.json'), JSON.stringify({ resolved: { ...decided, 'lucide-react': '9.0.0' }, conflicts: [], decisions: {}, decided }));
  await fs.mkdir(join(rootDir, 'apps/frontend'), { recursive: true });
  await fs.writeFile(join(rootDir, 'apps/frontend/package.json'), JSON.stringify(frontendPackage));
  return { rootDir, frontendDir: join(rootDir, 'apps/frontend'), decided };
}

test('only the UI packages the frontend does not declare are installed, at their decided versions', async () => {
  // The template declared clsx (so the version check left it out of the table) and the project
  // already pins sonner; neither is installed again.
  const { rootDir, frontendDir, decided } = await frontendFixture({ dependencies: { clsx: '^2.1.1' }, devDependencies: { sonner: '^2.0.0' } });
  try {
    const calls = [];
    await installFrontendPackages({ rootDir, frontendDir, frontendPkg: '@acme/frontend', run: async (argv) => calls.push(argv) });
    const missing = FRONTEND_UI_PACKAGES.filter((name) => name !== 'clsx' && name !== 'sonner');
    const latest = missing.filter((name) => name !== 'lucide-react');
    assert.deepEqual(calls, [
      ['npm', 'install', ...latest.map((name) => `${name}@${decided[name]}`), '--workspace', '@acme/frontend'],
      ['npm', 'install', '--save-exact', `lucide-react@${decided['lucide-react']}`, '--workspace', '@acme/frontend'],
    ]);
    assert.ok(FRONTEND_UI_PACKAGES.includes('next-intl'));
  } finally {
    await fs.rm(rootDir, { recursive: true, force: true });
  }
});

test('nothing is installed when the frontend declares every UI package', async () => {
  const all = Object.fromEntries(FRONTEND_UI_PACKAGES.map((name) => [name, '*']));
  const { rootDir, frontendDir } = await frontendFixture({ dependencies: all });
  try {
    const calls = [];
    await installFrontendPackages({ rootDir, frontendDir, frontendPkg: '@acme/frontend', run: async (argv) => calls.push(argv) });
    assert.deepEqual(calls, []);
  } finally {
    await fs.rm(rootDir, { recursive: true, force: true });
  }
});

test('every illustration a shared asset references ships in public/illustrations', async () => {
  const { readdir, readFile: readText } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const root = new URL('../assets/', import.meta.url).pathname;
  const walk = async (dir) =>
    (await Promise.all((await readdir(dir, { withFileTypes: true })).map((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])))).flat();
  const shipped = new Set((await readdir(join(root, 'public/illustrations'))).map((name) => `/illustrations/${name}`));
  for (const file of (await walk(root)).filter((f) => f.endsWith('.tsx'))) {
    for (const [ref] of (await readText(file, 'utf8')).matchAll(/\/illustrations\/[\w.-]+\.svg/g)) {
      assert.ok(shipped.has(ref), `${file} references ${ref}, which is not shipped`);
    }
  }
});

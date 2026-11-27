import assert from 'node:assert/strict';
import { existsSync, promises as fs, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderAppName } from '../scripts/apply.mjs';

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

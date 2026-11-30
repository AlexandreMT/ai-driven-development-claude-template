import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  applyI18n,
  patchNextConfig,
  renderLocalesModule,
  renderMessagesRegistry,
  resolveLocaleAnswers,
} from '../scripts/apply.mjs';

const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kernelSrcDir = path.resolve(skillDir, '..', 'config-shared-package', 'assets', 'src');

async function makeFixture() {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'config-i18n-'));
  const frontendDir = path.join(rootDir, 'apps', 'frontend');
  await fs.mkdir(frontendDir, { recursive: true });
  await fs.writeFile(
    path.join(frontendDir, 'package.json'),
    JSON.stringify({ name: 'frontend', dependencies: { next: '15.0.0' } }),
  );
  await fs.writeFile(
    path.join(frontendDir, 'next.config.ts'),
    'const nextConfig = {};\nexport default nextConfig;\n',
  );
  // The table /new-project's version check decided.
  const decided = { 'next-intl': '4.6.1' };
  await fs.mkdir(path.join(rootDir, '.claude', 'skills', '.env'), { recursive: true });
  await fs.writeFile(
    path.join(rootDir, '.claude', 'skills', '.env', 'version-check.json'),
    JSON.stringify({ resolved: decided, conflicts: [], decisions: {}, decided }),
  );
  const installs = [];
  const run = async (command) => {
    installs.push(command);
  };
  const read = (relative) => fs.readFile(path.join(frontendDir, relative), 'utf8');
  const fixture = {
    rootDir,
    frontendDir,
    locales: ['pt-BR'],
    defaultLocale: 'pt-BR',
    displayName: 'Demo',
    run,
  };
  return { fixture, rootDir, frontendDir, read, installs };
}

function flatten(object, prefix = '') {
  return Object.entries(object).flatMap(([key, value]) =>
    value && typeof value === 'object' ? flatten(value, `${prefix}${key}.`) : [`${prefix}${key}`],
  );
}

async function listFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory() ? listFiles(path.join(dir, entry.name)) : [path.join(dir, entry.name)],
    ),
  );
  return nested.flat();
}

test('one language: one message file, LOCALES has one entry', async () => {
  const { fixture, frontendDir, read } = await makeFixture();
  const result = await applyI18n(fixture);
  assert.deepEqual(await fs.readdir(path.join(frontendDir, 'messages')), ['pt-BR.json']);
  assert.match(await read('src/i18n/locales.ts'), /LOCALES = \['pt-BR'\] as const/);
  assert.deepEqual(result.needsTranslation, []);
  assert.deepEqual(result.created.includes('messages/pt-BR.json'), true);
  for (const file of ['request.ts', 'resolve-locale.ts', 'locale.actions.ts', 'locales.ts', 'messages.ts']) {
    await fs.access(path.join(frontendDir, 'src', 'i18n', file));
  }
});

test('display name is JSON-escaped and ICU-quoted into metadata.title', async () => {
  const { fixture, read } = await makeFixture();
  await applyI18n({ ...fixture, displayName: 'Café "d\'Ana"', locales: ['en'], defaultLocale: 'en' });
  assert.equal(JSON.parse(await read('messages/en.json')).metadata.title, "Café \"d''Ana\"");
});

test('ICU syntax in a display name is quoted, so next-intl prints it as text', async () => {
  const { escapeIcuLiteral } = await import('../scripts/apply.mjs');
  assert.equal(escapeIcuLiteral('Plain Name'), 'Plain Name');
  assert.equal(escapeIcuLiteral('A {b} <c>'), "A '{'b'}' '<'c'>'");
  assert.equal(escapeIcuLiteral("It's {x}"), "It''s '{'x'}'");
  const { fixture, read } = await makeFixture();
  await applyI18n({ ...fixture, displayName: 'Club {one}', locales: ['en'], defaultLocale: 'en' });
  assert.equal(JSON.parse(await read('messages/en.json')).metadata.title, "Club '{'one'}'");
});

test('adding a language never rewrites existing files and copies from en for translation', async () => {
  const { fixture, frontendDir, read } = await makeFixture();
  await applyI18n({ ...fixture, locales: ['pt-BR', 'en'], defaultLocale: 'pt-BR' });
  await fs.writeFile(path.join(frontendDir, 'messages/pt-BR.json'), '{"custom":"mine"}\n');
  const result = await applyI18n({ ...fixture, locales: ['pt-BR', 'en', 'es'], defaultLocale: 'pt-BR' });
  assert.equal(await read('messages/pt-BR.json'), '{"custom":"mine"}\n');
  assert.deepEqual(result.needsTranslation, ['es']);
  assert.deepEqual(result.kept.sort(), ['messages/en.json', 'messages/pt-BR.json']);
  assert.deepEqual(JSON.parse(await read('messages/es.json')), JSON.parse(await read('messages/en.json')));
  assert.match(await read('src/i18n/messages.ts'), /import es from '..\/..\/messages\/es.json'/);
});

test('a non-shipped locale on an empty messages dir is copied from the kit en and flagged', async () => {
  const { fixture, read } = await makeFixture();
  const result = await applyI18n({ ...fixture, locales: ['fr'], defaultLocale: 'fr', displayName: 'Démo' });
  assert.deepEqual(result.needsTranslation, ['fr']);
  assert.equal(JSON.parse(await read('messages/fr.json')).metadata.title, 'Démo');
  assert.equal(JSON.parse(await read('messages/fr.json')).common.save, 'Save');
});

test('is idempotent and installs next-intl only when missing', async () => {
  const { fixture, frontendDir, read, installs } = await makeFixture();
  await applyI18n(fixture);
  assert.equal(installs.length, 1);
  assert.deepEqual(installs[0], ['npm', 'install', 'next-intl@4.6.1', '--workspace', 'apps/frontend']);
  const config = await read('next.config.ts');
  await applyI18n(fixture);
  assert.equal(await read('next.config.ts'), config);
  const pkgPath = path.join(frontendDir, 'package.json');
  await fs.writeFile(pkgPath, JSON.stringify({ dependencies: { 'next-intl': '^4.0.0' } }));
  installs.length = 0;
  await applyI18n(fixture);
  assert.equal(installs.length, 0);
});

test('next-intl kept below its latest release is saved exact', async () => {
  const { fixture, rootDir, installs } = await makeFixture();
  await fs.writeFile(
    path.join(rootDir, '.claude', 'skills', '.env', 'version-check.json'),
    JSON.stringify({ resolved: { 'next-intl': '5.0.0' }, conflicts: [], decisions: {}, decided: { 'next-intl': '4.6.1' } }),
  );
  await applyI18n(fixture);
  assert.deepEqual(installs, [['npm', 'install', '--save-exact', 'next-intl@4.6.1', '--workspace', 'apps/frontend']]);
});

test('next-intl takes the range another workspace already declares before the decided table', async () => {
  const { fixture, rootDir, installs } = await makeFixture();
  await fs.writeFile(path.join(rootDir, 'package.json'), JSON.stringify({ workspaces: ['apps/*', 'packages/*'] }));
  await fs.mkdir(path.join(rootDir, 'packages', 'ui'), { recursive: true });
  await fs.writeFile(path.join(rootDir, 'packages', 'ui', 'package.json'), JSON.stringify({ dependencies: { 'next-intl': '^4.5.0' } }));
  await applyI18n(fixture);
  assert.deepEqual(installs[0], ['npm', 'install', 'next-intl@^4.5.0', '--workspace', 'apps/frontend']);
});

test('rendered registry and locales modules', () => {
  assert.equal(
    renderLocalesModule(['pt-BR', 'en'], 'pt-BR'),
    [
      "export const LOCALES = ['pt-BR', 'en'] as const;",
      "export const DEFAULT_LOCALE = 'pt-BR';",
      "export const LOCALE_COOKIE = 'NEXT_LOCALE';",
      'export type AppLocale = (typeof LOCALES)[number];',
      '',
    ].join('\n'),
  );
  const registry = renderMessagesRegistry(['pt-BR', 'en']);
  assert.match(registry, /import ptBR from '..\/..\/messages\/pt-BR.json';/);
  assert.match(registry, /import en from '..\/..\/messages\/en.json';/);
  assert.match(registry, /'pt-BR': ptBR,/);
  assert.match(registry, /export const MESSAGES = \{/);
});

test('kit message files have the same keys and cover every kernel error code', async () => {
  const en = JSON.parse(await fs.readFile(path.join(skillDir, 'assets/messages/en.json'), 'utf8'));
  const pt = JSON.parse(await fs.readFile(path.join(skillDir, 'assets/messages/pt-BR.json'), 'utf8'));
  assert.deepEqual(flatten(en).sort(), flatten(pt).sort());
  assert.equal(en.metadata.title, '__DISPLAY_NAME__');

  const toErrorKey = (code) => code.replace(/[.-]/g, '_').toUpperCase();
  const files = (await listFiles(kernelSrcDir)).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
  const codes = new Set();
  for (const file of files) {
    const source = await fs.readFile(file, 'utf8');
    for (const match of source.matchAll(/'([A-Z][A-Z_]{3,})'/g)) codes.add(match[1]);
    for (const match of source.matchAll(/['"`]([a-z][a-z-]*\.[a-z][a-z.-]*)['"`]/g)) codes.add(toErrorKey(match[1]));
  }
  assert.ok(codes.size > 20);
  for (const locale of [en, pt]) {
    for (const code of codes) assert.ok(code in locale.errors, `missing errors.${code}`);
    for (const key of Object.keys(locale.errors)) assert.match(key, /^[A-Z][A-Z0-9_]*$/);
    for (const key of ['INVALID_ARRAY', 'INVALID_OBJECT', 'INVALID_ITEM', 'DEFAULT_API_ERROR', 'UNKNOWN_ERROR_CODE', 'DB_ERROR']) {
      assert.ok(key in locale.errors, `missing errors.${key}`);
    }
  }
});

test('patchNextConfig wraps the export once', () => {
  const once = patchNextConfig('const nextConfig = {};\nexport default nextConfig;\n');
  assert.match(once, /import createNextIntlPlugin from 'next-intl\/plugin';/);
  assert.match(once, /const withNextIntl = createNextIntlPlugin\(\);/);
  assert.match(once, /export default withNextIntl\(nextConfig\)/);
  assert.equal(patchNextConfig(once), once);
  assert.throws(() => patchNextConfig('module.exports = {}'), /Cannot find "export default" in next.config/);
});

test('patchNextConfig wraps an inline object export', () => {
  const out = patchNextConfig('export default { reactStrictMode: true };\n');
  assert.match(out, /export default withNextIntl\(\{ reactStrictMode: true \}\);/);
});

test('resolveLocaleAnswers normalizes, dedupes and validates', () => {
  assert.deepEqual(resolveLocaleAnswers(['pt_br', 'EN', 'en'], 'pt-BR'), {
    locales: ['pt-BR', 'en'],
    defaultLocale: 'pt-BR',
  });
  assert.throws(() => resolveLocaleAnswers(['pt-BR'], 'en'), /defaultLocale "en" is not in locales/);
  assert.throws(() => resolveLocaleAnswers(['pt-BR', 'x'], 'pt-BR'), /Invalid locale "x"/);
  assert.throws(() => resolveLocaleAnswers('en', 'en'), /locales must be a list/);
});

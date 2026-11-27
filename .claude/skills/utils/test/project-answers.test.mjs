import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deriveSlug, normalizeLocale, validateAnswers, writeProjectAnswers, readProjectAnswers, requireProjectAnswer } from '../project-answers.mjs';

const PATHS_ONLY = {
  defaults: { sharedModulePath: 'packages/shared', frontendAppPath: 'apps/frontend', backendAppPath: 'apps/backend' },
};

async function makeKitDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'project-answers-'));
  const configDir = path.join(dir, '.claude/skills/.env');
  await fs.mkdir(configDir, { recursive: true });
  await fs.writeFile(path.join(configDir, 'skills.config.json'), JSON.stringify(PATHS_ONLY, null, 2));
  return dir;
}

test('deriveSlug strips accents, spaces and punctuation', () => {
  assert.equal(deriveSlug('Litera Clubs'), 'literaclubs');
  assert.equal(deriveSlug("Café d'Ana"), 'cafedana');
  assert.equal(deriveSlug('  Club 42 '), 'club42');
});
test('deriveSlug throws when nothing is left', () => {
  assert.throws(() => deriveSlug('日本クラブ'), /--slug/);
});
test('normalizeLocale fixes casing and separators', () => {
  assert.equal(normalizeLocale('pt_br'), 'pt-BR');
  assert.equal(normalizeLocale('EN'), 'en');
  assert.equal(normalizeLocale('es'), 'es');
  assert.throws(() => normalizeLocale('português'), /português/);
});
test('validateAnswers dedupes locales and checks the default', () => {
  const ok = validateAnswers({ displayName: 'Litera Clubs', locales: ['pt_BR', 'en', 'en'], defaultLocale: 'pt-br', auth: 'jwt', theme: { mode: 'default' } });
  assert.deepEqual(ok.answers.locales, ['pt-BR', 'en']);
  assert.equal(ok.answers.defaultLocale, 'pt-BR');
  assert.equal(ok.answers.namespace, '@literaclubs');
  const bad = validateAnswers({ displayName: 'X', locales: ['en'], defaultLocale: 'es', auth: 'jwt', theme: { mode: 'default' } });
  assert.equal(bad.answers, null);
  assert.match(bad.errors.join(), /defaultLocale "es"/);
});
test('validateAnswers reports missing fields and a bad auth value', () => {
  const r = validateAnswers({ displayName: 'X', auth: 'oauth' });
  assert.deepEqual(r.missing.sort(), ['defaultLocale', 'locales', 'theme']);
  assert.match(r.errors.join(), /auth/);
});
test('validateAnswers requires a source when theme mode is source', () => {
  const r = validateAnswers({ displayName: 'X', locales: ['en'], defaultLocale: 'en', auth: 'none', theme: { mode: 'source' } });
  assert.match(r.errors.join(), /theme.source/);
});
test('write then read keeps path keys and adds namespace', async () => {
  const dir = await makeKitDir();
  const { answers } = validateAnswers({ displayName: 'Litera Clubs', locales: ['pt-BR', 'en'], defaultLocale: 'pt-BR', auth: 'jwt', theme: { mode: 'default' } });
  await writeProjectAnswers(dir, answers);
  const raw = JSON.parse(await fs.readFile(path.join(dir, '.claude/skills/.env/skills.config.json'), 'utf8'));
  assert.equal(raw.defaults.frontendAppPath, 'apps/frontend');
  assert.equal(raw.defaults.namespace, '@literaclubs');
  assert.equal(raw.defaults.auth, 'jwt');
  const read = await readProjectAnswers(dir);
  assert.deepEqual(read, answers);
});
test('requireProjectAnswer names the missing field', async () => {
  const dir = await makeKitDir();
  await assert.rejects(requireProjectAnswer(dir, 'auth'), /auth is not set in .claude\/skills\/.env\/skills.config.json; run \/new-project/);
  await assert.rejects(requireProjectAnswer(dir, 'namespace'), /namespace is not set/);
});

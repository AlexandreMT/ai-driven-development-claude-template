import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderProjectFiles } from '../scripts/render-project-files.mjs';

const kitDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const scriptPath = path.join(kitDir, '.claude/skills/new-project/scripts/render-project-files.mjs');
let rootDir;

const answers = (overrides = {}) => ({
  displayName: 'Litera Clubs',
  slug: 'literaclubs',
  namespace: '@literaclubs',
  locales: ['pt-BR', 'en'],
  defaultLocale: 'pt-BR',
  auth: 'jwt',
  theme: { mode: 'default' },
  ...overrides,
});
const read = (file) => readFile(path.join(rootDir, file), 'utf8');
const walk = async (dir, base = dir) => {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full, base)));
    else out.push(path.relative(base, full));
  }
  return out.sort();
};
const snapshot = async (dir) => Object.fromEntries(await Promise.all((await walk(dir)).map(async (f) => [f, await readFile(path.join(dir, f), 'utf8')])));
const ruleFiles = async () => (await walk(path.join(kitDir, '.claude/rules'))).map((f) => `.claude/rules/${f}`);

beforeEach(async () => {
  rootDir = await mkdtemp(path.join(os.tmpdir(), 'render-project-'));
  await cp(path.join(kitDir, '.claude/rules'), path.join(rootDir, '.claude/rules'), { recursive: true });
  for (const f of ['CLAUDE.md.tpl', 'README.project.md.tpl', '.claude/launch.json.tpl']) {
    await cp(path.join(kitDir, f), path.join(rootDir, f));
  }
  await mkdir(path.join(rootDir, 'scripts'), { recursive: true });
  await writeFile(path.join(rootDir, 'scripts/smoke-test.mjs'), '// stand-in\n');
  await writeFile(path.join(rootDir, 'scripts/kit-hygiene.test.mjs'), '// stand-in\n');
});
afterEach(() => rm(rootDir, { recursive: true, force: true }));

test('renders placeholders everywhere and removes templates', async () => {
  const r = await renderProjectFiles({ rootDir, answers: answers({ displayName: 'Litera Clubs' }) });
  for (const f of ['CLAUDE.md', 'README.md', '.claude/launch.json', ...(await ruleFiles())]) {
    assert.doesNotMatch(await read(f), /__[A-Z_]+__/, f);
  }
  assert.match(await read('.claude/rules/domain/entity-validated-factory.md'), /@literaclubs\/shared/);
  assert.match(await read('CLAUDE.md'), /Litera Clubs/);
  const launch = JSON.parse(await read('.claude/launch.json'));
  assert.equal(launch.configurations[0].runtimeArgs.at(-1), '--workspace=@literaclubs/frontend');
  assert.equal(launch.configurations[1].runtimeArgs.at(-1), '--workspace=@literaclubs/backend');
  assert.ok(r.removed.includes('CLAUDE.md.tpl') && !existsSync(path.join(rootDir, 'scripts')));
  for (const f of ['CLAUDE.md.tpl', 'README.project.md.tpl', '.claude/launch.json.tpl']) {
    assert.equal(existsSync(path.join(rootDir, f)), false, f);
  }
  assert.ok(r.written.includes('CLAUDE.md') && r.written.includes('.claude/launch.json'));
});

test('JSON values are escaped and markdown values are inserted as-is', async () => {
  await renderProjectFiles({ rootDir, answers: answers({ displayName: 'Say "Hi" \\ Club' }) });
  assert.equal(JSON.parse(await read('.claude/launch.json')).configurations.length, 2);
  assert.match(await read('CLAUDE.md'), /Say "Hi" \\ Club/);
});

test('keeps the jwt blocks when auth is jwt and the auth rule stays', async () => {
  await renderProjectFiles({ rootDir, answers: answers() });
  assert.match(await read('CLAUDE.md'), /JWT/);
  assert.doesNotMatch(await read('CLAUDE.md'), /<!-- (if:|endif)/);
  assert.equal(existsSync(path.join(rootDir, '.claude/rules/backend/controller-auth.md')), true);
});

test('auth none drops the auth rule and the jwt blocks', async () => {
  await renderProjectFiles({ rootDir, answers: answers({ auth: 'none' }) });
  assert.equal(existsSync(path.join(rootDir, '.claude/rules/backend/controller-auth.md')), false);
  assert.doesNotMatch(await read('CLAUDE.md'), /JWT|<!-- if:|<!-- endif/);
  assert.doesNotMatch(await read('README.md'), /JWT|<!-- if:|<!-- endif/);
});

test('re-run is a no-op', async () => {
  await renderProjectFiles({ rootDir, answers: answers() });
  const before = await snapshot(rootDir);
  const r = await renderProjectFiles({ rootDir, answers: answers() });
  assert.deepEqual(await snapshot(rootDir), before);
  assert.deepEqual(r.removed, []);
});

test('CLI fails with the missing-answer message and never guesses', async () => {
  const res = spawnSync('node', [scriptPath], { cwd: rootDir, encoding: 'utf8' });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /is not set in \.claude\/skills\/\.env\/skills\.config\.json; run \/new-project/);
});

test('an auth=none block is kept only when auth is none', async () => {
  await writeFile(path.join(rootDir, '.claude/rules/both.md'), 'a\n<!-- if:auth=jwt -->\nJ\n<!-- endif -->\n<!-- if:auth=none -->\nN\n<!-- endif -->\nb\n');
  await renderProjectFiles({ rootDir, answers: answers({ auth: 'none' }) });
  assert.equal(await read('.claude/rules/both.md'), 'a\nN\nb\n');
});

test('with auth none no rule demands a token or @CurrentUser', async () => {
  await renderProjectFiles({ rootDir, answers: answers({ auth: 'none' }) });
  for (const f of await ruleFiles()) {
    if (f.endsWith('controller-auth.md')) continue;
    assert.doesNotMatch(await read(f), /CurrentUser|AuthUser|token|<!-- (if:|endif)/, f);
  }
  assert.match(await read('.claude/rules/domain/use-case-ownership-check.md'), /when the project adds users/);
});

test('with auth jwt the ownership rule says the CRUD scaffold already checks ownership', async () => {
  await renderProjectFiles({ rootDir, answers: answers() });
  const rule = await read('.claude/rules/domain/use-case-ownership-check.md');
  assert.match(rule, /`@CurrentUser`/);
  assert.match(rule, /CRUD scaffold[^.]*already has `userId` and this check \(`ensureOwnedBy`\)/);
});

test('rule references are labeled as example paths', async () => {
  for (const f of await ruleFiles()) {
    const text = await readFile(path.join(kitDir, f), 'utf8');
    assert.doesNotMatch(text, /^## Reference$/m, f);
    assert.doesNotMatch(text, /modules\/auth\/src\/app/, f);
  }
});

test('the README tells a fresh clone to create its env files, and a jwt clone to set JWT_SECRET', async () => {
  await renderProjectFiles({ rootDir, answers: answers() });
  const readme = await read('README.md');
  assert.match(readme, /cp apps\/backend\/\.env\.example apps\/backend\/\.env/);
  assert.match(readme, /cp apps\/frontend\/\.env\.example apps\/frontend\/\.env/);
  assert.match(readme, /openssl rand -hex 32/);
  assert.match(readme, /`\/new-project` generated `JWT_SECRET`/);
});

test('with auth none the README clone steps have no JWT_SECRET', async () => {
  await renderProjectFiles({ rootDir, answers: answers({ auth: 'none' }) });
  const readme = await read('README.md');
  assert.match(readme, /cp apps\/backend\/\.env\.example apps\/backend\/\.env/);
  assert.doesNotMatch(readme, /JWT|openssl/);
});

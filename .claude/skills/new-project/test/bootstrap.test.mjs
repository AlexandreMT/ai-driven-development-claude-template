import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSteps, markStepDone, mergeAnswers, readBootstrapState, runBootstrap } from '../scripts/bootstrap.mjs';

const skillsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let rootDir;
beforeEach(async () => {
  rootDir = await mkdtemp(path.join(os.tmpdir(), 'bootstrap-'));
});
afterEach(() => rm(rootDir, { recursive: true, force: true }));

const script = (id) => ({ id, kind: 'script', commands: [['node', id]] });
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
const pick = async (promise) => {
  const { status, stepId } = await promise;
  return { status, stepId };
};
const noop = async () => {};

test('buildSteps orders steps and switches theme to agent in source mode', () => {
  const ids = buildSteps(answers({ theme: { mode: 'source', source: 'figma: file X' } })).map((s) => [s.id, s.kind]);
  assert.deepEqual(
    ids.map(([id]) => id),
    ['config-project', 'config-shared-package', 'config-prisma', 'config-shared-backend', 'config-shared-frontend', 'config-i18n', 'config-theme', 'render-project-files', 'verify', 'git-init'],
  );
  assert.deepEqual(ids.find(([id]) => id === 'config-theme'), ['config-theme', 'agent']);
});

test('buildSteps uses the default theme script and skips review-translations for shipped locales', () => {
  const steps = buildSteps(answers());
  const theme = steps.find((s) => s.id === 'config-theme');
  assert.equal(theme.kind, 'script');
  assert.deepEqual(theme.commands, [['node', '.claude/skills/config-theme/scripts/apply-theme.mjs', '--theme', '.claude/skills/config-theme/assets/default-theme.json']]);
  assert.equal(steps.some((s) => s.id === 'review-translations'), false);
});

test('buildSteps adds review-translations after config-i18n for a language the kit does not ship', () => {
  const ids = buildSteps(answers({ locales: ['pt-BR', 'es'] })).map((s) => s.id);
  assert.equal(ids[ids.indexOf('config-i18n') + 1], 'review-translations');
});

test('runBootstrap records each finished step and skips them on re-run', async () => {
  const calls = [];
  const steps = [script('a'), script('b')];
  await runBootstrap({ rootDir, steps, run: async (argv) => calls.push(argv[1]) });
  assert.deepEqual((await readBootstrapState(rootDir)).completed, ['a', 'b']);
  calls.length = 0;
  assert.equal((await runBootstrap({ rootDir, steps, run: async (argv) => calls.push(argv[1]) })).status, 'done');
  assert.deepEqual(calls, []);
});

test('runBootstrap stops at the first failure and resumes there', async () => {
  const steps = [script('a'), script('b'), script('c')];
  const failing = async (argv) => {
    if (argv[1] === 'b') throw new Error('network down');
  };
  const first = await runBootstrap({ rootDir, steps, run: failing });
  assert.deepEqual([first.status, first.stepId], ['failed', 'b']);
  assert.equal(first.error.message, 'network down');
  const seen = [];
  await runBootstrap({ rootDir, steps, run: async (argv) => seen.push(argv[1]) });
  assert.deepEqual(seen, ['b', 'c']);
});

test('runBootstrap stops at an unfinished agent step; --mark-done lets it continue', async () => {
  const steps = [script('a'), { id: 't', kind: 'agent' }, script('c')];
  assert.deepEqual(await pick(runBootstrap({ rootDir, steps, run: noop })), { status: 'agent-step', stepId: 't' });
  await markStepDone(rootDir, 't');
  assert.equal((await runBootstrap({ rootDir, steps, run: noop })).status, 'done');
});

test('git-init is skipped when .git already exists', async () => {
  await mkdir(path.join(rootDir, '.git'));
  const calls = [];
  const step = buildSteps(answers()).find((s) => s.id === 'git-init');
  assert.equal((await runBootstrap({ rootDir, steps: [step], run: async (argv) => calls.push(argv) })).status, 'done');
  assert.deepEqual(calls, []);
  assert.deepEqual((await readBootstrapState(rootDir)).completed, ['git-init']);
});

async function kitCopy() {
  await cp(path.join(skillsDir, 'utils'), path.join(rootDir, '.claude/skills/utils'), { recursive: true });
  await cp(path.join(skillsDir, 'new-project'), path.join(rootDir, '.claude/skills/new-project'), { recursive: true });
  await mkdir(path.join(rootDir, '.claude/skills/.env'), { recursive: true });
  await writeFile(
    path.join(rootDir, '.claude/skills/.env/skills.config.json'),
    JSON.stringify({ defaults: { sharedModulePath: 'packages/shared', frontendAppPath: 'apps/frontend', backendAppPath: 'apps/backend' } }),
  );
}
const cli = (...args) => spawnSync('node', ['.claude/skills/new-project/scripts/bootstrap.mjs', ...args], { cwd: rootDir, encoding: 'utf8' });
const lastLine = (result) => result.stdout.trim().split('\n').at(-1);

test('CLI exits 2 listing only the missing answers', async () => {
  await kitCopy();
  const result = cli('--name', 'Litera Clubs', '--auth', 'jwt');
  assert.equal(result.status, 2);
  assert.equal(lastLine(result), 'MISSING locales,defaultLocale,theme');
});

test('mergeAnswers re-derives slug and namespace when the name or slug flag changes', () => {
  const stored = answers();
  const byName = mergeAnswers(stored, { name: 'Other Thing' });
  assert.equal(byName.slug, undefined);
  assert.equal(byName.namespace, undefined);
  const bySlug = mergeAnswers(stored, { slug: 'fresh' });
  assert.equal(bySlug.slug, 'fresh');
  assert.equal(bySlug.namespace, undefined);
  assert.equal(mergeAnswers(stored, {}).namespace, '@literaclubs');
});

test('a corrupt state file is treated as empty', async () => {
  await mkdir(path.join(rootDir, '.claude/skills/.env'), { recursive: true });
  for (const content of ['{"completed": ["a"', 'null']) {
    await writeFile(path.join(rootDir, '.claude/skills/.env/bootstrap-state.json'), content);
    assert.deepEqual((await readBootstrapState(rootDir)).completed, []);
  }
});

test('CLI reports an internal failure as ERROR with exit 1', async () => {
  await kitCopy();
  await writeFile(path.join(rootDir, '.claude/skills/.env/skills.config.json'), '{ not json');
  const result = cli('--name', 'X');
  assert.equal(result.status, 1);
  assert.match(lastLine(result), /^ERROR /);
});

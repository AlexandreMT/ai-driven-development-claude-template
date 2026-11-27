import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSteps, markStepDone, mergeAnswers, readBootstrapState, runBootstrap, spawnCommand } from '../scripts/bootstrap.mjs';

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

test('a script that exits with the decision code stops as a decision and runs again next time', async () => {
  const steps = [script('a'), script('b')];
  let decide = true;
  const ran = [];
  const run = async (argv) => {
    ran.push(argv[1]);
    if (argv[1] === 'b' && decide) throw Object.assign(new Error('b exited with code 4'), { exitCode: 4 });
  };
  assert.deepEqual(await pick(runBootstrap({ rootDir, steps, run })), { status: 'decision', stepId: 'b' });
  assert.deepEqual((await readBootstrapState(rootDir)).completed, ['a']);
  decide = false;
  assert.equal((await runBootstrap({ rootDir, steps, run })).status, 'done');
  assert.deepEqual(ran, ['a', 'b', 'b']);
});

test('spawnCommand reports the exit code of a failed command', async () => {
  await assert.rejects(spawnCommand(['node', '-e', 'process.exit(4)'], rootDir), (error) => error.exitCode === 4);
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
  // The skills without the kit's local state in .env.
  await cp(skillsDir, path.join(rootDir, '.claude/skills'), {
    recursive: true,
    filter: (source) => path.relative(skillsDir, source).split(path.sep)[0] !== '.env',
  });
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

// A recorded version table with one undecided conflict. config-project is a stub that, like the
// real one, exits with the decision code while a conflict is undecided; every other step is done.
async function projectWithVersionConflict() {
  await kitCopy();
  const stored = answers();
  await writeFile(
    path.join(rootDir, '.claude/skills/.env/skills.config.json'),
    JSON.stringify({ defaults: { sharedModulePath: 'packages/shared', frontendAppPath: 'apps/frontend', backendAppPath: 'apps/backend', ...stored } }),
  );
  await writeFile(
    path.join(rootDir, '.claude/skills/config-project/scripts/project-init.mjs'),
    [
      "import { readVersionCheck, undecidedConflicts } from '../../utils/version-check.mjs';",
      'const state = await readVersionCheck(process.cwd());',
      "if (undecidedConflicts(state).length > 0) process.exit(4);",
      '',
    ].join('\n'),
  );
  const resolved = { 'ts-jest': '29.4.15', typescript: '7.0.2', jest: '30.5.2' };
  const conflict = {
    kind: 'peer',
    workspace: 'packages/shared',
    package: 'ts-jest',
    version: '29.4.15',
    peer: 'typescript',
    peerRange: '>=4.3 <7',
    peerVersion: '7.0.2',
    scaffold: [],
    options: [
      { id: 'peer-compatible', label: 'Keep ts-jest 29.4.15 and use typescript 6.0.3', changes: { typescript: '6.0.3' } },
      { id: 'force-latest', label: 'Keep both; the install or the build may fail', changes: {} },
    ],
  };
  await writeFile(
    path.join(rootDir, '.claude/skills/.env/version-check.json'),
    JSON.stringify({ checkedAt: '2026-11-27T00:00:00.000Z', scaffold: {}, resolved, conflicts: [conflict], decisions: {}, decided: resolved, verified: resolved }),
  );
  const others = buildSteps(stored).map((step) => step.id).filter((id) => id !== 'config-project');
  await writeFile(path.join(rootDir, '.claude/skills/.env/bootstrap-state.json'), JSON.stringify({ completed: others }));
}
const versionState = async () => JSON.parse(await readFile(path.join(rootDir, '.claude/skills/.env/version-check.json'), 'utf8'));

test('CLI exits 4 when config-project stops for a version decision', async () => {
  await projectWithVersionConflict();
  const result = cli();
  assert.equal(result.status, 4);
  assert.equal(lastLine(result), 'DECISION config-project');
  assert.equal((await readBootstrapState(rootDir)).completed.includes('config-project'), false);
});

test('CLI records a version decision, continues, and does not ask again', async () => {
  await projectWithVersionConflict();
  const decided = cli('--version-decision', 'ts-jest>typescript=peer-compatible');
  assert.equal(decided.status, 0, decided.stdout);
  assert.equal(lastLine(decided), 'DONE');
  const state = await versionState();
  assert.deepEqual(state.decisions, { 'ts-jest>typescript': 'peer-compatible' });
  assert.equal(state.decided.typescript, '6.0.3');
  assert.ok((await readBootstrapState(rootDir)).completed.includes('config-project'));

  const again = cli();
  assert.equal(again.status, 0);
  assert.doesNotMatch(again.stdout, /DECISION/);
});

test('CLI refuses to decide an already decided conflict again', async () => {
  await projectWithVersionConflict();
  assert.equal(cli('--version-decision', 'ts-jest>typescript=peer-compatible').status, 0);
  const changed = cli('--version-decision', 'ts-jest>typescript=force-latest');
  assert.equal(changed.status, 2);
  assert.match(lastLine(changed), /^INVALID ts-jest>typescript is already decided \(peer-compatible\)/);
  assert.equal((await versionState()).decided.typescript, '6.0.3');
});

test('CLI refuses an unknown version decision with exit 2', async () => {
  await projectWithVersionConflict();
  for (const decision of ['jest>typescript=force-latest', 'ts-jest>typescript=newest', 'no-equals-sign']) {
    const result = cli('--version-decision', decision);
    assert.equal(result.status, 2, decision);
    assert.match(lastLine(result), /^INVALID /, decision);
  }
  assert.deepEqual((await versionState()).decisions, {});
});

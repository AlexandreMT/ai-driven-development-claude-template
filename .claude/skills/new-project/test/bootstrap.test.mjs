import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  alignDecidedVersions,
  buildSteps,
  consumedAnswerChanges,
  finalNotes,
  markStepDone,
  mergeAnswers,
  readAnswersFile,
  readBootstrapState,
  runBootstrap,
  spawnCommand,
} from '../scripts/bootstrap.mjs';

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

test('buildSteps verify generates the Prisma client, then builds, lints and tests', () => {
  const verify = buildSteps(answers()).find((s) => s.id === 'verify');
  assert.deepEqual(verify.commands, [
    ['npm', '--workspace', 'apps/backend', 'run', 'prisma:generate'],
    ['npm', 'run', 'build'],
    ['npm', 'run', 'lint'],
    ['npm', 'test'],
  ]);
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

test('config-project exiting with the decision code stops as a decision and runs again next time', async () => {
  const steps = [script('a'), script('config-project')];
  let decide = true;
  const ran = [];
  const run = async (argv) => {
    ran.push(argv[1]);
    if (argv[1] === 'config-project' && decide) throw Object.assign(new Error('exited with code 4'), { exitCode: 4 });
  };
  assert.deepEqual(await pick(runBootstrap({ rootDir, steps, run })), { status: 'decision', stepId: 'config-project' });
  assert.deepEqual((await readBootstrapState(rootDir)).completed, ['a']);
  decide = false;
  assert.equal((await runBootstrap({ rootDir, steps, run })).status, 'done');
  assert.deepEqual(ran, ['a', 'config-project', 'config-project']);
});

test('exit code 4 from any other step is a failure, not a decision', async () => {
  const run = async () => {
    throw Object.assign(new Error('b exited with code 4'), { exitCode: 4 });
  };
  assert.deepEqual(await pick(runBootstrap({ rootDir, steps: [script('b')], run })), { status: 'failed', stepId: 'b' });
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

test('mergeAnswers keeps a confirmed slug when the same name is passed again', () => {
  const stored = answers({ slug: 'custom', namespace: '@custom' });
  const merged = mergeAnswers(stored, { name: 'Litera Clubs' });
  assert.equal(merged.slug, 'custom');
  assert.equal(merged.namespace, '@custom');
});

test('mergeAnswers keeps the slug on a name change once config-project consumed it', () => {
  const merged = mergeAnswers(answers(), { name: 'Other Thing' }, { completed: ['config-project'] });
  assert.equal(merged.displayName, 'Other Thing');
  assert.equal(merged.slug, 'literaclubs');
});

test('an answer a completed step consumed cannot change', () => {
  const stored = answers();
  const changed = (overrides, completed) => consumedAnswerChanges(stored, answers(overrides), completed);
  assert.deepEqual(changed({ auth: 'none' }, []), []);
  assert.deepEqual(changed({ auth: 'jwt' }, ['config-project']), []);
  assert.deepEqual(changed({ auth: 'none' }, ['config-project']), ['auth cannot be changed by the bootstrap after config-project (it is "jwt")']);
  assert.match(changed({ slug: 'other', namespace: '@other' }, ['config-project']).join(), /^slug cannot be changed by the bootstrap after config-project/);
  assert.deepEqual(changed({ locales: ['en'], defaultLocale: 'en' }, ['config-project']), []);
  assert.deepEqual(changed({ locales: ['en'], defaultLocale: 'en' }, ['config-project', 'config-i18n']), [
    'locales cannot be changed by the bootstrap after config-i18n (it is ["pt-BR","en"])',
    'defaultLocale cannot be changed by the bootstrap after config-i18n (it is "pt-BR")',
  ]);
  assert.match(changed({ displayName: 'New' }, ['config-shared-frontend']).join(), /^displayName cannot be changed by the bootstrap after config-shared-frontend/);
  assert.match(changed({ theme: { mode: 'source', source: 'x' } }, ['config-theme']).join(), /^theme cannot be changed by the bootstrap after config-theme/);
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

test('readAnswersFile reads free text as data and refuses unknown keys', async () => {
  const file = path.join(rootDir, 'answers.json');
  const name = `It's "$(touch pwned)" \`x\``;
  await writeFile(file, JSON.stringify({ name, locales: ['pt-BR', 'en'], 'theme-source': 'a folder; rm -rf /' }));
  assert.deepEqual(await readAnswersFile(file), { name, locales: 'pt-BR,en', 'theme-source': 'a folder; rm -rf /' });
  await writeFile(file, JSON.stringify({ nmae: 'x' }));
  await assert.rejects(readAnswersFile(file), /unknown answer "nmae"/);
  await writeFile(file, JSON.stringify({ auth: 1 }));
  await assert.rejects(readAnswersFile(file), /"auth" must be a string/);
});

test('CLI stores the answers of an answers file verbatim; flags override it', async () => {
  await kitCopy();
  const name = `Club "$(touch pwned)" 'x'`;
  await writeFile(path.join(rootDir, '.claude/skills/.env/answers.json'), JSON.stringify({ name, locales: 'en', 'default-locale': 'en', auth: 'jwt', theme: 'source', 'theme-source': 'figma; `id`' }));
  await writeFile(path.join(rootDir, '.claude/skills/.env/bootstrap-state.json'), JSON.stringify({ completed: buildSteps(answers({ locales: ['en'], theme: { mode: 'source', source: 'x' } })).map((s) => s.id) }));
  const result = cli('--answers-file', '.claude/skills/.env/answers.json', '--auth', 'none');
  assert.equal(result.status, 0, result.stdout);
  const { defaults } = JSON.parse(await readFile(path.join(rootDir, '.claude/skills/.env/skills.config.json'), 'utf8'));
  assert.equal(defaults.displayName, name);
  assert.equal(defaults.auth, 'none');
  assert.deepEqual(defaults.theme, { mode: 'source', source: 'figma; `id`' });
  assert.equal(existsSync(path.join(rootDir, 'pwned')), false);
});

test('CLI refuses to change an answer a completed step consumed', async () => {
  await kitCopy();
  await writeFile(
    path.join(rootDir, '.claude/skills/.env/skills.config.json'),
    JSON.stringify({ defaults: { sharedModulePath: 'packages/shared', frontendAppPath: 'apps/frontend', backendAppPath: 'apps/backend', ...answers() } }),
  );
  await writeFile(path.join(rootDir, '.claude/skills/.env/bootstrap-state.json'), JSON.stringify({ completed: ['config-project'] }));
  const result = cli('--auth', 'none');
  assert.equal(result.status, 2);
  assert.equal(lastLine(result), 'INVALID auth cannot be changed by the bootstrap after config-project (it is "jwt")');
  const { defaults } = JSON.parse(await readFile(path.join(rootDir, '.claude/skills/.env/skills.config.json'), 'utf8'));
  assert.equal(defaults.auth, 'jwt');
});

test('CLI --redecide clears a decision before config-project completes, so it is asked again', async () => {
  await projectWithVersionConflict();
  const state = await versionState();
  await writeFile(
    path.join(rootDir, '.claude/skills/.env/version-check.json'),
    JSON.stringify({ ...state, decisions: { 'ts-jest>typescript': 'force-latest' } }),
  );
  // verify has not completed yet (it runs after config-project).
  const stateFile = path.join(rootDir, '.claude/skills/.env/bootstrap-state.json');
  const { completed } = await readBootstrapState(rootDir);
  await writeFile(stateFile, JSON.stringify({ completed: completed.filter((id) => !['verify', 'git-init'].includes(id)) }));
  const result = cli('--redecide', 'ts-jest>typescript');
  assert.equal(result.status, 4, result.stdout);
  assert.equal(lastLine(result), 'DECISION config-project');
  assert.deepEqual((await versionState()).decisions, {});
  assert.equal('installed' in (await versionState()), false);
  // The stub project has nothing to verify: mark verify done so the run ends at DONE.
  await writeFile(stateFile, JSON.stringify({ completed }));
  assert.equal(cli('--version-decision', 'ts-jest>typescript=peer-compatible').status, 0);
  assert.equal((await versionState()).decided.typescript, '6.0.3');
});

// The project after a decision: every step completed but verify (and git-init after it).
async function installedWithDecision(decision) {
  await projectWithVersionConflict();
  assert.equal(cli('--version-decision', `ts-jest>typescript=${decision}`).status, 0);
  const completed = buildSteps(answers()).map((step) => step.id).filter((id) => !['verify', 'git-init'].includes(id));
  await writeFile(path.join(rootDir, '.claude/skills/.env/bootstrap-state.json'), JSON.stringify({ completed }));
}

test('CLI --redecide after config-project completed asks the conflict again, until verify', async () => {
  await installedWithDecision('force-latest');
  const result = cli('--redecide', 'ts-jest>typescript');
  assert.equal(result.status, 4, result.stdout);
  assert.equal(lastLine(result), 'DECISION config-project');
  assert.match(result.stdout, /^Version conflict ts-jest>typescript in packages\/shared/m);
  const state = await versionState();
  assert.deepEqual(state.decisions, {});
  assert.deepEqual(state.installed, { 'ts-jest': '29.4.15', typescript: '7.0.2', jest: '30.5.2' });
  assert.equal(state.legacyPeerDeps, true);
  assert.ok((await readBootstrapState(rootDir)).completed.includes('config-project'));

  // A plain resume asks again too, as long as the conflict is undecided.
  const resumed = cli();
  assert.equal(resumed.status, 4, resumed.stdout);
  assert.equal(lastLine(resumed), 'DECISION config-project');
});

test('CLI refuses --redecide once verify completed', async () => {
  await projectWithVersionConflict();
  assert.equal(cli('--version-decision', 'ts-jest>typescript=peer-compatible').status, 0);
  const result = cli('--redecide', 'ts-jest>typescript');
  assert.equal(result.status, 2);
  assert.match(lastLine(result), /^INVALID ts-jest>typescript cannot be decided again: verify completed/);
  assert.deepEqual((await versionState()).decisions, { 'ts-jest>typescript': 'peer-compatible' });
});

// The version table of an installed project whose force-latest decision was cleared and answered
// again with peer-compatible, and the registry the re-check of typescript 6.0.3 asks.
async function redecidedProject() {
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
      { id: 'peer-compatible', label: 'x', changes: { typescript: '6.0.3' } },
      { id: 'force-latest', label: 'y', changes: {} },
    ],
  };
  const state = {
    scaffold: {},
    targets: { 'packages/shared': ['ts-jest', 'typescript', 'jest'] },
    resolved,
    peers: { 'ts-jest@29.4.15': { typescript: '>=4.3 <7' }, 'typescript@6.0.3': {}, 'jest@30.5.2': {} },
    conflicts: [conflict],
    decisions: { 'ts-jest>typescript': 'peer-compatible' },
    decided: { ...resolved, typescript: '6.0.3' },
    verified: resolved,
    installed: resolved,
    legacyPeerDeps: true,
  };
  await mkdir(path.join(rootDir, '.claude/skills/.env'), { recursive: true });
  await writeFile(path.join(rootDir, '.claude/skills/.env/version-check.json'), JSON.stringify(state));
  await writeFile(path.join(rootDir, 'package.json'), JSON.stringify({ workspaces: ['packages/*'] }));
  await mkdir(path.join(rootDir, 'packages/shared'), { recursive: true });
  await writeFile(path.join(rootDir, 'packages/shared/package.json'), JSON.stringify({ devDependencies: { typescript: '^7.0.2', 'ts-jest': '^29.4.15' } }));
  await writeFile(path.join(rootDir, '.npmrc'), 'engine-strict=true\nlegacy-peer-deps=true\n');
  const view = async (spec, field) =>
    spec === 'typescript@>=4.3 <7' && field === 'version' ? ['5.9.3', '6.0.2', '6.0.3'] : assert.fail(`unexpected ${spec} ${field}`);
  return { state, view };
}

test('alignDecidedVersions brings an installed project in line with a changed decision', async () => {
  const { view } = await redecidedProject();
  const calls = [];
  const run = async (argv, cwd) => calls.push([path.relative(rootDir, cwd) || '.', argv.join(' ')]);
  const result = await alignDecidedVersions({ rootDir, completed: ['config-project', 'config-shared-package'], run, view });
  assert.equal(result.status, 'aligned');
  assert.deepEqual(result.rewritten, ['typescript@6.0.3']);
  assert.deepEqual(calls, [['.', 'npm install']]);
  const shared = JSON.parse(await readFile(path.join(rootDir, 'packages/shared/package.json'), 'utf8'));
  assert.deepEqual(shared.devDependencies, { typescript: '6.0.3', 'ts-jest': '^29.4.15' });
  assert.equal(await readFile(path.join(rootDir, '.npmrc'), 'utf8'), 'engine-strict=true\n');
  const state = await versionState();
  assert.equal('installed' in state, false);
  assert.equal('legacyPeerDeps' in state, false);

  // An install interrupted after the manifests were written runs again.
  await writeFile(path.join(rootDir, '.claude/skills/.env/version-check.json'), JSON.stringify({ ...(await versionState()), relayout: true }));
  calls.length = 0;
  assert.equal((await alignDecidedVersions({ rootDir, completed: ['config-project'], run, view })).relaidOut, true);
  assert.deepEqual(calls, [['.', 'npm install']]);

  // Nothing left to align: no registry call, no install.
  const offline = async () => assert.fail('nothing changed');
  assert.equal((await alignDecidedVersions({ rootDir, completed: ['config-project'], run: offline, view: offline })).status, 'unchanged');
});

test('CLI reports a failure to bring the project in line as FAILED align-versions', async () => {
  await installedWithDecision('peer-compatible');
  const state = await versionState();
  await writeFile(
    path.join(rootDir, '.claude/skills/.env/version-check.json'),
    JSON.stringify({ ...state, verified: state.decided, installed: state.resolved }),
  );
  await writeFile(path.join(rootDir, 'package.json'), JSON.stringify({ workspaces: ['packages/*'] }));
  await mkdir(path.join(rootDir, 'packages/shared'), { recursive: true });
  await writeFile(path.join(rootDir, 'packages/shared/package.json'), '{ not json');
  const result = cli();
  assert.equal(result.status, 1, result.stdout);
  assert.match(lastLine(result), /^FAILED align-versions: /);
  assert.ok((await versionState()).installed, 'kept, so a re-run resumes');
});

test('alignDecidedVersions stops for a decision while a conflict is undecided', async () => {
  const { state } = await redecidedProject();
  await writeFile(path.join(rootDir, '.claude/skills/.env/version-check.json'), JSON.stringify({ ...state, decisions: {} }));
  const offline = async () => assert.fail('no check and no install while undecided');
  const result = await alignDecidedVersions({ rootDir, completed: ['config-project'], run: offline, view: offline });
  assert.equal(result.status, 'decision');
  assert.deepEqual(result.conflicts.map((conflict) => conflict.package), ['ts-jest']);
});

test('alignDecidedVersions leaves the project alone before config-project completed', async () => {
  await redecidedProject();
  const offline = async () => assert.fail('config-project installs the versions itself');
  assert.equal((await alignDecidedVersions({ rootDir, completed: [], run: offline, view: offline })).status, 'unchanged');
  assert.equal((await versionState()).installed.typescript, '7.0.2');
});

test('CLI refuses --redecide of an unknown or undecided conflict', async () => {
  await projectWithVersionConflict();
  await writeFile(path.join(rootDir, '.claude/skills/.env/bootstrap-state.json'), JSON.stringify({ completed: [] }));
  for (const [key, message] of [
    ['jest>typescript', /^INVALID no version conflict "jest>typescript"/],
    ['ts-jest>typescript', /^INVALID ts-jest>typescript is not decided/],
  ]) {
    const result = cli('--redecide', key);
    assert.equal(result.status, 2, key);
    assert.match(lastLine(result), message, key);
  }
});

test('finalNotes lists the versions below latest, the Postgres host port and a .mcp.json warning', async () => {
  assert.deepEqual(await finalNotes(rootDir), []);
  await mkdir(path.join(rootDir, '.claude/skills/.env'), { recursive: true });
  const resolved = { typescript: '7.0.2', jest: '30.5.2' };
  await writeFile(path.join(rootDir, '.claude/skills/.env/version-check.json'), JSON.stringify({ resolved, decided: { ...resolved, typescript: '6.0.3' }, conflicts: [], decisions: {} }));
  await mkdir(path.join(rootDir, 'apps/backend'), { recursive: true });
  await writeFile(path.join(rootDir, 'apps/backend/docker-compose.yml'), "services:\n  postgres:\n    ports:\n      - '5433:5432'\n");
  await writeFile(path.join(rootDir, '.mcp.json'), '{}');
  const notes = await finalNotes(rootDir);
  assert.deepEqual(notes.slice(0, 2), ['Versions below their latest stable release:', '  typescript  6.0.3  (latest 7.0.2)']);
  assert.ok(notes.includes('Postgres host port: 5433'), notes.join('\n'));
  assert.ok(notes.some((line) => /^WARNING \.mcp\.json exists/.test(line)), notes.join('\n'));
});

test('CLI prints the final notes right before DONE on a resumed run', async () => {
  await projectWithVersionConflict();
  assert.equal(cli('--version-decision', 'ts-jest>typescript=peer-compatible').status, 0);
  const lines = cli().stdout.trim().split('\n');
  assert.equal(lines.at(-1), 'DONE');
  assert.ok(lines.includes('  typescript  6.0.3  (latest 7.0.2)'), lines.join('\n'));
});

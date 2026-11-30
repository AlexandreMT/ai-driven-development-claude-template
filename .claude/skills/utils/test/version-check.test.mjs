import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { compareVersions } from '../npm-versions.mjs';
import {
  VERSION_CHECK_PATH,
  checkProject,
  clearDecision,
  decidedInstallArgs,
  decidedRange,
  decidedSpec,
  decidedSpecs,
  describeConflict,
  projectInstallArgs,
  ensureVersionCheck,
  planPackageTargets,
  planVersionGroups,
  projectRange,
  readScaffoldFacts,
  recordDecisions,
  alignInstalledProject,
  scaffoldOverrides,
  settleVersionCheck,
  syncLegacyPeerDeps,
  undecidedConflicts,
  versionTable,
} from '../version-check.mjs';

// Fake registry: each package's releases with their peerDependencies, the versions npm matches
// for each range the check asks about (`npm view <name>@<range> version`), and the dependencies
// of a release (`npm view <name>@<version> dependencies`, keyed `<name>@<version>`).
function fakeRegistry(packages, ranges = {}, dependencies = {}) {
  const calls = [];
  const view = async (spec, field) => {
    calls.push(`${spec} ${[field].flat().join(',')}`);
    const [, name, selector] = spec.match(/^(@?[^@]+)(?:@(.+))?$/);
    const releases = packages[name] ?? assert.fail(`unexpected package ${name}`);
    if (field === 'versions') return Object.keys(releases);
    if (field === 'peerDependencies') return releases[selector] ?? assert.fail(`unexpected version ${spec}`);
    if (field === 'dependencies') return dependencies[spec] ?? assert.fail(`unexpected dependencies of ${spec}`);
    if (field === 'version') {
      if (!(spec in ranges)) assert.fail(`unexpected range ${spec}`);
      return ranges[spec];
    }
    if (Array.isArray(field) && selector.startsWith('<=')) {
      return Object.entries(releases)
        .filter(([version]) => /^\d+\.\d+\.\d+$/.test(version) && compareVersions(version, selector.slice(2)) <= 0)
        .map(([version, peerDependencies]) => (Object.keys(peerDependencies).length ? { version, peerDependencies } : version));
    }
    return assert.fail(`unexpected ${spec} ${field}`);
  };
  return { view, calls };
}

const TEST_STACK = {
  'ts-jest': {
    '29.4.14': { typescript: '>=4.3 <6', jest: '^29.0.0 || ^30.0.0' },
    '29.4.15': { typescript: '>=4.3 <7', jest: '^29.0.0 || ^30.0.0' },
  },
  typescript: { '5.9.3': {}, '6.0.2': {}, '6.0.3': {}, '7.0.2': {}, '7.1.0-rc': {} },
  jest: { '29.7.0': {}, '30.5.2': {}, '31.0.0-alpha.1': {} },
};
const TEST_STACK_RANGES = {
  'jest@^29.0.0 || ^30.0.0': ['29.7.0', '30.5.2'],
  'typescript@>=4.3 <7': ['5.9.3', '6.0.2', '6.0.3'],
  'typescript@>=4.3 <6': ['5.9.3'],
};
const KERNEL = 'packages/shared';
const options = (conflict) => conflict.options.map(({ id, changes }) => [id, changes]);

let rootDir;
beforeEach(async () => {
  rootDir = await mkdtemp(path.join(os.tmpdir(), 'version-check-'));
});
afterEach(() => rm(rootDir, { recursive: true, force: true }));

const writeJson = async (file, value) => {
  await mkdir(path.dirname(path.join(rootDir, file)), { recursive: true });
  await writeFile(path.join(rootDir, file), JSON.stringify(value));
};
const writeState = (state) => writeJson(VERSION_CHECK_PATH, state);
const readState = async () => JSON.parse(await readFile(path.join(rootDir, VERSION_CHECK_PATH), 'utf8'));

test('without conflicts every kit package resolves to its highest stable release', async () => {
  const { view } = fakeRegistry({ jest: TEST_STACK.jest, typescript: TEST_STACK.typescript, prisma: { '7.9.0': {}, '7.10.1': {}, '8.0.0-rc.36': {} } });
  const { resolved, conflicts } = await checkProject({ facts: {}, targets: { [KERNEL]: ['jest', 'typescript', 'prisma'] }, view });
  assert.deepEqual(resolved, { jest: '30.5.2', typescript: '7.0.2', prisma: '7.10.1' });
  assert.deepEqual(conflicts, []);
});

test('a kit package whose peer range skips the latest kit peer is a conflict', async () => {
  const { view } = fakeRegistry(TEST_STACK, TEST_STACK_RANGES);
  const { resolved, conflicts } = await checkProject({ facts: {}, targets: { [KERNEL]: ['ts-jest', 'typescript', 'jest'] }, view });
  assert.deepEqual(resolved, { 'ts-jest': '29.4.15', typescript: '7.0.2', jest: '30.5.2' });
  assert.equal(conflicts.length, 1);
  const [conflict] = conflicts;
  assert.deepEqual(
    { ...conflict, options: undefined },
    { kind: 'peer', workspace: KERNEL, package: 'ts-jest', version: '29.4.15', peer: 'typescript', peerRange: '>=4.3 <7', peerVersion: '7.0.2', scaffold: [], options: undefined },
  );
  assert.deepEqual(options(conflict), [
    ['peer-compatible', { typescript: '6.0.3' }],
    ['force-latest', {}],
  ]);
  assert.match(conflict.options[0].label, /typescript 6\.0\.3/);
  assert.match(conflict.options[1].label, /may fail/);
});

test('a kit package that rejects a scaffolded package can only move itself', async () => {
  const { view } = fakeRegistry(
    {
      '@nestjs/config': { '4.0.2': { '@nestjs/common': '^10.0.0 || ^11.0.0' }, '5.0.0': { '@nestjs/common': '^12.0.0' } },
      '@nestjs/common': { '11.1.6': {}, '12.6.3': {} },
    },
    { '@nestjs/common@^12.0.0': ['12.6.3'], '@nestjs/common@^10.0.0 || ^11.0.0': ['10.4.0', '11.1.6'] },
  );
  const { conflicts } = await checkProject({
    facts: { 'apps/backend': { '@nestjs/common': '11.1.6' } },
    targets: { 'apps/backend': ['@nestjs/config'] },
    view,
  });
  assert.deepEqual(
    conflicts.map((c) => [c.workspace, c.package, c.peer, c.peerVersion, c.scaffold, options(c)]),
    [['apps/backend', '@nestjs/config', '@nestjs/common', '11.1.6', ['@nestjs/common'], [['dependent-compatible', { '@nestjs/config': '4.0.2' }], ['force-latest', {}]]]],
  );
});

test("a scaffolded package's peer range moves the kit package, never the scaffolded one", async () => {
  const { view } = fakeRegistry(
    { 'host-app': { '1.0.0': { 'ui-kit': '^2.0.0' } }, 'ui-kit': { '2.4.0': {}, '3.0.0': {} } },
    { 'ui-kit@^2.0.0': ['2.4.0'] },
  );
  const { conflicts } = await checkProject({ facts: { 'apps/frontend': { 'host-app': '1.0.0' } }, targets: { 'apps/frontend': ['ui-kit'] }, view });
  assert.deepEqual(
    conflicts.map((c) => [c.package, c.peer, c.scaffold, options(c)]),
    [['host-app', 'ui-kit', ['host-app'], [['peer-compatible', { 'ui-kit': '2.4.0' }], ['force-latest', {}]]]],
  );
});

test('scaffolded packages are never questioned, and workspaces do not see each other', async () => {
  const { view } = fakeRegistry(TEST_STACK, TEST_STACK_RANGES);
  const { conflicts } = await checkProject({
    // The Nest template's own ts-jest/typescript pair, and a kit jest in another workspace.
    facts: { 'apps/backend': { 'ts-jest': '29.4.15', typescript: '7.0.2' } },
    targets: { [KERNEL]: ['jest'] },
    view,
  });
  assert.deepEqual(conflicts, []);
});

test('an older dependent that accepts the peer gives the dependent-compatible option', async () => {
  const { view } = fakeRegistry(
    {
      'widget-plugin': { '1.4.0': { 'widget-host': '^2.0.0' }, '1.5.0': { 'widget-host': '^2.0.0' }, '2.0.0': { 'widget-host': '^3.0.0' } },
      'widget-host': { '2.2.0': {}, '2.3.0': {}, '3.0.0-rc.1': {} },
    },
    { 'widget-host@^3.0.0': undefined, 'widget-host@^2.0.0': ['2.2.0', '2.3.0'] },
  );
  const { conflicts } = await checkProject({ facts: {}, targets: { 'apps/frontend': ['widget-plugin', 'widget-host'] }, view });
  assert.deepEqual(options(conflicts[0]), [
    ['dependent-compatible', { 'widget-plugin': '1.5.0' }],
    ['force-latest', {}],
  ]);
  assert.match(conflicts[0].options[0].label, /widget-plugin 1\.5\.0/);
});

test('packages released together share one version, and options move them together', async () => {
  const { view } = fakeRegistry(
    {
      prisma: { '7.9.0': {}, '7.10.1': {} },
      '@prisma/client': { '7.9.0': { prisma: '*', typescript: '>=5.4' }, '7.10.1': { prisma: '*', typescript: '>=7.1' } },
      typescript: TEST_STACK.typescript,
    },
    { 'typescript@>=7.1': ['7.1.0-rc'], 'typescript@>=5.4': ['5.9.3', '6.0.2', '6.0.3', '7.0.2'] },
  );
  const { resolved, conflicts } = await checkProject({
    facts: {},
    targets: { 'apps/backend': ['prisma', '@prisma/client', 'typescript'] },
    view,
    groups: [['prisma', '@prisma/client']],
  });
  assert.deepEqual(resolved, { prisma: '7.10.1', '@prisma/client': '7.10.1', typescript: '7.0.2' });
  assert.deepEqual(
    conflicts.map((c) => [c.package, c.peer, options(c)]),
    [['@prisma/client', 'typescript', [['dependent-compatible', { prisma: '7.9.0', '@prisma/client': '7.9.0' }], ['force-latest', {}]]]],
  );
});

const conflictState = () => ({
  checkedAt: '2026-11-27T00:00:00.000Z',
  scaffold: {},
  targets: { [KERNEL]: ['ts-jest', 'typescript', 'jest'] },
  resolved: { 'ts-jest': '29.4.15', typescript: '7.0.2', jest: '30.5.2' },
  peers: {},
  conflicts: [
    {
      kind: 'peer',
      workspace: KERNEL,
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
    },
  ],
  decisions: {},
  decided: { 'ts-jest': '29.4.15', typescript: '7.0.2', jest: '30.5.2' },
});

test('a recorded decision applies its changes to the decided table', () => {
  const state = recordDecisions(conflictState(), { 'ts-jest>typescript': 'peer-compatible' });
  assert.deepEqual(state.decisions, { 'ts-jest>typescript': 'peer-compatible' });
  assert.deepEqual(state.decided, { 'ts-jest': '29.4.15', typescript: '6.0.3', jest: '30.5.2' });
  assert.deepEqual(undecidedConflicts(state), []);
  assert.equal(undecidedConflicts(conflictState()).length, 1);
});

test('a decided conflict is never decided again; repeating the same answer changes nothing', () => {
  const decided = recordDecisions(conflictState(), { 'ts-jest>typescript': 'peer-compatible' });
  assert.throws(() => recordDecisions(decided, { 'ts-jest>typescript': 'force-latest' }), /ts-jest>typescript is already decided \(peer-compatible\)/);
  assert.deepEqual(recordDecisions(decided, { 'ts-jest>typescript': 'peer-compatible' }), decided);
});

test('an unknown conflict or option is refused', () => {
  assert.throws(() => recordDecisions(conflictState(), { 'jest>typescript': 'force-latest' }), /no version conflict "jest>typescript"/);
  assert.throws(() => recordDecisions(conflictState(), { 'ts-jest>typescript': 'newest' }), /"newest" is not an option for ts-jest>typescript/);
});

test('the table lists every kit package that is not at its latest stable release', () => {
  const state = recordDecisions(conflictState(), { 'ts-jest>typescript': 'peer-compatible' });
  assert.deepEqual(versionTable(state), ['typescript  6.0.3  (latest 7.0.2)']);
  assert.deepEqual(versionTable(conflictState()), []);
});

test('decidedSpec reads the decided table and never guesses', async () => {
  await assert.rejects(decidedSpec(rootDir, 'typescript'), { message: 'typescript has no decided version; run /new-project' });
  await writeState(recordDecisions(conflictState(), { 'ts-jest>typescript': 'peer-compatible' }));
  assert.equal(await decidedSpec(rootDir, 'typescript'), 'typescript@6.0.3');
  assert.deepEqual(await decidedSpecs(rootDir, ['jest', 'ts-jest']), ['jest@30.5.2', 'ts-jest@29.4.15']);
  await assert.rejects(decidedSpec(rootDir, 'next'), { message: 'next has no decided version; run /new-project' });
});

const noFacts = async () => ({});

test('ensureVersionCheck reads the scaffold once, records it, and keeps the checked table', async () => {
  const registry = fakeRegistry({ ...TEST_STACK, next: { '16.4.6': {} } }, TEST_STACK_RANGES);
  let factReads = 0;
  const readFacts = async () => (factReads++, { 'apps/frontend': { next: '16.4.6' } });
  const targets = { [KERNEL]: ['ts-jest', 'typescript', 'jest'], 'apps/frontend': ['next'] };
  const first = await ensureVersionCheck({ rootDir, targets, readFacts, view: registry.view, now: () => '2026-11-27T10:00:00.000Z' });
  assert.equal(first.checkedAt, '2026-11-27T10:00:00.000Z');
  assert.deepEqual(first.scaffold, { 'apps/frontend': { next: '16.4.6' } });
  // A package the scaffolder installed is a fact, not a kit package.
  assert.deepEqual(first.targets, { [KERNEL]: ['ts-jest', 'typescript', 'jest'], 'apps/frontend': [] });
  assert.equal('next' in first.decided, false);
  assert.deepEqual(await readState(), first);
  assert.equal(undecidedConflicts(first).length, 1);

  await writeState(recordDecisions(first, { 'ts-jest>typescript': 'peer-compatible' }));
  registry.calls.length = 0;
  const rechecked = await ensureVersionCheck({ rootDir, targets, readFacts, view: registry.view });
  assert.equal(rechecked.decided.typescript, '6.0.3');
  assert.equal(rechecked.conflicts.length, 1);
  assert.deepEqual(registry.calls.filter((call) => call.endsWith('peerDependencies')), ['typescript@6.0.3 peerDependencies']);
  const offline = async () => assert.fail('a recorded, re-checked table is not checked again');
  const again = await ensureVersionCheck({ rootDir, targets, readFacts, view: offline });
  assert.equal(again.decided.typescript, '6.0.3');
  assert.equal(factReads, 1);
});

test('after a decision the changed versions are checked again, until no conflict is undecided', async () => {
  const registry = fakeRegistry(
    { ...TEST_STACK, 'type-checker': { '1.0.0': { typescript: '>=5' }, '2.0.0': { typescript: '>=7.0.0' } } },
    { ...TEST_STACK_RANGES, 'typescript@>=7.0.0': ['7.0.2'], 'typescript@>=5': ['5.9.3', '6.0.2', '6.0.3', '7.0.2'] },
  );
  const targets = { [KERNEL]: ['ts-jest', 'typescript', 'jest', 'type-checker'] };
  const first = await ensureVersionCheck({ rootDir, targets, readFacts: noFacts, view: registry.view });
  assert.deepEqual(undecidedConflicts(first).map((c) => `${c.package}>${c.peer}`), ['ts-jest>typescript']);

  // typescript 6.0.3 satisfies ts-jest, but not type-checker 2.0.0: a new conflict to decide.
  await writeState(recordDecisions(first, { 'ts-jest>typescript': 'peer-compatible' }));
  const second = await ensureVersionCheck({ rootDir, targets, readFacts: noFacts, view: registry.view });
  const [added] = undecidedConflicts(second);
  assert.deepEqual([added.package, added.version, added.peer, added.peerVersion], ['type-checker', '2.0.0', 'typescript', '6.0.3']);
  assert.deepEqual(options(added), [
    ['peer-compatible', { typescript: '7.0.2' }],
    ['dependent-compatible', { 'type-checker': '1.0.0' }],
    ['force-latest', {}],
  ]);

  await writeState(recordDecisions(second, { 'type-checker>typescript': 'dependent-compatible' }));
  const third = await ensureVersionCheck({ rootDir, targets, readFacts: noFacts, view: registry.view });
  assert.deepEqual(undecidedConflicts(third), []);
  assert.deepEqual([third.decided.typescript, third.decided['type-checker']], ['6.0.3', '1.0.0']);
  const offline = async () => assert.fail('nothing changed since the last check');
  await ensureVersionCheck({ rootDir, targets, readFacts: noFacts, view: offline });
});

test('two decisions that set one package to different versions are a new conflict, never last-wins', async () => {
  const registry = fakeRegistry(
    { ...TEST_STACK, 'old-linter': { '1.0.0': { typescript: '>=4 <6' } } },
    { ...TEST_STACK_RANGES, 'typescript@>=4 <6': ['5.9.3'] },
  );
  const targets = { [KERNEL]: ['ts-jest', 'typescript', 'jest', 'old-linter'] };
  const first = await ensureVersionCheck({ rootDir, targets, readFacts: noFacts, view: registry.view });
  assert.deepEqual(undecidedConflicts(first).map((c) => `${c.package}>${c.peer}`), ['ts-jest>typescript', 'old-linter>typescript']);

  await writeState(recordDecisions(first, { 'ts-jest>typescript': 'peer-compatible', 'old-linter>typescript': 'peer-compatible' }));
  const clash = await ensureVersionCheck({ rootDir, targets, readFacts: noFacts, view: registry.view });
  const [choice] = undecidedConflicts(clash);
  assert.equal(choice.kind, 'choice');
  assert.equal(choice.package, 'typescript');
  assert.deepEqual(options(choice), [
    ['version-6.0.3', { typescript: '6.0.3' }],
    ['version-5.9.3', { typescript: '5.9.3' }],
  ]);
  assert.match(choice.options[1].label, /old-linter>typescript/);
  assert.equal(clash.decided.typescript, '7.0.2', 'no decision wins while the choice is open');

  await writeState(recordDecisions(clash, { 'choose:typescript': 'version-5.9.3' }));
  const settled = await ensureVersionCheck({ rootDir, targets, readFacts: noFacts, view: registry.view });
  assert.deepEqual(undecidedConflicts(settled), []);
  assert.equal(settled.decided.typescript, '5.9.3');
});

test('ensureVersionCheck checks again when the answers need packages the table lacks, keeping the scaffold and valid decisions', async () => {
  const registry = fakeRegistry({ ...TEST_STACK, prisma: { '7.10.1': {} } }, TEST_STACK_RANGES);
  let factReads = 0;
  const readFacts = async () => (factReads++, {});
  const first = await ensureVersionCheck({ rootDir, targets: { [KERNEL]: ['ts-jest', 'typescript', 'jest'] }, readFacts, view: registry.view });
  await writeState(recordDecisions(first, { 'ts-jest>typescript': 'peer-compatible' }));
  const next = await ensureVersionCheck({
    rootDir,
    targets: { [KERNEL]: ['ts-jest', 'typescript', 'jest'], 'apps/backend': ['prisma'] },
    readFacts,
    view: registry.view,
  });
  assert.equal(next.resolved.prisma, '7.10.1');
  assert.deepEqual(next.decisions, { 'ts-jest>typescript': 'peer-compatible' });
  assert.equal(next.decided.typescript, '6.0.3');
  assert.equal(factReads, 1);
});

test('a re-check for new answers keeps the resolved versions and asks again when an approved option now sets another version', async () => {
  const before = fakeRegistry(TEST_STACK, TEST_STACK_RANGES);
  const targets = { [KERNEL]: ['ts-jest', 'typescript', 'jest'] };
  const first = await ensureVersionCheck({ rootDir, targets, readFacts: noFacts, view: before.view });
  await writeState(recordDecisions(first, { 'ts-jest>typescript': 'peer-compatible' }));
  await ensureVersionCheck({ rootDir, targets, readFacts: noFacts, view: before.view });

  // Later the registry has typescript 6.0.4 and 7.1.0, and the answers add prisma.
  const after = fakeRegistry(
    { ...TEST_STACK, typescript: { ...TEST_STACK.typescript, '6.0.4': {}, '7.1.0': {} }, prisma: { '7.10.1': {} } },
    { ...TEST_STACK_RANGES, 'typescript@>=4.3 <7': ['5.9.3', '6.0.2', '6.0.3', '6.0.4'] },
  );
  const next = await ensureVersionCheck({ rootDir, targets: { ...targets, 'apps/backend': ['prisma'] }, readFacts: noFacts, view: after.view });
  assert.deepEqual(next.resolved, { 'ts-jest': '29.4.15', typescript: '7.0.2', jest: '30.5.2', prisma: '7.10.1' });
  assert.equal(after.calls.some((call) => call === 'typescript versions'), false, 'covered packages are not resolved again');
  assert.deepEqual(next.decisions, {});
  const [again] = undecidedConflicts(next);
  assert.deepEqual(options(again)[0], ['peer-compatible', { typescript: '6.0.4' }]);
  assert.equal(next.decided.typescript, '7.0.2');
});

test('the scaffold facts are the installed versions, else the newest release of the declared range', async () => {
  await writeJson('package.json', { workspaces: ['apps/*', 'packages/*'], devDependencies: { typescript: '7.0.2' } });
  // Hoisted for another workspace; the root's own range does not accept it.
  await writeJson('node_modules/typescript/package.json', { version: '5.9.3' });
  await writeJson('apps/frontend/package.json', { dependencies: { next: '^16' } });
  await writeJson('apps/frontend/node_modules/next/package.json', { version: '16.4.6' });
  await writeJson('apps/backend/package.json', { dependencies: { '@nestjs/common': '^11.0.1', '@acme/shared': '*', local: 'file:../local' } });
  await writeJson('packages/shared/package.json', { name: '@acme/shared' });
  const ranges = { 'next@^16': ['16.4.6'], 'typescript@7.0.2': ['7.0.2'], '@nestjs/common@^11.0.1': ['11.0.1', '11.1.6', '11.2.0-rc.1'] };
  const view = async (spec, field) => (field === 'version' && spec in ranges ? ranges[spec] : assert.fail(`unexpected ${spec} ${field}`));
  assert.deepEqual(await readScaffoldFacts(rootDir, ['.', 'apps/frontend', 'apps/backend'], { view }), {
    '.': { typescript: '7.0.2' },
    'apps/frontend': { next: '16.4.6' },
    'apps/backend': { '@nestjs/common': '11.1.6' },
  });
});

test('the kit packages go to the workspace each skill installs them in', () => {
  const paths = { frontend: 'apps/frontend', backend: 'apps/backend', shared: 'packages/shared' };
  const jwt = planPackageTargets({ auth: 'jwt' }, paths);
  const none = planPackageTargets({ auth: 'none' }, paths);
  assert.deepEqual(Object.keys(none), ['.', 'apps/backend', 'apps/frontend', 'packages/shared']);
  assert.ok(none['.'].includes('turbo') && none['.'].includes('prettier') && none['.'].includes('ts-node'));
  for (const name of ['dotenv', 'prisma', '@prisma/client', '@prisma/adapter-pg', 'pg', '@nestjs/config', '@nestjs/swagger']) assert.ok(none['apps/backend'].includes(name), name);
  for (const name of ['next-intl', 'lucide-react']) assert.ok(none['apps/frontend'].includes(name), name);
  for (const name of ['typescript', 'jest', 'ts-jest', '@types/jest']) assert.ok(none['packages/shared'].includes(name), name);
  for (const name of ['@nestjs/jwt', '@nestjs/passport', 'passport', 'passport-jwt', '@types/passport-jwt']) {
    assert.ok(jwt['apps/backend'].includes(name), name);
    assert.equal(none['apps/backend'].includes(name), false, name);
  }
  // The scaffolders' packages are facts, not kit packages.
  for (const name of ['next', 'react', '@nestjs/core']) assert.equal(Object.values(jwt).flat().includes(name), false, name);
  assert.deepEqual(planVersionGroups(), [['prisma', '@prisma/client', '@prisma/adapter-pg']]);
});

test('a decided version below its latest release is saved exact; one at its latest keeps ^', async () => {
  await writeState(recordDecisions(conflictState(), { 'ts-jest>typescript': 'peer-compatible' }));
  assert.equal(await decidedRange(rootDir, 'typescript'), '6.0.3');
  assert.equal(await decidedRange(rootDir, 'jest'), '^30.5.2');
  assert.deepEqual(await decidedInstallArgs(rootDir, ['jest', 'typescript', 'ts-jest']), [
    ['jest@30.5.2', 'ts-jest@29.4.15'],
    ['--save-exact', 'typescript@6.0.3'],
  ]);
  assert.deepEqual(await decidedInstallArgs(rootDir, ['jest']), [['jest@30.5.2']]);
  assert.deepEqual(await decidedInstallArgs(rootDir, ['typescript']), [['--save-exact', 'typescript@6.0.3']]);
  assert.deepEqual(await decidedInstallArgs(rootDir, []), []);
  await assert.rejects(decidedInstallArgs(rootDir, ['next']), { message: 'next has no decided version; run /new-project' });
  await assert.rejects(decidedRange(rootDir, 'next'), { message: 'next has no decided version; run /new-project' });
});

test('projectInstallArgs takes a declared range, exact when it is exact, else the decided version', async () => {
  await writeJson('package.json', { workspaces: ['packages/*'] });
  await writeJson('packages/ui/package.json', { dependencies: { jest: '^29.7.0', 'ts-jest': '29.4.14' } });
  await writeState(recordDecisions(conflictState(), { 'ts-jest>typescript': 'peer-compatible' }));
  assert.deepEqual(await projectInstallArgs(rootDir, ['jest', 'ts-jest', 'typescript']), [
    ['jest@^29.7.0'],
    ['--save-exact', 'ts-jest@29.4.14', 'typescript@6.0.3'],
  ]);
});

test('a package added after the bootstrap takes the range the project declares, then the table', async () => {
  await writeJson('package.json', { workspaces: ['apps/*', 'packages/*'], devDependencies: { turbo: '^2.6.0' } });
  await writeJson('packages/shared/package.json', { devDependencies: { jest: '^30.5.2' } });
  await writeState({ resolved: { typescript: '7.0.2' }, conflicts: [], decisions: {}, decided: { typescript: '6.0.3', jest: '29.7.0' } });
  assert.equal(await projectRange(rootDir, 'jest'), '^30.5.2');
  // Kept below its latest release (7.0.2): exact, so it cannot float up.
  assert.equal(await projectRange(rootDir, 'typescript'), '6.0.3');
  await assert.rejects(projectRange(rootDir, 'next'), { message: 'next has no decided version; run /new-project' });
});

test('clearing a decision asks the conflict again and restores its versions', () => {
  const decided = recordDecisions(conflictState(), { 'ts-jest>typescript': 'peer-compatible' });
  const cleared = clearDecision(decided, 'ts-jest>typescript');
  assert.deepEqual(cleared.decisions, {});
  assert.equal(cleared.decided.typescript, '7.0.2');
  assert.equal(undecidedConflicts(cleared).length, 1);
  assert.throws(() => clearDecision(conflictState(), 'ts-jest>typescript'), /ts-jest>typescript is not decided/);
  assert.throws(() => clearDecision(decided, 'jest>typescript'), /no version conflict "jest>typescript"/);
});

test('a force-latest decision writes legacy-peer-deps=true to the project .npmrc, keeping its other lines', async () => {
  await writeState(recordDecisions(conflictState(), { 'ts-jest>typescript': 'force-latest' }));
  await writeFile(path.join(rootDir, '.npmrc'), 'engine-strict=true\nlegacy-peer-deps=false\n');
  assert.equal(await syncLegacyPeerDeps(rootDir, await readState()), 'added');
  assert.equal(await readFile(path.join(rootDir, '.npmrc'), 'utf8'), 'engine-strict=true\nlegacy-peer-deps=true\n');
  assert.equal((await readState()).legacyPeerDeps, true);
  assert.equal(await syncLegacyPeerDeps(rootDir, await readState()), null);

  await rm(path.join(rootDir, '.npmrc'));
  await syncLegacyPeerDeps(rootDir, await readState());
  assert.equal(await readFile(path.join(rootDir, '.npmrc'), 'utf8'), 'legacy-peer-deps=true\n');

  await rm(path.join(rootDir, '.npmrc'));
  await writeState(recordDecisions(conflictState(), { 'ts-jest>typescript': 'peer-compatible' }));
  assert.equal(await syncLegacyPeerDeps(rootDir, await readState()), null);
  await assert.rejects(readFile(path.join(rootDir, '.npmrc'), 'utf8'), { code: 'ENOENT' });
});

test('once no decision is force-latest, the line the kit wrote leaves .npmrc and other lines stay', async () => {
  await writeState(recordDecisions(conflictState(), { 'ts-jest>typescript': 'force-latest' }));
  await writeFile(path.join(rootDir, '.npmrc'), 'engine-strict=true\n');
  await syncLegacyPeerDeps(rootDir, await readState());
  await writeState(recordDecisions(clearDecision(await readState(), 'ts-jest>typescript'), { 'ts-jest>typescript': 'peer-compatible' }));
  assert.equal(await syncLegacyPeerDeps(rootDir, await readState()), 'removed');
  assert.equal(await readFile(path.join(rootDir, '.npmrc'), 'utf8'), 'engine-strict=true\n');
  assert.equal('legacyPeerDeps' in (await readState()), false);
  assert.equal(await syncLegacyPeerDeps(rootDir, await readState()), null);
});

test('an .npmrc left with no line after the kit removes its own is deleted', async () => {
  await writeState(recordDecisions(conflictState(), { 'ts-jest>typescript': 'force-latest' }));
  await syncLegacyPeerDeps(rootDir, await readState());
  await writeState(clearDecision(await readState(), 'ts-jest>typescript'));
  assert.equal(await syncLegacyPeerDeps(rootDir, await readState()), 'removed');
  assert.equal(existsSync(path.join(rootDir, '.npmrc')), false);
});

test('a legacy-peer-deps line the kit did not write stays without force-latest', async () => {
  await writeState(recordDecisions(conflictState(), { 'ts-jest>typescript': 'peer-compatible' }));
  await writeFile(path.join(rootDir, '.npmrc'), 'legacy-peer-deps=true\n');
  assert.equal(await syncLegacyPeerDeps(rootDir, await readState()), null);
  assert.equal(await readFile(path.join(rootDir, '.npmrc'), 'utf8'), 'legacy-peer-deps=true\n');
});

test('a legacy-peer-deps line the user wrote survives force-latest and a redecide', async () => {
  await writeState(recordDecisions(conflictState(), { 'ts-jest>typescript': 'force-latest' }));
  await writeFile(path.join(rootDir, '.npmrc'), 'legacy-peer-deps=true\n');
  assert.equal(await syncLegacyPeerDeps(rootDir, await readState()), null);
  assert.equal((await readState()).legacyPeerDeps, false);
  const cleared = clearDecision(await readState(), 'ts-jest>typescript', { installed: true });
  assert.equal(cleared.legacyPeerDeps, false);
  await writeState(recordDecisions(cleared, { 'ts-jest>typescript': 'peer-compatible' }));
  assert.equal(await syncLegacyPeerDeps(rootDir, await readState()), null);
  assert.equal(await readFile(path.join(rootDir, '.npmrc'), 'utf8'), 'legacy-peer-deps=true\n');
});

test('clearing a decision of an installed project remembers the installed table and the kit .npmrc line', () => {
  const forced = recordDecisions(conflictState(), { 'ts-jest>typescript': 'force-latest' });
  const cleared = clearDecision(forced, 'ts-jest>typescript', { installed: true });
  assert.deepEqual(cleared.installed, forced.decided);
  // Projects bootstrapped before the kit recorded its .npmrc line: a force-latest decision wrote it.
  assert.equal(cleared.legacyPeerDeps, true);
  // A table that records the line as the user's keeps it so.
  assert.equal(clearDecision({ ...forced, legacyPeerDeps: false }, 'ts-jest>typescript', { installed: true }).legacyPeerDeps, false);
  // Cleared again before the new decision is installed: the table installed is still the first one.
  const redecided = recordDecisions(cleared, { 'ts-jest>typescript': 'peer-compatible' });
  assert.deepEqual(clearDecision(redecided, 'ts-jest>typescript', { installed: true }).installed, forced.decided);
  // Before anything is installed there is nothing to remember.
  const compatible = recordDecisions(conflictState(), { 'ts-jest>typescript': 'peer-compatible' });
  assert.equal('installed' in clearDecision(compatible, 'ts-jest>typescript'), false);
  assert.equal('legacyPeerDeps' in clearDecision(compatible, 'ts-jest>typescript', { installed: true }), false);
});

test('settleVersionCheck re-checks the versions a changed decision moved', async () => {
  const registry = fakeRegistry(
    { ...TEST_STACK, 'type-checker': { '1.0.0': { typescript: '>=5' }, '2.0.0': { typescript: '>=7.0.0' } } },
    { ...TEST_STACK_RANGES, 'typescript@>=7.0.0': ['7.0.2'], 'typescript@>=5': ['5.9.3', '6.0.2', '6.0.3', '7.0.2'] },
  );
  const targets = { [KERNEL]: ['ts-jest', 'typescript', 'jest', 'type-checker'] };
  const first = await ensureVersionCheck({ rootDir, targets, readFacts: noFacts, view: registry.view });
  await writeState({ ...recordDecisions(first, { 'ts-jest>typescript': 'peer-compatible' }), installed: first.decided });
  const settled = await settleVersionCheck({ rootDir, view: registry.view });
  assert.deepEqual(undecidedConflicts(settled).map((c) => `${c.package}>${c.peer}`), ['type-checker>typescript']);
  assert.deepEqual(settled.installed, first.decided);
  assert.deepEqual(await readState(), settled);
  assert.equal(await settleVersionCheck({ rootDir: path.join(rootDir, 'missing'), view: registry.view }), null);
});

// A generated project after a redecide: typescript moved from 7.0.2 to 6.0.3 (below its latest).
// The scaffold declares typescript at the root, in the backend and in create-turbo's
// packages/typescript-config; the kit declared it in packages/shared and apps/frontend.
async function installedProject(state) {
  await writeJson('package.json', { name: 'root', workspaces: ['apps/*', 'packages/*', 'modules/*'], devDependencies: { typescript: '^5.9.3', turbo: '^2.6.0' } });
  await writeJson('apps/backend/package.json', { dependencies: { dotenv: '^17.0.0' }, devDependencies: { typescript: '^5.9.3' } });
  await writeJson('apps/frontend/package.json', { dependencies: { typescript: '^7.0.2' }, devDependencies: { typescript: '^7.0.2' } });
  await writeJson('packages/typescript-config/package.json', { devDependencies: { typescript: '^7.0.2' } });
  await writeJson('packages/shared/package.json', { name: 'shared', devDependencies: { typescript: '^7.0.2', 'ts-jest': '^29.4.15', jest: '^30.5.2' } });
  for (const dir of ['.', 'apps/backend', 'packages/shared']) await writeJson(`${dir}/node_modules/marker/package.json`, {});
  await writeFile(path.join(rootDir, 'package-lock.json'), '{}');
  await writeState(state);
}
const installedState = (overrides = {}) => ({
  ...recordDecisions(conflictState(), { 'ts-jest>typescript': 'peer-compatible' }),
  scaffold: { '.': { typescript: '5.9.3' }, 'apps/backend': { typescript: '5.9.3' } },
  targets: { '.': ['turbo'], 'apps/frontend': ['typescript'], [KERNEL]: ['ts-jest', 'typescript', 'jest'] },
  installed: { 'ts-jest': '29.4.15', typescript: '7.0.2', jest: '30.5.2' },
  ...overrides,
});
const readManifest = async (dir) => JSON.parse(await readFile(path.join(rootDir, dir, 'package.json'), 'utf8'));
const relaidOut = () => ['package-lock.json', 'node_modules', 'apps/backend/node_modules', 'packages/shared/node_modules'].every((item) => !existsSync(path.join(rootDir, item)));

test('a changed decision is written where the kit declared the package, then the install is laid out again', async () => {
  await installedProject(installedState());
  const calls = [];
  const run = async (argv, cwd) => calls.push([path.relative(rootDir, cwd) || '.', argv.join(' ')]);
  const result = await alignInstalledProject({ rootDir, run });
  // Kept below its latest release, so a fresh install without the lockfile cannot float it up.
  assert.deepEqual(result.rewritten, ['typescript@6.0.3']);
  assert.deepEqual((await readManifest(KERNEL)).devDependencies, { typescript: '6.0.3', 'ts-jest': '^29.4.15', jest: '^30.5.2' });
  assert.deepEqual(await readManifest('apps/frontend'), { dependencies: { typescript: '6.0.3' }, devDependencies: { typescript: '6.0.3' } });
  // The scaffold's own entries never move, in any workspace.
  assert.equal((await readManifest('.')).devDependencies.typescript, '^5.9.3');
  assert.equal((await readManifest('apps/backend')).devDependencies.typescript, '^5.9.3');
  assert.equal((await readManifest('packages/typescript-config')).devDependencies.typescript, '^7.0.2');
  assert.ok(relaidOut());
  assert.deepEqual(calls, [['.', 'npm install']]);
  const state = await readState();
  assert.equal('installed' in state, false);
  assert.equal('relayout' in state, false);

  calls.length = 0;
  assert.deepEqual(await alignInstalledProject({ rootDir, run }), { npmrc: null, rewritten: [], relaidOut: false });
  assert.deepEqual(calls, []);
});

test('nothing to change: the install stays as it is', async () => {
  const state = installedState({ installed: undefined });
  await installedProject({ ...state, installed: state.decided });
  await writeJson(`${KERNEL}/package.json`, { devDependencies: { typescript: '6.0.3', 'ts-jest': '^29.4.15', jest: '^30.5.2' } });
  await writeJson('apps/frontend/package.json', { dependencies: { typescript: '6.0.3' } });
  const result = await alignInstalledProject({ rootDir, run: async () => assert.fail('no install') });
  assert.deepEqual(result, { npmrc: null, rewritten: [], relaidOut: false });
  assert.ok(existsSync(path.join(rootDir, 'package-lock.json')));
  assert.equal('installed' in (await readState()), false);
});

test('a changed .npmrc alone lays the install out again', async () => {
  const forced = recordDecisions(conflictState(), { 'ts-jest>typescript': 'force-latest' });
  await installedProject({ ...forced, scaffold: {}, targets: { [KERNEL]: ['ts-jest', 'typescript', 'jest'] }, installed: forced.decided });
  const calls = [];
  const result = await alignInstalledProject({ rootDir, run: async (argv) => calls.push(argv.join(' ')) });
  assert.deepEqual(result, { npmrc: 'added', rewritten: [], relaidOut: true });
  assert.deepEqual(calls, ['npm install']);
  assert.ok(relaidOut());
});

test('an interrupted install is laid out again on the next run', async () => {
  await installedProject(installedState());
  await assert.rejects(alignInstalledProject({ rootDir, run: async () => { throw new Error('network down'); } }), /network down/);
  const state = await readState();
  assert.equal(state.relayout, true);
  assert.equal((await readManifest(KERNEL)).devDependencies.typescript, '6.0.3');
  const calls = [];
  const result = await alignInstalledProject({ rootDir, run: async (argv) => calls.push(argv.join(' ')) });
  assert.deepEqual(calls, ['npm install']);
  assert.equal(result.relaidOut, true);
  assert.equal('relayout' in (await readState()), false);
});

test('alignInstalledProject refuses while a conflict is undecided', async () => {
  await installedProject(installedState({ decisions: {} }));
  await assert.rejects(alignInstalledProject({ rootDir, run: async () => assert.fail('no install') }), /undecided/);
});

test('the force-latest option says it relaxes the peer checks in .npmrc', async () => {
  const { view } = fakeRegistry(TEST_STACK, TEST_STACK_RANGES);
  const { conflicts } = await checkProject({ facts: {}, targets: { [KERNEL]: ['ts-jest', 'typescript', 'jest'] }, view });
  const force = conflicts[0].options.find((option) => option.id === 'force-latest');
  assert.match(force.label, /legacy-peer-deps=true/);
  assert.match(force.label, /\.npmrc/);
  assert.match(force.label, /the build, the lint or the tests may fail/);
  assert.match(force.label, /--redecide until verify passes/);
});

// create-turbo's root typescript and the typescript-eslint that create-next-app's
// eslint-config-next brings: a scaffold tool's peer, checked against the root workspace.
const TOOL_STACK = {
  'eslint-config-next': { '16.4.6': {} },
  'typescript-eslint': { '8.46.0': { typescript: '>=4.8.4 <6.0.0' }, '8.74.0': { typescript: '>=4.8.4 <6.1.0' } },
  typescript: TEST_STACK.typescript,
};
const TOOL_RANGES = {
  'typescript-eslint@^8.46.0': ['8.46.0', '8.74.0'],
  'typescript@>=4.8.4 <6.1.0': ['5.9.3', '6.0.2', '6.0.3'],
};
const TOOL_DEPENDENCIES = { 'eslint-config-next@16.4.6': { 'typescript-eslint': '^8.46.0', 'eslint-plugin-react': '^7.37.0' } };
const toolRegistry = () => fakeRegistry(TOOL_STACK, TOOL_RANGES, TOOL_DEPENDENCIES);
const toolFacts = (rootTypescript = '7.0.2') => ({
  ...(rootTypescript ? { '.': { typescript: rootTypescript } } : {}),
  'apps/frontend': { 'eslint-config-next': '16.4.6', typescript: '5.9.3' },
});

test("a scaffold tool that rejects the root's scaffold peer is a conflict that can move that peer", async () => {
  const { view } = toolRegistry();
  const { conflicts } = await checkProject({ facts: toolFacts(), targets: {}, view });
  assert.equal(conflicts.length, 1);
  const [conflict] = conflicts;
  assert.deepEqual(
    { ...conflict, options: undefined },
    {
      kind: 'peer',
      workspace: '.',
      package: 'typescript-eslint',
      version: '8.74.0',
      peer: 'typescript',
      peerRange: '>=4.8.4 <6.1.0',
      peerVersion: '7.0.2',
      scaffold: ['typescript-eslint'],
      via: 'eslint-config-next',
      options: undefined,
    },
  );
  // The tool never moves (the template chose it); the scaffold's root typescript can.
  assert.deepEqual(options(conflict), [
    ['peer-compatible', { typescript: '6.0.3' }],
    ['force-latest', {}],
  ]);
  assert.deepEqual(describeConflict(conflict)[0], 'Version conflict typescript-eslint>typescript in .: typescript-eslint 8.74.0 (brought by eslint-config-next, installed by the template) needs typescript ">=4.8.4 <6.1.0", and typescript is 7.0.2 (installed by the template; this decision can move it).');
});

test('a scaffold tool whose peer range accepts the peer it loads is no conflict', async () => {
  // The root typescript inside the range.
  assert.deepEqual((await checkProject({ facts: toolFacts('6.0.3'), targets: {}, view: toolRegistry().view })).conflicts, []);
  // No root typescript: the tool loads the one of the workspace that declares eslint-config-next.
  assert.deepEqual((await checkProject({ facts: toolFacts(null), targets: {}, view: toolRegistry().view })).conflicts, []);
  // No eslint-config-next: nothing to look up.
  const plain = toolRegistry();
  assert.deepEqual((await checkProject({ facts: { '.': { typescript: '7.0.2' } }, targets: {}, view: plain.view })).conflicts, []);
  assert.equal(plain.calls.some((call) => call.endsWith(' dependencies')), false);
});

test('a decision on a scaffold tool conflict moves the scaffold peer; no other decision does', async () => {
  const registry = fakeRegistry({ ...TOOL_STACK, 'ts-jest': TEST_STACK['ts-jest'], jest: TEST_STACK.jest }, { ...TOOL_RANGES, ...TEST_STACK_RANGES }, TOOL_DEPENDENCIES);
  const targets = { [KERNEL]: ['ts-jest', 'typescript', 'jest'] };
  const first = await ensureVersionCheck({ rootDir, targets, readFacts: async () => toolFacts(), view: registry.view });
  assert.deepEqual(undecidedConflicts(first).map((c) => `${c.package}>${c.peer}`).sort(), ['ts-jest>typescript', 'typescript-eslint>typescript']);

  // Both take typescript 6.0.3: the kernel installs it and the root's scaffold typescript moves to it.
  const both = recordDecisions(first, { 'ts-jest>typescript': 'peer-compatible', 'typescript-eslint>typescript': 'peer-compatible' });
  await writeState(both);
  const settled = await settleVersionCheck({ rootDir, view: registry.view });
  assert.deepEqual(undecidedConflicts(settled), []);
  assert.equal(settled.decided.typescript, '6.0.3');
  assert.deepEqual(scaffoldOverrides(settled), [{ workspace: '.', name: 'typescript', version: '6.0.3' }]);

  // Keeping the root typescript: the kernel's decision alone never moves a scaffold package.
  const kept = recordDecisions(first, { 'ts-jest>typescript': 'peer-compatible', 'typescript-eslint>typescript': 'force-latest' });
  assert.equal(kept.decided.typescript, '6.0.3');
  assert.deepEqual(scaffoldOverrides(kept), []);
  assert.deepEqual(scaffoldOverrides(first), []);
});

// An installed project whose root typescript is the subject of a scaffold tool conflict.
const toolConflictState = (decision, overrides = {}) => {
  const conflict = {
    kind: 'peer',
    workspace: '.',
    package: 'typescript-eslint',
    version: '8.74.0',
    peer: 'typescript',
    peerRange: '>=4.8.4 <6.1.0',
    peerVersion: '7.0.2',
    scaffold: ['typescript-eslint'],
    via: 'eslint-config-next',
    options: [
      { id: 'peer-compatible', label: 'x', changes: { typescript: '6.0.3' } },
      { id: 'force-latest', label: 'y', changes: {} },
    ],
  };
  const base = { scaffold: toolFacts(), targets: {}, resolved: {}, conflicts: [conflict], decisions: {}, decided: {} };
  return { ...recordDecisions(base, { 'typescript-eslint>typescript': decision }), installed: {}, ...overrides };
};
const writeToolProject = async (state, rootRange) => {
  await writeJson('package.json', { name: 'root', workspaces: ['apps/*'], devDependencies: { typescript: rootRange, turbo: '^2.6.0' } });
  await writeJson('apps/frontend/package.json', { devDependencies: { 'eslint-config-next': '16.4.6', typescript: '^5' } });
  await writeFile(path.join(rootDir, 'package-lock.json'), '{}');
  await writeState(state);
};

test('a redecide pins the scaffold peer it moves, and a pin the kit wrote goes back when nothing moves it', async () => {
  const calls = [];
  const run = async (argv) => calls.push(argv.join(' '));

  await writeToolProject(toolConflictState('peer-compatible'), '7.0.2');
  assert.deepEqual((await alignInstalledProject({ rootDir, run })).rewritten, ['typescript@6.0.3']);
  assert.equal((await readManifest('.')).devDependencies.typescript, '6.0.3');
  assert.equal((await readManifest('apps/frontend')).devDependencies.typescript, '^5');
  assert.deepEqual(calls, ['npm install']);

  calls.length = 0;
  await writeToolProject(toolConflictState('force-latest'), '6.0.3');
  assert.deepEqual((await alignInstalledProject({ rootDir, run })).rewritten, ['typescript@7.0.2']);
  assert.equal((await readManifest('.')).devDependencies.typescript, '7.0.2');

  // The scaffold's own range stays when no decision moves the peer.
  await writeToolProject(toolConflictState('force-latest'), '^7.0.2');
  assert.deepEqual((await alignInstalledProject({ rootDir, run })).rewritten, []);
  assert.equal((await readManifest('.')).devDependencies.typescript, '^7.0.2');
});

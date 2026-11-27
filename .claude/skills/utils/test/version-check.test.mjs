import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { compareVersions } from '../npm-versions.mjs';
import {
  VERSION_CHECK_PATH,
  checkVersions,
  decidedSpec,
  decidedSpecs,
  ensureVersionCheck,
  findScaffoldConflicts,
  planPackageSet,
  projectRange,
  projectSpec,
  planVersionGroups,
  recordDecisions,
  undecidedConflicts,
  versionTable,
} from '../version-check.mjs';

// Fake registry: each package's releases with their peerDependencies, and the versions npm
// matches for each range the check asks about (`npm view <name>@<range> version`).
function fakeRegistry(packages, ranges = {}) {
  const calls = [];
  const view = async (spec, field) => {
    calls.push(`${spec} ${[field].flat().join(',')}`);
    const [, name, selector] = spec.match(/^(@?[^@]+)(?:@(.+))?$/);
    const releases = packages[name] ?? assert.fail(`unexpected package ${name}`);
    if (field === 'versions') return Object.keys(releases);
    if (field === 'peerDependencies') return releases[selector] ?? assert.fail(`unexpected version ${spec}`);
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

let rootDir;
beforeEach(async () => {
  rootDir = await mkdtemp(path.join(os.tmpdir(), 'version-check-'));
});
afterEach(() => rm(rootDir, { recursive: true, force: true }));

const writeState = async (state) => {
  await mkdir(path.join(rootDir, '.claude/skills/.env'), { recursive: true });
  await writeFile(path.join(rootDir, VERSION_CHECK_PATH), JSON.stringify(state));
};
const readState = async () => JSON.parse(await readFile(path.join(rootDir, VERSION_CHECK_PATH), 'utf8'));

test('without conflicts every package resolves to its highest stable release', async () => {
  const { view } = fakeRegistry(
    { jest: TEST_STACK.jest, typescript: TEST_STACK.typescript, prisma: { '7.9.0': {}, '7.10.1': {}, '8.0.0-rc.36': {} } },
  );
  const { resolved, conflicts } = await checkVersions(['jest', 'typescript', 'prisma'], { view });
  assert.deepEqual(resolved, { jest: '30.5.2', typescript: '7.0.2', prisma: '7.10.1' });
  assert.deepEqual(conflicts, []);
});

test('a peer range that excludes the latest peer is a conflict with computed options', async () => {
  const { view } = fakeRegistry(TEST_STACK, TEST_STACK_RANGES);
  const { resolved, conflicts } = await checkVersions(['ts-jest', 'typescript', 'jest'], { view });
  assert.deepEqual(resolved, { 'ts-jest': '29.4.15', typescript: '7.0.2', jest: '30.5.2' });
  assert.equal(conflicts.length, 1);
  const [conflict] = conflicts;
  assert.deepEqual(
    { ...conflict, options: undefined },
    { kind: 'peer', package: 'ts-jest', version: '29.4.15', peer: 'typescript', peerRange: '>=4.3 <7', peerLatest: '7.0.2', options: undefined },
  );
  assert.deepEqual(
    conflict.options.map(({ id, changes }) => ({ id, changes })),
    [
      { id: 'peer-compatible', changes: { typescript: '6.0.3' } },
      { id: 'force-latest', changes: {} },
    ],
  );
  assert.match(conflict.options[0].label, /typescript 6\.0\.3/);
  assert.match(conflict.options[1].label, /may fail/);
});

test('an older dependent that accepts the latest peer gives the dependent-compatible option', async () => {
  const { view } = fakeRegistry(
    {
      'widget-plugin': { '1.4.0': { 'widget-host': '^2.0.0' }, '1.5.0': { 'widget-host': '^2.0.0' }, '2.0.0': { 'widget-host': '^3.0.0' } },
      'widget-host': { '2.2.0': {}, '2.3.0': {}, '3.0.0-rc.1': {} },
    },
    { 'widget-host@^3.0.0': undefined, 'widget-host@^2.0.0': ['2.2.0', '2.3.0'] },
  );
  const { conflicts } = await checkVersions(['widget-plugin', 'widget-host'], { view });
  assert.deepEqual(
    conflicts[0].options.map(({ id, changes }) => ({ id, changes })),
    [
      { id: 'dependent-compatible', changes: { 'widget-plugin': '1.5.0' } },
      { id: 'force-latest', changes: {} },
    ],
  );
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
  const { resolved, conflicts } = await checkVersions(['prisma', '@prisma/client', 'typescript'], { view, groups: [['prisma', '@prisma/client']] });
  assert.deepEqual(resolved, { prisma: '7.10.1', '@prisma/client': '7.10.1', typescript: '7.0.2' });
  assert.deepEqual(
    conflicts.map((c) => [c.package, c.peer, c.options.map((o) => [o.id, o.changes])]),
    [['@prisma/client', 'typescript', [['dependent-compatible', { prisma: '7.9.0', '@prisma/client': '7.9.0' }], ['force-latest', {}]]]],
  );
});

const conflictState = () => ({
  checkedAt: '2026-11-27T00:00:00.000Z',
  resolved: { 'ts-jest': '29.4.15', typescript: '7.0.2', jest: '30.5.2' },
  conflicts: [
    {
      package: 'ts-jest',
      version: '29.4.15',
      peer: 'typescript',
      peerRange: '>=4.3 <7',
      peerLatest: '7.0.2',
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

test('an unknown conflict or option is refused', () => {
  assert.throws(() => recordDecisions(conflictState(), { 'jest>typescript': 'force-latest' }), /no version conflict "jest>typescript"/);
  assert.throws(() => recordDecisions(conflictState(), { 'ts-jest>typescript': 'newest' }), /"newest" is not an option for ts-jest>typescript/);
});

test('the table lists every package that is not at its latest stable release', () => {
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

test('ensureVersionCheck checks once and keeps the recorded table', async () => {
  const registry = fakeRegistry(TEST_STACK, TEST_STACK_RANGES);
  const names = ['ts-jest', 'typescript', 'jest'];
  const first = await ensureVersionCheck({ rootDir, names, view: registry.view, now: () => '2026-11-27T10:00:00.000Z' });
  assert.equal(first.checkedAt, '2026-11-27T10:00:00.000Z');
  assert.deepEqual(await readState(), first);
  assert.equal(undecidedConflicts(first).length, 1);

  await writeState(recordDecisions(first, { 'ts-jest>typescript': 'peer-compatible' }));
  registry.calls.length = 0;
  const rechecked = await ensureVersionCheck({ rootDir, names, view: registry.view });
  assert.equal(rechecked.decided.typescript, '6.0.3');
  assert.deepEqual(rechecked.conflicts.length, 1);
  assert.deepEqual(registry.calls.filter((call) => call.endsWith('peerDependencies')), ['typescript@6.0.3 peerDependencies']);
  const offline = async () => assert.fail('a recorded, re-checked table is not checked again');
  const again = await ensureVersionCheck({ rootDir, names: ['typescript', 'jest'], view: offline });
  assert.equal(again.decided.typescript, '6.0.3');
});

test('after a decision the changed versions are checked again, until no conflict is undecided', async () => {
  const registry = fakeRegistry(
    { ...TEST_STACK, 'type-checker': { '1.0.0': { typescript: '>=5' }, '2.0.0': { typescript: '>=7.0.0' } } },
    { ...TEST_STACK_RANGES, 'typescript@>=7.0.0': ['7.0.2'], 'typescript@>=5': ['5.9.3', '6.0.2', '6.0.3', '7.0.2'] },
  );
  const names = ['ts-jest', 'typescript', 'jest', 'type-checker'];
  const first = await ensureVersionCheck({ rootDir, names, view: registry.view });
  assert.deepEqual(undecidedConflicts(first).map((c) => `${c.package}>${c.peer}`), ['ts-jest>typescript']);

  // typescript 6.0.3 satisfies ts-jest, but not type-checker 2.0.0: a new conflict to decide.
  await writeState(recordDecisions(first, { 'ts-jest>typescript': 'peer-compatible' }));
  const second = await ensureVersionCheck({ rootDir, names, view: registry.view });
  const [added] = undecidedConflicts(second);
  assert.deepEqual([added.package, added.version, added.peer, added.peerLatest], ['type-checker', '2.0.0', 'typescript', '6.0.3']);
  assert.deepEqual(
    added.options.map((o) => [o.id, o.changes]),
    [
      ['peer-compatible', { typescript: '7.0.2' }],
      ['dependent-compatible', { 'type-checker': '1.0.0' }],
      ['force-latest', {}],
    ],
  );

  await writeState(recordDecisions(second, { 'type-checker>typescript': 'dependent-compatible' }));
  const third = await ensureVersionCheck({ rootDir, names, view: registry.view });
  assert.deepEqual(undecidedConflicts(third), []);
  assert.deepEqual([third.decided.typescript, third.decided['type-checker']], ['6.0.3', '1.0.0']);
  const offline = async () => assert.fail('nothing changed since the last check');
  await ensureVersionCheck({ rootDir, names, view: offline });
});

test('a scaffolder range that rejects the decided version is a scaffold conflict', async () => {
  const view = async (spec) => ({ 'typescript@^5': ['5.8.3', '5.9.3'], 'jest@^30.0.0': ['30.5.2'] })[spec];
  const found = await findScaffoldConflicts(
    [{ workspace: 'apps/backend', pkg: { devDependencies: { typescript: '^5', jest: '^30.0.0', eslint: '^9' } } }],
    { typescript: '6.0.3', jest: '30.5.2' },
    { view },
  );
  assert.deepEqual(
    found.map((c) => [c.kind, c.workspace, c.package, c.declaredRange, c.decided, c.options.map((o) => [o.id, o.changes])]),
    [['scaffold', 'apps/backend', 'typescript', '^5', '6.0.3', [['keep-scaffold', {}], ['align', {}]]]],
  );
  const state = { ...conflictState(), conflicts: [...conflictState().conflicts, ...found] };
  assert.deepEqual(undecidedConflicts(state).map((c) => c.package), ['ts-jest', 'typescript']);
  const decided = recordDecisions(state, { 'apps/backend:typescript': 'keep-scaffold' });
  assert.deepEqual(decided.decisions, { 'apps/backend:typescript': 'keep-scaffold' });
  assert.equal(decided.decided.typescript, '7.0.2');
});

test('a package added after the bootstrap takes the range the project declares, then the table', async () => {
  const writeJson = async (file, value) => {
    await mkdir(path.dirname(path.join(rootDir, file)), { recursive: true });
    await writeFile(path.join(rootDir, file), JSON.stringify(value));
  };
  await writeJson('package.json', { workspaces: ['apps/*', 'packages/*'], devDependencies: { turbo: '^2.6.0' } });
  await writeJson('packages/shared/package.json', { devDependencies: { jest: '^30.5.2' } });
  await writeState({ resolved: { typescript: '7.0.2' }, conflicts: [], decisions: {}, decided: { typescript: '6.0.3', jest: '29.7.0' } });
  assert.equal(await projectRange(rootDir, 'jest'), '^30.5.2');
  assert.equal(await projectRange(rootDir, 'typescript'), '^6.0.3');
  assert.equal(await projectSpec(rootDir, 'turbo'), 'turbo@^2.6.0');
  assert.equal(await projectSpec(rootDir, 'typescript'), 'typescript@6.0.3');
  await assert.rejects(projectSpec(rootDir, 'next'), { message: 'next has no decided version; run /new-project' });
});

test('ensureVersionCheck checks again when the answers need packages the table lacks, keeping valid decisions', async () => {
  const registry = fakeRegistry({ ...TEST_STACK, prisma: { '7.10.1': {} } }, TEST_STACK_RANGES);
  const first = await ensureVersionCheck({ rootDir, names: ['ts-jest', 'typescript', 'jest'], view: registry.view });
  await writeState(recordDecisions(first, { 'ts-jest>typescript': 'peer-compatible' }));
  const next = await ensureVersionCheck({ rootDir, names: ['ts-jest', 'typescript', 'jest', 'prisma'], view: registry.view });
  assert.equal(next.resolved.prisma, '7.10.1');
  assert.deepEqual(next.decisions, { 'ts-jest>typescript': 'peer-compatible' });
  assert.equal(next.decided.typescript, '6.0.3');
});

test('the package set follows the answers', () => {
  const jwt = planPackageSet({ auth: 'jwt' });
  const none = planPackageSet({ auth: 'none' });
  assert.equal(new Set(jwt).size, jwt.length);
  for (const name of ['next', 'react', 'react-dom', '@nestjs/core', '@nestjs/common', '@nestjs/platform-express', 'typescript', 'jest', 'ts-jest', '@types/jest', 'turbo', 'prisma', '@prisma/client', '@prisma/adapter-pg', 'pg', 'next-intl', 'lucide-react', '@nestjs/config']) {
    assert.ok(none.includes(name), name);
  }
  for (const name of ['@nestjs/jwt', '@nestjs/passport', 'passport', 'passport-jwt', '@types/passport-jwt']) {
    assert.ok(jwt.includes(name), name);
    assert.equal(none.includes(name), false, name);
  }
  assert.deepEqual(planVersionGroups(), [['prisma', '@prisma/client', '@prisma/adapter-pg']]);
});

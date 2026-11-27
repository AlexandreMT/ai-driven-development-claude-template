import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { alignmentInstalls, planScaffoldAlignment } from '../scripts/project-dependencies.mjs';
import { VERSION_CHECK_PATH } from '../../utils/version-check.mjs';

const table = {
  resolved: { typescript: '7.0.2', jest: '30.5.2', next: '16.4.6', '@types/jest': '30.0.0' },
  decided: { typescript: '6.0.3', jest: '30.5.2', next: '16.4.6', '@types/jest': '29.5.14' },
};

test('a package the decided table keeps below latest is installed again when its range accepts the decided version', () => {
  const pkg = { dependencies: { next: '16.4.6', react: '19.2.0' }, devDependencies: { '@types/jest': '^29.0.0', jest: '^30.0.0' } };
  assert.deepEqual(alignmentInstalls(pkg, table), [['install', '--save-dev', '@types/jest@29.5.14']]);
});

test('a scaffold conflict kept by the user is never aligned', () => {
  const pkg = { devDependencies: { typescript: '^5', '@types/jest': '^29.0.0' } };
  assert.deepEqual(alignmentInstalls(pkg, table, { keep: ['typescript'] }), [['install', '--save-dev', '@types/jest@29.5.14']]);
});

test('a scaffold conflict the user aligned is installed at the decided version, even at latest', () => {
  const latest = { resolved: { typescript: '7.0.2' }, decided: { typescript: '7.0.2' } };
  assert.deepEqual(alignmentInstalls({ dependencies: { typescript: '^5' } }, latest, { align: ['typescript'] }), [['install', 'typescript@7.0.2']]);
});

test('a package already at the decided version, or at its latest, is left alone', () => {
  const pkg = { dependencies: { typescript: '6.0.3' }, devDependencies: { '@types/jest': '^29.5.14', jest: '^29.7.0' } };
  assert.deepEqual(alignmentInstalls(pkg, table, { align: ['typescript'] }), []);
});

let rootDir;
beforeEach(async () => {
  rootDir = await mkdtemp(path.join(os.tmpdir(), 'scaffold-alignment-'));
});
afterEach(() => rm(rootDir, { recursive: true, force: true }));

const writeJson = async (file, value) => {
  await mkdir(path.dirname(path.join(rootDir, file)), { recursive: true });
  await writeFile(path.join(rootDir, file), JSON.stringify(value));
};
const readState = async () => JSON.parse(await readFile(path.join(rootDir, VERSION_CHECK_PATH), 'utf8'));
// npm's range evaluation for the scaffolders' declared ranges
const RANGES = { 'typescript@^5': ['5.8.3', '5.9.3'], 'typescript@5.9.2': ['5.9.2'], 'next@16.4.6': ['16.4.6'] };
const view = async (spec, field) => {
  assert.equal(field, 'version');
  if (!(spec in RANGES)) assert.fail(`unexpected range ${spec}`);
  return RANGES[spec];
};

async function scaffoldedProject() {
  const decided = { typescript: '6.0.3', next: '16.4.6' };
  await writeJson(VERSION_CHECK_PATH, { resolved: { typescript: '7.0.2', next: '16.4.6' }, conflicts: [], decisions: {}, decided, verified: decided });
  await writeJson('package.json', { devDependencies: { typescript: '5.9.2' } });
  await writeJson('apps/frontend/package.json', { dependencies: { next: '16.4.6' }, devDependencies: { typescript: '^5' } });
  return ['.', 'apps/frontend'].map((dir) => path.join(rootDir, dir));
}

test('a scaffolder range that rejects the decided version stops for a decision', async () => {
  const workspaceDirs = await scaffoldedProject();
  const { pending, installs } = await planScaffoldAlignment({ rootDir, workspaceDirs, view });
  assert.deepEqual(installs, []);
  assert.deepEqual(
    pending.map((c) => [c.kind, c.workspace, c.package, c.declaredRange, c.decided, c.options.map((o) => o.id)]),
    [
      ['scaffold', '.', 'typescript', '5.9.2', '6.0.3', ['keep-scaffold', 'align']],
      ['scaffold', 'apps/frontend', 'typescript', '^5', '6.0.3', ['keep-scaffold', 'align']],
    ],
  );
  assert.match(pending[1].options[1].label, /may not build/);
  assert.equal((await readState()).conflicts.length, 2);
});

test('after the decisions, the alignment follows them and a re-run records nothing new', async () => {
  const workspaceDirs = await scaffoldedProject();
  await planScaffoldAlignment({ rootDir, workspaceDirs, view });
  const state = await readState();
  state.decisions = { '.:typescript': 'keep-scaffold', 'apps/frontend:typescript': 'align' };
  await writeJson(VERSION_CHECK_PATH, state);
  const { pending, installs } = await planScaffoldAlignment({ rootDir, workspaceDirs, view });
  assert.deepEqual(pending, []);
  assert.deepEqual(installs, [{ dir: workspaceDirs[1], args: ['install', '--save-dev', 'typescript@6.0.3'] }]);
  assert.equal((await readState()).conflicts.length, 2);
});

test('without a decided table nothing is aligned', async () => {
  assert.deepEqual(await planScaffoldAlignment({ rootDir, workspaceDirs: [rootDir], view }), { pending: [], installs: [], table: false });
});

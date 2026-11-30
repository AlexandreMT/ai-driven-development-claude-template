import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { applySharedPackage } from '../scripts/apply.mjs';

const EXPECTED_VOS = [
  'alias', 'date-only', 'day-of-month', 'description', 'duration', 'email', 'encrypted-password',
  'hash-password', 'hex-color', 'id', 'non-negative', 'password', 'person-name', 'positive-integer',
  'short-description', 'strong-password', 'text', 'url',
].map((name) => `${name}.vo.ts`);

const noop = async () => {};
// The table /new-project's version check decided.
const DECIDED = { '@types/bcrypt': '6.0.0', '@types/jest': '30.0.0', '@types/node': '26.6.11', jest: '30.5.2', 'ts-jest': '29.4.15', typescript: '6.0.3' };
const apply = (options = {}) => applySharedPackage({ rootDir, namespace: '@acme', run: noop, ...options });
let rootDir;

async function writeJson(path, value) {
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
}

beforeEach(async () => {
  rootDir = await mkdtemp(join(os.tmpdir(), 'shared-package-'));
  await writeJson(join(rootDir, 'apps/backend/package.json'), { name: 'backend', dependencies: { nest: '1' } });
  await writeJson(join(rootDir, 'apps/frontend/package.json'), { name: 'frontend' });
  // typescript is kept below its latest release (7.0.2).
  await writeJson(join(rootDir, '.claude/skills/.env/version-check.json'), { resolved: { ...DECIDED, typescript: '7.0.2' }, conflicts: [], decisions: {}, decided: DECIDED });
});

afterEach(() => rm(rootDir, { recursive: true, force: true }));

test('copies the kernel with the project package name', async () => {
  const r = await apply();
  const pkg = JSON.parse(await readFile(join(rootDir, 'packages/shared/package.json'), 'utf8'));
  assert.equal(pkg.name, '@acme/shared');
  assert.ok(r.created.includes('packages/shared/src/dto/authenticated-user.dto.ts'));
  assert.deepEqual(
    (await readdir(join(rootDir, 'packages/shared/src/vo'))).filter((f) => f !== 'index.ts' && f !== '__tests__').sort(),
    [...EXPECTED_VOS].sort(),
  );
  const barrel = await readFile(join(rootDir, 'packages/shared/src/vo/index.ts'), 'utf8');
  assert.equal(barrel.match(/export \* from/g).length, EXPECTED_VOS.length);
  assert.equal(existsSync(join(rootDir, 'packages/shared/node_modules')), false);
});

test('re-run keeps files the project changed', async () => {
  await apply();
  await writeFile(join(rootDir, 'packages/shared/src/vo/text.vo.ts'), '// mine\n');
  const r = await apply();
  assert.equal(await readFile(join(rootDir, 'packages/shared/src/vo/text.vo.ts'), 'utf8'), '// mine\n');
  assert.ok(r.skipped.includes('packages/shared/src/vo/text.vo.ts'));
});

test('always sets the package name, even when package.json exists', async () => {
  await writeJson(join(rootDir, 'packages/shared/package.json'), { name: 'old', version: '9.9.9' });
  await apply();
  const pkg = JSON.parse(await readFile(join(rootDir, 'packages/shared/package.json'), 'utf8'));
  assert.equal(pkg.name, '@acme/shared');
  assert.equal(pkg.version, '9.9.9');
});

test('wires the kernel into both apps and builds it', async () => {
  const calls = [];
  await apply({ run: async (a) => calls.push(a.join(' ')) });
  const backend = JSON.parse(await readFile(join(rootDir, 'apps/backend/package.json'), 'utf8'));
  const frontend = JSON.parse(await readFile(join(rootDir, 'apps/frontend/package.json'), 'utf8'));
  assert.equal(backend.dependencies['@acme/shared'], '*');
  assert.equal(backend.dependencies.nest, '1');
  assert.equal(frontend.dependencies['@acme/shared'], '*');
  assert.deepEqual(calls, [
    'npm install',
    'npm install --save-dev --workspace @acme/shared @types/bcrypt@6.0.0 @types/jest@30.0.0 @types/node@26.6.11 jest@30.5.2 ts-jest@29.4.15',
    'npm install --save-dev --workspace @acme/shared --save-exact typescript@6.0.3',
    'npm run build --workspace @acme/shared',
  ]);
});

test('fails without a decided version instead of guessing one', async () => {
  await rm(join(rootDir, '.claude/skills/.env/version-check.json'));
  await assert.rejects(apply(), /@types\/bcrypt has no decided version; run \/new-project/);
});

test('the kit declares no dependency versions; they are resolved at generation time', async () => {
  const asset = JSON.parse(await readFile(new URL('../assets/package.json', import.meta.url), 'utf8'));
  assert.equal('dependencies' in asset, false);
  assert.equal('devDependencies' in asset, false);
});

test('re-run installs only what the kernel package does not declare yet', async () => {
  await writeJson(join(rootDir, 'packages/shared/package.json'), {
    name: '@acme/shared',
    devDependencies: { '@types/bcrypt': '^6.0.0', '@types/jest': '^30.0.0', '@types/node': '^26.6.11', jest: '^30.5.2', 'ts-jest': '^29.4.15', typescript: '^6.0.3' },
  });
  const calls = [];
  await apply({ run: async (a) => calls.push(a.join(' ')) });
  assert.deepEqual(calls, ['npm install', 'npm run build --workspace @acme/shared']);
});

test('id generation needs no uuid dependency', async () => {
  const id = await readFile(new URL('../assets/src/vo/id.vo.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(id, /from 'uuid'/);
  assert.match(id, /globalThis\.crypto\.randomUUID\(\)/);
});

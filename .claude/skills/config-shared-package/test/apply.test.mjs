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
let rootDir;

async function writeJson(path, value) {
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
}

beforeEach(async () => {
  rootDir = await mkdtemp(join(os.tmpdir(), 'shared-package-'));
  await writeJson(join(rootDir, 'apps/backend/package.json'), { name: 'backend', dependencies: { nest: '1' } });
  await writeJson(join(rootDir, 'apps/frontend/package.json'), { name: 'frontend' });
});

afterEach(() => rm(rootDir, { recursive: true, force: true }));

test('copies the kernel with the project package name', async () => {
  const r = await applySharedPackage({ rootDir, namespace: '@acme', run: noop });
  const pkg = JSON.parse(await readFile(join(rootDir, 'packages/shared/package.json'), 'utf8'));
  assert.equal(pkg.name, '@acme/shared');
  assert.ok(r.created.includes('packages/shared/src/dto/authenticated-user.dto.ts'));
  assert.deepEqual(
    (await readdir(join(rootDir, 'packages/shared/src/vo'))).filter((f) => f !== 'index.ts').sort(),
    [...EXPECTED_VOS].sort(),
  );
  const barrel = await readFile(join(rootDir, 'packages/shared/src/vo/index.ts'), 'utf8');
  assert.equal(barrel.match(/export \* from/g).length, EXPECTED_VOS.length);
  assert.equal(existsSync(join(rootDir, 'packages/shared/node_modules')), false);
});

test('re-run keeps files the project changed', async () => {
  await applySharedPackage({ rootDir, namespace: '@acme', run: noop });
  await writeFile(join(rootDir, 'packages/shared/src/vo/text.vo.ts'), '// mine\n');
  const r = await applySharedPackage({ rootDir, namespace: '@acme', run: noop });
  assert.equal(await readFile(join(rootDir, 'packages/shared/src/vo/text.vo.ts'), 'utf8'), '// mine\n');
  assert.ok(r.skipped.includes('packages/shared/src/vo/text.vo.ts'));
});

test('always sets the package name, even when package.json exists', async () => {
  await writeJson(join(rootDir, 'packages/shared/package.json'), { name: 'old', version: '9.9.9' });
  await applySharedPackage({ rootDir, namespace: '@acme', run: noop });
  const pkg = JSON.parse(await readFile(join(rootDir, 'packages/shared/package.json'), 'utf8'));
  assert.equal(pkg.name, '@acme/shared');
  assert.equal(pkg.version, '9.9.9');
});

test('wires the kernel into both apps and builds it', async () => {
  const calls = [];
  await applySharedPackage({ rootDir, namespace: '@acme', run: async (a) => calls.push(a.join(' ')) });
  const backend = JSON.parse(await readFile(join(rootDir, 'apps/backend/package.json'), 'utf8'));
  const frontend = JSON.parse(await readFile(join(rootDir, 'apps/frontend/package.json'), 'utf8'));
  assert.equal(backend.dependencies['@acme/shared'], '*');
  assert.equal(backend.dependencies.nest, '1');
  assert.equal(frontend.dependencies['@acme/shared'], '*');
  assert.deepEqual(calls, ['npm install', 'npm run build --workspace @acme/shared']);
});

test('the kernel package declares typescript so it builds inside a generated project', async () => {
  await applySharedPackage({ rootDir, namespace: '@acme', run: noop });
  const pkg = JSON.parse(await readFile(join(rootDir, 'packages/shared/package.json'), 'utf8'));
  assert.ok(pkg.devDependencies.typescript);
});

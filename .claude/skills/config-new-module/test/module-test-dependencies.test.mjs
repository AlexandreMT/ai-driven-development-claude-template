import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moduleTestDependencies } from '../scripts/module-test-dependencies.mjs';

const noLookup = async (name) => assert.fail(`unexpected lookup of ${name}`);

test('a module takes the test stack versions the kernel declares', async () => {
  const kernel = { '@types/bcrypt': '^6.0.0', '@types/jest': '^30.0.0', jest: '^30.5.2', 'ts-jest': '^29.4.15', typescript: '^6.0.3' };
  assert.deepEqual(await moduleTestDependencies(kernel, { rangeOf: noLookup }), {
    '@types/jest': '^30.0.0',
    jest: '^30.5.2',
    'ts-jest': '^29.4.15',
    typescript: '^6.0.3',
  });
});

test('a package the kernel does not declare takes the project range, then the decided table', async () => {
  const project = { '@types/jest': '^30.0.0', 'ts-jest': '^29.4.15', typescript: '^6.0.3' };
  const rangeOf = async (name) => project[name] ?? assert.fail(name);
  assert.deepEqual(await moduleTestDependencies({ jest: '^30.5.2' }, { rangeOf }), { '@types/jest': '^30.0.0', jest: '^30.5.2', 'ts-jest': '^29.4.15', typescript: '^6.0.3' });
});

test('fails with the standard message when neither the project nor the table has a version', async () => {
  const rangeOf = async (name) => {
    throw new Error(`${name} has no decided version; run /new-project`);
  };
  await assert.rejects(moduleTestDependencies({ jest: '^30.5.2' }, { rangeOf }), /@types\/jest has no decided version; run \/new-project/);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moduleTestDependencies } from '../scripts/module-test-dependencies.mjs';

test('a module takes the test stack versions the kernel declares', () => {
  const kernel = { '@types/bcrypt': '^6.0.0', '@types/jest': '^30.0.0', jest: '^30.5.2', 'ts-jest': '^29.4.15', typescript: '^6.0.3' };
  assert.deepEqual(moduleTestDependencies(kernel), { '@types/jest': '^30.0.0', jest: '^30.5.2', 'ts-jest': '^29.4.15', typescript: '^6.0.3' });
});

test('fails clearly when the kernel declares no test stack', () => {
  assert.throws(() => moduleTestDependencies({ jest: '^30.5.2' }), /does not declare @types\/jest, ts-jest, typescript; run \/new-project first/);
});

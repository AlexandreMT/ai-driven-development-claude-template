import assert from 'node:assert/strict';
import { test } from 'node:test';
import { devEnginesWithNpmRange, packageManagerField } from '../scripts/package-manager-field.mjs';

test('keeps an exact npm packageManager field', () => {
  assert.equal(packageManagerField({ packageManager: 'npm@10.8.0' }, '10.9.3'), 'npm@10.8.0');
});

test('replaces a range or tag, which turbo cannot parse, with the installed npm version', () => {
  assert.equal(packageManagerField({ packageManager: 'npm@latest' }, '10.9.3'), 'npm@10.9.3');
  assert.equal(packageManagerField({}, '10.9.3'), 'npm@10.9.3');
});

test('takes the exact version from devEngines.packageManager', () => {
  const pkg = { devEngines: { packageManager: { name: 'npm', version: '10.9.2' } } };
  assert.equal(packageManagerField(pkg, '10.9.3'), 'npm@10.9.2');
});

test('ignores a devEngines range', () => {
  const pkg = { devEngines: { packageManager: { name: 'npm', version: '>=10' } } };
  assert.equal(packageManagerField(pkg, '10.9.3'), 'npm@10.9.3');
});

test('an exact npm in devEngines becomes a same-major range, so another npm 11 still runs', () => {
  const devEngines = { runtime: { name: 'node', version: '>=24' }, packageManager: { name: 'npm', version: '11.13.0' } };
  assert.deepEqual(devEnginesWithNpmRange(devEngines), {
    runtime: { name: 'node', version: '>=24' },
    packageManager: { name: 'npm', version: '^11.13.0' },
  });
  assert.equal(devEngines.packageManager.version, '11.13.0', 'the input is not changed');
});

test('a devEngines range, a tag or another package manager is kept', () => {
  for (const devEngines of [
    { packageManager: { name: 'npm', version: '^11.13.0' } },
    { packageManager: { name: 'npm', version: '>=10' } },
    { packageManager: { name: 'pnpm', version: '10.0.0' } },
    { runtime: { name: 'node', version: '>=24' } },
  ]) {
    assert.deepEqual(devEnginesWithNpmRange(devEngines), devEngines);
  }
});

test('the exact packageManager field still comes from an exact devEngines version first', () => {
  const pkg = { devEngines: { packageManager: { name: 'npm', version: '11.13.0' } } };
  assert.equal(packageManagerField(pkg, '11.20.0'), 'npm@11.13.0');
  assert.deepEqual(devEnginesWithNpmRange(pkg.devEngines).packageManager.version, '^11.13.0');
});

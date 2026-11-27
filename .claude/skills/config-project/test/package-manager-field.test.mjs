import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packageManagerField } from '../scripts/package-manager-field.mjs';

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

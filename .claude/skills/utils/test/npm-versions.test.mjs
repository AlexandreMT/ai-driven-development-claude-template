import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareVersions, latestStableVersion, npmView } from '../npm-versions.mjs';

// Fake registry: `npm view <spec> <field> --json`
const REGISTRY = {
  prisma: { versions: ['7.9.0', '7.10.1', '8.0.0-rc.36'] },
  'ts-jest': { versions: ['29.4.14', '29.4.15'], peerDependencies: { typescript: '>=4.3 <7', jest: '^29.0.0 || ^30.0.0' } },
  typescript: { versions: ['5.9.3', '6.0.3', '7.0.2', '7.1.0-beta'] },
  jest: { versions: ['29.7.0', '30.5.2'] },
  '@types/jest': { versions: ['30.0.0'] },
};
const RANGES = {
  'typescript@>=4.3 <7': ['5.9.3', '6.0.3'],
  'jest@^29.0.0 || ^30.0.0': ['29.7.0', '30.5.2'],
};
const view = async (spec, field) => {
  if (field === 'version') return RANGES[spec];
  const [, name, version] = spec.match(/^(@?[^@]+)(?:@(.+))?$/);
  const entry = REGISTRY[name];
  if (field === 'versions') return entry.versions;
  if (field === 'peerDependencies') {
    assert.equal(version, entry.versions.at(-1));
    return entry.peerDependencies;
  }
  throw new Error(`unexpected ${spec} ${field}`);
};

test('compares numeric versions', () => {
  assert.ok(compareVersions('7.10.1', '7.9.0') > 0);
  assert.ok(compareVersions('29.4.15', '30.0.0') < 0);
});

test('latest stable skips a prerelease on the latest tag', async () => {
  assert.equal(await latestStableVersion('prisma', { view }), '7.10.1');
});

test('latest stable within a range', async () => {
  assert.equal(await latestStableVersion('typescript', { range: '>=4.3 <7', view }), '6.0.3');
});

test('npm view answers undefined when no version matches a range', async () => {
  const noMatch = async () => {
    const error = new Error('Command failed');
    error.stdout = JSON.stringify({ error: { code: 'E404', summary: 'No match found for version >=99' } });
    throw error;
  };
  assert.equal(await npmView('typescript@>=99', 'version', { exec: noMatch }), undefined);
});

test('npm view still fails for a package the registry does not know', async () => {
  const notFound = async () => {
    const error = new Error('Command failed');
    error.stdout = JSON.stringify({ error: { code: 'E404', summary: 'Not Found - GET https://registry.npmjs.org/nope' } });
    throw error;
  };
  await assert.rejects(npmView('nope', 'versions', { exec: notFound }), /Command failed/);
});

test('npm view passes several fields at once', async () => {
  const calls = [];
  const exec = async (command, args) => (calls.push([command, ...args]), { stdout: '[{"version":"1.0.0"}]' });
  assert.deepEqual(await npmView('x@<2.0.0', ['version', 'peerDependencies'], { exec }), [{ version: '1.0.0' }]);
  assert.deepEqual(calls, [['npm', 'view', 'x@<2.0.0', 'version', 'peerDependencies', '--json']]);
});

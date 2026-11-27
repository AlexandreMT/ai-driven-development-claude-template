import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareVersions, latestStableVersion, resolveInstallSpecs } from '../npm-versions.mjs';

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

test('install specs follow the peer ranges of the package they are installed with', async () => {
  const { specs, notes } = await resolveInstallSpecs(['@types/jest', 'jest', 'ts-jest', 'typescript'], { peersOf: 'ts-jest', view });
  assert.deepEqual(specs, ['@types/jest@30.0.0', 'jest@30.5.2', 'ts-jest@29.4.15', 'typescript@6.0.3']);
  assert.deepEqual(notes, ['typescript 6.0.3: latest stable 7.0.2 is outside the ts-jest 29.4.15 peer range ">=4.3 <7"']);
});

test('without peers every package takes its latest stable version', async () => {
  const { specs, notes } = await resolveInstallSpecs(['prisma', 'typescript'], { view });
  assert.deepEqual(specs, ['prisma@7.10.1', 'typescript@7.0.2']);
  assert.deepEqual(notes, []);
});

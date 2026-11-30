import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const { backendDependencyRanges, databasePackages, installCommands } = createRequire(import.meta.url)('../scripts/init-prisma-backend.js');
// The decided table of /new-project's version check.
const DECIDED = { prisma: '7.10.1', pg: '8.23.1', dotenv: '18.0.10', tsx: '4.23.15' };
// The range each decided version is saved with: ^ at its latest release, exact below it.
const rangeOf = async (name) => (DECIDED[name] ? `^${DECIDED[name]}` : assert.fail(`unexpected lookup of ${name}`));

test('a fresh backend gets the decided version of each package', async () => {
  const r = await backendDependencyRanges({ dependencies: {}, devDependencies: {} }, { rangeOf });
  assert.deepEqual(r.dependencies, { '@prisma/client': '^7.10.1', '@prisma/adapter-pg': '^7.10.1', pg: '^8.23.1', dotenv: '^18.0.10' });
  assert.deepEqual(r.devDependencies, { prisma: '^7.10.1', tsx: '^4.23.15' });
  assert.deepEqual(r.added, {
    dependencies: ['@prisma/client@7.10.1', '@prisma/adapter-pg@7.10.1', 'pg@8.23.1', 'dotenv@18.0.10'],
    devDependencies: ['prisma@7.10.1', 'tsx@4.23.15'],
    exact: [],
  });
});

test('a decided version kept below its latest release is written and saved exact', async () => {
  const exactOf = async (name) => (name === 'prisma' || name === 'pg' ? DECIDED[name] : `^${DECIDED[name]}`);
  const r = await backendDependencyRanges({ dependencies: {}, devDependencies: {} }, { rangeOf: exactOf });
  assert.deepEqual(r.dependencies, { '@prisma/client': '7.10.1', '@prisma/adapter-pg': '7.10.1', pg: '8.23.1', dotenv: '^18.0.10' });
  assert.deepEqual(r.devDependencies, { prisma: '7.10.1', tsx: '^4.23.15' });
  assert.deepEqual(r.added.exact, ['@prisma/client@7.10.1', '@prisma/adapter-pg@7.10.1', 'pg@8.23.1', 'prisma@7.10.1']);
  assert.deepEqual(installCommands('@acme/backend', r.added), [
    ['install', '--workspace', '@acme/backend', 'dotenv@18.0.10'],
    ['install', '--workspace', '@acme/backend', '--save-exact', '@prisma/client@7.10.1', '@prisma/adapter-pg@7.10.1', 'pg@8.23.1'],
    ['install', '--save-dev', '--workspace', '@acme/backend', 'tsx@4.23.15'],
    ['install', '--save-dev', '--workspace', '@acme/backend', '--save-exact', 'prisma@7.10.1'],
  ]);
});

test('declared ranges are kept and the prisma packages follow the declared one', async () => {
  const lookups = [];
  const r = await backendDependencyRanges(
    { dependencies: { '@prisma/client': '^7.4.2', dotenv: '^17.2.3', pg: '^8.16.3' }, devDependencies: { tsx: '^4.21.0' } },
    { rangeOf: async (name) => (lookups.push(name), `^${DECIDED[name]}`) },
  );
  assert.deepEqual(r.dependencies, { '@prisma/client': '^7.4.2', '@prisma/adapter-pg': '^7.4.2', pg: '^8.16.3', dotenv: '^17.2.3' });
  assert.deepEqual(r.devDependencies, { prisma: '^7.4.2', tsx: '^4.21.0' });
  assert.deepEqual(r.added, { dependencies: ['@prisma/adapter-pg@^7.4.2'], devDependencies: ['prisma@^7.4.2'], exact: [] });
  assert.deepEqual(lookups, []);
});

test('an explicit prisma version wins, kept exact when it is exact', async () => {
  const r = await backendDependencyRanges({ dependencies: {}, devDependencies: {} }, { rangeOf, prismaVersion: '7.9.0' });
  assert.equal(r.dependencies['@prisma/client'], '7.9.0');
  assert.equal(r.devDependencies.prisma, '7.9.0');
  assert.deepEqual(r.added.devDependencies, ['prisma@7.9.0', 'tsx@4.23.15']);
  assert.deepEqual(r.added.exact, ['@prisma/client@7.9.0', '@prisma/adapter-pg@7.9.0', 'prisma@7.9.0']);
  const ranged = await backendDependencyRanges({ dependencies: {}, devDependencies: {} }, { rangeOf, prismaVersion: '^7.9.0' });
  assert.equal(ranged.devDependencies.prisma, '^7.9.0');
  assert.deepEqual(ranged.added.exact, []);
});

test('missing prisma packages follow a declared exact prisma version exactly', async () => {
  const r = await backendDependencyRanges({ dependencies: { '@prisma/client': '7.4.2' }, devDependencies: {} }, { rangeOf });
  assert.deepEqual(r.dependencies, { '@prisma/client': '7.4.2', '@prisma/adapter-pg': '7.4.2', pg: '^8.23.1', dotenv: '^18.0.10' });
  assert.equal(r.devDependencies.prisma, '7.4.2');
  assert.deepEqual(r.added.exact, ['@prisma/adapter-pg@7.4.2', 'prisma@7.4.2']);
});

test('a missing decided version fails instead of guessing', async () => {
  const none = async (name) => {
    throw new Error(`${name} has no decided version; run /new-project`);
  };
  await assert.rejects(backendDependencyRanges({}, { rangeOf: none }), /prisma has no decided version; run \/new-project/);
});

test('the install names the packages it added at their decided version', () => {
  assert.deepEqual(installCommands('@acme/backend', { dependencies: ['pg@8.23.1'], devDependencies: ['tsx@4.23.15'] }), [
    ['install', '--workspace', '@acme/backend', 'pg@8.23.1'],
    ['install', '--save-dev', '--workspace', '@acme/backend', 'tsx@4.23.15'],
  ]);
  assert.deepEqual(installCommands('@acme/backend', { dependencies: [], devDependencies: [] }), [['install', '--workspace', '@acme/backend']]);
});

test('the three prisma packages are the ones that share a version', () => {
  assert.deepEqual(databasePackages().prisma.sort(), ['@prisma/adapter-pg', '@prisma/client', 'prisma']);
});

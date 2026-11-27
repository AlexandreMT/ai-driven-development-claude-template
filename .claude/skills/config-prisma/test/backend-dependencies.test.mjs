import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const { backendDependencyRanges } = createRequire(import.meta.url)('../scripts/init-prisma-backend.js');
const LATEST = { prisma: '7.10.1', pg: '8.23.1', dotenv: '18.0.10', tsx: '4.23.15' };
const latestStable = async (name) => LATEST[name] ?? assert.fail(`unexpected lookup of ${name}`);

test('a fresh backend gets the latest stable release of each package', async () => {
  const r = await backendDependencyRanges({ dependencies: {}, devDependencies: {} }, { latestStable });
  assert.deepEqual(r.dependencies, { '@prisma/client': '^7.10.1', '@prisma/adapter-pg': '^7.10.1', pg: '^8.23.1', dotenv: '^18.0.10' });
  assert.deepEqual(r.devDependencies, { prisma: '^7.10.1', tsx: '^4.23.15' });
});

test('declared ranges are kept and the prisma packages follow the declared one', async () => {
  const lookups = [];
  const r = await backendDependencyRanges(
    { dependencies: { '@prisma/client': '^7.4.2', dotenv: '^17.2.3', pg: '^8.16.3' }, devDependencies: { tsx: '^4.21.0' } },
    { latestStable: async (name) => (lookups.push(name), LATEST[name]) },
  );
  assert.deepEqual(r.dependencies, { '@prisma/client': '^7.4.2', '@prisma/adapter-pg': '^7.4.2', pg: '^8.16.3', dotenv: '^17.2.3' });
  assert.deepEqual(r.devDependencies, { prisma: '^7.4.2', tsx: '^4.21.0' });
  assert.deepEqual(lookups, []);
});

test('an explicit prisma version wins', async () => {
  const r = await backendDependencyRanges({ dependencies: {}, devDependencies: {} }, { latestStable, prismaVersion: '7.9.0' });
  assert.equal(r.dependencies['@prisma/client'], '^7.9.0');
  assert.equal(r.devDependencies.prisma, '^7.9.0');
});

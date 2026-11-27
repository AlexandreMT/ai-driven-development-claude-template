import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import net from 'node:net';
import test from 'node:test';

const { findFreePort, isPortFree, resolveDatabasePort } = createRequire(import.meta.url)('../scripts/init-prisma-backend.js');

const listen = (host) =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen({ port: 0, host }, () => resolve(server));
  });

test('a port another process listens on is not free', async () => {
  const server = await listen('0.0.0.0');
  try {
    const { port } = server.address();
    assert.equal(await isPortFree(port), false);
    const next = await findFreePort(port);
    assert.ok(next > port);
    assert.equal(await isPortFree(next), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('5432 first, else the next free port', async () => {
  const taken = new Set([5432, 5433]);
  const isFree = async (port) => !taken.has(port);
  assert.equal(await findFreePort(5432, { isFree }), 5434);
  assert.equal(await findFreePort(5432, { isFree: async () => true }), 5432);
  await assert.rejects(findFreePort(5432, { isFree: async () => false, limit: 3 }), /No free port for Postgres between 5432 and 5434/);
});

test('a re-run keeps the port of an existing DATABASE_URL, then of an existing compose file', async () => {
  const isFree = async () => assert.fail('must not probe');
  assert.deepEqual(
    await resolveDatabasePort({ envUrl: 'postgresql://docker:docker@localhost:5440/docker?schema=public', composeText: "ports:\n  - '5441:5432'\n", isFree }),
    { port: '5440', source: 'env' },
  );
  assert.deepEqual(await resolveDatabasePort({ envUrl: '', composeText: "    ports:\n      - '5441:5432'\n", isFree }), { port: '5441', source: 'compose' });
});

test('a new project probes for a free port starting at 5432', async () => {
  assert.deepEqual(await resolveDatabasePort({ envUrl: '', composeText: '', isFree: async (port) => port !== 5432 }), { port: '5433', source: 'free' });
});

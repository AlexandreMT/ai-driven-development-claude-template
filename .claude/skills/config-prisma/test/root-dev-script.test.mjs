import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const { withDatabaseStart } = createRequire(import.meta.url)('../scripts/init-prisma-backend.js');

test('root dev starts the database before turbo', () => {
  assert.equal(withDatabaseStart('turbo run dev'), 'npm --workspace apps/backend run db:start && turbo run dev');
});

test('a missing root dev script gets the turbo default', () => {
  assert.equal(withDatabaseStart(undefined), 'npm --workspace apps/backend run db:start && turbo run dev');
});

test('re-running keeps a dev script that already starts the database', () => {
  const once = withDatabaseStart('turbo run dev');
  assert.equal(withDatabaseStart(once), once);
});

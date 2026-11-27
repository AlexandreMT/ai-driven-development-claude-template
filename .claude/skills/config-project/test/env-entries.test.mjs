import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildEnvEntries } from '../scripts/env-entries.mjs';

const base = { frontendPort: 3000, backendPort: 4000, frontendApiUrlEnvVar: 'NEXT_PUBLIC_API_URL', backendPortEnvVar: 'PORT' };

test('jwt adds a random secret to .env and a placeholder to .env.example', () => {
  const e = buildEnvEntries({ ...base, auth: 'jwt' });
  assert.match(e.backend.JWT_SECRET, /^"[0-9a-f]{64}"$/);
  assert.equal(e.backendExample.JWT_SECRET, '"YOUR_SECRET_HERE"');
  assert.equal(e.frontend.NEXT_PUBLIC_API_URL, 'http://localhost:4000');
});

test('none writes no JWT_SECRET at all', () => {
  const e = buildEnvEntries({ ...base, auth: 'none' });
  assert.equal('JWT_SECRET' in e.backend, false);
  assert.equal('JWT_SECRET' in e.backendExample, false);
  assert.equal(e.backend.DATABASE_URL, '"postgresql://docker:docker@localhost:5432/docker?schema=public"');
});

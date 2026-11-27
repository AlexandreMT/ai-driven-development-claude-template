import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildEnvEntries, upsertEnvContent, KEEP_EXISTING_ENV_KEYS } from '../scripts/env-entries.mjs';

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
});

test('DATABASE_URL is left to config-prisma, which picks the database host port', () => {
  for (const auth of ['jwt', 'none']) {
    const e = buildEnvEntries({ ...base, auth });
    assert.equal('DATABASE_URL' in e.backend, false);
    assert.equal('DATABASE_URL' in e.backendExample, false);
  }
});

test('re-running keeps an existing JWT_SECRET but still refreshes other keys', () => {
  const first = upsertEnvContent('', buildEnvEntries({ ...base, auth: 'jwt' }).backend, { keepExisting: KEEP_EXISTING_ENV_KEYS });
  const secret = first.match(/^JWT_SECRET=.*$/m)[0];
  const second = upsertEnvContent(
    first.replace('PORT=4000', 'PORT=1'),
    buildEnvEntries({ ...base, auth: 'jwt' }).backend,
    { keepExisting: KEEP_EXISTING_ENV_KEYS },
  );
  assert.equal(second.match(/^JWT_SECRET=.*$/m)[0], secret);
  assert.match(second, /^PORT=4000$/m);
});

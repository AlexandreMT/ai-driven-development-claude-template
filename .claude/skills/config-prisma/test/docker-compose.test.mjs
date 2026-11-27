import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const { renderDockerCompose } = createRequire(import.meta.url)('../scripts/init-prisma-backend.js');
const dbConfig = { user: 'docker', password: 'docker', database: 'docker', port: '5432' };

test('container is named after the project', () => {
  const yml = renderDockerCompose(dbConfig, 'literaclubs');
  assert.match(yml, /container_name: literaclubs-postgres/);
  assert.doesNotMatch(yml, /app-db-postgres/);
});

test('compose project is named after the project, not the apps/backend folder', () => {
  // Without it every generated project shares the compose project "backend" and its volume.
  const yml = renderDockerCompose(dbConfig, 'literaclubs');
  assert.match(yml, /^name: literaclubs$/m);
});

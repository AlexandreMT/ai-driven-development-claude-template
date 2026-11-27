import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const { renderDockerCompose } = createRequire(import.meta.url)('../scripts/init-prisma-backend.js');

test('container is named after the project', () => {
  const yml = renderDockerCompose(
    { user: 'docker', password: 'docker', database: 'docker', port: '5432' },
    'literaclubs-postgres',
  );
  assert.match(yml, /container_name: literaclubs-postgres/);
  assert.doesNotMatch(yml, /app-db-postgres/);
});

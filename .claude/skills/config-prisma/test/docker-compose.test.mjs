import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const { renderDockerCompose, composeImage, latestPostgresImage, resolvePostgresImage } = createRequire(import.meta.url)(
  '../scripts/init-prisma-backend.js',
);
const dbConfig = { user: 'docker', password: 'docker', database: 'docker', port: '5432' };
const IMAGE = 'postgres:18-alpine';

test('container is named after the project', () => {
  const yml = renderDockerCompose(dbConfig, 'literaclubs', IMAGE);
  assert.match(yml, /container_name: literaclubs-postgres/);
  assert.doesNotMatch(yml, /app-db-postgres/);
});

test('compose project is named after the project, not the apps/backend folder', () => {
  // Without it every generated project shares the compose project "backend" and its volume.
  const yml = renderDockerCompose(dbConfig, 'literaclubs', IMAGE);
  assert.match(yml, /^name: literaclubs$/m);
});

test('the image tag is passed in, never hard-coded', () => {
  assert.match(renderDockerCompose(dbConfig, 'literaclubs', 'postgres:21-alpine'), /^    image: postgres:21-alpine$/m);
});

test('reads the image of an existing compose file', () => {
  assert.equal(composeImage(renderDockerCompose(dbConfig, 'literaclubs', 'postgres:17-alpine')), 'postgres:17-alpine');
  assert.equal(composeImage('services: {}\n'), undefined);
});

test('latest image: pulls postgres:alpine and pins its major', async () => {
  const calls = [];
  const exec = async (command, args) => {
    calls.push([command, ...args].join(' '));
    return args[0] === 'image' ? 'PATH=/usr/bin\nPG_MAJOR=18\nPG_VERSION=18.1\n' : '';
  };
  assert.equal(await latestPostgresImage(exec), 'postgres:18-alpine');
  assert.equal(calls[0], 'docker pull postgres:alpine');
  assert.match(calls[1], /^docker image inspect postgres:alpine --format /);
});

test('latest image fails clearly when Docker is unreachable', async () => {
  const exec = async () => {
    throw new Error('Cannot connect to the Docker daemon');
  };
  await assert.rejects(latestPostgresImage(exec), /Docker is not reachable.*Cannot connect to the Docker daemon/);
});

test('re-run keeps the image of an existing compose file', async () => {
  const existing = renderDockerCompose(dbConfig, 'literaclubs', 'postgres:16-alpine');
  const exec = async () => assert.fail('must not query Docker');
  assert.equal(await resolvePostgresImage(existing, exec), 'postgres:16-alpine');
});

test('the data volume follows the layout of the image major', () => {
  assert.match(renderDockerCompose(dbConfig, 'literaclubs', 'postgres:18-alpine'), /- postgres_data:\/var\/lib\/postgresql$/m);
  assert.match(renderDockerCompose(dbConfig, 'literaclubs', 'postgres:17-alpine'), /- postgres_data:\/var\/lib\/postgresql\/data$/m);
});

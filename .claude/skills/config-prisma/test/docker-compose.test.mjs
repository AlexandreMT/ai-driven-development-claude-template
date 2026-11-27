import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const { renderDockerCompose, composeImage, composeHostPort, latestPostgresImage, resolvePostgresImage, BACKEND_SCRIPTS } = createRequire(import.meta.url)(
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

test('latest image: reads the major from the registry without pulling into the local postgres:alpine tag', async () => {
  const calls = [];
  const config = (major) => ({ config: { Env: ['PATH=/usr/bin', `PG_MAJOR=${major}`, `PG_VERSION=${major}.1`] } });
  const exec = async (command, args) => {
    calls.push([command, ...args].join(' '));
    return JSON.stringify({ 'linux/amd64': config(18), 'linux/arm64': config(18) });
  };
  assert.equal(await latestPostgresImage(exec), 'postgres:18-alpine');
  assert.deepEqual(calls, ['docker buildx imagetools inspect postgres:alpine --format {{json .Image}}']);
  assert.ok(calls.every((call) => !/docker (pull|image|tag)/.test(call)));

  const single = async () => JSON.stringify(config(19));
  assert.equal(await latestPostgresImage(single), 'postgres:19-alpine');
});

test('latest image fails clearly when the registry answer has no PG_MAJOR', async () => {
  await assert.rejects(latestPostgresImage(async () => '{}'), /Cannot read PG_MAJOR/);
  await assert.rejects(latestPostgresImage(async () => 'not json'), /Cannot read PG_MAJOR/);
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

test('the host side of the port mapping is the chosen port; the container side stays 5432', () => {
  const yml = renderDockerCompose({ ...dbConfig, port: '5434' }, 'literaclubs', IMAGE);
  assert.match(yml, /- '5434:5432'/);
  assert.equal(composeHostPort(yml), '5434');
  assert.equal(composeHostPort('services: {}\n'), undefined);
});

test('db:start waits until Postgres is healthy', () => {
  assert.equal(BACKEND_SCRIPTS['db:start'], 'docker compose up -d --wait postgres');
});

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import apply from '../scripts/apply.js';

const { ensureDependencies, isTemplateE2eSpec, planSharedBackendAssets, requiredBackendDependencies, writeE2eSpec } = apply;
const skillDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const scriptPath = join(skillDir, 'scripts', 'apply.js');
const readAsset = (name) => readFile(join(skillDir, 'assets', 'apps', 'backend', 'src', 'shared', name), 'utf8');

test('none copies only the error layer and a plain module', () => {
  const to = planSharedBackendAssets('none').map((a) => a.to).sort();
  assert.deepEqual(to, [
    'errors/api-error-response.type.ts',
    'errors/api-exception.filter.ts',
    'errors/index.ts',
    'shared.module.ts',
  ]);
});

test('jwt copies auth, decorators, types and the jwt module', () => {
  const plan = planSharedBackendAssets('jwt');
  assert.ok(plan.some((a) => a.to === 'auth/jwt.strategy.ts'));
  assert.ok(plan.some((a) => a.to === 'decorators/public.decorator.ts'));
  assert.ok(plan.some((a) => a.to === 'types/jwt-payload.type.ts'));
  assert.deepEqual(plan.find((a) => a.to === 'shared.module.ts').from, 'shared.module.jwt.ts');
});

test('none needs no passport or jwt dependency', () => {
  assert.deepEqual(requiredBackendDependencies('none'), ['@nestjs/config']);
});

test('jwt needs the passport stack', () => {
  assert.deepEqual(requiredBackendDependencies('jwt'), [
    '@nestjs/config', '@nestjs/jwt', '@nestjs/passport', 'passport', 'passport-jwt',
  ]);
});

test('jwt module registers the guard globally', async () => {
  assert.match(await readAsset('shared.module.jwt.ts'), /provide: APP_GUARD,\s*useClass: JwtGuard/);
});

test('none module is global and carries no jwt code', async () => {
  const source = await readAsset('shared.module.none.ts');
  assert.match(source, /@Global\(\)/);
  assert.match(source, /ConfigModule\.forRoot\(\{ isGlobal: true \}\)/);
  assert.doesNotMatch(source, /jwt|passport/i);
});

test('the guard honors @Public()', async () => {
  assert.match(await readAsset('auth/jwt.guard.ts'), /getAllAndOverride<boolean>\(PUBLIC_ROUTE/);
});

test('script has no hard-coded app or package paths', async () => {
  assert.doesNotMatch(await readFile(scriptPath, 'utf8'), /'apps\/backend|'packages\/shared/);
});

async function backendFixture(pkg, decided) {
  const rootDir = await mkdtemp(join(os.tmpdir(), 'shared-backend-'));
  const write = async (file, value) => {
    await mkdir(dirname(join(rootDir, file)), { recursive: true });
    await writeFile(join(rootDir, file), JSON.stringify(value));
  };
  await write('apps/backend/package.json', pkg);
  // @nestjs/jwt is kept below its latest release.
  if (decided) await write('.claude/skills/.env/version-check.json', { resolved: { ...decided, '@nestjs/jwt': '12.0.0' }, conflicts: [], decisions: {}, decided });
  return rootDir;
}

const DECIDED = {
  '@nestjs/config': '4.0.4',
  '@nestjs/jwt': '11.0.2',
  '@nestjs/passport': '11.0.5',
  passport: '0.7.0',
  'passport-jwt': '4.0.1',
  '@types/passport-jwt': '4.0.1',
};

test('missing packages are installed at their decided version', async () => {
  const rootDir = await backendFixture({ name: '@acme/backend', dependencies: { passport: '^0.7.0' } }, DECIDED);
  try {
    const calls = [];
    await ensureDependencies({ rootDir, backendAppPath: 'apps/backend', auth: 'jwt', run: async (argv) => calls.push(argv.join(' ')) });
    assert.deepEqual(calls, [
      'npm install --workspace @acme/backend @nestjs/config@4.0.4 @nestjs/passport@11.0.5 passport-jwt@4.0.1',
      'npm install --workspace @acme/backend --save-exact @nestjs/jwt@11.0.2',
      'npm install --save-dev --workspace @acme/backend @types/passport-jwt@4.0.1',
    ]);
  } finally {
    await rm(rootDir, { recursive: true, force: true });
  }
});

test('without a decided table the install fails instead of guessing', async () => {
  const rootDir = await backendFixture({ name: '@acme/backend' });
  try {
    await assert.rejects(
      ensureDependencies({ rootDir, backendAppPath: 'apps/backend', auth: 'none', run: async () => {} }),
      /@nestjs\/config has no decided version; run \/new-project/,
    );
  } finally {
    await rm(rootDir, { recursive: true, force: true });
  }
});

test('jwt assets read JWT_SECRET only through the shared check, with no default secret', async () => {
  for (const name of ['auth/jwt.strategy.ts', 'shared.module.jwt.ts']) {
    const source = await readAsset(name);
    assert.match(source, /readJwtSecret\(configService\)/, name);
    assert.doesNotMatch(source, /getOrThrow/, name);
    assert.doesNotMatch(source, /'JWT_SECRET'/, name);
  }
});

test('the shared check rejects a missing, empty or short JWT_SECRET and says how to fix it', async () => {
  const source = await readAsset('auth/jwt-secret.config.ts');
  assert.match(source, /configService\.get<string>\('JWT_SECRET'\)/);
  assert.match(source, /MIN_JWT_SECRET_LENGTH = 32/);
  assert.match(source, /secret\.length < MIN_JWT_SECRET_LENGTH/);
  assert.match(source, /apps\/backend\/\.env/);
  assert.match(source, /openssl rand -hex 32/);
  assert.doesNotMatch(source, /\?\?|\|\|\s*['"`]/, 'no default secret');
});

test('only jwt copies the shared check, and the barrel exports it', async () => {
  assert.ok(planSharedBackendAssets('jwt').some((a) => a.to === 'auth/jwt-secret.config.ts'));
  assert.ok(!planSharedBackendAssets('none').some((a) => a.to.includes('jwt-secret')));
  assert.match(await readAsset('auth/index.ts'), /export \* from '\.\/jwt-secret\.config'/);
});

const NEST_SAMPLE_E2E = `it('/ (GET)', () => {
  return request(app.getHttpServer())
    .get('/')
    .expect(200)
    .expect('Hello World!');
});
`;

test('with jwt, the template e2e sample is replaced by a spec that sends a JWT', async () => {
  const rootDir = await mkdtemp(join(os.tmpdir(), 'shared-backend-e2e-'));
  try {
    const spec = join(rootDir, 'apps/backend/test/app.e2e-spec.ts');
    await mkdir(dirname(spec), { recursive: true });
    await writeFile(spec, NEST_SAMPLE_E2E);
    const ctx = { rootDir, backendAppPath: 'apps/backend', force: false };

    writeE2eSpec(ctx, 'none');
    assert.equal(await readFile(spec, 'utf8'), NEST_SAMPLE_E2E);

    writeE2eSpec(ctx, 'jwt');
    const written = await readFile(spec, 'utf8');
    assert.match(written, /\.expect\(401\)/);
    assert.match(written, /app\.get\(JwtService\)\.sign\(/);
    assert.match(written, /Authorization', `Bearer \$\{token\}`/);
    assert.ok(!isTemplateE2eSpec(written));

    const changed = `${written}\n// project test\n`;
    await writeFile(spec, changed);
    writeE2eSpec(ctx, 'jwt');
    assert.equal(await readFile(spec, 'utf8'), changed, 'a spec the project changed is kept');
    writeE2eSpec({ ...ctx, force: true }, 'jwt');
    assert.equal(await readFile(spec, 'utf8'), written);
  } finally {
    await rm(rootDir, { recursive: true, force: true });
  }
});

test('the jwt e2e spec imports only files the jwt variant copies', async () => {
  const spec = await readFile(join(skillDir, 'assets', 'apps', 'backend', 'test', 'app.e2e-spec.jwt.ts'), 'utf8');
  const local = [...spec.matchAll(/from '\.\/\.\.\/src\/shared\/([^']+)'/g)].map((m) => `${m[1]}.ts`);
  const copied = planSharedBackendAssets('jwt').map((entry) => entry.to);
  assert.ok(local.length > 0);
  for (const file of local) assert.ok(copied.includes(file), `${file} is copied with jwt`);
  assert.ok(isTemplateE2eSpec(NEST_SAMPLE_E2E));
});

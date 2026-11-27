import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import apply from '../scripts/apply.js';

const { planSharedBackendAssets, requiredBackendDependencies } = apply;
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

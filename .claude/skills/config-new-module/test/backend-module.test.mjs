import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderBackendModuleFiles } from '../scripts/backend-module.mjs';

test('the backend module splits controller/ and provider/, with tests in controller/__tests__', () => {
  assert.deepEqual(Object.keys(renderBackendModuleFiles({ moduleName: 'project-tasks', auth: 'jwt' })).sort(), [
    'controller/__tests__/e2e/project-tasks.controller.e2e-spec.ts',
    'controller/__tests__/unit/project-tasks.controller.spec.ts',
    'controller/project-tasks.controller.ts',
    'controller/project-tasks.response.ts',
    'index.ts',
    'project-tasks.module.ts',
    'provider/project-tasks.prisma.ts',
  ]);
});

test('the controller documents its summary, success body and every error status it can answer', () => {
  const jwt = renderBackendModuleFiles({ moduleName: 'project-tasks', auth: 'jwt' })['controller/project-tasks.controller.ts'];
  assert.match(jwt, /@ApiTags\('project-tasks'\)\n@ApiBearerAuth\(\)\n@Controller\('project-tasks'\)/);
  assert.match(jwt, /@ApiOperation\(\{ summary: '/);
  assert.match(jwt, /@ApiOkResponse\(\{ type: ProjectTasksExampleResponse \}\)/);
  assert.match(jwt, /@ApiUnauthorizedResponse\(\{ type: ApiErrorResponse/);
  assert.match(jwt, /@ApiInternalServerErrorResponse\(\{ type: ApiErrorResponse/);
  assert.match(jwt, /from '\.\.\/\.\.\/\.\.\/shared\/errors'/);

  const none = renderBackendModuleFiles({ moduleName: 'project-tasks', auth: 'none' })['controller/project-tasks.controller.ts'];
  assert.doesNotMatch(none, /ApiBearerAuth|ApiUnauthorizedResponse/);
  assert.match(none, /@ApiInternalServerErrorResponse/);
});

test('the module imports its controller and adapter from their folders; e2e reaches src/ five levels up', () => {
  const files = renderBackendModuleFiles({ moduleName: 'billing', auth: 'jwt' });
  assert.match(files['billing.module.ts'], /from '\.\/controller\/billing\.controller'/);
  assert.match(files['billing.module.ts'], /from '\.\/provider\/billing\.prisma'/);
  assert.match(files['provider/billing.prisma.ts'], /from '\.\.\/\.\.\/\.\.\/db\/prisma\.service'/);
  const e2e = files['controller/__tests__/e2e/billing.controller.e2e-spec.ts'];
  assert.match(e2e, /from '\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/app\.module'/);
  assert.match(e2e, /\.expect\(401\)/);
  assert.doesNotMatch(renderBackendModuleFiles({ moduleName: 'billing', auth: 'none' })['controller/__tests__/e2e/billing.controller.e2e-spec.ts'], /JwtService|401/);
});

test('the e2e spec applies the /api/v1 prefix before init and calls the prefixed route', () => {
  for (const auth of ['jwt', 'none']) {
    const e2e = renderBackendModuleFiles({ moduleName: 'billing', auth })['controller/__tests__/e2e/billing.controller.e2e-spec.ts'];
    assert.match(e2e, /import \{ applyApiPrefix \} from '\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/shared\/http\/api-prefix\.config';/, auth);
    assert.match(e2e, /applyApiPrefix\(app\);\n\s*await app\.init\(\);/, auth);
    assert.match(e2e, /\.get\('\/api\/v1\/billing'\)/, auth);
    assert.doesNotMatch(e2e, /\.get\('\/billing'\)/, auth);
  }
});

test('an unknown auth answer fails instead of guessing', () => {
  assert.throws(() => renderBackendModuleFiles({ moduleName: 'billing', auth: 'oauth' }), /auth must be/);
});

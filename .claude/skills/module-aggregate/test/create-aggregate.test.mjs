import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { createAggregate, planAggregateFiles, renderConditionals } from '../scripts/create-aggregate.mjs';

let rootDir;

async function project({ auth = 'jwt' } = {}) {
  await mkdir(join(rootDir, '.claude/skills/.env'), { recursive: true });
  await writeFile(join(rootDir, '.claude/skills/.env/skills.config.json'), JSON.stringify({ defaults: { namespace: '@acme', auth } }));
  await mkdir(join(rootDir, 'packages/shared'), { recursive: true });
  await writeFile(join(rootDir, 'packages/shared/package.json'), JSON.stringify({ name: '@acme/shared' }));
  await mkdir(join(rootDir, 'modules/work/src'), { recursive: true });
  await writeFile(join(rootDir, 'modules/work/src/index.ts'), "export * from './get-module-name'\n");
}

const read = (file) => readFile(join(rootDir, 'modules/work/src/task-item', file), 'utf8');

beforeEach(async () => {
  rootDir = await mkdtemp(join(os.tmpdir(), 'module-aggregate-'));
});
afterEach(() => rm(rootDir, { recursive: true, force: true }));

test('conditional blocks keep only the lines of the project auth', () => {
  const template = ['a', '// if:auth=jwt', 'jwt', '// endif', '  // if:auth=none', 'none', '  // endif', 'b'].join('\n');
  assert.equal(renderConditionals(template, { auth: 'jwt' }), 'a\njwt\nb');
  assert.equal(renderConditionals(template, { auth: 'none' }), 'a\nnone\nb');
});

test('crud plans the query, four use cases and their tests under use-case/__tests__', () => {
  const outputs = planAggregateFiles('task', 'crud').files.map((f) => f.output);
  for (const file of [
    'provider/find-task-by-id.query.ts',
    'use-case/find-task-by-id.use-case.ts',
    'use-case/__tests__/unit/update-task.use-case.test.ts',
    'use-case/__tests__/mock/in-memory-task.repository.ts',
    'use-case/__tests__/mock/in-memory-find-task-by-id.query.ts',
  ]) assert.ok(outputs.includes(file), file);
  assert.equal(outputs.filter((f) => f.startsWith('use-case/__tests__/unit/')).length, 4);
});

test('example plans only the create use case and no query', () => {
  const outputs = planAggregateFiles('task', 'example').files.map((f) => f.output);
  assert.deepEqual(outputs.filter((f) => /use-case\/[^_]/.test(f) && f.endsWith('.use-case.ts')), ['use-case/create-task.use-case.ts']);
  assert.equal(outputs.some((f) => f.includes('.query.ts')), false);
});

test('jwt: the entity validates userId and the commands check ownership', async () => {
  await project({ auth: 'jwt' });
  await createAggregate({ rootDir, moduleName: 'work', aggregate: 'TaskItem', mode: 'crud' });

  const entity = await read('model/task-item.entity.ts');
  assert.match(entity, /static tryCreate\(props: TaskItemProps\): Result<TaskItem>/);
  assert.match(entity, /private constructor/);
  assert.match(entity, /userId: string/);
  const update = await read('use-case/update-task-item.use-case.ts');
  assert.match(update, /TASK_ITEM_NOT_FOUND: 'TASK_ITEM_NOT_FOUND'/);
  assert.match(update, /private ensureOwnedBy\(/);
  assert.doesNotMatch(update, /entity: TaskItem\b/, 'the input carries fields, not a ready entity');
  assert.match(await read('use-case/find-task-item-by-id.use-case.ts'), /findTaskItemByIdQuery: FindTaskItemByIdQuery/);
});

test('none: no userId, no ownership check and no leftover markers', async () => {
  await project({ auth: 'none' });
  const { written } = await createAggregate({ rootDir, moduleName: 'work', aggregate: 'task-item', mode: 'crud' });

  for (const file of written) {
    const content = await readFile(join(rootDir, file), 'utf8');
    assert.doesNotMatch(content, /userId|UNAUTHORIZED|ensureOwnedBy/, file);
    assert.doesNotMatch(content, /\/\/ (if:auth|endif)|__[A-Z_]+__/, file);
  }
});

test('barrels export production code only, and the module index gains the aggregate once', async () => {
  await project();
  await createAggregate({ rootDir, moduleName: 'work', aggregate: 'task-item', mode: 'crud' });

  assert.doesNotMatch(await read('use-case/index.ts'), /__tests__/);
  assert.match(await read('index.ts'), /export \* from '.\/dto'/);
  assert.match(await read('provider/index.ts'), /find-task-item-by-id.query/);
  const moduleIndex = await readFile(join(rootDir, 'modules/work/src/index.ts'), 'utf8');
  assert.equal(moduleIndex, "export * from './get-module-name'\n\nexport * from './task-item'\n");
});

test('refuses without a mode, an existing aggregate, or a missing module, before writing', async () => {
  await project();
  await assert.rejects(createAggregate({ rootDir, moduleName: 'work', aggregate: 'task' }), /--mode/);
  await assert.rejects(createAggregate({ rootDir, moduleName: 'missing', aggregate: 'task', mode: 'crud' }), /config-new-module/);
  await createAggregate({ rootDir, moduleName: 'work', aggregate: 'task', mode: 'example' });
  await assert.rejects(createAggregate({ rootDir, moduleName: 'work', aggregate: 'task', mode: 'crud' }), /already exists/);
});

test('fails without the auth answer instead of guessing', async () => {
  await project();
  await writeFile(join(rootDir, '.claude/skills/.env/skills.config.json'), JSON.stringify({ defaults: { namespace: '@acme' } }));
  await assert.rejects(createAggregate({ rootDir, moduleName: 'work', aggregate: 'task', mode: 'crud' }), /auth is not set/);
});

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PROJECT_GITIGNORE_LINES, withGitignoreLines } from '../scripts/project-gitignore.mjs';
import { applyBackendTestLayout, withUnitTestLayout, withWorkspaceJestScripts } from '../scripts/backend-scripts.mjs';
import { PROJECT_PRETTIERIGNORE_LINES } from '../scripts/project-prettierignore.mjs';
import { scaffoldIntoPlace } from '../scripts/scaffold-into-place.mjs';
import { patchTurboTasks } from '../scripts/turbo-tasks.mjs';

const scriptPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/project-init.mjs');
let rootDir;
let tempRoot;
beforeEach(async () => {
  rootDir = await mkdtemp(path.join(os.tmpdir(), 'project-files-'));
  tempRoot = await mkdtemp(path.join(os.tmpdir(), 'project-files-temp-'));
});
afterEach(async () => {
  await rm(rootDir, { recursive: true, force: true });
  await rm(tempRoot, { recursive: true, force: true });
});

const writeApp = async (parent, leaf) => {
  await mkdir(path.join(parent, leaf, 'src'), { recursive: true });
  await writeFile(path.join(parent, leaf, 'package.json'), '{"name":"app"}');
};

test('an app is scaffolded in a temp folder and moved into place', async () => {
  const target = path.join(rootDir, 'apps/frontend');
  let ranIn;
  await scaffoldIntoPlace({ targetDir: target, tempRoot, scaffold: async (parent, leaf) => {
    ranIn = parent;
    assert.equal(leaf, 'frontend');
    await writeApp(parent, leaf);
  } });
  assert.notEqual(path.dirname(target), ranIn);
  assert.equal(await readFile(path.join(target, 'package.json'), 'utf8'), '{"name":"app"}');
  assert.deepEqual(await readdir(tempRoot), []);
});

test('an interrupted scaffold leaves no partial app behind', async () => {
  const target = path.join(rootDir, 'apps/backend');
  await assert.rejects(
    scaffoldIntoPlace({ targetDir: target, tempRoot, scaffold: async (parent, leaf) => {
      await writeApp(parent, leaf);
      throw new Error('interrupted');
    } }),
    /interrupted/,
  );
  assert.equal(existsSync(target), false);
  assert.deepEqual(await readdir(tempRoot), []);
});

test('an empty target folder is replaced; a non-empty one is refused', async () => {
  const target = path.join(rootDir, 'apps/backend');
  await mkdir(target, { recursive: true });
  await scaffoldIntoPlace({ targetDir: target, tempRoot, scaffold: writeApp });
  assert.ok(existsSync(path.join(target, 'package.json')));
  await assert.rejects(scaffoldIntoPlace({ targetDir: target, tempRoot, scaffold: writeApp }), /already exists/);
});

test('a move across file systems copies through a staging folder next to the target', async () => {
  const target = path.join(rootDir, 'apps/frontend');
  let first = true;
  const rename = async (from, to) => {
    if (first) {
      first = false;
      throw Object.assign(new Error('cross-device link'), { code: 'EXDEV' });
    }
    const { rename: realRename } = await import('node:fs/promises');
    return realRename(from, to);
  };
  await scaffoldIntoPlace({ targetDir: target, tempRoot, scaffold: writeApp, rename });
  assert.ok(existsSync(path.join(target, 'package.json')));
  assert.deepEqual(await readdir(path.join(rootDir, 'apps')), ['frontend']);
});

test('turbo dev builds the workspace dependencies first and stays persistent and uncached', () => {
  const patched = patchTurboTasks({ tasks: { dev: { cache: false, persistent: true }, build: { dependsOn: ['^build'], outputs: ['.next/**'] } } });
  assert.deepEqual(patched.tasks.dev, { cache: false, persistent: true, dependsOn: ['^build'] });
  assert.deepEqual(patched.tasks.build.outputs, ['.next/**', 'dist/**']);
  assert.equal(patched.tasks.test.cache, false);
  assert.deepEqual(patchTurboTasks(patched), patched);
});

test('the project .gitignore keeps local secrets out of git', () => {
  assert.ok(PROJECT_GITIGNORE_LINES.includes('.mcp.json'));
  assert.ok(PROJECT_GITIGNORE_LINES.includes('.claude/settings.local.json'));
  assert.ok(PROJECT_GITIGNORE_LINES.includes('*.tsbuildinfo'));
  const next = withGitignoreLines('node_modules/\n.mcp.json\n', PROJECT_GITIGNORE_LINES);
  assert.equal(next.match(/^\.mcp\.json$/gm).length, 1);
  assert.match(next, /^\.claude\/settings\.local\.json$/m);
  assert.equal(withGitignoreLines(next, PROJECT_GITIGNORE_LINES), next);
});

test('the project .prettierignore skips the copied style sources and keeps existing lines', () => {
  assert.deepEqual(PROJECT_PRETTIERIGNORE_LINES, ['.docs/design-system/*/']);
  const next = withGitignoreLines('dist/\n', PROJECT_PRETTIERIGNORE_LINES);
  assert.equal(next, 'dist/\n.docs/design-system/*/\n');
  assert.equal(withGitignoreLines(next, PROJECT_PRETTIERIGNORE_LINES), next);
});

test('project-init reads the stored namespace, never a guessed one, and logs in English', async () => {
  const source = await readFile(scriptPath, 'utf8');
  assert.match(source, /requireProjectAnswer\(rootDir, 'namespace'\)/);
  assert.doesNotMatch(source, /resolveNamespace|--scope|@namespace/);
  assert.doesNotMatch(source, /atualizado|incrementalmente|porta\)/);
  assert.match(source, /syncLegacyPeerDeps\(rootDir, versions\)/);
  // A decided version kept below its latest release is saved exact.
  assert.match(source, /decidedInstallArgs\(rootDir, \[depName\]\)/);
});

test('the NestJS 12 Jest scripts run the hoisted jest with their node flags in NODE_OPTIONS', () => {
  const scripts = withWorkspaceJestScripts({
    test: 'node --experimental-vm-modules ./node_modules/jest/bin/jest.js',
    'test:e2e': 'node --experimental-vm-modules ./node_modules/jest/bin/jest.js --config ./test/jest-e2e.json',
    'test:debug':
      'node --inspect-brk --experimental-vm-modules -r tsconfig-paths/register -r ts-node/register node_modules/.bin/jest --runInBand',
    build: 'nest build',
    legacy: 'jest --watch',
  });
  assert.deepEqual(scripts, {
    test: "NODE_OPTIONS='--experimental-vm-modules' jest",
    'test:e2e': "NODE_OPTIONS='--experimental-vm-modules' jest --config ./test/jest-e2e.json",
    'test:debug': "NODE_OPTIONS='--inspect-brk --experimental-vm-modules' jest --runInBand",
    build: 'nest build',
    legacy: 'jest --watch',
  });
  assert.deepEqual(withWorkspaceJestScripts(scripts), scripts);
});

test('the backend template specs move into src/__tests__ and both Jest configs look only there', async () => {
  const backendDir = await mkdtemp(path.join(os.tmpdir(), 'backend-tests-'));
  try {
    await mkdir(path.join(backendDir, 'src'), { recursive: true });
    await mkdir(path.join(backendDir, 'test'), { recursive: true });
    await writeFile(path.join(backendDir, 'src/app.controller.spec.ts'), "import { AppController } from './app.controller';\nimport { AppService } from './app.service';\n");
    await writeFile(path.join(backendDir, 'test/app.e2e-spec.ts'), "import { AppModule } from './../src/app.module';\n");
    await writeFile(path.join(backendDir, 'test/jest-e2e.json'), JSON.stringify({ rootDir: '.', testRegex: '.e2e-spec.ts$', testEnvironment: 'node' }));

    const changed = await applyBackendTestLayout(backendDir);

    assert.equal(changed.length, 3);
    assert.equal(
      await readFile(path.join(backendDir, 'src/__tests__/unit/app.controller.spec.ts'), 'utf8'),
      "import { AppController } from '../../app.controller';\nimport { AppService } from '../../app.service';\n",
    );
    assert.equal(await readFile(path.join(backendDir, 'src/__tests__/e2e/app.e2e-spec.ts'), 'utf8'), "import { AppModule } from '../../app.module';\n");
    assert.equal(existsSync(path.join(backendDir, 'src/app.controller.spec.ts')), false);
    assert.equal(existsSync(path.join(backendDir, 'test/app.e2e-spec.ts')), false);
    const e2e = JSON.parse(await readFile(path.join(backendDir, 'test/jest-e2e.json'), 'utf8'));
    assert.deepEqual(e2e, { rootDir: '../src', testRegex: '/__tests__/e2e/.*\\.e2e-spec\\.ts$', testEnvironment: 'node' });
    assert.deepEqual(await applyBackendTestLayout(backendDir), [], 'a re-run changes nothing');
  } finally {
    await rm(backendDir, { recursive: true, force: true });
  }
});

test('the backend unit Jest config keeps its options and matches only __tests__/unit', () => {
  const jest = { rootDir: 'src', testRegex: '.*\\.spec\\.ts$', testEnvironment: 'node' };
  assert.deepEqual(withUnitTestLayout(jest), { rootDir: 'src', testRegex: '/__tests__/unit/.*\\.spec\\.ts$', testEnvironment: 'node' });
  assert.equal(withUnitTestLayout(undefined), undefined);
  const regex = new RegExp(withUnitTestLayout(jest).testRegex);
  assert.ok(regex.test('/p/src/modules/task/controller/__tests__/unit/task.controller.spec.ts'));
  assert.equal(regex.test('/p/src/modules/task/controller/__tests__/e2e/task.controller.e2e-spec.ts'), false);
});

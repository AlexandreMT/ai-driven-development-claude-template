import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { formatWrittenFiles, prettierBinary } from '../format-written-files.mjs';

const ROOT = path.join(path.sep, 'project');

function recorder() {
  const calls = [];
  return { calls, run: (binary, args, cwd) => calls.push({ binary, args, cwd }) };
}

test('runs the project Prettier on the written ts, tsx and md files only, once each', () => {
  const { calls, run } = recorder();
  const files = ['/project/a.ts', '/project/b.tsx', '/project/a.ts', '/project/c.json', '/project/d.css', '/project/e.md'];
  const formatted = formatWrittenFiles(ROOT, files, { exists: () => true, run, platform: 'linux' });
  assert.deepEqual(formatted, ['/project/a.ts', '/project/b.tsx', '/project/e.md']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].binary, path.join(ROOT, 'node_modules', '.bin', 'prettier'));
  assert.deepEqual(calls[0].args, ['--write', '--log-level', 'warn', ...formatted]);
  assert.equal(calls[0].cwd, ROOT);
});

test('does nothing when the project has no Prettier yet', () => {
  const { calls, run } = recorder();
  assert.deepEqual(formatWrittenFiles(ROOT, ['/project/a.ts'], { exists: () => false, run }), []);
  assert.equal(calls.length, 0);
});

test('does nothing when no written file is one npm run format covers', () => {
  const { calls, run } = recorder();
  assert.deepEqual(formatWrittenFiles(ROOT, ['/project/schema.prisma'], { exists: () => true, run }), []);
  assert.equal(calls.length, 0);
});

test('uses the .cmd shim on Windows', () => {
  assert.equal(prettierBinary(ROOT, 'win32'), path.join(ROOT, 'node_modules', '.bin', 'prettier.cmd'));
});

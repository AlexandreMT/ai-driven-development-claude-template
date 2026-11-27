import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { listLocaleFiles, setMessageIfMissing } from '../message-files.mjs';

async function tempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'message-files-'));
}

test('setMessageIfMissing adds nested keys and never overwrites', async () => {
  const dir = await tempDir();
  const file = path.join(dir, 'en.json');
  await fs.writeFile(file, '{"b":1,"navigation":{"sections":{"main":"Main"}},"a":2}\n');

  assert.equal(await setMessageIfMissing(file, 'navigation.items.tasks', 'Tasks'), true);
  assert.equal(await setMessageIfMissing(file, 'navigation.items.tasks', 'X'), false);

  const data = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(data.navigation.items.tasks, 'Tasks');
  assert.deepEqual(Object.keys(data), ['b', 'navigation', 'a']);
  assert.match(await fs.readFile(file, 'utf8'), /^\{\n {2}"b": 1,/);
});

test('setMessageIfMissing does not clobber a non-object parent', async () => {
  const dir = await tempDir();
  const file = path.join(dir, 'en.json');
  await fs.writeFile(file, '{"navigation":"flat"}\n');
  assert.equal(await setMessageIfMissing(file, 'navigation.items.tasks', 'Tasks'), false);
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).navigation, 'flat');
});

test('listLocaleFiles returns sorted locale codes, empty without messages dir', async () => {
  const dir = await tempDir();
  assert.deepEqual(await listLocaleFiles(dir), []);
  await fs.mkdir(path.join(dir, 'messages'));
  await fs.writeFile(path.join(dir, 'messages', 'pt-BR.json'), '{}');
  await fs.writeFile(path.join(dir, 'messages', 'en.json'), '{}');
  await fs.writeFile(path.join(dir, 'messages', 'notes.txt'), '');
  assert.deepEqual(await listLocaleFiles(dir), ['en', 'pt-BR']);
});

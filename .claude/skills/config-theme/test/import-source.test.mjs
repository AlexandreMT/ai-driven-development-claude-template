import assert from 'node:assert/strict';
import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { importStyleSource } from '../scripts/import-source.mjs';

let rootDir;
let outsideDir;
beforeEach(async () => {
  rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'import-source-'));
  outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'import-source-outside-'));
});
afterEach(async () => {
  await fs.rm(rootDir, { recursive: true, force: true });
  await fs.rm(outsideDir, { recursive: true, force: true });
});

const configPath = () => path.join(rootDir, '.claude/skills/.env/skills.config.json');
const writeConfig = async (theme) => {
  await fs.mkdir(path.dirname(configPath()), { recursive: true });
  await fs.writeFile(configPath(), JSON.stringify({ defaults: { displayName: 'Brand', theme } }, null, 2));
};
const storedTheme = async () => JSON.parse(await fs.readFile(configPath(), 'utf8')).defaults.theme;

test('a folder outside the project is copied into .docs/design-system and theme.source points there', async () => {
  const source = path.join(outsideDir, 'brand-style');
  await fs.mkdir(path.join(source, 'src'), { recursive: true });
  await fs.mkdir(path.join(source, 'node_modules', 'dep'), { recursive: true });
  await fs.writeFile(path.join(source, 'src', 'styles.css'), ':root { --primary: red; }');
  await fs.writeFile(path.join(source, '.DS_Store'), '');
  await writeConfig({ mode: 'source', source });

  const result = await importStyleSource({ rootDir });

  assert.deepEqual(result, { status: 'imported', source: '.docs/design-system/brand-style' });
  const copied = path.join(rootDir, '.docs/design-system/brand-style');
  assert.equal(await fs.readFile(path.join(copied, 'src', 'styles.css'), 'utf8'), ':root { --primary: red; }');
  assert.ok(!existsSync(path.join(copied, 'node_modules')));
  assert.ok(!existsSync(path.join(copied, '.DS_Store')));
  assert.ok(existsSync(path.join(source, 'src', 'styles.css')), 'the original stays');
  assert.deepEqual(await storedTheme(), { mode: 'source', source: '.docs/design-system/brand-style' });

  assert.deepEqual(await importStyleSource({ rootDir }), { status: 'already', source: '.docs/design-system/brand-style' });
});

test('an image file is copied as a file', async () => {
  const source = path.join(outsideDir, 'mockup.png');
  await fs.writeFile(source, 'png');
  await writeConfig({ mode: 'source', source });

  assert.deepEqual(await importStyleSource({ rootDir }), { status: 'imported', source: '.docs/design-system/mockup.png' });
  assert.equal(await fs.readFile(path.join(rootDir, '.docs/design-system/mockup.png'), 'utf8'), 'png');
});

test('a URL, a missing path or the default theme imports nothing and leaves the answers alone', async () => {
  for (const theme of [
    { mode: 'source', source: 'https://example.com/brand' },
    { mode: 'source', source: 'the colors of our old site' },
    { mode: 'default' },
  ]) {
    await writeConfig(theme);
    assert.equal((await importStyleSource({ rootDir })).status, 'skipped');
    assert.deepEqual(await storedTheme(), theme);
  }
  assert.ok(!existsSync(path.join(rootDir, '.docs')));
});

test('.docs/design-system itself is already in place: nothing is copied and theme.source stays', async () => {
  const designDir = path.join(rootDir, '.docs/design-system');
  await fs.mkdir(designDir, { recursive: true });
  await fs.writeFile(path.join(designDir, 'tokens.css'), ':root { --primary: red; }');
  const theme = { mode: 'source', source: '.docs/design-system' };
  await writeConfig(theme);

  assert.deepEqual(await importStyleSource({ rootDir }), { status: 'already', source: '.docs/design-system' });
  assert.deepEqual(await fs.readdir(designDir), ['tokens.css']);
  assert.deepEqual(await storedTheme(), theme);
});

test('a path inside .docs/design-system written another way is not copied, only normalized', async () => {
  await fs.mkdir(path.join(rootDir, '.docs/design-system/brand'), { recursive: true });
  for (const source of ['./.docs/design-system/', path.join(rootDir, '.docs/design-system/brand')]) {
    await writeConfig({ mode: 'source', source });
    const expected = source.endsWith('brand') ? '.docs/design-system/brand' : '.docs/design-system';

    assert.deepEqual(await importStyleSource({ rootDir }), { status: 'already', source: expected });
    assert.deepEqual(await storedTheme(), { mode: 'source', source: expected });
  }
  assert.deepEqual(await fs.readdir(path.join(rootDir, '.docs/design-system')), ['brand']);
});

test('a folder that holds .docs/design-system is refused instead of copied into itself', async () => {
  await fs.mkdir(path.join(rootDir, '.docs/design-system'), { recursive: true });
  for (const source of ['.docs', '.']) {
    await writeConfig({ mode: 'source', source });

    await assert.rejects(importStyleSource({ rootDir }), /holds \.docs\/design-system/);
    assert.deepEqual(await storedTheme(), { mode: 'source', source });
  }
  assert.deepEqual(await fs.readdir(path.join(rootDir, '.docs/design-system')), []);
});

test('a different item already at the target is refused', async () => {
  const source = path.join(outsideDir, 'brand-style');
  await fs.mkdir(source);
  await fs.mkdir(path.join(rootDir, '.docs/design-system/brand-style'), { recursive: true });
  await writeConfig({ mode: 'source', source });

  await assert.rejects(importStyleSource({ rootDir }), /\.docs\/design-system\/brand-style already exists/);
  assert.deepEqual(await storedTheme(), { mode: 'source', source });
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const kitRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const KIT_ONLY_SCRIPTS = ['scripts/kit-hygiene.test.mjs', 'scripts/smoke-test.mjs'];
const FORBIDDEN = /poupig|financ|money|\bcpf\b|\bBRL\b|credit.?card|cart[õo]es|transa[çc][õo]es|extrato|cash.?flow/i;
const FORBIDDEN_EXACT = /\bAccount\b|SaveAccount/; // case-sensitive: prose like "user account" stays allowed

const read = (file) => readFile(join(kitRoot, file), 'utf8');

// git ls-files --cached --others --exclude-standard, so new uncommitted files are scanned too
function kitFiles(root) {
  const output = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' });
  return output.split('\0').filter((file) => file && existsSync(join(root, file)));
}

test('no previous-project or finance vocabulary in the kit', async () => {
  for (const f of kitFiles(kitRoot)) {
    if (KIT_ONLY_SCRIPTS.includes(f)) continue;
    const text = await read(f);
    assert.doesNotMatch(text, FORBIDDEN, f);
    assert.doesNotMatch(text, FORBIDDEN_EXACT, f);
  }
});

test('kit config holds no project answers', async () => {
  const d = JSON.parse(await read('.claude/skills/.env/skills.config.json')).defaults;
  for (const k of ['namespace', 'displayName', 'locales', 'defaultLocale', 'auth', 'theme']) assert.equal(k in d, false, k);
});

test('kit has no root package.json and no .mcp.json', () => {
  assert.equal(existsSync(join(kitRoot, 'package.json')), false);
  assert.equal(existsSync(join(kitRoot, '.mcp.json')), false);
});

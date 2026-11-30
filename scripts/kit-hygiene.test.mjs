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

// R10: the kit never hard-codes a version; generated projects record what was resolved.
const PINNED_PACKAGE = /(?:^|[\s'"`(\[,])(@?[a-z0-9][\w.-]*(?:\/[\w.-]+)?)@([~^]?\d[^\s'"`)\],]*)/gm; // e.g. prettier@^3.7.4
const RANGE_LITERAL = /['"`][~^]\d+(?:\.\d+)*['"`]/; // e.g. '^30.2.0' written into a package.json
const POSTGRES_TAG = /postgres:\d/;
const isKitScript = (f) =>
  /^\.claude\/skills\/[^/]+\/scripts\//.test(f) || /^\.claude\/skills\/utils\/[^/]+\.m?js$/.test(f) || (f.startsWith('scripts/') && f !== 'scripts/kit-hygiene.test.mjs');

test('kit scripts pass no pinned versions to installs and write no version ranges', async () => {
  const scripts = kitFiles(kitRoot).filter(isKitScript);
  assert.ok(scripts.length > 10, 'kit scripts found');
  for (const f of scripts) {
    const text = await read(f);
    const pinned = [...text.matchAll(PINNED_PACKAGE)].map((m) => `${m[1]}@${m[2]}`);
    assert.deepEqual(pinned, [], `${f}: no version literal; install through decidedInstallArgs or projectInstallArgs`);
    assert.doesNotMatch(text, RANGE_LITERAL, f);
    assert.doesNotMatch(text, POSTGRES_TAG, `${f}: resolve the Postgres image at generation time`);
  }
});

// One resolution path: the version check resolves versions; installs read its decided table.
test('only the version check resolves versions from the registry', async () => {
  const allowed = ['.claude/skills/utils/version-check.mjs', '.claude/skills/utils/npm-versions.mjs'];
  for (const f of kitFiles(kitRoot).filter(isKitScript)) {
    if (allowed.includes(f)) continue;
    assert.doesNotMatch(await read(f), /npm-versions\.mjs|['"]view['"]/, `${f}: install with decidedInstallArgs from utils/version-check.mjs`);
  }
});

test('asset package.json files declare no dependency versions', async () => {
  const manifests = kitFiles(kitRoot).filter((f) => /^\.claude\/skills\/[^/]+\/assets\/(?:.*\/)?package\.json$/.test(f));
  assert.ok(manifests.length > 0, 'asset package.json files found');
  for (const f of manifests) {
    const pkg = JSON.parse(await read(f));
    for (const group of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
      for (const [name, range] of Object.entries(pkg[group] ?? {})) {
        assert.equal(range, '*', `${f}: ${group}.${name} must not pin "${range}"`);
      }
    }
  }
});

test('kit config holds no project answers', async () => {
  const d = JSON.parse(await read('.claude/skills/.env/skills.config.json')).defaults;
  for (const k of ['namespace', 'displayName', 'locales', 'defaultLocale', 'auth', 'theme']) assert.equal(k in d, false, k);
});

test('kit holds no version table; each generated project commits its own', () => {
  assert.equal(kitFiles(kitRoot).includes('.claude/skills/.env/version-check.json'), false);
});

test('kit has no root package.json and no .mcp.json', () => {
  assert.equal(existsSync(join(kitRoot, 'package.json')), false);
  assert.equal(existsSync(join(kitRoot, '.mcp.json')), false);
});

// Code and its log lines are English; only message files hold UI text in other languages.
const PORTUGUESE_LOG = /\b(atualizad[oa]s?|inalterad[oa]|altera[cç](?:ao|ão|oes|ões)|incrementalmente|nenhuma|porta)\b/i;
test('kit scripts log in English', async () => {
  for (const f of kitFiles(kitRoot).filter(isKitScript)) {
    assert.doesNotMatch(await read(f), PORTUGUESE_LOG, f);
  }
});

// `sed -i ''` is BSD-only and `sed -i` alone GNU-only: kit commands work on macOS and Linux.
test('kit docs and scripts use no in-place sed', async () => {
  for (const f of kitFiles(kitRoot)) {
    if (f === 'scripts/kit-hygiene.test.mjs' || !/\.(md|mjs|js|tpl)$/.test(f)) continue;
    assert.doesNotMatch(await read(f), /\bsed -i\b/, f);
  }
});

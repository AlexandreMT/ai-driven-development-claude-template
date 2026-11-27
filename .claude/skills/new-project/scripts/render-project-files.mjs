#!/usr/bin/env node
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readProjectAnswers, validateAnswers } from '../../utils/project-answers.mjs';

const TEMPLATES = [
  { from: 'CLAUDE.md.tpl', to: 'CLAUDE.md', json: false },
  { from: 'README.project.md.tpl', to: 'README.md', json: false },
  { from: '.claude/launch.json.tpl', to: '.claude/launch.json', json: true },
];
const KIT_ONLY_FILES = ['scripts/smoke-test.mjs', 'scripts/kit-hygiene.test.mjs'];
const AUTH_RULE = '.claude/rules/backend/controller-auth.md';
const CONDITIONAL_BLOCK = /<!-- if:auth=(\w+) -->\n?([\s\S]*?)<!-- endif -->\n?/g;

function renderText(text, answers, { json }) {
  const escape = (value) => (json ? JSON.stringify(value).slice(1, -1) : value);
  const values = {
    __NAMESPACE__: answers.namespace,
    __DISPLAY_NAME__: answers.displayName,
    __LOCALES__: answers.locales.join(', '),
    __DEFAULT_LOCALE__: answers.defaultLocale,
    __AUTH__: answers.auth,
  };
  return text
    .replace(CONDITIONAL_BLOCK, (_, auth, body) => (auth === answers.auth ? body : ''))
    .replace(/__[A-Z_]+__/g, (placeholder) => (placeholder in values ? escape(values[placeholder]) : placeholder));
}

async function listMarkdownFiles(dir) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listMarkdownFiles(full)));
    else if (entry.name.endsWith('.md')) files.push(full);
  }
  return files;
}

const toPosix = (rootDir, file) => path.relative(rootDir, file).split(path.sep).join('/');

async function removeIfExists(rootDir, relativePath, removed) {
  const full = path.join(rootDir, relativePath);
  if (!existsSync(full)) return;
  await fs.rm(full, { force: true });
  removed.push(relativePath);
}

export async function renderProjectFiles({ rootDir, answers }) {
  const written = [];
  const removed = [];

  if (answers.auth === 'none') await removeIfExists(rootDir, AUTH_RULE, removed);

  for (const file of await listMarkdownFiles(path.join(rootDir, '.claude/rules'))) {
    const current = await fs.readFile(file, 'utf8');
    const rendered = renderText(current, answers, { json: false });
    if (rendered === current) continue;
    await fs.writeFile(file, rendered);
    written.push(toPosix(rootDir, file));
  }

  for (const { from, to, json } of TEMPLATES) {
    const source = path.join(rootDir, from);
    if (!existsSync(source)) continue;
    await fs.writeFile(path.join(rootDir, to), renderText(await fs.readFile(source, 'utf8'), answers, { json }));
    written.push(to);
    await removeIfExists(rootDir, from, removed);
  }

  for (const file of KIT_ONLY_FILES) await removeIfExists(rootDir, file, removed);
  const scriptsDir = path.join(rootDir, 'scripts');
  if (existsSync(scriptsDir) && (await fs.readdir(scriptsDir)).length === 0) {
    await fs.rmdir(scriptsDir);
    removed.push('scripts');
  }

  return { written, removed };
}

async function main() {
  const rootDir = process.cwd();
  const { answers, missing, errors } = validateAnswers(await readProjectAnswers(rootDir));
  if (missing.length > 0) {
    throw new Error(missing.map((field) => `${field} is not set in .claude/skills/.env/skills.config.json; run /new-project`).join('\n'));
  }
  if (errors.length > 0) throw new Error(errors.join('\n'));
  const { written, removed } = await renderProjectFiles({ rootDir, answers });
  console.log(`rendered ${written.length} file(s), removed ${removed.length}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

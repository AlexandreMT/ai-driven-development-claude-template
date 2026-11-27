#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readProjectAnswers, validateAnswers, writeProjectAnswers } from '../../utils/project-answers.mjs';
import { DECISION_EXIT_CODE, readVersionCheck, recordDecisions, VERSION_CHECK_PATH, writeVersionCheck } from '../../utils/version-check.mjs';

const SHIPPED_LOCALES = ['pt-BR', 'en'];
const STATE_PATH = '.claude/skills/.env/bootstrap-state.json';
const DEFAULT_THEME = '.claude/skills/config-theme/assets/default-theme.json';

const skills = (name) => `.claude/skills/${name}`;

export function buildSteps(answers) {
  const needsReview = answers.locales.some((locale) => !SHIPPED_LOCALES.includes(locale));
  const themeStep =
    answers.theme.mode === 'source'
      ? { id: 'config-theme', kind: 'agent' }
      : { id: 'config-theme', kind: 'script', commands: [['node', `${skills('config-theme')}/scripts/apply-theme.mjs`, '--theme', DEFAULT_THEME]] };

  return [
    { id: 'config-project', kind: 'script', commands: [['node', `${skills('config-project')}/scripts/project-init.mjs`, '--skip-global-nest']] },
    { id: 'config-shared-package', kind: 'script', commands: [['node', `${skills('config-shared-package')}/scripts/apply.mjs`]] },
    { id: 'config-prisma', kind: 'script', commands: [['node', `${skills('config-prisma')}/scripts/init-prisma-backend.js`, '--apply', '--install']] },
    { id: 'config-shared-backend', kind: 'script', commands: [['node', `${skills('config-shared-backend')}/scripts/apply.js`]] },
    { id: 'config-shared-frontend', kind: 'script', commands: [['node', `${skills('config-shared-frontend')}/scripts/apply.mjs`, 'frontend']] },
    { id: 'config-i18n', kind: 'script', commands: [['node', `${skills('config-i18n')}/scripts/apply.mjs`]] },
    ...(needsReview ? [{ id: 'review-translations', kind: 'agent' }] : []),
    themeStep,
    { id: 'render-project-files', kind: 'script', commands: [['node', `${skills('new-project')}/scripts/render-project-files.mjs`]] },
    {
      id: 'verify',
      kind: 'script',
      commands: [
        ['npm', '--workspace', 'apps/backend', 'run', 'prisma:generate'],
        ['npm', 'run', 'build'],
        ['npm', 'test'],
      ],
    },
    { id: 'git-init', kind: 'script', commands: [['git', 'init']], skipIfExists: '.git' },
  ];
}

export async function readBootstrapState(rootDir) {
  try {
    const parsed = JSON.parse(await fs.readFile(path.join(rootDir, STATE_PATH), 'utf8'));
    return { completed: Array.isArray(parsed?.completed) ? parsed.completed : [] };
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return { completed: [] };
    throw error;
  }
}

export async function markStepDone(rootDir, stepId) {
  const state = await readBootstrapState(rootDir);
  if (!state.completed.includes(stepId)) state.completed.push(stepId);
  const file = path.join(rootDir, STATE_PATH);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(state, null, 2)}\n`);
  await fs.rename(temp, file);
}

export function spawnCommand(argv, cwd) {
  return new Promise((resolve, reject) => {
    const [command, ...args] = argv;
    const child = spawn(command, args, { cwd, stdio: 'inherit' });
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(Object.assign(new Error(`${argv.join(' ')} exited with code ${code}`), { exitCode: code })),
    );
  });
}

export async function runBootstrap({ rootDir, steps, run = spawnCommand }) {
  const { completed } = await readBootstrapState(rootDir);
  for (const step of steps) {
    if (completed.includes(step.id)) continue;
    if (step.kind === 'agent') return { status: 'agent-step', stepId: step.id };
    try {
      if (!(step.skipIfExists && existsSync(path.join(rootDir, step.skipIfExists)))) {
        for (const argv of step.commands ?? []) await run(argv, rootDir);
      }
    } catch (error) {
      // A step script that stops for a version decision; it runs again once the user decided.
      if (error.exitCode === DECISION_EXIT_CODE) return { status: 'decision', stepId: step.id };
      return { status: 'failed', stepId: step.id, error };
    }
    await markStepDone(rootDir, step.id);
  }
  return { status: 'done' };
}

export function mergeAnswers(stored, values) {
  const merged = { ...stored };
  if (values.name !== undefined) merged.displayName = values.name;
  if (values.slug !== undefined) {
    merged.slug = values.slug;
    delete merged.namespace;
  } else if (values.name !== undefined) {
    delete merged.slug;
    delete merged.namespace;
  }
  if (values.locales !== undefined) merged.locales = values.locales.split(',').map((l) => l.trim()).filter(Boolean);
  if (values['default-locale'] !== undefined) merged.defaultLocale = values['default-locale'];
  if (values.auth !== undefined) merged.auth = values.auth;
  if (values.theme !== undefined || values['theme-source'] !== undefined) {
    merged.theme = { ...(stored.theme ?? {}) };
    if (values.theme !== undefined) merged.theme.mode = values.theme;
    if (values['theme-source'] !== undefined) merged.theme.source = values['theme-source'];
  }
  return merged;
}

// `<package>><peer>=<optionId>` entries; returns a message when one is not a known conflict or option.
async function recordVersionDecisions(rootDir, entries) {
  const decisions = {};
  for (const entry of entries) {
    const at = entry.lastIndexOf('=');
    if (at <= 0) return `--version-decision "${entry}" must be <package>><peer>=<optionId> or choose:<package>=<optionId>`;
    decisions[entry.slice(0, at)] = entry.slice(at + 1);
  }
  const state = await readVersionCheck(rootDir);
  if (!state) return `no version check recorded in ${VERSION_CHECK_PATH} yet; run the bootstrap without --version-decision first`;
  try {
    await writeVersionCheck(rootDir, recordDecisions(state, decisions));
  } catch (error) {
    return error.message;
  }
  return null;
}

async function main() {
  const rootDir = process.cwd();
  const { values } = parseArgs({
    options: {
      name: { type: 'string' },
      slug: { type: 'string' },
      locales: { type: 'string' },
      'default-locale': { type: 'string' },
      auth: { type: 'string' },
      theme: { type: 'string' },
      'theme-source': { type: 'string' },
      'mark-done': { type: 'string' },
      'version-decision': { type: 'string', multiple: true },
    },
  });

  const merged = mergeAnswers(await readProjectAnswers(rootDir), values);
  const { answers, missing, errors } = validateAnswers(merged);
  if (!answers) {
    if (missing.length > 0) console.log(`MISSING ${missing.join(',')}`);
    else console.log(`INVALID ${errors.join('; ')}`);
    return 2;
  }
  await writeProjectAnswers(rootDir, answers);

  if (values['mark-done']) await markStepDone(rootDir, values['mark-done']);
  if (values['version-decision']) {
    const invalid = await recordVersionDecisions(rootDir, values['version-decision']);
    if (invalid) {
      console.log(`INVALID ${invalid}`);
      return 2;
    }
  }

  const result = await runBootstrap({ rootDir, steps: buildSteps(answers) });
  if (result.status === 'decision') {
    console.log(`DECISION ${result.stepId}`);
    return DECISION_EXIT_CODE;
  }
  if (result.status === 'agent-step') {
    console.log(`AGENT_STEP ${result.stepId}`);
    return 3;
  }
  if (result.status === 'failed') {
    console.log(`Re-run /new-project to resume.`);
    console.log(`FAILED ${result.stepId}: ${result.error.message}`);
    return 1;
  }
  console.log('DONE');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.log(`ERROR ${error.message}`);
      process.exit(1);
    },
  );
}

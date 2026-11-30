#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readProjectAnswers, validateAnswers, writeProjectAnswers } from '../../utils/project-answers.mjs';
import {
  alignInstalledProject,
  clearDecision,
  DECISION_EXIT_CODE,
  describeConflict,
  planVersionGroups,
  readVersionCheck,
  recordDecisions,
  settleVersionCheck,
  undecidedConflicts,
  VERSION_CHECK_PATH,
  versionTable,
  writeVersionCheck,
} from '../../utils/version-check.mjs';

const SHIPPED_LOCALES = ['pt-BR', 'en'];
const STATE_PATH = '.claude/skills/.env/bootstrap-state.json';
const DEFAULT_THEME = '.claude/skills/config-theme/assets/default-theme.json';
const COMPOSE_PATH = 'apps/backend/docker-compose.yml';
// The only step that stops for a version decision; exit code 4 from any other step is a failure.
const DECISION_STEP = 'config-project';
// A version decision can be changed (--redecide) until this step passed.
const DECISIONS_FINAL_STEP = 'verify';
// The name a failure to bring the installed project in line with a changed decision is reported as.
const ALIGN_STEP = 'align-versions';
// The first step that consumes each answer; once it completed, the bootstrap cannot change it.
const ANSWER_CONSUMERS = {
  slug: 'config-project',
  namespace: 'config-project',
  auth: 'config-project',
  displayName: 'config-shared-frontend',
  locales: 'config-i18n',
  defaultLocale: 'config-i18n',
  theme: 'config-theme',
};
// Keys an --answers-file may hold: the answer flags, so free text never passes through a shell.
const ANSWER_FLAGS = ['name', 'slug', 'locales', 'default-locale', 'auth', 'theme', 'theme-source'];

const skills = (name) => `.claude/skills/${name}`;

export function buildSteps(answers) {
  const needsReview = answers.locales.some((locale) => !SHIPPED_LOCALES.includes(locale));
  const themeStep =
    answers.theme.mode === 'source'
      ? { id: 'config-theme', kind: 'agent' }
      : { id: 'config-theme', kind: 'script', commands: [['node', `${skills('config-theme')}/scripts/apply-theme.mjs`, '--theme', DEFAULT_THEME]] };

  return [
    { id: 'config-project', kind: 'script', commands: [['node', `${skills('config-project')}/scripts/project-init.mjs`]] },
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
        ['npm', 'run', 'lint'],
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
      // config-project stops for a version decision; it runs again once the user decided.
      if (error.exitCode === DECISION_EXIT_CODE && step.id === DECISION_STEP) return { status: 'decision', stepId: step.id };
      return { status: 'failed', stepId: step.id, error };
    }
    await markStepDone(rootDir, step.id);
  }
  return { status: 'done' };
}

// The flags over the stored answers. A new name re-derives the slug, unless config-project
// already consumed it; the same name keeps a confirmed slug.
export function mergeAnswers(stored, values, { completed = [] } = {}) {
  const merged = { ...stored };
  if (values.name !== undefined) merged.displayName = values.name;
  if (values.slug !== undefined) {
    if (values.slug !== stored.slug) delete merged.namespace;
    merged.slug = values.slug;
  } else if (values.name !== undefined && values.name !== stored.displayName && !completed.includes(ANSWER_CONSUMERS.slug)) {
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

const isUnset = (value) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

// One message per stored answer that differs in `answers` although a completed step consumed it.
export function consumedAnswerChanges(stored, answers, completed) {
  const before = validateAnswers(stored).answers ?? stored;
  return Object.entries(ANSWER_CONSUMERS)
    .filter(([field, step]) => field !== 'namespace' && completed.includes(step) && !isUnset(before[field]))
    .filter(([field]) => JSON.stringify(before[field]) !== JSON.stringify(answers[field]))
    .map(([field, step]) => `${field} cannot be changed by the bootstrap after ${step} (it is ${JSON.stringify(before[field])})`);
}

// The answer flags from a JSON file the agent wrote with its Write tool.
export async function readAnswersFile(file) {
  let parsed;
  try {
    parsed = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    throw new Error(`cannot read the answers file ${file}: ${error.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`the answers file ${file} must hold a JSON object`);
  const values = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!ANSWER_FLAGS.includes(key)) throw new Error(`unknown answer "${key}" in ${file} (known: ${ANSWER_FLAGS.join(', ')})`);
    if (key === 'locales' && Array.isArray(value) && value.every((item) => typeof item === 'string')) values.locales = value.join(',');
    else if (typeof value === 'string') values[key] = value;
    else throw new Error(`"${key}" must be a string in ${file}`);
  }
  return values;
}

// Printed right before DONE, on every run that reaches it: the versions kept below their latest
// release, the Postgres host port, and a warning when .mcp.json exists.
export async function finalNotes(rootDir) {
  const notes = [];
  const versions = await readVersionCheck(rootDir);
  const belowLatest = versions?.decided && versions?.resolved ? versionTable(versions) : [];
  if (belowLatest.length > 0) notes.push('Versions below their latest stable release:', ...belowLatest.map((row) => `  ${row}`));
  const compose = await fs.readFile(path.join(rootDir, COMPOSE_PATH), 'utf8').catch(() => '');
  const port = /^\s*-\s*['"]?(\d+):5432['"]?\s*$/m.exec(compose)?.[1];
  if (port) notes.push(`Postgres host port: ${port}`);
  if (existsSync(path.join(rootDir, '.mcp.json'))) {
    notes.push('WARNING .mcp.json exists: it can hold tokens; .gitignore keeps it out of git, so never force-add it.');
  }
  return notes;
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

// Clears each named decision, so the conflict is asked again; refused once verify completed,
// because the project then builds and passes its tests with these versions. After config-project
// completed the table installed is remembered, so alignDecidedVersions can bring the project in
// line with the new answer. Returns a message when refused.
async function redecide(rootDir, keys, completed) {
  if (completed.includes(DECISIONS_FINAL_STEP)) {
    return `${keys.join(', ')} cannot be decided again: ${DECISIONS_FINAL_STEP} completed, so the project builds and passes its tests with these versions`;
  }
  let state = await readVersionCheck(rootDir);
  if (!state) return `no version check recorded in ${VERSION_CHECK_PATH} yet; nothing to decide again`;
  try {
    for (const key of keys) state = clearDecision(state, key, { installed: completed.includes(DECISION_STEP) });
  } catch (error) {
    return error.message;
  }
  await writeVersionCheck(rootDir, state);
  return null;
}

// Once config-project completed, config-project does not run again; a decision changed since
// (--redecide) is handled here. While a conflict is undecided: 'decision'. Once all are decided:
// the changed versions are re-checked (which can find new conflicts to decide), then
// alignInstalledProject writes the decided versions into the manifests, syncs .npmrc and, when
// anything changed, lays the install out again: 'aligned'. Nothing pending: 'unchanged'.
// Idempotent: an interrupted run finishes on the next one.
export async function alignDecidedVersions({ rootDir, completed, run = spawnCommand, view }) {
  if (!completed.includes(DECISION_STEP)) return { status: 'unchanged' };
  const recorded = await readVersionCheck(rootDir);
  if (!recorded || (!recorded.installed && !recorded.relayout && undecidedConflicts(recorded).length === 0)) return { status: 'unchanged' };
  const state = await settleVersionCheck({ rootDir, groups: planVersionGroups(), ...(view ? { view } : {}) });
  const conflicts = undecidedConflicts(state);
  if (conflicts.length > 0) return { status: 'decision', conflicts };
  return { status: 'aligned', ...(await alignInstalledProject({ rootDir, run })) };
}

async function main() {
  const rootDir = process.cwd();
  const { values: flags } = parseArgs({
    options: {
      'answers-file': { type: 'string' },
      redecide: { type: 'string', multiple: true },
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

  let values = flags;
  if (flags['answers-file']) {
    try {
      values = { ...(await readAnswersFile(path.resolve(rootDir, flags['answers-file']))), ...flags };
    } catch (error) {
      console.log(`INVALID ${error.message}`);
      return 2;
    }
  }

  const { completed } = await readBootstrapState(rootDir);
  const stored = await readProjectAnswers(rootDir);
  const merged = mergeAnswers(stored, values, { completed });
  const { answers, missing, errors } = validateAnswers(merged);
  if (!answers) {
    if (missing.length > 0) console.log(`MISSING ${missing.join(',')}`);
    else console.log(`INVALID ${errors.join('; ')}`);
    return 2;
  }
  const locked = consumedAnswerChanges(stored, answers, completed);
  if (locked.length > 0) {
    console.log(`INVALID ${locked.join('; ')}`);
    return 2;
  }
  await writeProjectAnswers(rootDir, answers);

  if (values['mark-done']) await markStepDone(rootDir, values['mark-done']);
  if (values.redecide) {
    const refused = await redecide(rootDir, values.redecide, completed);
    if (refused) {
      console.log(`INVALID ${refused}`);
      return 2;
    }
  }
  if (values['version-decision']) {
    const invalid = await recordVersionDecisions(rootDir, values['version-decision']);
    if (invalid) {
      console.log(`INVALID ${invalid}`);
      return 2;
    }
  }

  let aligned;
  try {
    aligned = await alignDecidedVersions({ rootDir, completed: (await readBootstrapState(rootDir)).completed });
  } catch (error) {
    console.log(`Re-run /new-project to resume.`);
    console.log(`FAILED ${ALIGN_STEP}: ${error.message}`);
    return 1;
  }
  if (aligned.status === 'decision') {
    for (const conflict of aligned.conflicts) console.log(describeConflict(conflict).join('\n'));
    console.log(`Decide each conflict from ${VERSION_CHECK_PATH}, then re-run /new-project with --version-decision <key>=<optionId>.`);
    console.log(`DECISION ${DECISION_STEP}`);
    return DECISION_EXIT_CODE;
  }
  if (aligned.status === 'aligned') {
    if (aligned.npmrc === 'added') console.log('A force-latest decision keeps a peer conflict: legacy-peer-deps=true written to .npmrc.');
    if (aligned.npmrc === 'removed') console.log('No force-latest decision is left: legacy-peer-deps=true removed from .npmrc.');
    if (aligned.rewritten.length > 0) console.log(`Decided versions written to the manifests: ${aligned.rewritten.join(', ')}`);
    if (aligned.relaidOut) console.log('package-lock.json and node_modules removed; npm install laid the project out again.');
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
  for (const line of await finalNotes(rootDir)) console.log(line);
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

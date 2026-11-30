#!/usr/bin/env node
// Kit-only: runs /new-project's scripted steps in a temporary folder and checks the result.
// render-project-files deletes this file from generated projects.
import { execFileSync, spawn } from 'node:child_process';
import { createWriteStream, existsSync, promises as fs } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { conflictKey, undecidedConflicts } from '../.claude/skills/utils/version-check.mjs';

const kitRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BOOTSTRAP = '.claude/skills/new-project/scripts/bootstrap.mjs';
const VERSION_CHECK = '.claude/skills/.env/version-check.json';
// The smoke test is the only automatic chooser; /new-project always asks the user.
// A choice between decisions takes the first decision's version (compatible) or the highest one (latest).
const byVersion = (a, b) => a.id.localeCompare(b.id, undefined, { numeric: true });
const VERSION_POLICIES = {
  compatible: { peer: ['peer-compatible', 'dependent-compatible'], choice: (options) => options[0] },
  latest: { peer: ['force-latest'], choice: (options) => [...options].sort(byVersion).at(-1) },
};
const MAX_DECISION_ROUNDS = 5;
const PLACEHOLDER = /__[A-Z_]+__/;
const PREVIOUS_PROJECT = 'poupig';
const DEV_PORTS = [3000, 4000];
// The life-of-project skills on the generated project: a module, a CRUD aggregate in it, then
// the project still installs, builds and passes its tests.
const LIFE_OF_PROJECT = [
  ['node', '.claude/skills/config-new-module/scripts/create-module.mjs', 'projects'],
  ['node', '.claude/skills/module-aggregate/scripts/create-aggregate.mjs', '--module', 'projects', '--aggregate', 'task', '--mode', 'crud'],
  ['npm', 'install'],
  ['npm', 'run', 'build'],
  ['npm', 'test'],
];
const DEV_TIMEOUT_MS = 180_000;
const DEV_CHECKS = [
  { url: 'http://localhost:3000/', ok: (status) => status === 200, expected: 'HTTP 200' },
  { url: 'http://localhost:3000/dashboard', ok: (status) => status === 200, expected: 'HTTP 200' },
  // The module created above answers under /api/v1: 200 with auth none, 401 with jwt, never 404.
  { url: 'http://localhost:4000/api/v1/projects', ok: (status) => status === 200 || status === 401, expected: 'HTTP 200 or 401 (route under /api/v1)' },
  { url: 'http://localhost:4000/docs', ok: (status) => status === 200, expected: 'HTTP 200 (Swagger UI)' },
];

class CheckFailed extends Error {
  constructor(check, message) {
    super(`${check}: ${message}`);
    this.check = check;
  }
}

const log = (line) => console.log(`[smoke] ${line}`);

// The kit as git sees it: tracked plus new untracked files, without ignored ones
// (.git, node_modules, .log, local config and state stay behind).
export function listKitFiles(root) {
  const output = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' });
  return output.split('\0').filter((file) => file && existsSync(path.join(root, file)));
}

async function copyKit(targetDir) {
  for (const file of listKitFiles(kitRoot)) {
    const destination = path.join(targetDir, file);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.copyFile(path.join(kitRoot, file), destination);
  }
}

function run(command, args, { cwd, capture = false, stdout = process.stdout } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => {
      if (capture) output += chunk;
      stdout.write(chunk);
    });
    child.stderr.on('data', (chunk) => process.stderr.write(chunk));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, output }));
  });
}

const lastLine = (output) => output.trim().split('\n').at(-1) ?? '';

export function bootstrapArgs(options) {
  const args = ['--name', 'Smoke Test', '--theme', 'default'];
  if (options.auth !== undefined) args.push('--auth', options.auth);
  if (options.locales !== undefined) args.push('--locales', options.locales);
  if (options['default-locale'] !== undefined) args.push('--default-locale', options['default-locale']);
  return args;
}

// `--version-decision` arguments for every undecided conflict, picked by the policy.
export function policyDecisions(state, policy) {
  const preferred = VERSION_POLICIES[policy];
  if (!preferred) throw new CheckFailed('bootstrap', `unknown --version-policy "${policy}" (compatible or latest)`);
  return undecidedConflicts(state).flatMap((conflict) => {
    const option =
      conflict.kind === 'choice'
        ? preferred.choice(conflict.options)
        : preferred.peer.map((id) => conflict.options.find((candidate) => candidate.id === id)).find(Boolean);
    if (!option) throw new CheckFailed('bootstrap', `no ${preferred.peer.join(' or ')} option for ${conflictKey(conflict)}`);
    log(`version decision ${conflictKey(conflict)}: ${option.id} (${option.label})`);
    return ['--version-decision', `${conflictKey(conflict)}=${option.id}`];
  });
}

// `--redecide` arguments for every force-latest decision.
export function forcedDecisionKeys(state) {
  return Object.entries(state.decisions ?? {})
    .filter(([, optionId]) => optionId === 'force-latest')
    .flatMap(([key]) => ['--redecide', key]);
}

async function runBootstrap(projectDir, options) {
  let args = bootstrapArgs(options);
  let policy = options['version-policy'] ?? 'compatible';
  let reviewedTranslations = false;
  let redecided = false;
  let decisionRounds = 0;
  for (;;) {
    log(`node ${BOOTSTRAP} ${args.join(' ')}`);
    const { code, output } = await run('node', [BOOTSTRAP, ...args], { cwd: projectDir, capture: true });
    const line = lastLine(output);
    if (code === 0 && line === 'DONE') return;
    if (code === 4 && line.startsWith('DECISION ') && decisionRounds < MAX_DECISION_ROUNDS) {
      decisionRounds += 1;
      const state = JSON.parse(await fs.readFile(path.join(projectDir, VERSION_CHECK), 'utf8'));
      args = policyDecisions(state, policy);
      if (args.length === 0) throw new CheckFailed('bootstrap', `${line} with no undecided conflict`);
      continue;
    }
    if (code === 1 && line.startsWith('FAILED verify') && !redecided) {
      // A force-latest pair can fail the tests; the user can decide again until verify passes.
      // The smoke test does what /new-project offers: each force-latest decision is asked again
      // and answered with the compatible policy's pick, then the bootstrap continues.
      const redecide = forcedDecisionKeys(JSON.parse(await fs.readFile(path.join(projectDir, VERSION_CHECK), 'utf8')));
      if (redecide.length > 0) {
        log(`${line}: deciding the force-latest conflicts again with the compatible policy`);
        redecided = true;
        policy = 'compatible';
        args = redecide;
        continue;
      }
    }
    if (code === 3 && line === 'AGENT_STEP review-translations' && !reviewedTranslations) {
      // An untranslated copy of the source messages still builds; the review is an agent's job.
      reviewedTranslations = true;
      args = ['--mark-done', 'review-translations'];
      continue;
    }
    throw new CheckFailed('bootstrap', `exit ${code}, last line "${line}"`);
  }
}

async function walk(dir, skip) {
  const files = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (skip(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full, skip)));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

async function checkNoPlaceholders(projectDir) {
  // .claude/skills holds the generators, whose own templates keep their placeholders.
  const claudeDir = path.join(projectDir, '.claude');
  const claudeFiles = (await walk(claudeDir, () => false)).filter((file) => !file.startsWith(path.join(claudeDir, 'skills') + path.sep));
  const files = [path.join(projectDir, 'CLAUDE.md'), path.join(projectDir, 'README.md'), ...claudeFiles];
  for (const file of files) {
    if (!existsSync(file)) throw new CheckFailed('placeholders', `${path.relative(projectDir, file)} is missing`);
    const match = (await fs.readFile(file, 'utf8')).match(PLACEHOLDER);
    if (match) throw new CheckFailed('placeholders', `${match[0]} left in ${path.relative(projectDir, file)}`);
  }
}

async function checkNoPreviousProjectName(projectDir) {
  for (const file of await walk(projectDir, (name) => name === 'node_modules')) {
    const text = (await fs.readFile(file)).toString('latin1').toLowerCase();
    if (text.includes(PREVIOUS_PROJECT)) throw new CheckFailed('previous-project-name', `found in ${path.relative(projectDir, file)}`);
  }
}

// The kit pins nothing; the generated project must record what was resolved at generation time,
// and the kernel's test stack must be what the version check decided.
async function checkResolvedVersions(projectDir) {
  const compose = await fs.readFile(path.join(projectDir, 'apps/backend/docker-compose.yml'), 'utf8');
  const image = /^\s+image:\s*(\S+)/m.exec(compose)?.[1];
  if (!/^postgres:\d+-alpine$/.test(image ?? '')) throw new CheckFailed('resolved-versions', `compose image is "${image}", expected postgres:<major>-alpine`);
  const kernel = JSON.parse(await fs.readFile(path.join(projectDir, 'packages/shared/package.json'), 'utf8'));
  for (const name of ['jest', 'ts-jest', 'typescript']) {
    if (!/^\^?\d+\.\d+\.\d+$/.test(kernel.devDependencies?.[name] ?? '')) {
      throw new CheckFailed('resolved-versions', `packages/shared/package.json records no version for ${name}`);
    }
  }
  // At its latest release a decided version is saved `^x.y.z`; kept below it, exactly `x.y.z`.
  const { decided, resolved } = JSON.parse(await fs.readFile(path.join(projectDir, VERSION_CHECK), 'utf8'));
  for (const name of ['jest', 'ts-jest', 'typescript']) {
    const expected = decided[name] === resolved[name] ? `^${decided[name]}` : decided[name];
    if (kernel.devDependencies[name] !== expected) {
      throw new CheckFailed('resolved-versions', `packages/shared declares ${name} ${kernel.devDependencies[name]}, decided ${decided[name]}`);
    }
  }
  log(`resolved: ${image}, typescript ${kernel.devDependencies.typescript}, jest ${kernel.devDependencies.jest}, ts-jest ${kernel.devDependencies['ts-jest']}`);
}

// The NestJS template writes an AGENTS.md that sends agents to NestJS Observe; config-project drops it.
async function checkNoBackendAgentsFile(projectDir) {
  if (existsSync(path.join(projectDir, 'apps/backend/AGENTS.md'))) {
    throw new CheckFailed('backend-agents', 'apps/backend/AGENTS.md (NestJS Observe instructions) was kept');
  }
}

async function checkAuthNone(projectDir) {
  const text = await fs.readFile(path.join(projectDir, 'apps/backend/package.json'), 'utf8');
  if (/passport/.test(text)) throw new CheckFailed('auth-none', 'apps/backend/package.json lists passport');
}

async function checkLifeOfProject(projectDir) {
  for (const [command, ...args] of LIFE_OF_PROJECT) {
    log(`${command} ${args.join(' ')}`);
    const { code } = await run(command, args, { cwd: projectDir });
    if (code !== 0) throw new CheckFailed('life-of-project', `${command} ${args.join(' ')} exited with code ${code}`);
  }
  for (const file of ['modules/projects/src/task/model/task.entity.ts', 'modules/projects/src/task/use-case/__tests__/unit/create-task.use-case.test.ts', 'apps/backend/src/modules/projects/controller/projects.controller.ts']) {
    if (!existsSync(path.join(projectDir, file))) throw new CheckFailed('life-of-project', `${file} is missing`);
  }
}

// The host port config-prisma picked (5432, else the next free one).
async function databaseHostPort(projectDir) {
  const compose = await fs.readFile(path.join(projectDir, 'apps/backend/docker-compose.yml'), 'utf8');
  const port = /^\s*-\s*['"]?(\d+):5432['"]?\s*$/m.exec(compose)?.[1];
  if (!port) throw new CheckFailed('database-port', 'apps/backend/docker-compose.yml maps no host port to 5432');
  const env = await fs.readFile(path.join(projectDir, 'apps/backend/.env'), 'utf8');
  if (!env.includes(`@localhost:${port}/`)) throw new CheckFailed('database-port', `DATABASE_URL in apps/backend/.env does not use host port ${port}`);
  log(`Postgres host port: ${port}`);
  return Number(port);
}

async function checkLegacyPeerDeps(projectDir, policy) {
  const state = JSON.parse(await fs.readFile(path.join(projectDir, VERSION_CHECK), 'utf8'));
  const forced = Object.values(state.decisions ?? {}).includes('force-latest');
  const npmrc = existsSync(path.join(projectDir, '.npmrc')) ? await fs.readFile(path.join(projectDir, '.npmrc'), 'utf8') : '';
  const relaxed = /^legacy-peer-deps=true$/m.test(npmrc);
  if (forced !== relaxed) throw new CheckFailed('npmrc', `force-latest decided: ${forced}, legacy-peer-deps=true in .npmrc: ${relaxed}`);
  log(`version policy ${policy}: force-latest ${forced ? 'decided, .npmrc relaxes peer checks' : 'not decided'}`);
}

function portInUse(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(true));
    server.once('listening', () => server.close(() => resolve(false)));
    server.listen(port);
  });
}

async function httpStatus(url) {
  try {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(60_000) });
    await response.arrayBuffer();
    return response.status;
  } catch {
    return undefined;
  }
}

async function waitForDevServers() {
  const deadline = Date.now() + DEV_TIMEOUT_MS;
  const pending = new Map(DEV_CHECKS.map((check) => [check.url, { ...check, last: undefined }]));
  while (pending.size > 0 && Date.now() < deadline) {
    for (const check of [...pending.values()]) {
      check.last = await httpStatus(check.url);
      if (check.last !== undefined && check.ok(check.last)) {
        log(`${check.url} -> ${check.last}`);
        pending.delete(check.url);
      }
    }
    if (pending.size > 0) await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  const failed = [...pending.values()].map((check) => `${check.url} expected ${check.expected}, got ${check.last ?? 'no response'}`);
  if (failed.length > 0) throw new CheckFailed('dev', failed.join('; '));
}

async function tail(file, lines = 60) {
  if (!existsSync(file)) return '';
  return (await fs.readFile(file, 'utf8')).split('\n').slice(-lines).join('\n');
}

function stopProcessGroup(child) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    const kill = (signal) => {
      try {
        process.kill(-child.pid, signal);
      } catch {
        // group already gone
      }
    };
    const timer = setTimeout(() => kill('SIGKILL'), 10_000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    kill('SIGTERM');
  });
}

async function runDev(projectDir, cleanups, databasePort) {
  for (const port of [...DEV_PORTS, databasePort]) {
    if (await portInUse(port)) throw new CheckFailed('dev', `port ${port} is already in use`);
  }
  cleanups.push(async () => {
    log('npm --workspace apps/backend run db:stop');
    await run('npm', ['--workspace', 'apps/backend', 'run', 'db:stop'], { cwd: projectDir });
  });

  const devLog = path.join(projectDir, '.smoke-dev.log');
  const logStream = createWriteStream(devLog);
  await new Promise((resolve) => logStream.once('open', resolve));
  log(`npm run dev (output in ${devLog})`);
  // Own process group, so the whole turbo tree can be stopped at once.
  const child = spawn('npm', ['run', 'dev'], { cwd: projectDir, detached: true, stdio: ['ignore', logStream, logStream] });
  // Cleanups run in reverse order: the group stops before db:stop.
  cleanups.push(async () => {
    await stopProcessGroup(child);
    logStream.end();
  });

  try {
    await waitForDevServers();
  } catch (error) {
    console.error(`--- last lines of ${devLog} ---\n${await tail(devLog)}`);
    throw error;
  }
}

export async function smokeTest(options) {
  const projectDir = path.join(os.tmpdir(), `project-starter-smoke-${Date.now()}`);
  const cleanups = [];
  const runCleanups = async () => {
    while (cleanups.length > 0) {
      try {
        await cleanups.pop()();
      } catch (error) {
        console.error(`[smoke] cleanup failed: ${error.message}`);
      }
    }
  };
  const onSignal = (signal) => {
    runCleanups().finally(() => process.exit(signal === 'SIGINT' ? 130 : 143));
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  log(`project: ${projectDir}`);
  try {
    await fs.mkdir(projectDir, { recursive: true });
    await copyKit(projectDir);
    await runBootstrap(projectDir, options);
    await checkNoPlaceholders(projectDir);
    await checkNoPreviousProjectName(projectDir);
    await checkResolvedVersions(projectDir);
    await checkNoBackendAgentsFile(projectDir);
    if (options.auth === 'none') await checkAuthNone(projectDir);
    const databasePort = await databaseHostPort(projectDir);
    await checkLegacyPeerDeps(projectDir, options['version-policy'] ?? 'compatible');
    await checkLifeOfProject(projectDir);
    if (options['with-dev']) await runDev(projectDir, cleanups, databasePort);
  } finally {
    await runCleanups();
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    log(`project: ${projectDir}`);
    if (options.keep) log('kept (--keep)');
    else await fs.rm(projectDir, { recursive: true, force: true });
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      auth: { type: 'string' },
      locales: { type: 'string' },
      'default-locale': { type: 'string' },
      'version-policy': { type: 'string', default: 'compatible' },
      'with-dev': { type: 'boolean', default: false },
      keep: { type: 'boolean', default: false },
    },
  });
  await smokeTest(values);
  console.log('SMOKE OK');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.log(error instanceof CheckFailed ? `SMOKE FAILED ${error.message}` : `SMOKE ERROR ${error.stack ?? error.message}`);
    process.exit(1);
  });
}

#!/usr/bin/env node
'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const fsp = fs.promises;
const path = require('node:path');

const BACKEND_WORKSPACE = 'apps/backend';
const DEFAULT_DB = {
  host: 'localhost',
  port: '5432',
  user: 'docker',
  password: 'docker',
  database: 'docker',
  schema: 'public',
};
// Postgres listens on 5432 inside the container; the host side is 5432 when free, else the next free port.
const POSTGRES_PORT = 5432;
const PORT_SEARCH_LIMIT = 100;
const BACKEND_SCRIPTS = {
  'db:start': 'docker compose up -d --wait postgres',
  'db:stop': 'docker compose down',
  'db:logs': 'docker compose logs -f postgres',
  'prisma:generate': 'npx prisma generate',
  'prisma:migrate:dev': 'npx prisma migrate dev',
  'prisma:migrate:deploy': 'npx prisma migrate deploy',
  'prisma:seed': 'npx prisma db seed',
  'prisma:studio': 'npx prisma studio',
};
let createSkillRunLogger = null;
let createSkillRunOps = null;
let loadSkillConfig = null;
let requireProjectAnswer = null;

async function loadSkillLoggingUtils() {
  if (createSkillRunLogger && createSkillRunOps) return;

  const [loggerModule, opsModule] = await Promise.all([
    import('../../utils/skill-run-log.mjs'),
    import('../../utils/skill-run-ops.mjs'),
  ]);

  createSkillRunLogger = loggerModule.createSkillRunLogger;
  createSkillRunOps = opsModule.createSkillRunOps;
}

async function loadSkillConfigUtils() {
  if (loadSkillConfig && requireProjectAnswer) return;

  const configModule = await import('../../utils/resolve-skill-config.mjs');
  const answersModule = await import('../../utils/project-answers.mjs');
  loadSkillConfig = configModule.loadSkillConfig;
  requireProjectAnswer = answersModule.requireProjectAnswer;
}

async function readNamespace(rootDir) {
  await loadSkillConfigUtils();
  return requireProjectAnswer(rootDir, 'namespace');
}

async function resolveSharedPackageName(rootDir, namespace) {
  const config = await loadSkillConfig(rootDir);
  const sharedModule = path.basename(config.defaults.sharedModulePath);
  return `${namespace}/${sharedModule}`;
}

function printHelp() {
  console.log(`Prisma init

Usage:
  node .claude/skills/config-prisma/scripts/init-prisma-backend.js [options]

Options:
  --apply                      Apply file changes (default is dry-run)
  --dry-run                    Simulate changes without writing
  --install                    Run npm install for backend workspace after file changes
  --start-db                   Run docker compose up -d postgres in apps/backend
  --module <name>              Create prisma/models/<name>.model.prisma (repeatable)
  --prisma-version <semver>    Prisma version for prisma/@prisma/client/@prisma/adapter-pg (default: detect from package.json, else the version /new-project decided)
  --help                       Show this help
`);
}

function parseArgs(argv) {
  const args = {
    apply: false,
    dryRun: false,
    install: false,
    startDb: false,
    modules: [],
    prismaVersion: '',
    customPrismaVersion: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '--apply') {
      args.apply = true;
      continue;
    }

    if (arg === '--dry-run') {
      args.dryRun = true;
      continue;
    }

    if (arg === '--install') {
      args.install = true;
      continue;
    }

    if (arg === '--start-db') {
      args.startDb = true;
      continue;
    }

    if (arg === '--help' || arg === '-h') {
      args.help = true;
      continue;
    }

    if (arg === '--module') {
      const value = argv[i + 1];
      if (!value) {
        throw new Error('Missing value for --module');
      }
      args.modules.push(normalizeAndValidateModuleName(value));
      i += 1;
      continue;
    }

    if (arg === '--prisma-version') {
      const value = argv[i + 1];
      if (!value) {
        throw new Error('Missing value for --prisma-version');
      }
      args.prismaVersion = value.trim();
      args.customPrismaVersion = true;
      i += 1;
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  if (!args.apply) {
    args.dryRun = true;
  }

  return args;
}

function normalizeModuleName(rawName) {
  return rawName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function isValidModuleName(name) {
  return /^[a-z][a-z0-9-]*$/.test(name);
}

function normalizeAndValidateModuleName(rawName) {
  const normalized = normalizeModuleName(rawName);
  if (!isValidModuleName(normalized)) {
    throw new Error(`Invalid module name "${rawName}". Use lowercase letters, numbers and hyphens.`);
  }
  return normalized;
}

async function readBackendPackageJson(backendDir) {
  const backendPackageJsonPath = path.join(backendDir, 'package.json');
  const raw = await fsp.readFile(backendPackageJsonPath, 'utf8');
  return JSON.parse(raw);
}

function detectProjectRoot(startDir) {
  const rootPath = path.parse(startDir).root;
  let currentDir = path.resolve(startDir);

  while (true) {
    const backendPackageJson = path.join(currentDir, 'apps', 'backend', 'package.json');
    if (fs.existsSync(backendPackageJson)) {
      return currentDir;
    }

    if (currentDir === rootPath) {
      break;
    }

    currentDir = path.dirname(currentDir);
  }

  throw new Error('Could not find project root containing apps/backend/package.json');
}

function upsertValue(target, key, value) {
  if (target[key] === value) {
    return false;
  }

  target[key] = value;
  return true;
}

function toVersionRange(version) {
  const trimmed = String(version || '').trim();
  if (!trimmed) {
    return '';
  }

  if (/^[~^]/.test(trimmed) || /[<>=*]/.test(trimmed)) {
    return trimmed;
  }

  return `^${trimmed}`;
}

const PRISMA_PACKAGES = { dependencies: ['@prisma/client', '@prisma/adapter-pg'], devDependencies: ['prisma'] };
const OTHER_PACKAGES = { dependencies: ['pg', 'dotenv'], devDependencies: ['tsx'] };

// The backend's database packages; `prisma` lists the three that share one version.
function databasePackages() {
  return {
    dependencies: [...PRISMA_PACKAGES.dependencies, ...OTHER_PACKAGES.dependencies],
    devDependencies: [...PRISMA_PACKAGES.devDependencies, ...OTHER_PACKAGES.devDependencies],
    prisma: [...PRISMA_PACKAGES.devDependencies, ...PRISMA_PACKAGES.dependencies],
  };
}

// The range of the version /new-project's version check decided (`^<version>` at its latest
// release, the exact version below it); it throws when there is none.
async function decidedRangeOf(rootDir) {
  const { decidedRange } = await import('../../utils/version-check.mjs');
  return (name) => decidedRange(rootDir, name);
}

const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[\w.]+)?$/;

// Ranges for the backend's database packages: a declared range is kept; a missing package gets
// the version decided by /new-project's version check (the three Prisma packages share one).
// `added` holds the `name@version` specs to install for the packages this adds; `added.exact` the
// ones saved exact (a decided version kept below its latest release).
async function backendDependencyRanges(pkg, { prismaVersion = '', rangeOf } = {}) {
  const declared = { ...pkg.dependencies, ...pkg.devDependencies };
  const prismaNames = [...PRISMA_PACKAGES.dependencies, ...PRISMA_PACKAGES.devDependencies];

  // An explicit --prisma-version wins; else the missing Prisma packages follow a declared one.
  // An exact version stays exact (written as is, saved with --save-exact).
  const declaredPrisma = prismaNames.map((name) => declared[name]).find(Boolean);
  const given = prismaVersion || declaredPrisma;
  let prisma = given && {
    range: EXACT_VERSION.test(given) ? given : toVersionRange(given),
    spec: given,
    exact: EXACT_VERSION.test(given),
  };
  if (!prisma && prismaNames.some((name) => !declared[name])) {
    const range = await rangeOf('prisma');
    prisma = { range, spec: range.replace(/^\^/, ''), exact: EXACT_VERSION.test(range) };
  }

  const result = { dependencies: {}, devDependencies: {}, added: { dependencies: [], devDependencies: [], exact: [] } };
  for (const group of ['dependencies', 'devDependencies']) {
    for (const name of PRISMA_PACKAGES[group]) {
      if (declared[name] && !prismaVersion) {
        result[group][name] = declared[name];
        continue;
      }
      result[group][name] = prisma.range;
      result.added[group].push(`${name}@${prisma.spec}`);
      if (prisma.exact) result.added.exact.push(`${name}@${prisma.spec}`);
    }
    for (const name of OTHER_PACKAGES[group]) {
      if (declared[name]) {
        result[group][name] = declared[name];
        continue;
      }
      const range = await rangeOf(name);
      const spec = `${name}@${range.replace(/^\^/, '')}`;
      result[group][name] = range;
      result.added[group].push(spec);
      if (EXACT_VERSION.test(range)) result.added.exact.push(spec);
    }
  }
  return result;
}

function toPosix(relativePath) {
  return relativePath.split(path.sep).join('/');
}

function ensureTrailingLineBreak(text) {
  return text.endsWith('\n') ? text : `${text}\n`;
}

function normalizeEnvValue(rawValue) {
  const value = rawValue.trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  return value;
}

function parseEnvContent(content) {
  const result = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const separatorIndex = line.indexOf('=');
    if (separatorIndex === -1) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    if (!key) {
      continue;
    }

    const value = line.slice(separatorIndex + 1);
    result[key] = normalizeEnvValue(value);
  }

  return result;
}

function serializeEnvContent(values) {
  const preferredOrder = ['DATABASE_URL'];

  const keys = Object.keys(values);
  const remaining = keys.filter((key) => !preferredOrder.includes(key));
  const ordered = [...preferredOrder.filter((key) => key in values), ...remaining];

  const lines = ordered.map((key) => {
    const value = String(values[key]);
    const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return `${key}="${escaped}"`;
  });

  return `${lines.join('\n')}\n`;
}

function parseDatabaseUrl(databaseUrl) {
  try {
    const normalized = databaseUrl.replace(/^postgres:\/\//, 'postgresql://');
    const parsed = new URL(normalized);
    const dbName = parsed.pathname.replace(/^\//, '') || DEFAULT_DB.database;

    return {
      host: parsed.hostname || DEFAULT_DB.host,
      port: parsed.port || DEFAULT_DB.port,
      user: decodeURIComponent(parsed.username || DEFAULT_DB.user),
      password: decodeURIComponent(parsed.password || DEFAULT_DB.password),
      database: decodeURIComponent(dbName),
      schema: parsed.searchParams.get('schema') || DEFAULT_DB.schema,
    };
  } catch {
    return { ...DEFAULT_DB };
  }
}

function buildDatabaseUrl(config) {
  const username = encodeURIComponent(config.user);
  const password = encodeURIComponent(config.password);
  const database = encodeURIComponent(config.database);
  const schema = encodeURIComponent(config.schema);

  return `postgresql://${username}:${password}@${config.host}:${config.port}/${database}?schema=${schema}`;
}

async function readEnvFile(envFilePath) {
  try {
    const raw = await fsp.readFile(envFilePath, 'utf8');
    return parseEnvContent(raw);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

// Whether nothing listens on `port`. Docker publishes on the wildcard addresses, which a
// 127.0.0.1 probe alone would not see, so every address must accept the listen.
function canListen(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', (error) => resolve(['EAFNOSUPPORT', 'EADDRNOTAVAIL'].includes(error.code) ? null : false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen({ port, host, exclusive: true });
  });
}

async function isPortFree(port) {
  for (const host of ['0.0.0.0', '::', '127.0.0.1']) {
    if ((await canListen(port, host)) === false) return false;
  }
  return true;
}

async function findFreePort(start, { isFree = isPortFree, limit = PORT_SEARCH_LIMIT } = {}) {
  for (let port = start; port < start + limit; port += 1) {
    if (await isFree(port)) return port;
  }
  throw new Error(`No free port for Postgres between ${start} and ${start + limit - 1}; free one and re-run.`);
}

// The host side of the Postgres port mapping in a compose file.
function composeHostPort(composeText) {
  const match = new RegExp(`^\\s*-\\s*['"]?(\\d+):${POSTGRES_PORT}['"]?\\s*$`, 'm').exec(composeText || '');
  return match ? match[1] : undefined;
}

// A re-run keeps the port of an existing DATABASE_URL, else of an existing compose file; a new
// project takes 5432 when free, else the next free port.
async function resolveDatabasePort({ envUrl, composeText, isFree = isPortFree }) {
  if (envUrl) return { port: parseDatabaseUrl(envUrl).port, source: 'env' };
  const composePort = composeHostPort(composeText);
  if (composePort) return { port: composePort, source: 'compose' };
  return { port: String(await findFreePort(POSTGRES_PORT, { isFree })), source: 'free' };
}

async function resolveDatabaseConfig(backendDir, composeText) {
  const envPath = path.join(backendDir, '.env');
  const envExamplePath = path.join(backendDir, '.env.example');

  const envVars = await readEnvFile(envPath);
  const envExampleVars = await readEnvFile(envExamplePath);
  const envUrl = envVars?.DATABASE_URL || envExampleVars?.DATABASE_URL || '';

  const { port, source: portSource } = await resolveDatabasePort({ envUrl, composeText });
  const resolved = envUrl ? parseDatabaseUrl(envUrl) : { ...DEFAULT_DB, port };
  const databaseUrl = envUrl || buildDatabaseUrl(resolved);

  return {
    ...resolved,
    databaseUrl,
    portSource,
    envPath,
    envExamplePath,
  };
}

async function writeFileIfChanged(filePath, content, ctx) {
  const normalized = ensureTrailingLineBreak(content);
  const result = await ctx.ops.writeTextFile(filePath, normalized, {
    ensureNewline: false,
    markRiskOnOverwrite: true,
  });
  if (!result.changed) {
    return false;
  }

  ctx.changes.push(`${result.created ? 'create' : 'update'} ${toPosix(path.relative(ctx.rootDir, filePath))}`);

  return true;
}

async function ensureDir(dirPath, ctx) {
  const created = await ctx.ops.ensureDir(dirPath, {
    note: 'prisma infrastructure preparation',
  });
  if (!created) {
    return;
  }

  ctx.changes.push(`mkdir ${toPosix(path.relative(ctx.rootDir, dirPath))}`);
}

async function moveFileIfExists(fromPath, toPath, ctx) {
  if (!fs.existsSync(fromPath) || fs.existsSync(toPath)) {
    return false;
  }

  ctx.changes.push(
    `rename ${toPosix(path.relative(ctx.rootDir, fromPath))} -> ${toPosix(path.relative(ctx.rootDir, toPath))}`,
  );
  await ctx.ops.renamePath(fromPath, toPath, {
    markRisk: true,
    note: 'legacy name migration',
  });

  return true;
}

async function hasDomainModelFiles(prismaModelsDir) {
  let entries = [];
  try {
    entries = await fsp.readdir(prismaModelsDir, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }

  return entries.some((entry) => {
    if (!entry.isFile()) return false;
    const fileName = entry.name;
    if (!fileName.endsWith('.model.prisma')) return false;
    return fileName !== 'bootstrap.model.prisma';
  });
}

function renderPrismaConfig() {
  return `// This file was generated by Prisma and assumes you have installed the following:
// npm install --save-dev prisma dotenv
import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  schema: 'prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'npx tsx prisma/seed/main.ts',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});`;
}

function renderSchemaPrisma() {
  return `// Prisma schema root (modular mode)
// Add per-module models under prisma/models/*.model.prisma

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
}`;
}

function renderSeedMainTs() {
  return `import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

type SeedTask = (prisma: PrismaClient) => Promise<void>;

const seedTasks: SeedTask[] = [];

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL ?? '',
});

const prisma = new PrismaClient({
  adapter,
});

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required to run prisma/seed/main.ts');
  }

  for (const task of seedTasks) {
    await task(prisma);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });`;
}

function shouldReplaceLegacySeedMain(content) {
  return (
    content.includes("from '../generated/client'") ||
    content.includes('from "../generated/client"') ||
    content.includes("from '../generated/prisma/client'") ||
    content.includes('from "../generated/prisma/client"') ||
    content.includes("from '../../generated/prisma/client'") ||
    content.includes('from "../../generated/prisma/client"') ||
    content.includes('type CidLoader =') ||
    content.includes('const loaders: CidLoader[]')
  );
}

function renderPrismaService(sharedPackageName) {
  return `import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { TransactionContext, TransactionManager } from '${sharedPackageName}';
import { Prisma, PrismaClient } from '@prisma/client';

export interface PrismaTransactionContext extends TransactionContext {
  client: Prisma.TransactionClient;
}

@Injectable()
export class PrismaService
  implements
    OnModuleInit,
    OnModuleDestroy,
    TransactionManager<PrismaTransactionContext>
{
  readonly client: PrismaClient;

  constructor() {
    this.client = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: process.env.DATABASE_URL!,
      }),
    });
  }

  async onModuleInit() {
    await this.client.$connect();
  }

  async onModuleDestroy() {
    await this.client.$disconnect();
  }

  async runInTransaction<T>(
    operation: (context: PrismaTransactionContext) => Promise<T>,
  ): Promise<T> {
    return this.client.$transaction(async (tx) => {
      return operation({ client: tx });
    });
  }
}`;
}

function renderDbModule() {
  return `import { Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class DbModule {}`;
}

function renderModulePrismaFile(moduleName) {
  return `// Prisma models for module: ${moduleName}
// Keep one file per module in prisma/models, using <module-name>.model.prisma.
// Add concrete models below.
`;
}

function renderBootstrapModelPrismaFile() {
  return `// Temporary bootstrap model to keep initial Prisma setup operational.
// Remove this file once real domain models/migrations are in place.
model PrismaBootstrap {
  id        String   @id @default(cuid())
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
}
`;
}

// From Postgres 18 the image keeps its data under /var/lib/postgresql/<major>/docker and expects the
// volume at /var/lib/postgresql; older majors keep it at /var/lib/postgresql/data.
function postgresDataMount(image) {
  const major = /:(\d+)/.exec(image);
  return major && Number(major[1]) < 18 ? '/var/lib/postgresql/data' : '/var/lib/postgresql';
}

// The image tag is resolved at generation time (see latestPostgresImage) and passed in.
function renderDockerCompose(dbConfig, projectName, image) {
  return `name: ${projectName}
services:
  postgres:
    image: ${image}
    container_name: ${projectName}-postgres
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${dbConfig.user}
      POSTGRES_PASSWORD: ${dbConfig.password}
      POSTGRES_DB: ${dbConfig.database}
    ports:
      - '${dbConfig.port}:${POSTGRES_PORT}'
    volumes:
      - postgres_data:${postgresDataMount(image)}
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U ${dbConfig.user}']
      interval: 10s
      timeout: 5s
      retries: 5

volumes:
  postgres_data:
    driver: local`;
}

function composeImage(composeText) {
  const match = /^\s+image:\s*['"]?([^'"\s]+)/m.exec(composeText || '');
  return match ? match[1] : undefined;
}

function execText(command, args) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error) reject(new Error((stderr || error.message).trim()));
      else resolve(stdout);
    });
  });
}

// PG_MAJOR of the image config the registry describes: one config, or one per platform.
function registryPostgresMajor(json) {
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    return undefined;
  }
  const configs = parsed && parsed.config ? [parsed] : Object.values(parsed || {});
  for (const config of configs) {
    const env = (config && config.config && config.config.Env) || [];
    const line = env.find((entry) => /^PG_MAJOR=\d+$/.test(entry));
    if (line) return line.slice('PG_MAJOR='.length);
  }
  return undefined;
}

// Pins the major of the newest Postgres image, so a later pull never moves an existing data
// volume to a new major. Read from the registry, so the user's local postgres:alpine tag is
// never pulled or moved.
async function latestPostgresImage(exec = execText) {
  let json;
  try {
    json = await exec('docker', ['buildx', 'imagetools', 'inspect', 'postgres:alpine', '--format', '{{json .Image}}']);
  } catch (error) {
    throw new Error(`Docker is not reachable or the registry cannot be read, so the latest Postgres image cannot be resolved; start Docker, check the network and re-run. (${error.message})`);
  }
  const major = registryPostgresMajor(json);
  if (!major) {
    throw new Error('Cannot read PG_MAJOR from the postgres:alpine image config in the registry');
  }
  return `postgres:${major}-alpine`;
}

// An existing compose file keeps its image on re-run.
async function resolvePostgresImage(existingCompose, exec = execText) {
  return composeImage(existingCompose) || latestPostgresImage(exec);
}

async function ensureBackendPackageJson(rootDir, backendDir, args, ctx, sharedPackageName) {
  const packageJsonPath = path.join(backendDir, 'package.json');
  const raw = await fsp.readFile(packageJsonPath, 'utf8');
  const parsed = JSON.parse(raw);

  const dependencies = parsed.dependencies || {};
  const devDependencies = parsed.devDependencies || {};
  const scripts = parsed.scripts || {};

  parsed.dependencies = dependencies;
  parsed.devDependencies = devDependencies;
  parsed.scripts = scripts;

  const ranges = await backendDependencyRanges(parsed, {
    prismaVersion: args.customPrismaVersion ? args.prismaVersion : '',
    rangeOf: await decidedRangeOf(rootDir),
  });
  for (const [name, range] of Object.entries(ranges.dependencies)) {
    upsertValue(dependencies, name, range);
  }
  upsertValue(dependencies, sharedPackageName, dependencies[sharedPackageName] || '*');
  for (const [name, range] of Object.entries(ranges.devDependencies)) {
    upsertValue(devDependencies, name, range);
  }

  for (const [name, command] of Object.entries(BACKEND_SCRIPTS)) {
    upsertValue(scripts, name, command);
  }
  if ('prisma:cid' in scripts) {
    delete scripts['prisma:cid'];
  }

  const nextRaw = `${JSON.stringify(parsed, null, 2)}\n`;
  if (nextRaw !== raw) {
    await writeFileIfChanged(packageJsonPath, nextRaw, ctx);
  }
  return ranges.added;
}

// Root `npm run dev` starts Postgres before Turbo starts the apps.
function withDatabaseStart(devScript) {
  const current = devScript || 'turbo run dev';
  if (current.includes('db:start')) {
    return current;
  }
  return `npm --workspace apps/backend run db:start && ${current}`;
}

async function ensureRootDevScript(rootDir, ctx) {
  const packageJsonPath = path.join(rootDir, 'package.json');
  if (!fs.existsSync(packageJsonPath)) {
    return;
  }
  const raw = await fsp.readFile(packageJsonPath, 'utf8');
  const parsed = JSON.parse(raw);
  parsed.scripts = parsed.scripts || {};
  parsed.scripts.dev = withDatabaseStart(parsed.scripts.dev);
  const nextRaw = `${JSON.stringify(parsed, null, 2)}\n`;
  if (nextRaw !== raw) {
    await writeFileIfChanged(packageJsonPath, nextRaw, ctx);
  }
}

async function ensureDbModuleImportedInAppModule(backendDir, ctx) {
  const appModulePath = path.join(backendDir, 'src', 'app.module.ts');

  if (!fs.existsSync(appModulePath)) {
    return;
  }

  const content = await fsp.readFile(appModulePath, 'utf8');
  let updated = content;

  const hasDbImport = /from ['"]\.\/db\/db\.module['"]/.test(updated);
  const dbImportLine = "import { DbModule } from './db/db.module';";

  if (!hasDbImport) {
    const importBlockMatch = updated.match(/^(import[^\n]*\n)+/m);
    if (importBlockMatch) {
      updated = `${importBlockMatch[0]}${dbImportLine}\n${updated.slice(importBlockMatch[0].length)}`;
    } else {
      updated = `${dbImportLine}\n${updated}`;
    }
  }

  const importsArrayRegex = /imports:\s*\[([\s\S]*?)\],/m;
  const importsArrayMatch = updated.match(importsArrayRegex);

  if (importsArrayMatch && !/\bDbModule\b/.test(importsArrayMatch[1])) {
    const inner = importsArrayMatch[1];
    const replacement = inner.trim().length === 0 ? '\n    DbModule,\n  ' : `\n    DbModule,${inner}`;
    updated = updated.replace(importsArrayRegex, `imports: [${replacement}],`);
  }

  if (updated !== content) {
    await writeFileIfChanged(appModulePath, updated, ctx);
  }
}

async function ensureEnvFiles(dbConfig, ctx) {
  const envPaths = [dbConfig.envExamplePath, dbConfig.envPath];

  for (const envFilePath of envPaths) {
    const existing = (await readEnvFile(envFilePath)) || {};
    const nextValues = {
      ...existing,
      DATABASE_URL: dbConfig.databaseUrl,
    };
    for (const legacy of ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME']) {
      delete nextValues[legacy];
    }

    const rendered = serializeEnvContent(nextValues);
    await writeFileIfChanged(envFilePath, rendered, ctx);
  }
}

// Packages this run added are installed at their decided version (`name@version`), so npm
// locks exactly what the version check approved.
// One install per dependency group and save form: the specs in `added.exact` get --save-exact.
function installCommands(backendWorkspace, added) {
  const commands = [];
  const exact = added.exact ?? [];
  for (const [group, flags] of [['dependencies', []], ['devDependencies', ['--save-dev']]]) {
    const caret = added[group].filter((spec) => !exact.includes(spec));
    const pinned = added[group].filter((spec) => exact.includes(spec));
    if (caret.length > 0) commands.push(['install', ...flags, '--workspace', backendWorkspace, ...caret]);
    if (pinned.length > 0) commands.push(['install', ...flags, '--workspace', backendWorkspace, '--save-exact', ...pinned]);
  }
  return commands.length > 0 ? commands : [['install', '--workspace', backendWorkspace]];
}

async function runInstall(rootDir, backendWorkspace, added, ops) {
  for (const args of installCommands(backendWorkspace, added)) {
    await ops.runCommand('npm', args, rootDir);
  }
}

async function runStartDb(backendDir, ops) {
  await ops.runCommand('docker', ['compose', 'up', '-d', '--wait', 'postgres'], backendDir);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    printHelp();
    return;
  }

  await loadSkillLoggingUtils();

  const rootDir = detectProjectRoot(process.cwd());
  const namespace = await readNamespace(rootDir);
  const projectName = namespace.replace(/^@/, '');
  const backendDir = path.join(rootDir, 'apps', 'backend');
  const logger = await createSkillRunLogger({
    rootDir,
    skillName: 'config-prisma',
    commandArgs: process.argv.slice(2),
  });
  const ops = createSkillRunOps({
    rootDir,
    logger,
    dryRun: args.dryRun,
  });

  try {
    const backendPackageJson = await readBackendPackageJson(backendDir);
    const backendWorkspace = backendPackageJson.name || BACKEND_WORKSPACE;
    const sharedPackageName = await resolveSharedPackageName(rootDir, namespace);
    const composePath = path.join(backendDir, 'docker-compose.yml');
    const existingCompose = fs.existsSync(composePath) ? await fsp.readFile(composePath, 'utf8') : '';
    const dbConfig = await resolveDatabaseConfig(backendDir, existingCompose);
    const portNote = { env: 'kept from DATABASE_URL', compose: 'kept from docker-compose.yml', free: dbConfig.port === String(POSTGRES_PORT) ? 'free' : `${POSTGRES_PORT} is taken` }[dbConfig.portSource];
    console.log(`Postgres host port: ${dbConfig.port} (${portNote})`);
    logger.step(`Postgres host port ${dbConfig.port} (${portNote}).`);

    const ctx = {
      rootDir,
      dryRun: args.dryRun,
      changes: [],
      ops,
    };

    const prismaDir = path.join(backendDir, 'prisma');
    const prismaModelsDir = path.join(prismaDir, 'models');
    const prismaMigrationsDir = path.join(prismaDir, 'migrations');
    const prismaSeedDir = path.join(prismaDir, 'seed');
    const dbDir = path.join(backendDir, 'src', 'db');

    await ensureDir(prismaDir, ctx);
    await ensureDir(prismaModelsDir, ctx);
    await ensureDir(prismaMigrationsDir, ctx);
    await ensureDir(prismaSeedDir, ctx);
    await ensureDir(dbDir, ctx);
    const added = await ensureBackendPackageJson(rootDir, backendDir, args, ctx, sharedPackageName);
    await ensureRootDevScript(rootDir, ctx);
    await ensureEnvFiles(dbConfig, ctx);

    await writeFileIfChanged(path.join(backendDir, 'prisma.config.ts'), renderPrismaConfig(), ctx);
    await writeFileIfChanged(path.join(prismaDir, 'schema.prisma'), renderSchemaPrisma(), ctx);
    const postgresImage = await resolvePostgresImage(existingCompose);
    await writeFileIfChanged(composePath, renderDockerCompose(dbConfig, projectName, postgresImage), ctx);
    await writeFileIfChanged(path.join(dbDir, 'prisma.service.ts'), renderPrismaService(sharedPackageName), ctx);
    await writeFileIfChanged(path.join(dbDir, 'db.module.ts'), renderDbModule(), ctx);

    const seedMainPath = path.join(prismaSeedDir, 'main.ts');
    if (!fs.existsSync(seedMainPath)) {
      await writeFileIfChanged(seedMainPath, renderSeedMainTs(), ctx);
    } else {
      const seedMainContent = await fsp.readFile(seedMainPath, 'utf8');
      if (shouldReplaceLegacySeedMain(seedMainContent)) {
        logger.risk(`legacy seed will be overwritten: ${toPosix(path.relative(rootDir, seedMainPath))}`);
        await writeFileIfChanged(seedMainPath, renderSeedMainTs(), ctx);
      }
    }

    const moduleSet = new Set(args.modules.filter(Boolean));
    for (const moduleName of moduleSet) {
      const moduleFilePath = path.join(prismaModelsDir, `${moduleName}.model.prisma`);
      const legacyModuleFilePath = path.join(prismaModelsDir, `${moduleName}.prisma`);

      if (await moveFileIfExists(legacyModuleFilePath, moduleFilePath, ctx)) {
        continue;
      }

      if (fs.existsSync(moduleFilePath)) {
        continue;
      }
      await writeFileIfChanged(moduleFilePath, renderModulePrismaFile(moduleName), ctx);
    }

    const bootstrapModelFilePath = path.join(prismaModelsDir, 'bootstrap.model.prisma');
    const legacyBootstrapModelFilePath = path.join(prismaModelsDir, 'bootstrap.prisma');
    const hasDomainModels = await hasDomainModelFiles(prismaModelsDir);
    if (!hasDomainModels) {
      const bootstrapRenamed = await moveFileIfExists(legacyBootstrapModelFilePath, bootstrapModelFilePath, ctx);
      if (!bootstrapRenamed && !fs.existsSync(bootstrapModelFilePath)) {
        await writeFileIfChanged(bootstrapModelFilePath, renderBootstrapModelPrismaFile(), ctx);
      }
    }

    await ensureDbModuleImportedInAppModule(backendDir, ctx);

    if (ctx.changes.length === 0) {
      console.log('No changes required. Prisma init is already up to date.');
      logger.step('No changes needed (already converged).');
    } else {
      const modeLabel = args.dryRun ? 'Dry-run changes' : 'Applied changes';
      console.log(`\n${modeLabel}:`);
      logger.step(`${modeLabel}: ${ctx.changes.length} changes.`);
      for (const change of ctx.changes) {
        console.log(`- ${change}`);
        logger.step(change, 'CHANGE');
      }
    }

    if (args.install) {
      if (args.dryRun) {
        console.log('\nDry-run: skipped dependency installation.');
        logger.step('Install skipped in dry-run.');
      } else {
        console.log('\nInstalling backend dependencies...');
        await runInstall(rootDir, backendWorkspace, added, ops);
        console.log('Backend dependencies installed successfully.');
      }
    }

    if (args.startDb) {
      if (args.dryRun) {
        console.log('\nDry-run: skipped docker compose up.');
        logger.step('Database start skipped in dry-run.');
      } else {
        console.log('\nStarting postgres with docker compose...');
        await runStartDb(backendDir, ops);
        console.log('Postgres started successfully.');
      }
    }

    if (args.dryRun) {
      console.log('\nRun again with --apply to persist these changes.');
      logger.step('Dry-run finished. Run with --apply to persist.');
    }

    await logger.success();
  } catch (error) {
    await logger.failure(error);
    throw error;
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Bootstrap failed: ${error.message}`);
    process.exit(1);
  });
}

module.exports = {
  BACKEND_SCRIPTS,
  backendDependencyRanges,
  composeHostPort,
  composeImage,
  databasePackages,
  findFreePort,
  installCommands,
  isPortFree,
  latestPostgresImage,
  renderDockerCompose,
  resolveDatabasePort,
  resolvePostgresImage,
  withDatabaseStart,
};

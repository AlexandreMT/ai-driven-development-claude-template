#!/usr/bin/env node

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadSkillConfig } from '../../utils/resolve-skill-config.mjs';
import { requireProjectAnswer } from '../../utils/project-answers.mjs';
import { devEnginesWithNpmRange, packageManagerField } from './package-manager-field.mjs';
import { buildEnvEntries, upsertEnvContent, KEEP_EXISTING_ENV_KEYS } from './env-entries.mjs';
import { createSkillRunLogger } from '../../utils/skill-run-log.mjs';
import { createSkillRunOps } from '../../utils/skill-run-ops.mjs';
import {
  conflictKey,
  decidedInstallArgs,
  DECISION_EXIT_CODE,
  describeConflict,
  ensureVersionCheck,
  planPackageTargets,
  planVersionGroups,
  readScaffoldFacts,
  scaffoldOverrides,
  syncLegacyPeerDeps,
  undecidedConflicts,
  VERSION_CHECK_PATH,
  versionTable,
} from '../../utils/version-check.mjs';
import { applyBackendTestLayout, withUnitTestLayout, withWorkspaceJestScripts } from './backend-scripts.mjs';
import { BACKEND_PACKAGES, ROOT_DEV_PACKAGES } from './project-dependencies.mjs';
import { PROJECT_GITIGNORE_LINES, withGitignoreLines } from './project-gitignore.mjs';
import { PROJECT_PRETTIERIGNORE_LINES } from './project-prettierignore.mjs';
import { scaffoldIntoPlace } from './scaffold-into-place.mjs';
import { patchTurboTasks } from './turbo-tasks.mjs';

let activeRunLogger = null;
let activeRunOps = null;

const DEFAULT_PRETTIER_CONFIG = {
  singleQuote: true,
  trailingComma: 'all',
  semi: true,
  printWidth: 120,
  arrowParens: 'always',
  bracketSpacing: true,
};

function usage() {
  console.log(`Usage:
  node project-init.mjs [--frontend-path apps/frontend] [--backend-path apps/backend] [--frontend-port 3000] [--backend-port 4000]

Examples:
  node project-init.mjs
  node project-init.mjs --frontend-path apps/frontend --backend-path apps/api
  node project-init.mjs --frontend-path apps/frontend --backend-path services/backend
  node project-init.mjs --frontend-port 3100 --backend-port 4100`);
}

function normalizeRelativeDir(value, fieldName) {
  if (typeof value !== 'string') {
    throw new Error(`Invalid value for --${fieldName}.`);
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`Missing value for --${fieldName}`);
  }

  if (path.isAbsolute(trimmed)) {
    throw new Error(`Invalid value for --${fieldName}: must be a relative path.`);
  }

  const normalized = path.normalize(trimmed).replace(/\\/g, '/');
  if (normalized === '..' || normalized.startsWith('../')) {
    throw new Error(`Invalid value for --${fieldName}: cannot point outside repository root.`);
  }

  return normalized;
}

function normalizePathLeaf(value, fieldName) {
  const leaf = path.basename(value);
  if (!/^[a-z][a-z0-9-]*$/.test(leaf)) {
    throw new Error(`Invalid value for --${fieldName}: last segment "${leaf}" must match /^[a-z][a-z0-9-]*$/.`);
  }
}

function normalizeProjectPath(value, fieldName) {
  const normalized = normalizeRelativeDir(value, fieldName);
  normalizePathLeaf(normalized, fieldName);
  return normalized;
}

function normalizePort(value, fieldName) {
  if (!value) throw new Error(`Missing value for --${fieldName}`);
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid value for --${fieldName}: "${value}" must be an integer between 1 and 65535.`);
  }

  return parsed;
}

function normalizeEnvVarName(value, fieldName) {
  if (!value) throw new Error(`Missing value for --${fieldName}`);
  const trimmed = value.trim();

  if (!/^[A-Z][A-Z0-9_]*$/.test(trimmed)) {
    throw new Error(`Invalid value for --${fieldName}: "${trimmed}" must match /^[A-Z][A-Z0-9_]*$/.`);
  }

  return trimmed;
}

function parseArgs(argv, defaults) {
  let frontendPath = defaults.frontendAppPath;
  let backendPath = defaults.backendAppPath;
  let frontendPort = defaults.frontendPort;
  let backendPort = defaults.backendPort;
  let frontendApiUrlEnvVar = defaults.frontendApiUrlEnvVar;
  let backendPortEnvVar = defaults.backendPortEnvVar;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '--help' || arg === '-h') {
      usage();
      process.exit(0);
    }

    if (arg === '--frontend-path') {
      frontendPath = normalizeProjectPath(argv[i + 1], 'frontend-path');
      i += 1;
      continue;
    }

    if (arg === '--backend-path') {
      backendPath = normalizeProjectPath(argv[i + 1], 'backend-path');
      i += 1;
      continue;
    }

    // Backward-compatible aliases.
    if (arg === '--apps-dir') {
      const appsDir = normalizeRelativeDir(argv[i + 1], 'apps-dir');
      frontendPath = path.join(appsDir, path.basename(frontendPath)).replace(/\\/g, '/');
      backendPath = path.join(appsDir, path.basename(backendPath)).replace(/\\/g, '/');
      i += 1;
      continue;
    }

    if (arg === '--next-name' || arg === '--frontend-name') {
      const value = argv[i + 1];
      if (!value) throw new Error(`Missing value for ${arg}`);
      const name = value.trim();
      normalizePathLeaf(name, arg.slice(2));
      frontendPath = path.join(path.dirname(frontendPath), name).replace(/\\/g, '/');
      i += 1;
      continue;
    }

    if (arg === '--backend-name') {
      const value = argv[i + 1];
      if (!value) throw new Error('Missing value for --backend-name');
      const name = value.trim();
      normalizePathLeaf(name, 'backend-name');
      backendPath = path.join(path.dirname(backendPath), name).replace(/\\/g, '/');
      i += 1;
      continue;
    }

    if (arg === '--frontend-port') {
      frontendPort = normalizePort(argv[i + 1], 'frontend-port');
      i += 1;
      continue;
    }

    if (arg === '--backend-port') {
      backendPort = normalizePort(argv[i + 1], 'backend-port');
      i += 1;
      continue;
    }

    if (arg === '--frontend-api-env-var') {
      frontendApiUrlEnvVar = normalizeEnvVarName(argv[i + 1], 'frontend-api-env-var');
      i += 1;
      continue;
    }

    if (arg === '--backend-port-env-var') {
      backendPortEnvVar = normalizeEnvVarName(argv[i + 1], 'backend-port-env-var');
      i += 1;
      continue;
    }

    throw new Error(`Unknown option: ${arg}`);
  }

  if (frontendPath === backendPath) {
    throw new Error('Frontend and backend paths must be different.');
  }

  return {
    frontendPath,
    backendPath,
    frontendPort,
    backendPort,
    frontendApiUrlEnvVar,
    backendPortEnvVar,
  };
}

function runCommand(cmd, args, cwd) {
  if (!activeRunOps) {
    throw new Error('Run operations are not initialized.');
  }

  return activeRunOps.runCommand(cmd, args, cwd);
}


async function readJson(filePath) {
  const raw = await fs.readFile(filePath, 'utf8');
  return JSON.parse(raw);
}

async function writeJson(filePath, data) {
  if (!activeRunOps) {
    await fs.writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    return;
  }

  await activeRunOps.writeJsonFile(filePath, data, {
    note: path.basename(filePath),
    markRiskOnOverwrite: true,
  });
}

function ensureArrayValue(arr, value) {
  if (!Array.isArray(arr)) return [value];
  return arr.includes(value) ? arr : [...arr, value];
}

function ensureWorkspacePatterns(workspaces) {
  if (Array.isArray(workspaces)) {
    return ensureArrayValue(
      ensureArrayValue(ensureArrayValue(ensureArrayValue(workspaces, 'apps/*'), 'modules/*'), 'packages/*'),
      'packages/config/*',
    );
  }

  if (workspaces && typeof workspaces === 'object' && Array.isArray(workspaces.packages)) {
    return {
      ...workspaces,
      packages: ensureArrayValue(
        ensureArrayValue(ensureArrayValue(ensureArrayValue(workspaces.packages, 'apps/*'), 'modules/*'), 'packages/*'),
        'packages/config/*',
      ),
    };
  }

  return ['apps/*', 'modules/*', 'packages/*', 'packages/config/*'];
}

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function mergeTreeWithoutOverwrite(srcPath, destPath, relativePath = '') {
  const copied = [];
  const skipped = [];
  const sourceStat = await fs.stat(srcPath);
  const destinationExists = await pathExists(destPath);

  if (!destinationExists) {
    await fs.mkdir(path.dirname(destPath), { recursive: true });
    await fs.cp(srcPath, destPath, { recursive: sourceStat.isDirectory() });
    if (relativePath) copied.push(relativePath);
    return { copied, skipped };
  }

  const destinationStat = await fs.stat(destPath);
  if (sourceStat.isDirectory() && destinationStat.isDirectory()) {
    const entries = await fs.readdir(srcPath);
    for (const entry of entries) {
      if (entry === '.git') continue;
      const childRelativePath = relativePath ? path.join(relativePath, entry) : entry;
      const childResult = await mergeTreeWithoutOverwrite(
        path.join(srcPath, entry),
        path.join(destPath, entry),
        childRelativePath,
      );
      copied.push(...childResult.copied);
      skipped.push(...childResult.skipped);
    }
    return { copied, skipped };
  }

  if (relativePath) skipped.push(relativePath);
  return { copied, skipped };
}

async function scaffoldTurboStructureWithCreateTurbo(rootDir) {
  const hasRootGit = await pathExists(path.join(rootDir, '.git'));
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'config-project-'));
  const tempProjectName = 'turbo-template';
  const tempProjectDir = path.join(tempRoot, tempProjectName);
  const args = ['--yes', 'create-turbo@latest', tempProjectName, '--package-manager', 'npm', '--skip-install'];
  if (hasRootGit) {
    args.push('--no-git');
  }

  try {
    await runCommand('npx', args, tempRoot);

    const mergeResult = await mergeTreeWithoutOverwrite(tempProjectDir, rootDir);
    return {
      hasRootGit,
      copiedPaths: mergeResult.copied,
      skippedPaths: mergeResult.skipped,
    };
  } finally {
    if (activeRunOps) {
      await activeRunOps.removePath(tempRoot, {
        recursive: true,
        force: true,
        markRisk: false,
        note: 'cleanup temp scaffold',
      });
    } else {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  }
}

async function ensureTurboRoot(rootDir, scope) {
  const packagePath = path.join(rootDir, 'package.json');
  const turboPath = path.join(rootDir, 'turbo.json');
  const repoName = `${scope}/workspace`;
  const requiredTurboPaths = [
    '.gitignore',
    '.npmrc',
    'packages/eslint-config/package.json',
    'packages/typescript-config/package.json',
  ];
  const missingTurboPaths = [];
  for (const relativePath of requiredTurboPaths) {
    const absolutePath = path.join(rootDir, relativePath);
    if (!(await pathExists(absolutePath))) {
      missingTurboPaths.push(relativePath);
    }
  }
  const turboPathExists = await pathExists(turboPath);
  const shouldScaffoldFromTurbo = !turboPathExists || missingTurboPaths.length > 0;
  let scaffoldResult = null;
  if (shouldScaffoldFromTurbo) {
    scaffoldResult = await scaffoldTurboStructureWithCreateTurbo(rootDir);
  }

  let rootPkg = {};
  let pkgExists = false;
  if (await pathExists(packagePath)) {
    rootPkg = await readJson(packagePath);
    pkgExists = true;
  }

  const nextPkg = {
    ...rootPkg,
    name: typeof rootPkg.name === 'string' && rootPkg.name.trim() ? rootPkg.name : repoName,
    private: true,
    scripts: {
      ...(rootPkg.scripts ?? {}),
    },
    workspaces: ensureWorkspacePatterns(rootPkg.workspaces),
  };
  nextPkg.scripts.dev = nextPkg.scripts.dev ?? 'turbo run dev';
  nextPkg.scripts.build = nextPkg.scripts.build ?? 'turbo run build';
  nextPkg.scripts.lint = nextPkg.scripts.lint ?? 'turbo run lint';
  nextPkg.scripts.test = 'turbo run test';
  nextPkg.packageManager = packageManagerField(nextPkg, execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim());
  if (nextPkg.devEngines) nextPkg.devEngines = devEnginesWithNpmRange(nextPkg.devEngines);

  const turboExists = await pathExists(turboPath);
  if (!turboExists) {
    await writeJson(turboPath, {
      $schema: 'https://turbo.build/schema.json',
      tasks: {
        build: {
          dependsOn: ['^build'],
          outputs: ['.next/**', 'dist/**'],
        },
        lint: {
          dependsOn: ['^lint'],
        },
        test: {
          dependsOn: ['^test'],
          cache: false,
        },
        dev: {
          cache: false,
          persistent: true,
        },
      },
    });
  }

  const pkgChanged = JSON.stringify(rootPkg) !== JSON.stringify(nextPkg);
  if (!pkgExists || pkgChanged) {
    await writeJson(packagePath, nextPkg);
  }

  return {
    createdTurbo: !turboExists,
    createdPackageJson: !pkgExists,
    scaffoldedWithCreateTurbo: shouldScaffoldFromTurbo,
    missingTurboPathsBefore: missingTurboPaths,
    copiedScaffoldPaths: scaffoldResult ? scaffoldResult.copiedPaths : [],
    skippedScaffoldPaths: scaffoldResult ? scaffoldResult.skippedPaths : [],
  };
}

function hasDependency(pkg, depName) {
  const groups = [pkg.dependencies, pkg.devDependencies, pkg.optionalDependencies, pkg.peerDependencies];

  return groups.some((group) => group && typeof group === 'object' && depName in group);
}

// Installs a missing package at the version /new-project's version check decided.
async function ensureDependency({ rootDir, packageJsonPath, depName, dev, cwd }) {
  if (!(await pathExists(packageJsonPath))) {
    throw new Error(`Missing package.json: ${packageJsonPath}`);
  }

  const pkg = await readJson(packageJsonPath);
  if (hasDependency(pkg, depName)) {
    return false;
  }

  console.log(`Installing dependency "${depName}" in ${cwd}...`);
  for (const args of await decidedInstallArgs(rootDir, [depName])) {
    await runCommand('npm', ['install', ...(dev ? ['-D'] : []), ...args], cwd);
  }
  return true;
}

// Pins each scaffold package a version decision moved (a scaffold tool's peer, such as the root
// typescript that eslint-config-next's typescript-eslint rejects) to its decided version, exact,
// in the dependency group the scaffold declared it in. Already pinned: nothing runs.
async function applyScaffoldOverrides(rootDir, overrides) {
  for (const { workspace, name, version } of overrides) {
    const cwd = path.join(rootDir, workspace);
    const pkg = await readJson(path.join(cwd, 'package.json'));
    const dev = pkg.devDependencies?.[name] !== undefined;
    if ((dev ? pkg.devDependencies : pkg.dependencies)?.[name] === version) continue;
    console.log(`Moving the scaffold's ${name} to ${version} in ${workspace}, as the version decision chose...`);
    await runCommand('npm', ['install', ...(dev ? ['-D'] : []), '--save-exact', `${name}@${version}`], cwd);
    activeRunLogger?.step(`${name} moved to ${version} in ${workspace} (version decision on a scaffold tool's peer).`);
  }
}

async function readPackageName(packageJsonPath) {
  if (!(await pathExists(packageJsonPath))) return '';
  const pkg = await readJson(packageJsonPath);
  return typeof pkg.name === 'string' ? pkg.name : '';
}

async function ensurePackageName(packageJsonPath, expectedName) {
  if (!(await pathExists(packageJsonPath))) {
    return false;
  }

  const pkg = await readJson(packageJsonPath);
  if (pkg.name === expectedName) {
    return false;
  }

  pkg.name = expectedName;
  await writeJson(packageJsonPath, pkg);
  return true;
}

function buildScopedPackageName(scope, packageName) {
  if (typeof packageName === 'string' && packageName.includes('/')) {
    const [, leaf = ''] = packageName.split('/');
    if (leaf) return `${scope}/${leaf}`;
  }
  return `${scope}/${packageName}`;
}

function rewriteMappedDependencyGroup(group, renameMap) {
  if (!group || typeof group !== 'object') return { changed: false, value: group };
  let changed = false;
  const next = {};

  for (const [depName, depVersion] of Object.entries(group)) {
    const mappedName = renameMap.get(depName) ?? depName;
    if (mappedName !== depName) changed = true;
    next[mappedName] = depVersion;
  }

  return { changed, value: next };
}

async function listWorkspacePackageJsonPaths(rootDir) {
  const roots = ['apps', 'modules', 'packages'];
  const results = [];

  for (const root of roots) {
    const rootPath = path.join(rootDir, root);
    if (!(await pathExists(rootPath))) continue;

    const topLevel = await fs.readdir(rootPath, { withFileTypes: true });
    for (const entry of topLevel) {
      if (!entry.isDirectory()) continue;
      const packageJsonPath = path.join(rootPath, entry.name, 'package.json');
      if (await pathExists(packageJsonPath)) {
        results.push(packageJsonPath);
      }
    }
  }

  return results;
}

async function applyNamespaceToWorkspacePackages({ rootDir, scope }) {
  const packageJsonPaths = await listWorkspacePackageJsonPaths(rootDir);
  const packageFiles = [];
  const renameMap = new Map();

  for (const packageJsonPath of packageJsonPaths) {
    const pkg = await readJson(packageJsonPath);
    const currentName =
      typeof pkg.name === 'string' && pkg.name.trim() ? pkg.name : path.basename(path.dirname(packageJsonPath));
    const scopedName = buildScopedPackageName(scope, currentName);

    packageFiles.push({
      path: packageJsonPath,
      pkg,
      currentName,
      scopedName,
    });

    renameMap.set(currentName, scopedName);
  }

  const changedPackageNames = [];
  const changedPackageJsonPaths = [];

  for (const packageFile of packageFiles) {
    const { path: packageJsonPath, pkg, currentName, scopedName } = packageFile;
    let changed = false;

    if (pkg.name !== scopedName) {
      pkg.name = scopedName;
      changed = true;
      changedPackageNames.push(scopedName);
    }

    const groups = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

    for (const groupName of groups) {
      const rewriteResult = rewriteMappedDependencyGroup(pkg[groupName], renameMap);
      if (rewriteResult.changed) {
        pkg[groupName] = rewriteResult.value;
        changed = true;
      }
    }

    if (changed) {
      await writeJson(packageJsonPath, pkg);
      changedPackageJsonPaths.push(packageJsonPath);
    }
  }

  return {
    changedPackageNames,
    changedPackageJsonPaths,
    packageCount: packageFiles.length,
  };
}

async function isNestAppDirectory(backendDir) {
  const packageJsonPath = path.join(backendDir, 'package.json');
  const mainPath = path.join(backendDir, 'src', 'main.ts');
  if (!(await pathExists(packageJsonPath))) return false;
  if (!(await pathExists(mainPath))) return false;

  const pkg = await readJson(packageJsonPath);
  return hasDependency(pkg, '@nestjs/core');
}

async function isNextAppDirectory(frontendDir) {
  const packageJsonPath = path.join(frontendDir, 'package.json');
  if (!(await pathExists(packageJsonPath))) return false;
  const pkg = await readJson(packageJsonPath);
  return hasDependency(pkg, 'next');
}

async function isDirectoryEmpty(targetPath) {
  if (!(await pathExists(targetPath))) return true;
  const entries = await fs.readdir(targetPath);
  return entries.length === 0;
}

function hasDependencySuffix(group, suffix) {
  if (!group || typeof group !== 'object') return false;
  return Object.keys(group).some((depName) => depName.endsWith(suffix));
}

function isLikelyTurboDefaultAppPackage(pkg, appLeaf) {
  if (!pkg || typeof pkg !== 'object') return false;
  if (!pkg.scripts || typeof pkg.scripts !== 'object') return false;
  if (!('check-types' in pkg.scripts)) return false;

  const hasUiDependency = hasDependencySuffix(pkg.dependencies, '/ui');
  const hasEslintConfig = hasDependencySuffix(pkg.devDependencies, '/eslint-config');
  const hasTsConfig = hasDependencySuffix(pkg.devDependencies, '/typescript-config');
  if (!hasUiDependency || !hasEslintConfig || !hasTsConfig) return false;

  const name = typeof pkg.name === 'string' ? pkg.name : '';
  return name.endsWith(`/${appLeaf}`) || appLeaf === 'docs' || appLeaf === 'web';
}

function isLikelyTurboDefaultUiPackage(pkg) {
  if (!pkg || typeof pkg !== 'object') return false;
  if (!pkg.scripts || typeof pkg.scripts !== 'object') return false;
  if (!pkg.devDependencies || typeof pkg.devDependencies !== 'object') return false;
  if (!pkg.dependencies || typeof pkg.dependencies !== 'object') return false;

  const name = typeof pkg.name === 'string' ? pkg.name : '';
  const hasUiName = name.endsWith('/ui');
  const hasCheckTypesScript = 'check-types' in pkg.scripts;
  const hasGenerateComponentScript =
    typeof pkg.scripts['generate:component'] === 'string' &&
    pkg.scripts['generate:component'].includes('turbo gen react-component');
  const hasReactDeps = 'react' in pkg.dependencies && 'react-dom' in pkg.dependencies;
  const hasEslintConfig = hasDependencySuffix(pkg.devDependencies, '/eslint-config');
  const hasTsConfig = hasDependencySuffix(pkg.devDependencies, '/typescript-config');

  return (
    hasUiName && hasCheckTypesScript && hasGenerateComponentScript && hasReactDeps && hasEslintConfig && hasTsConfig
  );
}

async function removeDefaultTurboApps({ rootDir, frontendPath, backendPath }) {
  const candidates = ['apps/docs', 'apps/web'];
  const removed = [];

  for (const candidate of candidates) {
    if (candidate === backendPath) continue;

    const candidateDir = path.join(rootDir, candidate);
    const packageJsonPath = path.join(candidateDir, 'package.json');
    if (!(await pathExists(packageJsonPath))) continue;

    const pkg = await readJson(packageJsonPath);
    const appLeaf = path.basename(candidate);
    const isDefaultTemplate = isLikelyTurboDefaultAppPackage(pkg, appLeaf);
    if (!isDefaultTemplate) continue;

    if (candidate === frontendPath) {
      console.log(`Removing Turbo default app at ${candidate} before creating configured frontend.`);
    } else {
      console.log(`Removing unused Turbo default app at ${candidate}.`);
    }

    if (!activeRunOps) {
      throw new Error('Run operations are not initialized.');
    }
    await activeRunOps.removePath(candidateDir, {
      recursive: true,
      force: true,
      markRisk: true,
      note: 'remove default turbo app',
    });
    removed.push(candidate);
  }

  return removed;
}

async function removeDefaultTurboPackages({ rootDir }) {
  const candidate = 'packages/ui';
  const candidateDir = path.join(rootDir, candidate);
  const packageJsonPath = path.join(candidateDir, 'package.json');
  if (!(await pathExists(packageJsonPath))) return [];

  const pkg = await readJson(packageJsonPath);
  if (!isLikelyTurboDefaultUiPackage(pkg)) return [];

  console.log(`Removing unused Turbo default package at ${candidate}.`);
  if (!activeRunOps) {
    throw new Error('Run operations are not initialized.');
  }
  await activeRunOps.removePath(candidateDir, {
    recursive: true,
    force: true,
    markRisk: true,
    note: 'remove default turbo package',
  });
  return [candidate];
}

async function ensureFrontendApp({ rootDir, frontendPath, frontendName, frontendParentDir }) {
  const frontendDir = path.join(rootDir, frontendPath);
  const frontendExists = await pathExists(frontendDir);
  const isNextApp = frontendExists && (await isNextAppDirectory(frontendDir));

  if (isNextApp) {
    return false;
  }

  if (frontendExists && !(await isDirectoryEmpty(frontendDir))) {
    throw new Error(
      `Frontend directory already exists and is not a Next.js app: ${frontendPath}. Refusing to overwrite.`,
    );
  }

  if (!activeRunOps) {
    throw new Error('Run operations are not initialized.');
  }
  await activeRunOps.ensureDir(frontendParentDir, {
    note: 'frontend directory preparation',
  });
  console.log(`Creating Next.js app: ${frontendName}`);
  // Scaffolded in a temp folder and moved into place when done; the root install follows.
  await scaffoldIntoPlace({
    targetDir: frontendDir,
    scaffold: (tempParent, leaf) =>
      runCommand('npx', ['create-next-app@latest', leaf, '--yes', '--use-npm', '--src-dir', '--disable-git', '--skip-install'], tempParent),
  });
  return true;
}

async function ensureBackendApp({ rootDir, backendPath, backendName, backendParentDir }) {
  const backendDir = path.join(rootDir, backendPath);
  const backendExists = await pathExists(backendDir);
  const isNestApp = backendExists && (await isNestAppDirectory(backendDir));

  if (isNestApp) {
    return false;
  }

  if (backendExists && !(await isDirectoryEmpty(backendDir))) {
    throw new Error(`Backend directory already exists and is not a NestJS app: ${backendPath}. Refusing to overwrite.`);
  }

  if (!activeRunOps) {
    throw new Error('Run operations are not initialized.');
  }
  await activeRunOps.ensureDir(backendParentDir, {
    note: 'backend directory preparation',
  });
  // Always the latest CLI through npx: a globally installed `nest` can be an older major.
  // The kit's backend skills are CommonJS and tested with Jest (--type cjs); the template's
  // optional observability service and agent skills are left out; nothing prompts.
  console.log(`Creating NestJS app with npx @nestjs/cli@latest: ${backendName}`);
  await scaffoldIntoPlace({
    targetDir: backendDir,
    scaffold: (tempParent, leaf) => runCommand('npx', ['--yes', '@nestjs/cli@latest', ...nestNewArgs(leaf)], tempParent),
  });
  // The template's AGENTS.md says the app's production telemetry goes to NestJS Observe and
  // tells agents to link it, which is not true without --observe. The root CLAUDE.md and
  // .claude/rules carry the project's agent guidance.
  await activeRunOps.removePath(path.join(backendDir, 'AGENTS.md'), {
    note: 'NestJS template AGENTS.md (NestJS Observe instructions)',
    markRisk: false,
  });

  return true;
}

export const nestNewArgs = (leaf) => [
  'new',
  leaf,
  '--skip-git',
  '--skip-install',
  '--package-manager',
  'npm',
  '--type',
  'cjs',
  '--no-observe',
  '--skip-skills',
  '--no-interactive',
];

function escapeRegExp(input) {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function upsertEnvFile(filePath, entries, { keepExisting = [] } = {}) {
  const previous = (await pathExists(filePath)) ? await fs.readFile(filePath, 'utf8') : '';
  const next = upsertEnvContent(previous, entries, { keepExisting });

  if (previous === next) {
    return false;
  }

  if (!activeRunOps) {
    throw new Error('Run operations are not initialized.');
  }
  await activeRunOps.writeTextFile(filePath, next, {
    ensureNewline: false,
    markRiskOnOverwrite: true,
    note: path.basename(filePath),
  });
  return true;
}

async function writeEnvFiles({
  rootDir,
  frontendPath,
  backendPath,
  frontendPort,
  backendPort,
  frontendApiUrlEnvVar,
  backendPortEnvVar,
  auth,
}) {
  const webDir = path.join(rootDir, frontendPath);
  const backendDir = path.join(rootDir, backendPath);
  const {
    frontend: frontendEntries,
    backend: backendEntries,
    backendExample: backendExampleEntries,
  } = buildEnvEntries({ auth, frontendPort, backendPort, frontendApiUrlEnvVar, backendPortEnvVar });

  const changedFiles = [];

  if (await upsertEnvFile(path.join(webDir, '.env.example'), frontendEntries)) {
    changedFiles.push(path.join(frontendPath, '.env.example'));
  }
  if (await upsertEnvFile(path.join(webDir, '.env'), frontendEntries)) {
    changedFiles.push(path.join(frontendPath, '.env'));
  }
  if (await upsertEnvFile(path.join(backendDir, '.env.example'), backendExampleEntries)) {
    changedFiles.push(path.join(backendPath, '.env.example'));
  }
  if (await upsertEnvFile(path.join(backendDir, '.env'), backendEntries, {
      keepExisting: KEEP_EXISTING_ENV_KEYS,
    })) {
    changedFiles.push(path.join(backendPath, '.env'));
  }

  return changedFiles;
}

async function patchRootPackageJson(rootDir, scope) {
  const packagePath = path.join(rootDir, 'package.json');
  const pkg = await readJson(packagePath);
  const repoName = `${scope}/workspace`;

  if (!pkg.name || pkg.name === 'turbo-template') {
    pkg.name = repoName;
  }

  pkg.scripts = pkg.scripts ?? {};
  pkg.scripts.test = 'turbo run test';
  pkg.scripts.format = pkg.scripts.format ?? 'prettier --write "**/*.{ts,tsx,md}"';

  await writeJson(packagePath, pkg);
}

async function ensureRootPrettierConfig(rootDir) {
  const prettierConfigPath = path.join(rootDir, '.prettierrc');
  const expectedContent = `${JSON.stringify(DEFAULT_PRETTIER_CONFIG, null, 2)}\n`;
  const fileExists = await pathExists(prettierConfigPath);
  const previousContent = fileExists
    ? await fs.readFile(prettierConfigPath, 'utf8')
    : '';

  if (previousContent === expectedContent) {
    return { updated: false, created: false };
  }

  if (!activeRunOps) {
    throw new Error('Run operations are not initialized.');
  }
  await activeRunOps.writeTextFile(prettierConfigPath, expectedContent, {
    ensureNewline: false,
    markRiskOnOverwrite: true,
    note: '.prettierrc',
  });
  return { updated: true, created: !fileExists };
}

async function patchBackendPackageJson({ rootDir, backendPath }) {
  const packagePath = path.join(rootDir, backendPath, 'package.json');
  if (!(await pathExists(packagePath))) {
    return { updated: false, skipped: true };
  }

  const pkg = await readJson(packagePath);
  const original = JSON.stringify(pkg);

  pkg.scripts = withWorkspaceJestScripts(pkg.scripts);
  if (!pkg.scripts.dev) {
    pkg.scripts.dev = pkg.scripts['start:dev'] ?? 'nest start --watch';
  }
  pkg.jest = withUnitTestLayout(pkg.jest);
  const moved = await applyBackendTestLayout(path.join(rootDir, backendPath));

  const next = JSON.stringify(pkg);
  if (next === original) {
    return { updated: moved.length > 0, skipped: false };
  }

  await writeJson(packagePath, pkg);
  return { updated: true, skipped: false };
}

async function patchTurboJson(rootDir) {
  const turboPath = path.join(rootDir, 'turbo.json');
  await writeJson(turboPath, patchTurboTasks(await readJson(turboPath)));
}

async function ensureProjectGitignore(rootDir) {
  const gitignorePath = path.join(rootDir, '.gitignore');
  const previous = (await pathExists(gitignorePath)) ? await fs.readFile(gitignorePath, 'utf8') : '';
  const next = withGitignoreLines(previous, PROJECT_GITIGNORE_LINES);
  if (next === previous) return false;
  await activeRunOps.writeTextFile(gitignorePath, next, { ensureNewline: false, note: '.gitignore' });
  return true;
}

async function ensureProjectPrettierignore(rootDir) {
  const prettierignorePath = path.join(rootDir, '.prettierignore');
  const previous = (await pathExists(prettierignorePath)) ? await fs.readFile(prettierignorePath, 'utf8') : '';
  const next = withGitignoreLines(previous, PROJECT_PRETTIERIGNORE_LINES);
  if (next === previous) return false;
  await activeRunOps.writeTextFile(prettierignorePath, next, { ensureNewline: false, note: '.prettierignore' });
  return true;
}

async function patchBackendMain({ rootDir, backendPath, backendPort, backendPortEnvVar }) {
  const mainPath = path.join(rootDir, backendPath, 'src', 'main.ts');
  if (!(await pathExists(mainPath))) {
    return { updated: false, skipped: true };
  }

  let content = await fs.readFile(mainPath, 'utf8');
  const original = content;

  if (content.includes('import "dotenv/config";')) {
    content = content.replace('import "dotenv/config";', "import 'dotenv/config';");
  }

  if (!content.includes("import 'dotenv/config';")) {
    content = `import 'dotenv/config';\n${content}`;
  }

  if (!content.includes('app.enableCors();')) {
    content = content.replace(
      /const app = await NestFactory\.create\(AppModule\);\s*/,
      'const app = await NestFactory.create(AppModule);\n  app.enableCors();\n',
    );
  }

  const portVariableName = `process.env.${backendPortEnvVar}`;
  const desiredPortLine = `const port = Number(${portVariableName} ?? ${backendPort});`;
  const portAssignmentRegex = /const\s+port\s*=\s*[^;]+;/;
  const listenCallRegex = /await app\.listen\(([^;]+)\);/;

  if (portAssignmentRegex.test(content)) {
    content = content.replace(portAssignmentRegex, desiredPortLine);
    content = content.replace(listenCallRegex, 'await app.listen(port);');
  } else if (listenCallRegex.test(content)) {
    content = content.replace(listenCallRegex, `${desiredPortLine}\n  await app.listen(port);`);
  }

  if (content === original) {
    return { updated: false, skipped: false };
  }

  if (!activeRunOps) {
    throw new Error('Run operations are not initialized.');
  }
  await activeRunOps.writeTextFile(mainPath, content, {
    ensureNewline: false,
    markRiskOnOverwrite: true,
    note: 'backend main.ts',
  });
  return { updated: true, skipped: false };
}

function findMatchingToken(content, startIndex, openToken, closeToken) {
  let depth = 0;
  for (let index = startIndex; index < content.length; index += 1) {
    const char = content[index];

    if (char === openToken) {
      depth += 1;
      continue;
    }

    if (char === closeToken) {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }

  return -1;
}

function hasWildcardPatternForProtocol(patternContent, protocol) {
  const protocolMatcher = new RegExp(`protocol\\s*:\\s*["']${escapeRegExp(protocol)}["']`);
  const hostnameMatcher = /hostname\s*:\s*["']\*\*["']/;
  return protocolMatcher.test(patternContent) && hostnameMatcher.test(patternContent);
}

function buildRemotePatternItem(protocol, indent) {
  return [`${indent}{`, `${indent}  protocol: "${protocol}",`, `${indent}  hostname: "**",`, `${indent}}`].join('\n');
}

function ensureNextRemotePatterns(content) {
  const nextConfigDeclaration = /const\s+nextConfig(?:\s*:\s*NextConfig)?\s*=\s*\{/m;
  const declarationMatch = nextConfigDeclaration.exec(content);

  if (!declarationMatch || declarationMatch.index === undefined) {
    return { updated: false, nextContent: content, reason: 'unsupported-structure' };
  }

  const declarationStart = declarationMatch.index;
  const configObjectStart = declarationStart + declarationMatch[0].lastIndexOf('{');
  const configObjectEnd = findMatchingToken(content, configObjectStart, '{', '}');

  if (configObjectEnd < 0) {
    return { updated: false, nextContent: content, reason: 'unbalanced-config' };
  }

  const configBody = content.slice(configObjectStart + 1, configObjectEnd);
  const imagesBlockRegex = /\bimages\s*:\s*\{/m;
  const imagesMatch = imagesBlockRegex.exec(configBody);

  if (!imagesMatch) {
    const remotePatternsBlock = [
      '  images: {',
      '    remotePatterns: [',
      buildRemotePatternItem('https', '      ') + ',',
      buildRemotePatternItem('http', '      '),
      '    ],',
      '  },',
    ].join('\n');

    const injected = `${content.slice(
      0,
      configObjectStart + 1,
    )}\n${remotePatternsBlock}${content.slice(configObjectStart + 1)}`;
    return { updated: true, nextContent: injected, reason: 'inserted-images-block' };
  }

  const imagesAbsoluteStart = configObjectStart + 1 + imagesMatch.index + imagesMatch[0].lastIndexOf('{');
  const imagesAbsoluteEnd = findMatchingToken(content, imagesAbsoluteStart, '{', '}');

  if (imagesAbsoluteEnd < 0) {
    return { updated: false, nextContent: content, reason: 'unbalanced-images' };
  }

  const imagesBody = content.slice(imagesAbsoluteStart + 1, imagesAbsoluteEnd);
  const remotePatternsRegex = /\bremotePatterns\s*:\s*\[/m;
  const remotePatternsMatch = remotePatternsRegex.exec(imagesBody);

  if (!remotePatternsMatch) {
    const remotePatternsBlock = [
      '    remotePatterns: [',
      buildRemotePatternItem('https', '      ') + ',',
      buildRemotePatternItem('http', '      '),
      '    ],',
    ].join('\n');

    const injected = `${content.slice(
      0,
      imagesAbsoluteStart + 1,
    )}\n${remotePatternsBlock}${content.slice(imagesAbsoluteStart + 1)}`;
    return {
      updated: true,
      nextContent: injected,
      reason: 'inserted-remote-patterns',
    };
  }

  const remotePatternsAbsoluteStart =
    imagesAbsoluteStart + 1 + remotePatternsMatch.index + remotePatternsMatch[0].lastIndexOf('[');
  const remotePatternsAbsoluteEnd = findMatchingToken(content, remotePatternsAbsoluteStart, '[', ']');

  if (remotePatternsAbsoluteEnd < 0) {
    return {
      updated: false,
      nextContent: content,
      reason: 'unbalanced-remote-patterns',
    };
  }

  const remotePatternsBody = content.slice(remotePatternsAbsoluteStart + 1, remotePatternsAbsoluteEnd);
  const hasHttps = hasWildcardPatternForProtocol(remotePatternsBody, 'https');
  const hasHttp = hasWildcardPatternForProtocol(remotePatternsBody, 'http');

  if (hasHttps && hasHttp) {
    return { updated: false, nextContent: content, reason: 'already-configured' };
  }

  const missingItems = [];
  if (!hasHttps) {
    missingItems.push(buildRemotePatternItem('https', '      '));
  }
  if (!hasHttp) {
    missingItems.push(buildRemotePatternItem('http', '      '));
  }

  const trimmedPatternsBody = remotePatternsBody.trim();
  const prependComma = trimmedPatternsBody.length > 0 && !trimmedPatternsBody.endsWith(',');
  const addition = `${prependComma ? ',' : ''}\n${missingItems.join(',\n')}\n    `;

  const injected = `${content.slice(
    0,
    remotePatternsAbsoluteEnd,
  )}${addition}${content.slice(remotePatternsAbsoluteEnd)}`;
  return {
    updated: true,
    nextContent: injected,
    reason: 'appended-missing-patterns',
  };
}

async function patchFrontendNextConfig({ rootDir, frontendPath }) {
  const frontendDir = path.join(rootDir, frontendPath);
  const candidates = ['next.config.ts', 'next.config.mjs', 'next.config.js'];
  let configPath = '';

  for (const candidate of candidates) {
    const absolutePath = path.join(frontendDir, candidate);
    if (await pathExists(absolutePath)) {
      configPath = absolutePath;
      break;
    }
  }

  if (!configPath) {
    return { updated: false, skipped: true, reason: 'file-not-found', file: '' };
  }

  const content = await fs.readFile(configPath, 'utf8');
  const patchResult = ensureNextRemotePatterns(content);

  if (!patchResult.updated) {
    return {
      updated: false,
      skipped: false,
      reason: patchResult.reason,
      file: path.relative(rootDir, configPath).replace(/\\/g, '/'),
    };
  }

  if (!activeRunOps) {
    throw new Error('Run operations are not initialized.');
  }
  await activeRunOps.writeTextFile(configPath, patchResult.nextContent, {
    ensureNewline: false,
    markRiskOnOverwrite: true,
    note: path.basename(configPath),
  });
  return {
    updated: true,
    skipped: false,
    reason: patchResult.reason,
    file: path.relative(rootDir, configPath).replace(/\\/g, '/'),
  };
}

async function main() {
  // Always apply bootstrap to the current working directory where the user invokes the skill.
  const rootDir = process.cwd();
  // Fail fast, before the run logger creates its log directory.
  const auth = await requireProjectAnswer(rootDir, 'auth');
  const logger = await createSkillRunLogger({
    rootDir,
    skillName: 'config-project',
    commandArgs: process.argv.slice(2),
    deferGitignoreEnsure: true,
    gitignoreCreateIfMissing: false,
  });

  try {
    activeRunLogger = logger;
    activeRunOps = createSkillRunOps({
      rootDir,
      logger,
      dryRun: false,
    });
    const skillConfig = await loadSkillConfig(rootDir);

    const {
      frontendPath,
      backendPath,
      frontendPort,
      backendPort,
      frontendApiUrlEnvVar,
      backendPortEnvVar,
    } = parseArgs(process.argv.slice(2), skillConfig.defaults);

    const scope = await requireProjectAnswer(rootDir, 'namespace');

    const frontendDir = path.join(rootDir, frontendPath);
    const backendDir = path.join(rootDir, backendPath);
    const frontendParentDir = path.dirname(frontendDir);
    const backendParentDir = path.dirname(backendDir);
    const frontendName = path.basename(frontendPath);
    const backendName = path.basename(backendPath);
    const frontendPackageName = `${scope}/${frontendName}`;
    const backendPackageName = `${scope}/${backendName}`;

    console.log(
      `Bootstrap config: scope="${scope}", frontendPath="${frontendPath}:${frontendPort}", backendPath="${backendPath}:${backendPort}"`,
    );
    logger.step(
      `Resolved configuration: scope=${scope}, frontend=${frontendPath}:${frontendPort}, backend=${backendPath}:${backendPort}.`,
    );

    const turboResult = await ensureTurboRoot(rootDir, scope);
    if (turboResult.scaffoldedWithCreateTurbo) {
      const copiedCount = turboResult.copiedScaffoldPaths.length;
      console.log(`TurboRepo base reconciled using create-turbo (copied missing paths: ${copiedCount}).`);
      logger.step(`TurboRepo base reconciled with create-turbo (copied items: ${copiedCount}).`);
    } else if (turboResult.createdTurbo || turboResult.createdPackageJson) {
      const createdItems = [];
      if (turboResult.createdPackageJson) createdItems.push('package.json');
      if (turboResult.createdTurbo) createdItems.push('turbo.json');
      console.log(`TurboRepo base created/updated: ${createdItems.join(', ')}`);
      logger.step(`TurboRepo base created/updated: ${createdItems.join(', ')}.`);
    } else {
      console.log('TurboRepo already detected at current directory.');
      logger.step('TurboRepo structure already exists in the current directory.');
    }

    if (await ensureProjectGitignore(rootDir)) {
      console.log(`.gitignore now ignores: ${PROJECT_GITIGNORE_LINES.join(', ')}`);
      logger.step(`.gitignore keeps local files out of git: ${PROJECT_GITIGNORE_LINES.join(', ')}.`);
    }

    const removedDefaultApps = await removeDefaultTurboApps({
      rootDir,
      frontendPath,
      backendPath,
    });
    const removedDefaultPackages = await removeDefaultTurboPackages({ rootDir });
    const removedDefaultProjects = [...removedDefaultApps, ...removedDefaultPackages];
    if (removedDefaultProjects.length > 0) {
      console.log(`Removed default Turbo template projects before app bootstrap: ${removedDefaultProjects.join(', ')}`);
      logger.step(`Default Turbo projects removed before bootstrap: ${removedDefaultProjects.join(', ')}.`);
    } else {
      console.log('No default Turbo template projects needed removal.');
      logger.step('No default Turbo project needed removal.');
    }

    const frontendCreated = await ensureFrontendApp({
      rootDir,
      frontendPath,
      frontendName,
      frontendParentDir,
    });
    console.log(
      frontendCreated ? `Frontend app created at ${frontendPath}.` : `Frontend app already exists at ${frontendPath}.`,
    );
    logger.step(frontendCreated ? `Frontend created in ${frontendPath}.` : `Frontend already existed in ${frontendPath}.`);

    const backendCreated = await ensureBackendApp({
      rootDir,
      backendPath,
      backendName,
      backendParentDir,
    });
    console.log(
      backendCreated ? `Backend app created at ${backendPath}.` : `Backend app already exists at ${backendPath}.`,
    );
    logger.step(backendCreated ? `Backend created in ${backendPath}.` : `Backend already existed in ${backendPath}.`);

    const frontendPackagePath = path.join(frontendDir, 'package.json');
    const backendPackagePath = path.join(backendDir, 'package.json');

    const workspaceNamespaceResult = await applyNamespaceToWorkspacePackages({
      rootDir,
      scope,
    });
    const frontendNameChanged = await ensurePackageName(frontendPackagePath, frontendPackageName);
    const backendNameChanged = await ensurePackageName(backendPackagePath, backendPackageName);

    const namespaceChanged =
      workspaceNamespaceResult.changedPackageJsonPaths.length > 0 || frontendNameChanged || backendNameChanged;
    if (namespaceChanged) {
      const nextFrontendName = await readPackageName(frontendPackagePath);
      const nextBackendName = await readPackageName(backendPackagePath);
      console.log(
        `Namespace synchronized (${workspaceNamespaceResult.packageCount} workspace packages): frontend="${nextFrontendName}", backend="${nextBackendName}"`,
      );
      logger.step(`Namespace synced across ${workspaceNamespaceResult.packageCount} workspace packages.`);
    } else {
      console.log('Namespace already applied to workspace/front-end/back-end packages.');
      logger.step('Namespace was already applied to workspace/frontend/backend.');
    }

    // The apps were scaffolded without installing: one install at the root, as a workspace.
    if (frontendCreated || backendCreated || !(await pathExists(path.join(rootDir, 'node_modules')))) {
      console.log('Installing the workspace dependencies at the root...');
      await runCommand('npm', ['install'], rootDir);
      logger.step('Workspace dependencies installed at the root.');
    }

    // The scaffold is in place: resolve and check the versions of every package the kit adds,
    // against the scaffold and each other, before anything is installed.
    const versions = await ensureVersionCheck({
      rootDir,
      targets: planPackageTargets({ auth }, { frontend: frontendPath, backend: backendPath, shared: skillConfig.defaults.sharedModulePath }),
      readFacts: () => readScaffoldFacts(rootDir, ['.', frontendPath, backendPath]),
      groups: planVersionGroups(),
    });
    const belowLatest = versionTable(versions);
    if (belowLatest.length > 0) console.log(['Versions below their latest stable release:', ...belowLatest.map((row) => `  ${row}`)].join('\n'));
    const pending = undecidedConflicts(versions);
    if (pending.length > 0) {
      for (const conflict of pending) console.log(describeConflict(conflict).join('\n'));
      console.log(`Decide each conflict from ${VERSION_CHECK_PATH}, then re-run /new-project with --version-decision <key>=<optionId>.`);
      logger.step(`Stopped for version decisions: ${pending.map(conflictKey).join(', ')}.`);
      await logger.success();
      return DECISION_EXIT_CODE;
    }
    logger.step(`Versions checked (${VERSION_CHECK_PATH}).`);
    const npmrcChange = await syncLegacyPeerDeps(rootDir, versions);
    if (npmrcChange === 'added') {
      console.log('A force-latest decision keeps a peer conflict: legacy-peer-deps=true written to .npmrc.');
      logger.risk('legacy-peer-deps=true written to .npmrc (force-latest decision): npm no longer checks peer dependencies in this project.');
    } else if (npmrcChange === 'removed') {
      console.log('No force-latest decision is left: legacy-peer-deps=true removed from .npmrc.');
      logger.step('legacy-peer-deps=true removed from .npmrc: no force-latest decision is left.');
    }
    await applyScaffoldOverrides(rootDir, scaffoldOverrides(versions));

    for (const depName of ROOT_DEV_PACKAGES) {
      const installed = await ensureDependency({
        rootDir,
        packageJsonPath: path.join(rootDir, 'package.json'),
        depName,
        dev: true,
        cwd: rootDir,
      });
      if (!installed) console.log(`Dependency already present at root: ${depName}`);
      logger.step(`${depName} dependency ${installed ? 'installed' : 'already present'} at the root.`);
    }

    for (const depName of BACKEND_PACKAGES) {
      const installed = await ensureDependency({
        rootDir,
        packageJsonPath: backendPackagePath,
        depName,
        dev: false,
        cwd: backendDir,
      });
      if (!installed) console.log(`Dependency already present in ${backendPath}: ${depName}`);
      logger.step(`${depName} dependency ${installed ? 'installed' : 'already present'} in ${backendPath}.`);
    }

    await patchRootPackageJson(rootDir, scope);
    logger.step('Root package.json updated incrementally.');

    const prettierConfigResult = await ensureRootPrettierConfig(rootDir);
    if (prettierConfigResult.updated) {
      console.log(
        prettierConfigResult.created
          ? 'Created .prettierrc at repository root.'
          : 'Updated .prettierrc at repository root.',
      );
      logger.step(
        prettierConfigResult.created
          ? '.prettierrc created at the repository root.'
          : '.prettierrc updated at the repository root.',
      );
    } else {
      console.log('.prettierrc already configured at repository root.');
      logger.step('.prettierrc was already configured at the repository root.');
    }

    if (await ensureProjectPrettierignore(rootDir)) {
      console.log(`.prettierignore now skips: ${PROJECT_PRETTIERIGNORE_LINES.join(', ')}`);
      logger.step(`.prettierignore keeps the copied style sources unformatted: ${PROJECT_PRETTIERIGNORE_LINES.join(', ')}.`);
    }

    const backendPackagePatchResult = await patchBackendPackageJson({
      rootDir,
      backendPath,
    });
    if (backendPackagePatchResult.updated) {
      console.log(`Updated ${backendPath}/package.json`);
      logger.step(`${backendPath}/package.json updated.`);
    } else if (backendPackagePatchResult.skipped) {
      console.log(`Skipped ${backendPath}/package.json (file not found).`);
      logger.step(`${backendPath}/package.json skipped (file missing).`);
    } else {
      console.log(`${backendPath}/package.json already configured.`);
      logger.step(`${backendPath}/package.json was already configured.`);
    }

    await patchTurboJson(rootDir);
    logger.step('turbo.json updated incrementally.');

    const frontendConfigPatchResult = await patchFrontendNextConfig({
      rootDir,
      frontendPath,
    });
    if (frontendConfigPatchResult.updated) {
      console.log(`Updated ${frontendConfigPatchResult.file} (images.remotePatterns allowed for http/https).`);
      logger.step(`${frontendConfigPatchResult.file} updated with images.remotePatterns for http/https.`);
    } else if (frontendConfigPatchResult.skipped) {
      console.log(`Skipped Next config patch at ${frontendPath} (${frontendConfigPatchResult.reason}).`);
      logger.step(`Next image configuration skipped in ${frontendPath} (${frontendConfigPatchResult.reason}).`);
    } else {
      console.log(
        `${frontendConfigPatchResult.file} already configured for remote images (${frontendConfigPatchResult.reason}).`,
      );
      logger.step(`${frontendConfigPatchResult.file} was already configured for remote images.`);
    }

    const mainPatchResult = await patchBackendMain({
      rootDir,
      backendPath,
      backendPort,
      backendPortEnvVar,
    });
    if (mainPatchResult.updated) {
      console.log(`Updated ${backendPath}/src/main.ts`);
      logger.step(`${backendPath}/src/main.ts updated (dotenv/cors/port).`);
    } else if (mainPatchResult.skipped) {
      console.log(`Skipped ${backendPath}/src/main.ts (file not found).`);
      logger.step(`${backendPath}/src/main.ts skipped (file missing).`);
    } else {
      console.log(`${backendPath}/src/main.ts already configured.`);
      logger.step(`${backendPath}/src/main.ts was already configured.`);
    }

    const changedEnvFiles = await writeEnvFiles({
      rootDir,
      frontendPath,
      backendPath,
      frontendPort,
      backendPort,
      frontendApiUrlEnvVar,
      backendPortEnvVar,
      auth,
    });
    if (changedEnvFiles.length > 0) {
      console.log(`Updated env files: ${changedEnvFiles.join(', ')}`);
      logger.step(`Environment files updated: ${changedEnvFiles.join(', ')}.`);
    } else {
      console.log('Env files already configured.');
      logger.step('Environment files were already configured.');
    }

    console.log('TurboRepo initialization completed (idempotent mode).');
    logger.step('TurboRepo initialization finished (idempotent mode).');

    console.log('Formatting project with Prettier...');
    await runCommand('npm', ['run', 'format'], rootDir);
    logger.step('Project formatted with Prettier (npm run format).');

    await logger.success();
  } catch (error) {
    await logger.failure(error);
    throw error;
  } finally {
    activeRunLogger = null;
  }
}

main().then(
  (code) => {
    if (code) process.exit(code);
  },
  (error) => {
    console.error(error.message || error);
    process.exit(1);
  },
);

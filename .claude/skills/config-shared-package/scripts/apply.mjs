#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadSkillConfig } from '../../utils/resolve-skill-config.mjs';
import { requireProjectAnswer } from '../../utils/project-answers.mjs';
import { resolveInstallSpecs } from '../../utils/npm-versions.mjs';

const ASSETS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const NAMESPACE_PLACEHOLDER = '__NAMESPACE__';
const IGNORED_DIRS = new Set(['node_modules', 'dist', 'coverage']);
// Installed at their latest stable version, so npm records what was current at generation time.
// ts-jest drives the test stack, so its peers (typescript, jest) stay inside its peer ranges.
export const DEV_DEPENDENCIES = ['@types/bcrypt', '@types/jest', '@types/node', 'jest', 'ts-jest', 'typescript'];
const TEST_RUNNER = 'ts-jest';

async function listFiles(dir, base = dir) {
  const files = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) files.push(...(await listFiles(path.join(dir, entry.name), base)));
    } else if (entry.isFile()) {
      files.push(path.relative(base, path.join(dir, entry.name)).split(path.sep).join('/'));
    }
  }
  return files.sort();
}

async function exists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readJson(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read ${filePath}: ${error.message}`);
  }
}

async function writeJson(filePath, value) {
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

async function copyAssets({ rootDir, sharedModulePath, namespace }) {
  const created = [];
  const skipped = [];
  const packageName = `${namespace}/shared`;

  for (const relativeFile of await listFiles(ASSETS_DIR)) {
    const source = path.join(ASSETS_DIR, relativeFile);
    const target = path.join(rootDir, sharedModulePath, relativeFile);
    const reported = `${sharedModulePath}/${relativeFile}`;

    if (await exists(target)) {
      skipped.push(reported);
      if (relativeFile === 'package.json') {
        const pkg = await readJson(target);
        if (pkg.name !== packageName) await writeJson(target, { ...pkg, name: packageName });
      }
      continue;
    }

    await fs.mkdir(path.dirname(target), { recursive: true });
    if (relativeFile === 'package.json') {
      const pkg = JSON.parse(await fs.readFile(source, 'utf8'));
      await writeJson(target, { ...pkg, name: packageName });
    } else {
      await fs.copyFile(source, target);
    }
    created.push(reported);
  }

  return { created, skipped };
}

async function addSharedDependency({ rootDir, appPath, packageName }) {
  const packageJsonPath = path.join(rootDir, appPath, 'package.json');
  if (!(await exists(packageJsonPath))) {
    throw new Error(`${appPath}/package.json not found; run the project setup before the shared package.`);
  }
  const pkg = await readJson(packageJsonPath);
  if (pkg.dependencies?.[packageName] === '*') return;
  await writeJson(packageJsonPath, { ...pkg, dependencies: { ...pkg.dependencies, [packageName]: '*' } });
}

async function missingDevDependencies(rootDir, sharedModulePath) {
  const pkg = await readJson(path.join(rootDir, sharedModulePath, 'package.json'));
  const declared = { ...pkg.dependencies, ...pkg.devDependencies };
  return DEV_DEPENDENCIES.filter((name) => !declared[name]);
}

export async function applySharedPackage({ rootDir, namespace, run, resolveSpecs = resolveInstallSpecs, log = console.log }) {
  const { defaults } = await loadSkillConfig(rootDir);
  const packageName = `${namespace}/shared`;

  const result = await copyAssets({ rootDir, sharedModulePath: defaults.sharedModulePath, namespace });
  await addSharedDependency({ rootDir, appPath: defaults.backendAppPath, packageName });
  await addSharedDependency({ rootDir, appPath: defaults.frontendAppPath, packageName });

  // The first install links the new workspace; npm cannot target it with --workspace before that.
  await run(['npm', 'install']);
  const missing = await missingDevDependencies(rootDir, defaults.sharedModulePath);
  if (missing.length > 0) {
    const { specs, notes } = await resolveSpecs(missing, { peersOf: TEST_RUNNER });
    for (const note of notes) log(`[config-shared-package] ${note}`);
    await run(['npm', 'install', '--save-dev', '--workspace', packageName, ...specs]);
  }
  await run(['npm', 'run', 'build', '--workspace', packageName]);
  return result;
}

function spawnInherit(cwd) {
  return ([command, ...args]) =>
    new Promise((resolve, reject) => {
      const child = spawn(command, args, { cwd, stdio: 'inherit' });
      child.on('error', reject);
      child.on('close', (code) =>
        code === 0 ? resolve() : reject(new Error(`${[command, ...args].join(' ')} exited with code ${code}`)),
      );
    });
}

async function main() {
  const rootDir = process.cwd();
  const namespace = await requireProjectAnswer(rootDir, 'namespace');
  const { created, skipped } = await applySharedPackage({ rootDir, namespace, run: spawnInherit(rootDir) });
  console.log(`Shared package ${namespace}/shared: ${created.length} created, ${skipped.length} kept.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

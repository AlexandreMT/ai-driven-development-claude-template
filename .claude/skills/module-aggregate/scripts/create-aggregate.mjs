#!/usr/bin/env node
// Creates the base of an aggregate inside an existing domain module (modules/<module>/src/<aggregate>):
// entity, DTO, repository contract, the use cases of the chosen mode, and their unit tests with
// in-memory fakes in use-case/__tests__/. With `auth: jwt` the aggregate carries `userId` and the
// command use cases check ownership.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireProjectAnswer } from '../../utils/project-answers.mjs';
import { loadSkillConfig } from '../../utils/resolve-skill-config.mjs';
import { createSkillRunLogger } from '../../utils/skill-run-log.mjs';

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MODES = ['crud', 'example'];

const USE_CASES = {
  create: { file: (n) => `create-${n}.use-case`, template: 'create' },
  update: { file: (n) => `update-${n}.use-case`, template: 'update' },
  delete: { file: (n) => `delete-${n}.use-case`, template: 'delete' },
  findById: { file: (n) => `find-${n}-by-id.use-case`, template: 'find-by-id' },
};
const USE_CASES_BY_MODE = { crud: ['create', 'update', 'delete', 'findById'], example: ['create'] };

export function toKebabCase(value) {
  return String(value ?? '')
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

const toPascalCase = (kebab) => kebab.split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
const toCamelCase = (kebab) => {
  const pascal = toPascalCase(kebab);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
};

/** Keeps the lines between `// if:auth=<value>` and `// endif` only when `<value>` is the project's auth. */
export function renderConditionals(template, { auth }) {
  const out = [];
  let keep = true;
  for (const line of template.split('\n')) {
    const open = line.trim().match(/^\/\/ if:auth=(\w+)$/);
    if (open) {
      keep = open[1] === auth;
      continue;
    }
    if (line.trim() === '// endif') {
      keep = true;
      continue;
    }
    if (keep) out.push(line);
  }
  return out.join('\n');
}

export function applyReplacements(template, replacements) {
  return Object.entries(replacements).reduce((content, [key, value]) => content.split(key).join(String(value)), template);
}

export function buildReplacements(aggregateName, sharedPackage) {
  const className = toPascalCase(aggregateName);
  return {
    __AGGREGATE_CONSTANT_NAME__: aggregateName.replace(/-/g, '_').toUpperCase(),
    __AGGREGATE_IN_MEMORY_REPOSITORY_NAME__: `InMemory${className}Repository`,
    __AGGREGATE_REPOSITORY_NAME__: `${className}Repository`,
    __AGGREGATE_CLASS_NAME__: className,
    __AGGREGATE_VARIABLE_NAME__: toCamelCase(aggregateName),
    __AGGREGATE_NAME__: aggregateName,
    __SHARED_PACKAGE__: sharedPackage,
  };
}

/** Every file the aggregate gets, relative to modules/<module>/src/<aggregate>, with its template. */
export function planAggregateFiles(aggregateName, mode) {
  const n = aggregateName;
  const useCases = USE_CASES_BY_MODE[mode].map((key) => USE_CASES[key]);
  const withQuery = mode === 'crud';
  const files = [
    { template: 'index.ts.tpl', output: 'index.ts' },
    { template: 'dto/aggregate.dto.ts.tpl', output: `dto/${n}.dto.ts` },
    { template: 'dto/index.ts.tpl', output: 'dto/index.ts' },
    { template: 'model/entity.ts.tpl', output: `model/${n}.entity.ts` },
    { template: 'model/index.ts.tpl', output: 'model/index.ts' },
    { template: 'provider/repository.ts.tpl', output: `provider/${n}.repository.ts` },
    { template: 'provider/index.ts.tpl', output: 'provider/index.ts' },
    { template: 'use-case/index.ts.tpl', output: 'use-case/index.ts' },
    { template: 'use-case/__tests__/mock/in-memory-repository.ts.tpl', output: `use-case/__tests__/mock/in-memory-${n}.repository.ts` },
  ];
  if (withQuery) {
    files.push(
      { template: 'provider/find-by-id.query.ts.tpl', output: `provider/find-${n}-by-id.query.ts` },
      { template: 'use-case/__tests__/mock/in-memory-find-by-id.query.ts.tpl', output: `use-case/__tests__/mock/in-memory-find-${n}-by-id.query.ts` },
    );
  }
  for (const useCase of useCases) {
    files.push(
      { template: `use-case/${useCase.template}.use-case.ts.tpl`, output: `use-case/${useCase.file(n)}.ts` },
      { template: `use-case/__tests__/unit/${useCase.template}.use-case.test.ts.tpl`, output: `use-case/__tests__/unit/${useCase.file(n)}.test.ts` },
    );
  }
  const providerExports = [`export * from './${n}.repository'`, ...(withQuery ? [`export * from './find-${n}-by-id.query'`] : [])];
  return {
    files,
    lists: {
      __PROVIDER_EXPORTS__: providerExports.join('\n'),
      __USE_CASE_EXPORTS__: useCases.map((u) => `export * from './${u.file(n)}'`).join('\n'),
    },
  };
}

async function exists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function resolveSharedPackage(rootDir) {
  const { sharedModulePath } = (await loadSkillConfig(rootDir)).defaults;
  const packageJsonPath = path.join(rootDir, sharedModulePath, 'package.json');
  if (!(await exists(packageJsonPath))) throw new Error(`${sharedModulePath}/package.json not found; run /new-project first`);
  const { name } = JSON.parse(await fs.readFile(packageJsonPath, 'utf8'));
  if (!name) throw new Error(`${sharedModulePath}/package.json has no "name"`);
  return name;
}

async function exportFromModuleIndex(indexPath, aggregateName) {
  const exportLine = `export * from './${aggregateName}'`;
  const content = await fs.readFile(indexPath, 'utf8');
  if (content.split('\n').some((line) => line.trim().replace(/;$/, '') === exportLine)) return false;
  const trimmed = content.trimEnd();
  await fs.writeFile(indexPath, `${trimmed ? `${trimmed}\n\n` : ''}${exportLine}\n`);
  return true;
}

/** Creates the aggregate; throws before writing anything when an input or the project is not ready. */
export async function createAggregate({ rootDir, moduleName, aggregate, mode, logger }) {
  if (!moduleName) throw new Error('Provide --module <module-name>.');
  if (!aggregate) throw new Error('Provide --aggregate <aggregate-name>.');
  if (!mode) throw new Error('Provide --mode <crud|example>. Ask the user which one; never pick it for them.');
  if (!MODES.includes(mode)) throw new Error(`--mode must be "crud" or "example" (got "${mode}").`);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(moduleName)) throw new Error(`Module name must be kebab-case (got "${moduleName}").`);
  const aggregateName = toKebabCase(aggregate);
  if (!aggregateName) throw new Error('Could not normalize the aggregate name.');

  const moduleSrc = path.join(rootDir, 'modules', moduleName, 'src');
  const moduleIndex = path.join(moduleSrc, 'index.ts');
  if (!(await exists(moduleIndex))) throw new Error(`modules/${moduleName}/src/index.ts not found; create the module with /config-new-module first.`);
  const aggregateDir = path.join(moduleSrc, aggregateName);
  if (await exists(aggregateDir)) throw new Error(`Aggregate ${aggregateName} already exists at modules/${moduleName}/src/${aggregateName}.`);

  const auth = await requireProjectAnswer(rootDir, 'auth');
  const sharedPackage = await resolveSharedPackage(rootDir);
  const replacements = buildReplacements(aggregateName, sharedPackage);
  const { files, lists } = planAggregateFiles(aggregateName, mode);

  const written = [];
  for (const file of files) {
    const template = await fs.readFile(path.join(SKILL_ROOT, 'assets', file.template), 'utf8');
    const content = applyReplacements(renderConditionals(template, { auth }), { ...lists, ...replacements });
    const target = path.join(aggregateDir, file.output);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content.endsWith('\n') ? content : `${content}\n`);
    logger?.file('create', target);
    written.push(path.posix.join('modules', moduleName, 'src', aggregateName, file.output));
  }
  if (await exportFromModuleIndex(moduleIndex, aggregateName)) logger?.file('update', moduleIndex, { note: `exports ./${aggregateName}` });
  return { aggregateName, auth, written };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--help' || flag === '-h') return { help: true };
    const key = { '--module': 'moduleName', '--aggregate': 'aggregate', '--mode': 'mode' }[flag];
    if (!key) throw new Error(`Unknown argument: ${flag}`);
    args[key] = argv[(i += 1)];
  }
  return args;
}

async function main() {
  const rootDir = process.cwd();
  const logger = await createSkillRunLogger({ rootDir, skillName: 'module-aggregate' });
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      console.log('Usage: node .claude/skills/module-aggregate/scripts/create-aggregate.mjs --module <module> --aggregate <aggregate> --mode <crud|example>');
      await logger.success();
      return;
    }
    const { written, auth } = await createAggregate({ rootDir, ...args, logger });
    for (const file of written) console.log(`created ${file}`);
    console.log(`DONE (auth: ${auth})`);
    await logger.success();
  } catch (error) {
    console.error(`[module-aggregate] ${error.message}`);
    await logger.failure(error);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

#!/usr/bin/env node

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveNamespace, resolveSkillPaths } from '../../utils/resolve-skill-config.mjs';
import { createSkillRunLogger } from '../../utils/skill-run-log.mjs';
import { createSkillRunOps } from '../../utils/skill-run-ops.mjs';
import { listLocaleFiles, setMessageIfMissing } from '../../utils/message-files.mjs';
import { moduleTestDependencies } from './module-test-dependencies.mjs';
import { projectRange } from '../../utils/version-check.mjs';
import { addNavigationEntry, renderDashboardComponent, resolveMenuIcon, toMenuLabel } from './navigation.mjs';

let activeRunOps = null;

function usage() {
  console.log(`Usage:
  node create-module.mjs <module-name> [--scope @namespace] [--force]

Examples:
  node create-module.mjs tasks
  node create-module.mjs projects --scope @namespace
  node create-module.mjs members --force`);
}

function parseArgs(argv) {
  let moduleName = '';
  let scope = '';
  let force = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '--help' || arg === '-h') {
      usage();
      process.exit(0);
    }

    if (arg === '--force') {
      force = true;
      continue;
    }

    if (arg === '--scope') {
      const value = argv[i + 1];
      if (!value) {
        throw new Error('Missing value for --scope');
      }
      scope = value;
      i += 1;
      continue;
    }

    if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    }

    if (moduleName) {
      throw new Error('Only one module name is allowed.');
    }
    moduleName = arg;
  }

  return { moduleName, scope, force };
}

function validateModuleName(name) {
  return /^[a-z][a-z0-9-]*$/.test(name);
}

function toPascalCase(name) {
  return name
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

function toImportPath(fromDir, toFilePath) {
  const withoutExtension = toPosixPath(path.relative(fromDir, toFilePath).replace(/\.(tsx?|jsx?)$/, ''));
  return withoutExtension.startsWith('.') ? withoutExtension : `./${withoutExtension}`;
}

function toPosixPath(value) {
  return value.replace(/\\/g, '/');
}

// Registers the module in `NAVIGATION_SECTIONS` (private group layout) and adds its label key to every
// locale file. Structural failures are non-fatal (logged as risks) so module creation is not aborted.
async function ensureFrontendNavigationMenuEntry({ navigationLayoutPath, frontendDir, moduleName, logger }) {
  if (!(await pathExists(navigationLayoutPath))) {
    logger.risk(`Navigation layout not found; menu registration skipped: ${navigationLayoutPath}`);
    return;
  }

  const icon = resolveMenuIcon(moduleName);
  const source = await fs.readFile(navigationLayoutPath, 'utf8');
  const result = addNavigationEntry(source, moduleName, icon);

  if (result.risk) {
    logger.risk(`${result.risk} (${navigationLayoutPath})`);
    return;
  }
  if (!result.added) {
    logger.step(`Navigation menu already contained module ${moduleName} in ${navigationLayoutPath}.`);
    return;
  }

  await writeFile(navigationLayoutPath, result.source);
  logger.step(`Navigation menu updated with module ${moduleName} (${icon}): ${navigationLayoutPath}`);

  const messageKey = `navigation.items.${moduleName}`;
  const changedFiles = [];
  for (const locale of await listLocaleFiles(frontendDir)) {
    const messagesPath = path.join(frontendDir, 'messages', `${locale}.json`);
    if (await setMessageIfMissing(messagesPath, messageKey, toMenuLabel(moduleName))) {
      changedFiles.push(messagesPath);
    }
  }
  if (changedFiles.length > 0) {
    logger.ai(`review/translate ${messageKey} in ${changedFiles.join(', ')}`);
  }
}

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function ensureTargetPathAvailability({ targetPath, force, logger, label }) {
  if (!(await pathExists(targetPath))) return;
  if (!force) {
    throw new Error(`Directory already exists: ${targetPath}. Use --force to overwrite.`);
  }
  if (!activeRunOps) {
    throw new Error('Run operations are not initialized.');
  }
  await activeRunOps.removePath(targetPath, { recursive: true, force: true, markRisk: true });
  logger.step(`Existing ${label} removed with --force: ${targetPath}.`);
}

async function readJson(filePath) {
  const raw = await fs.readFile(filePath, 'utf8');
  return JSON.parse(raw);
}

async function writeFile(filePath, content) {
  if (!activeRunOps) {
    throw new Error('Run operations are not initialized.');
  }
  await activeRunOps.writeTextFile(filePath, content, {
    ensureNewline: false,
    markRiskOnOverwrite: true,
  });
}

function stringifyJson(obj) {
  return `${JSON.stringify(obj, null, 2)}\n`;
}

async function ensurePackageDependency({ packageJsonPath, dependencyName, dependencyVersion, logger, label }) {
  if (!(await pathExists(packageJsonPath))) {
    throw new Error(`Missing package.json file: ${packageJsonPath}`);
  }

  const packageJson = await readJson(packageJsonPath);
  const dependencies =
    packageJson.dependencies && typeof packageJson.dependencies === 'object' ? packageJson.dependencies : {};
  const currentVersion = dependencies[dependencyName];
  if (currentVersion === dependencyVersion) {
    return false;
  }

  dependencies[dependencyName] = dependencyVersion;
  packageJson.dependencies = dependencies;
  await writeFile(packageJsonPath, stringifyJson(packageJson));
  logger.step(`${label} updated with dependency ${dependencyName}@${dependencyVersion}: ${packageJsonPath}`);
  return true;
}

async function ensureBackendModuleImportedInAppModule({ appModulePath, moduleName, moduleClassName, logger }) {
  if (!(await pathExists(appModulePath))) {
    throw new Error(`Missing backend app module file: ${appModulePath}`);
  }

  const importPath = `./modules/${moduleName}/${moduleName}.module`;
  const importLine = `import { ${moduleClassName}Module } from '${importPath}';`;
  let content = await fs.readFile(appModulePath, 'utf8');
  let updated = content;

  const hasImport = updated.includes(`from '${importPath}'`) || updated.includes(`from "${importPath}"`);
  if (!hasImport) {
    const importBlockMatch = updated.match(/^(import[^\n]*\n)+/m);
    if (importBlockMatch) {
      updated = `${importBlockMatch[0]}${importLine}\n${updated.slice(importBlockMatch[0].length)}`;
    } else {
      updated = `${importLine}\n${updated}`;
    }
  }

  const importsArrayRegex = /imports:\s*\[([\s\S]*?)\],/m;
  const importsArrayMatch = updated.match(importsArrayRegex);
  if (importsArrayMatch && !new RegExp(`\\b${moduleClassName}Module\\b`).test(importsArrayMatch[1])) {
    const inner = importsArrayMatch[1];
    const replacement =
      inner.trim().length === 0 ? `\n    ${moduleClassName}Module,\n  ` : `\n    ${moduleClassName}Module,${inner}`;
    updated = updated.replace(importsArrayRegex, `imports: [${replacement}],`);
  }

  if (updated !== content) {
    if (!activeRunOps) {
      throw new Error('Run operations are not initialized.');
    }
    await activeRunOps.writeTextFile(appModulePath, updated, {
      ensureNewline: false,
      note: `${moduleName}.module import`,
      markRiskOnOverwrite: true,
    });
    logger.step(`updated file: ${appModulePath}`);
  }
}

async function main() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(scriptDir, '../../../..');
  const logger = await createSkillRunLogger({
    rootDir,
    skillName: 'config-new-module',
    commandArgs: process.argv.slice(2),
  });

  try {
    activeRunOps = createSkillRunOps({
      rootDir,
      logger,
      dryRun: false,
    });
    const { moduleName, scope: scopeArg, force } = parseArgs(process.argv.slice(2));

    if (!moduleName) {
      usage();
      logger.step('Command without module name. Exited after printing help.');
      await logger.success();
      process.exit(1);
    }

    if (!validateModuleName(moduleName)) {
      throw new Error(`Invalid module name '${moduleName}'. Use lowercase letters, numbers and hyphens.`);
    }

    logger.step(`Module name validated: ${moduleName}.`);

    const { packagesDir, sharedModule, sharedPackageJsonPath, config } = await resolveSkillPaths(rootDir);
    const modulesDir = path.join(rootDir, 'modules');
    const targetDir = path.join(modulesDir, moduleName);
    const backendAppPath = config.defaults.backendAppPath;
    const frontendAppPath = config.defaults.frontendAppPath;
    const frontendModulesBaseSegments = ['src', 'modules'];
    const frontendAppBaseSegments = ['src', 'app'];
    const frontendSharedBaseSegments = ['src', 'shared'];
    const frontendModulesBaseDir = path.join(rootDir, frontendAppPath, ...frontendModulesBaseSegments);
    const frontendEmptyDashboardStatePath = path.join(
      rootDir,
      frontendAppPath,
      ...frontendSharedBaseSegments,
      'components',
      'ui',
      'empty-dashboard-state.tsx',
    );
    const frontendAppBaseDir = path.join(rootDir, frontendAppPath, ...frontendAppBaseSegments);
    const frontendPrivateGroupDir = path.join(frontendAppBaseDir, '(private)');
    const hasFrontendPrivateGroup = await pathExists(frontendPrivateGroupDir);
    const backendModuleDir = path.join(rootDir, backendAppPath, 'src', 'modules', moduleName);
    const frontendModuleDir = path.join(frontendModulesBaseDir, moduleName);
    const frontendRouteDir = path.join(
      hasFrontendPrivateGroup ? frontendPrivateGroupDir : frontendAppBaseDir,
      moduleName,
    );
    const backendPrismaModelPath = path.join(rootDir, backendAppPath, 'prisma', 'models', `${moduleName}.model.prisma`);
    const backendAppModulePath = path.join(rootDir, backendAppPath, 'src', 'app.module.ts');
    const backendPackageJsonPath = path.join(rootDir, backendAppPath, 'package.json');
    const frontendPackageJsonPath = path.join(rootDir, frontendAppPath, 'package.json');
    // The project's navigation menu lives as `NAVIGATION_SECTIONS` in the (private)
    // group layout (`app/(private)/layout.tsx`), which renders the app's single
    // `AdminShell`. There is no `dashboard/layout.tsx` and no per-module menu.
    const frontendNavigationLayoutPath = path.join(
      hasFrontendPrivateGroup ? frontendPrivateGroupDir : frontendAppBaseDir,
      'layout.tsx',
    );

    let sharedScopeFromPackage = '';
    let sharedDevDependencies = {};
    try {
      const sharedPkg = await readJson(sharedPackageJsonPath);
      sharedDevDependencies = sharedPkg?.devDependencies ?? {};
      const sharedName = sharedPkg?.name;
      if (typeof sharedName === 'string' && sharedName.includes('/')) {
        sharedScopeFromPackage = sharedName.split('/')[0];
      }
    } catch (error) {
      if (error && error.code !== 'ENOENT') {
        throw new Error(`Invalid shared package file at ${sharedPackageJsonPath}: ${error.message}`);
      }
    }

    const { scope } = await resolveNamespace({
      rootDir,
      cliScope: scopeArg,
      fallbackScope: sharedScopeFromPackage,
    });
    logger.step(`Namespace resolved: ${scope}.`);

    const packageName = `${scope}/${moduleName}`;
    const sharedDependency = `${scope}/${sharedModule}`;
    const workspaceTsConfigBasePath = path.join(packagesDir, 'config', 'typescript-config', 'base.json');
    const legacyWorkspaceTsConfigBasePath = path.join(packagesDir, 'typescript-config', 'base.json');
    const fallbackTsConfigBasePath = path.join(rootDir, 'packages', 'config', 'typescript-config', 'base.json');
    const legacyFallbackTsConfigBasePath = path.join(rootDir, 'packages', 'typescript-config', 'base.json');
    let tsConfigBasePath = fallbackTsConfigBasePath;
    if (await pathExists(workspaceTsConfigBasePath)) {
      tsConfigBasePath = workspaceTsConfigBasePath;
    } else if (await pathExists(legacyWorkspaceTsConfigBasePath)) {
      tsConfigBasePath = legacyWorkspaceTsConfigBasePath;
    } else if (await pathExists(legacyFallbackTsConfigBasePath)) {
      tsConfigBasePath = legacyFallbackTsConfigBasePath;
    }
    const tsConfigExtendsPath = toPosixPath(path.relative(targetDir, tsConfigBasePath));
    const moduleClassName = toPascalCase(moduleName);
    const backendControllerClassName = `${moduleClassName}Controller`;
    const backendPrismaClassName = `${moduleClassName}Prisma`;
    const backendModuleClassName = `${moduleClassName}Module`;
    const frontendDashboardComponentName = `${moduleClassName}DashboardComponent`;
    const frontendDashboardComponentFileName = `${moduleName}-dashboard.component.tsx`;
    const frontendDashboardPageName = 'DashboardPage';
    const frontendDashboardPageFileName = 'dashboard.page.tsx';
    if (!(await pathExists(frontendEmptyDashboardStatePath))) {
      throw new Error('Shared frontend not found; run /new-project first');
    }
    logger.step(`Base empty-dashboard component detected: ${frontendEmptyDashboardStatePath}.`);

    await ensureTargetPathAvailability({
      targetPath: targetDir,
      force,
      logger,
      label: 'Package directory',
    });
    await ensureTargetPathAvailability({
      targetPath: backendModuleDir,
      force,
      logger,
      label: 'Backend module directory',
    });
    await ensureTargetPathAvailability({
      targetPath: frontendModuleDir,
      force,
      logger,
      label: 'Frontend module directory',
    });
    await ensureTargetPathAvailability({
      targetPath: frontendRouteDir,
      force,
      logger,
      label: 'Frontend route directory',
    });

    const packageJson = {
      name: packageName,
      version: '0.1.0',
      main: 'dist/index.js',
      types: 'dist/index.d.ts',
      exports: {
        '.': {
          import: './dist/index.js',
          require: './dist/index.js',
          types: './dist/index.d.ts',
        },
      },
      scripts: {
        dev: 'tsc --watch',
        build: 'tsc',
        test: 'jest --coverage',
        'test:watch': 'jest --watchAll',
      },
      dependencies: {
        [sharedDependency]: '*',
      },
      // Same test stack, at the versions the project declares (else the decided table).
      devDependencies: await moduleTestDependencies(sharedDevDependencies, { rangeOf: (name) => projectRange(rootDir, name) }),
    };

    const tsconfigJson = {
      extends: tsConfigExtendsPath,
      compilerOptions: {
        rootDir: 'src',
        outDir: './dist',
        declaration: true,
      },
      include: ['src'],
      exclude: ['dist', 'build', 'node_modules'],
    };

    const jestConfig = `import type { Config } from "jest";

const config: Config = {
\tverbose: true,
\tpreset: "ts-jest",
\ttestMatch: ["**/test/**/*.test.ts"],
};

export default config;
`;

    const indexTs = `export function getModuleName(): string {
  return "${moduleName}";
}
`;

    const indexTest = `import { getModuleName } from "../src";

describe("getModuleName", () => {
  it("returns module name", () => {
    expect(getModuleName()).toBe("${moduleName}");
  });
});
`;
    const backendControllerTs = `import { Controller, Get } from '@nestjs/common';

@Controller('${moduleName}')
export class ${backendControllerClassName} {
  @Get()
  getExample() {
    return {
      module: '${moduleName}',
      message: '${moduleName} endpoint is working',
    };
  }
}
`;
    const backendPrismaTs = `import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../db/prisma.service';

@Injectable()
export class ${backendPrismaClassName} {
  constructor(private readonly prisma: PrismaService) {}

  get client() {
    return this.prisma.client;
  }
}
`;
    const backendModuleTs = `import { Module } from '@nestjs/common';
import { DbModule } from '../../db/db.module';
import { ${backendControllerClassName} } from './${moduleName}.controller';
import { ${backendPrismaClassName} } from './${moduleName}.prisma';

@Module({
  imports: [DbModule],
  controllers: [${backendControllerClassName}],
  providers: [${backendPrismaClassName}],
  exports: [${backendPrismaClassName}],
})
export class ${backendModuleClassName} {}
`;
    const backendPrismaModel = `// Prisma models for module: ${moduleName}
// Add concrete models for this module below.
`;
    const frontendDashboardComponentTsx = renderDashboardComponent(frontendDashboardComponentName, moduleName);
    const frontendDashboardPageTsx = `import { ${frontendDashboardComponentName} } from "../components/${moduleName}-dashboard.component";

export function ${frontendDashboardPageName}() {
  return <${frontendDashboardComponentName} />;
}
`;
    // The project uses a single shell (`AdminShell`) and a single navigation menu in
    // the (private) group layout. Module pages inherit that shell, so we do NOT
    // generate a per-module `layout.tsx`. The module entry is registered in
    // `NAVIGATION_SECTIONS` via ensureFrontendNavigationMenuEntry.
    const frontendModuleIndexPath = path.join(frontendModuleDir, 'index.ts');
    const backendPrismaPath = path.join(backendModuleDir, `${moduleName}.prisma.ts`);
    const backendControllerPath = path.join(backendModuleDir, `${moduleName}.controller.ts`);
    const backendModulePath = path.join(backendModuleDir, `${moduleName}.module.ts`);
    const backendModuleIndexPath = path.join(backendModuleDir, 'index.ts');
    const frontendDashboardComponentPath = path.join(
      frontendModuleDir,
      'components',
      frontendDashboardComponentFileName,
    );
    const frontendDataIndexPath = path.join(frontendModuleDir, 'data', 'index.ts');
    const frontendDashboardPagePath = path.join(frontendModuleDir, 'pages', frontendDashboardPageFileName);
    const frontendAppRoutePagePath = path.join(frontendRouteDir, 'page.tsx');
    const frontendDashboardPageImportPath = toImportPath(frontendRouteDir, frontendDashboardPagePath);
    const frontendAppRoutePageTsx = `import { ${frontendDashboardPageName} } from "${frontendDashboardPageImportPath}";

export default function Page() {
  return <${frontendDashboardPageName} />;
}
`;
    const frontendModuleIndexTs = `export * from "./components/${moduleName}-dashboard.component";
export * from "./data";
export * from "./pages/dashboard.page";
`;
    const backendModuleIndexTs = `export * from "./${moduleName}.module";
`;

    await activeRunOps.ensureDir(path.join(targetDir, 'src'), {
      note: 'package base structure',
    });
    await activeRunOps.ensureDir(path.join(targetDir, 'test'), {
      note: 'package base structure',
    });

    await writeFile(path.join(targetDir, 'package.json'), stringifyJson(packageJson));
    logger.step(`created file: ${path.join(targetDir, 'package.json')}`);
    await writeFile(path.join(targetDir, 'tsconfig.json'), stringifyJson(tsconfigJson));
    logger.step(`created file: ${path.join(targetDir, 'tsconfig.json')}`);
    await writeFile(path.join(targetDir, 'jest.config.ts'), jestConfig);
    logger.step(`created file: ${path.join(targetDir, 'jest.config.ts')}`);
    await writeFile(path.join(targetDir, 'src', 'index.ts'), indexTs);
    logger.step(`created file: ${path.join(targetDir, 'src', 'index.ts')}`);
    await writeFile(path.join(targetDir, 'test', 'index.test.ts'), indexTest);
    logger.step(`created file: ${path.join(targetDir, 'test', 'index.test.ts')}`);

    logger.step(`Base structure created in ${targetDir}.`);
    logger.step(`Shared dependency configured: ${sharedDependency}.`);

    await writeFile(backendControllerPath, backendControllerTs);
    logger.step(`created file: ${backendControllerPath}`);
    await writeFile(backendPrismaPath, backendPrismaTs);
    logger.step(`created file: ${backendPrismaPath}`);
    await writeFile(backendModulePath, backendModuleTs);
    logger.step(`created file: ${backendModulePath}`);
    await writeFile(backendModuleIndexPath, backendModuleIndexTs);
    logger.step(`created file: ${backendModuleIndexPath}`);
    await writeFile(backendPrismaModelPath, backendPrismaModel);
    logger.step(`created file: ${backendPrismaModelPath}`);
    await ensureBackendModuleImportedInAppModule({
      appModulePath: backendAppModulePath,
      moduleName,
      moduleClassName,
      logger,
    });
    logger.step(`Backend structure created in ${backendModuleDir}.`);

    await writeFile(frontendDashboardComponentPath, frontendDashboardComponentTsx);
    logger.step(`created file: ${frontendDashboardComponentPath}`);
    await writeFile(frontendDataIndexPath, `// Frontend-only API clients, schemas, hooks and browser state for ${moduleName}.\nexport {};\n`);
    logger.step(`created file: ${frontendDataIndexPath}`);
    await writeFile(frontendDashboardPagePath, frontendDashboardPageTsx);
    logger.step(`created file: ${frontendDashboardPagePath}`);
    await writeFile(frontendModuleIndexPath, frontendModuleIndexTs);
    logger.step(`created file: ${frontendModuleIndexPath}`);
    await writeFile(frontendAppRoutePagePath, frontendAppRoutePageTsx);
    logger.step(`created file: ${frontendAppRoutePagePath}`);
    await ensureFrontendNavigationMenuEntry({
      navigationLayoutPath: frontendNavigationLayoutPath,
      frontendDir: path.join(rootDir, frontendAppPath),
      moduleName,
      logger,
    });
    logger.step(`Frontend structure created in ${frontendModuleDir}.`);

    await ensurePackageDependency({
      packageJsonPath: backendPackageJsonPath,
      dependencyName: packageName,
      dependencyVersion: '*',
      logger,
      label: 'Backend package',
    });
    await ensurePackageDependency({
      packageJsonPath: frontendPackageJsonPath,
      dependencyName: packageName,
      dependencyVersion: '*',
      logger,
      label: 'Frontend package',
    });

    console.log(`Created domain module at: ${targetDir}`);
    console.log(`Package name: ${packageName}`);
    console.log(`Backend module scaffolded at: ${path.join(backendAppPath, 'src', 'modules', moduleName)}`);
    console.log(
      `Frontend module scaffolded at: ${path.join(frontendAppPath, ...frontendModulesBaseSegments, moduleName)}`,
    );
    console.log(
      `Frontend route scaffolded at: ${path.join(frontendAppPath, ...frontendAppBaseSegments, hasFrontendPrivateGroup ? '(private)' : '', moduleName)}`,
    );
    console.log(`Backend/frontend dependencies updated with: ${packageName}@*`);
    await logger.success();
  } catch (error) {
    await logger.failure(error);
    throw error;
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});

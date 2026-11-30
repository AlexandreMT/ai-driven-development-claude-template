#!/usr/bin/env node
/**
 * apply.js — deterministically rebuilds the shared backend NestJS layer
 * (error filter, and JWT auth when the project answered auth: jwt).
 *
 * Usage: node .claude/skills/config-shared-backend/scripts/apply.js [--force]
 *
 * --force  overwrites existing files even if unchanged
 *
 * Reads `auth` and `namespace` from skills.config.json (fails if missing) and
 * the app/package paths from `loadSkillConfig`.
 */

const fs = require('fs')
const path = require('path')
const { execFileSync, execSync } = require('child_process')

const LOG = '[config-shared-backend]'
const ASSETS_SHARED_DIR = path.resolve(__dirname, '..', 'assets', 'apps', 'backend', 'src', 'shared')

const ERROR_ASSETS = ['errors/api-exception.filter.ts', 'errors/api-error-response.type.ts', 'errors/index.ts']
const JWT_ASSETS = [
  'auth/jwt.strategy.ts',
  'auth/jwt.guard.ts',
  'auth/jwt-secret.config.ts',
  'auth/auth-user.mapper.ts',
  'auth/index.ts',
  'decorators/public.decorator.ts',
  'decorators/current-user.decorator.ts',
  'decorators/index.ts',
  ...ERROR_ASSETS,
  'types/jwt-payload.type.ts',
  'types/authenticated-request.type.ts',
  'types/index.ts',
]

function log(msg) {
  console.log(`${LOG} ${msg}`)
}

function assertAuth(auth) {
  if (auth !== 'jwt' && auth !== 'none') {
    throw new Error(`auth must be "jwt" or "none" (got "${auth}")`)
  }
}

/** Files to copy, relative to the skill's shared assets and to `<backendAppPath>/src/shared`. */
function planSharedBackendAssets(auth) {
  assertAuth(auth)
  if (auth === 'none') {
    return [...ERROR_ASSETS, { from: 'shared.module.none.ts', to: 'shared.module.ts' }].map(toEntry)
  }
  return [...JWT_ASSETS, { from: 'shared.module.jwt.ts', to: 'shared.module.ts' }].map(toEntry)
}

function toEntry(item) {
  return typeof item === 'string' ? { from: item, to: item } : item
}

function requiredBackendDependencies(auth) {
  assertAuth(auth)
  return auth === 'jwt'
    ? ['@nestjs/config', '@nestjs/jwt', '@nestjs/passport', 'passport', 'passport-jwt']
    : ['@nestjs/config']
}

function requiredBackendDevDependencies(auth) {
  assertAuth(auth)
  return auth === 'jwt' ? ['@types/passport-jwt'] : []
}

// ─── copy asset with placeholder replacement ──────────────────────────────────

function copyAsset(ctx, { from, to }) {
  const src = path.join(ASSETS_SHARED_DIR, from)
  const dest = path.join(ctx.sharedDir, to)
  const label = path.posix.join(ctx.backendAppPath, 'src', 'shared', to)

  if (!fs.existsSync(src)) {
    throw new Error(`Asset not found: ${src}`)
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true })

  const content = fs.readFileSync(src, 'utf8').split('{{SHARED_PACKAGE}}').join(ctx.sharedPackageName)

  if (!ctx.force && fs.existsSync(dest) && fs.readFileSync(dest, 'utf8') === content) {
    log(`No changes: ${label}`)
    return
  }
  fs.writeFileSync(dest, content, 'utf8')
  log(`Copied: ${label}`)
}

// ─── ensure dependencies ──────────────────────────────────────────────────────

function runInherit(rootDir) {
  return ([command, ...args]) => execFileSync(command, args, { cwd: rootDir, stdio: 'inherit' })
}

/** Installs the missing backend packages at the versions /new-project's version check decided. */
async function ensureDependencies({ rootDir, backendAppPath, auth, run = runInherit(rootDir) }) {
  const backendPkg = path.join(rootDir, backendAppPath, 'package.json')
  if (!fs.existsSync(backendPkg)) {
    log(`WARNING: ${backendAppPath}/package.json not found, skipping dependency check.`)
    return
  }

  const { decidedInstallArgs } = await import('../../utils/version-check.mjs')
  const pkg = JSON.parse(fs.readFileSync(backendPkg, 'utf8'))
  const installed = { ...pkg.dependencies, ...pkg.devDependencies }
  const missing = requiredBackendDependencies(auth).filter((d) => !installed[d])
  const missingDev = requiredBackendDevDependencies(auth).filter((d) => !installed[d])

  if (missing.length > 0) {
    log(`Installing missing dependencies: ${missing.join(', ')}`)
    for (const args of await decidedInstallArgs(rootDir, missing)) await run(['npm', 'install', '--workspace', pkg.name, ...args])
  }
  if (missingDev.length > 0) {
    log(`Installing missing dev dependencies: ${missingDev.join(', ')}`)
    for (const args of await decidedInstallArgs(rootDir, missingDev)) {
      await run(['npm', 'install', '--save-dev', '--workspace', pkg.name, ...args])
    }
  }
  if (missing.length === 0 && missingDev.length === 0) {
    log('Backend dependencies already present.')
  }
}

function buildSharedPackage(ctx) {
  const pkgPath = path.join(ctx.rootDir, ctx.sharedModulePath, 'package.json')
  if (!fs.existsSync(pkgPath)) {
    log(`WARNING: ${ctx.sharedModulePath}/package.json not found, skipping build.`)
    return
  }
  log(`Building ${ctx.sharedPackageName}...`)
  execSync(`npm run build --workspace ${ctx.sharedPackageName}`, { cwd: ctx.rootDir, stdio: 'inherit' })
  log(`${ctx.sharedPackageName} built successfully.`)
}

// ─── patch app.module.ts / main.ts (idempotent) ──────────────────────────────

function patchAppModule(ctx) {
  const filePath = path.join(ctx.rootDir, ctx.backendAppPath, 'src', 'app.module.ts')
  const label = `${ctx.backendAppPath}/src/app.module.ts`
  if (!fs.existsSync(filePath)) {
    log(`WARNING: ${label} not found, skipping patch.`)
    return
  }

  let content = fs.readFileSync(filePath, 'utf8')
  let changed = false

  const importLine = `import { SharedModule } from './shared/shared.module';`
  if (!content.includes(importLine)) {
    content = content.replace(/^(import .+;\n)(?!import)/m, (match) => `${match}${importLine}\n`)
    changed = true
  }

  if (!/imports:\s*\[([^\]]*\bSharedModule\b)/.test(content)) {
    content = content.replace(/imports:\s*\[/, 'imports: [SharedModule, ')
    changed = true
  }

  if (changed) {
    fs.writeFileSync(filePath, content, 'utf8')
    log(`Patched: ${label} (added SharedModule)`)
  } else {
    log(`No changes: ${label} already has SharedModule`)
  }
}

function patchMainTs(ctx) {
  const filePath = path.join(ctx.rootDir, ctx.backendAppPath, 'src', 'main.ts')
  const label = `${ctx.backendAppPath}/src/main.ts`
  if (!fs.existsSync(filePath)) {
    log(`WARNING: ${label} not found, skipping patch.`)
    return
  }

  let content = fs.readFileSync(filePath, 'utf8')
  let changed = false

  const importLine = `import { ApiExceptionFilter } from './shared/errors/api-exception.filter';`
  if (!content.includes(importLine)) {
    content = content.replace(/^(import .+;\n)(?!import)/m, (match) => `${match}${importLine}\n`)
    changed = true
  }

  const filterCall = `app.useGlobalFilters(new ApiExceptionFilter());`
  if (!content.includes(filterCall)) {
    content = content.replace(/([ \t]*)(await app\.listen\()/, `$1${filterCall}\n$1$2`)
    changed = true
  }

  if (changed) {
    fs.writeFileSync(filePath, content, 'utf8')
    log(`Patched: ${label} (added ApiExceptionFilter)`)
  } else {
    log(`No changes: ${label} already has ApiExceptionFilter`)
  }
}

// ─── main ─────────────────────────────────────────────────────────────────────

async function main() {
  const rootDir = process.cwd()
  const force = process.argv.includes('--force')
  log('Starting...')

  const { requireProjectAnswer } = await import('../../utils/project-answers.mjs')
  const { loadSkillConfig } = await import('../../utils/resolve-skill-config.mjs')

  // Fail before changing anything when an answer is missing.
  const auth = await requireProjectAnswer(rootDir, 'auth')
  const namespace = await requireProjectAnswer(rootDir, 'namespace')
  assertAuth(auth)

  const { backendAppPath, sharedModulePath } = (await loadSkillConfig(rootDir)).defaults
  const ctx = {
    rootDir,
    force,
    backendAppPath,
    sharedModulePath,
    sharedPackageName: `${namespace}/shared`,
    sharedDir: path.join(rootDir, backendAppPath, 'src', 'shared'),
  }
  log(`Using shared package: ${ctx.sharedPackageName} (auth: ${auth})`)

  await ensureDependencies({ rootDir, backendAppPath, auth })
  buildSharedPackage(ctx)
  for (const entry of planSharedBackendAssets(auth)) {
    copyAsset(ctx, entry)
  }
  patchAppModule(ctx)
  patchMainTs(ctx)

  log('Done.')
}

module.exports = { ensureDependencies, planSharedBackendAssets, requiredBackendDependencies, requiredBackendDevDependencies }

if (require.main === module) {
  main().catch((error) => {
    console.error(`${LOG} ERROR: ${error.message}`)
    process.exit(1)
  })
}

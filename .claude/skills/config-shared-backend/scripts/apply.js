#!/usr/bin/env node
/**
 * apply.js — deterministically rebuilds the shared backend NestJS layer
 * (error filter, the /api/v1 route prefix, Swagger, and JWT auth when the project answered auth: jwt).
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

// Copied with every auth answer.
const COMMON_ASSETS = [
  'errors/api-exception.filter.ts',
  'errors/api-error.response.ts',
  'errors/index.ts',
  'http/api-prefix.config.ts',
  'http/index.ts',
]
const JWT_ASSETS = [
  'auth/jwt.strategy.ts',
  'auth/jwt.guard.ts',
  'auth/jwt-secret.config.ts',
  'auth/auth-user.mapper.ts',
  'auth/index.ts',
  'decorators/public.decorator.ts',
  'decorators/current-user.decorator.ts',
  'decorators/index.ts',
  ...COMMON_ASSETS,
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
    return [...COMMON_ASSETS, { from: 'shared.module.none.ts', to: 'shared.module.ts' }].map(toEntry)
  }
  return [...JWT_ASSETS, { from: 'shared.module.jwt.ts', to: 'shared.module.ts' }].map(toEntry)
}

function toEntry(item) {
  return typeof item === 'string' ? { from: item, to: item } : item
}

function requiredBackendDependencies(auth) {
  assertAuth(auth)
  return auth === 'jwt'
    ? ['@nestjs/config', '@nestjs/swagger', '@nestjs/jwt', '@nestjs/passport', 'passport', 'passport-jwt']
    : ['@nestjs/config', '@nestjs/swagger']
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

// ─── e2e spec ─────────────────────────────────────────────────────────────────

const E2E_SPEC_ASSET_DIR = path.resolve(__dirname, '..', 'assets', 'apps', 'backend', 'src', '__tests__', 'e2e')
const E2E_SPEC_PATH = ['src', '__tests__', 'e2e', 'app.e2e-spec.ts']

/** True for the NestJS template's sample e2e spec: it expects GET / (no prefix) to answer 200 with no token. */
function isTemplateE2eSpec(content) {
  return content.includes("expect('Hello World!')") && !content.includes('Authorization') && !content.includes('applyApiPrefix')
}

/**
 * The template's sample e2e spec calls GET / on an app without the /api/v1 prefix, so it does not
 * test the routes main.ts serves. It is replaced by one that applies the prefix and calls
 * GET /api/v1: with none it expects 200; with jwt it checks 401 without or with a bad token and
 * 200 with a token signed by the app's JwtService. A spec the project changed is kept (unless --force).
 */
function writeE2eSpec(ctx, auth) {
  assertAuth(auth)
  const dest = path.join(ctx.rootDir, ctx.backendAppPath, ...E2E_SPEC_PATH)
  const label = path.posix.join(ctx.backendAppPath, ...E2E_SPEC_PATH)
  const content = fs.readFileSync(path.join(E2E_SPEC_ASSET_DIR, `app.e2e-spec.${auth}.ts`), 'utf8')
  const current = fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : null
  if (current === content) {
    log(`No changes: ${label}`)
    return
  }
  if (current !== null && !ctx.force && !isTemplateE2eSpec(current)) {
    log(`Kept: ${label} (changed by the project; --force replaces it)`)
    return
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, content, 'utf8')
  log(`Copied: ${label} (e2e spec on /api/v1${auth === 'jwt' ? ' that sends a JWT' : ''})`)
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

// ─── /api/v1 prefix (idempotent) ──────────────────────────────────────────────

const API_PREFIX_IMPORT = `import { applyApiPrefix } from './shared/http/api-prefix.config';`

/**
 * Calls applyApiPrefix(app) in main.ts, so every route answers under /api/v1. It goes before the
 * Swagger setup when main.ts already has one (the document reads the prefix when it is built),
 * otherwise right before `await app.listen(`.
 */
function withApiPrefix(content) {
  if (content.includes('applyApiPrefix(app)')) return content
  let next = content.includes(API_PREFIX_IMPORT) ? content : content.replace(/^(import .+;\n)(?!import)/m, (match) => `${match}${API_PREFIX_IMPORT}\n`)
  const anchor = /([ \t]*)(const swaggerConfig\b|SwaggerModule\.setup\(|await app\.listen\()/
  next = next.replace(anchor, (_, indent, rest) => `${indent}applyApiPrefix(app);\n${indent}${rest}`)
  return next
}

function patchApiPrefix(ctx) {
  const filePath = path.join(ctx.rootDir, ctx.backendAppPath, 'src', 'main.ts')
  const label = `${ctx.backendAppPath}/src/main.ts`
  if (!fs.existsSync(filePath)) {
    log(`WARNING: ${label} not found, skipping the /api/v1 prefix.`)
    return
  }
  const content = fs.readFileSync(filePath, 'utf8')
  const next = withApiPrefix(content)
  if (next === content) {
    log(`No changes: ${label} already applies the /api/v1 prefix`)
    return
  }
  if (!next.includes('applyApiPrefix(app);')) {
    log(`WARNING: ${label} has no \`await app.listen(\`; call applyApiPrefix(app) by hand.`)
    return
  }
  fs.writeFileSync(filePath, next, 'utf8')
  log(`Patched: ${label} (routes under /api/v1)`)
}

// ─── Swagger (idempotent) ─────────────────────────────────────────────────────

/**
 * Adds the Swagger document and UI at /docs to main.ts, before `await app.listen(`. With jwt the
 * document declares the bearer scheme, so the UI's Authorize button sends the token. Controllers
 * document their routes (.claude/rules/backend/controller-swagger-docs.md).
 */
function withSwaggerSetup(content, { auth, title }) {
  if (content.includes('SwaggerModule.setup(')) return content
  const importLine = `import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';`
  let next = content.includes(importLine) ? content : content.replace(/^(import .+;\n)(?!import)/m, (match) => `${match}${importLine}\n`)
  const bearer = auth === 'jwt' ? '.addBearerAuth()' : ''
  next = next.replace(/([ \t]*)(await app\.listen\()/, (_, indent, listen) =>
    [
      `${indent}const swaggerConfig = new DocumentBuilder().setTitle(${JSON.stringify(`${title} API`)})${bearer}.build();`,
      `${indent}SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, swaggerConfig));`,
      '',
      `${indent}${listen}`,
    ].join('\n'),
  )
  return next
}

function patchSwagger(ctx, auth) {
  const filePath = path.join(ctx.rootDir, ctx.backendAppPath, 'src', 'main.ts')
  const label = `${ctx.backendAppPath}/src/main.ts`
  if (!fs.existsSync(filePath)) {
    log(`WARNING: ${label} not found, skipping the Swagger setup.`)
    return
  }
  const content = fs.readFileSync(filePath, 'utf8')
  const next = withSwaggerSetup(content, { auth, title: ctx.displayName })
  if (next === content) {
    log(`No changes: ${label} already serves Swagger`)
    return
  }
  if (!next.includes('SwaggerModule.setup(')) {
    log(`WARNING: ${label} has no \`await app.listen(\`; add the Swagger setup by hand.`)
    return
  }
  fs.writeFileSync(filePath, next, 'utf8')
  log(`Patched: ${label} (Swagger UI at /docs)`)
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
  const displayName = await requireProjectAnswer(rootDir, 'displayName')
  assertAuth(auth)

  const { backendAppPath, sharedModulePath } = (await loadSkillConfig(rootDir)).defaults
  const ctx = {
    rootDir,
    force,
    backendAppPath,
    sharedModulePath,
    sharedPackageName: `${namespace}/shared`,
    displayName,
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
  patchApiPrefix(ctx)
  patchSwagger(ctx, auth)
  writeE2eSpec(ctx, auth)

  log('Done.')
}

module.exports = {
  ensureDependencies,
  isTemplateE2eSpec,
  planSharedBackendAssets,
  requiredBackendDependencies,
  requiredBackendDevDependencies,
  withApiPrefix,
  withSwaggerSetup,
  writeE2eSpec,
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`${LOG} ERROR: ${error.message}`)
    process.exit(1)
  })
}

#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync, execSync } from 'node:child_process'
import { requireProjectAnswer } from '../../utils/project-answers.mjs'
import { projectInstallArgs } from '../../utils/version-check.mjs'

const root = process.cwd()
// UI packages of the frontend, installed at the versions /new-project's version check decided.
export const FRONTEND_UI_PACKAGES = [
  'next-intl',
  'lucide-react',
  'clsx',
  'tailwind-merge',
  'class-variance-authority',
  'radix-ui',
  'react-hook-form',
  'react-day-picker',
  'date-fns',
  'recharts',
  'sonner',
  '@radix-ui/react-checkbox',
  '@radix-ui/react-dialog',
  '@radix-ui/react-dropdown-menu',
  '@radix-ui/react-label',
  '@radix-ui/react-popover',
  '@radix-ui/react-radio-group',
  '@radix-ui/react-separator',
  '@radix-ui/react-slot',
  '@radix-ui/react-tabs',
]
const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const appsDir = path.join(root, 'apps')

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

function copyDirContent(source, target) {
  ensureDir(target)
  const entries = fs.readdirSync(source, { withFileTypes: true })
  for (const entry of entries) {
    const from = path.join(source, entry.name)
    const to = path.join(target, entry.name)
    if (entry.isDirectory()) copyDirContent(from, to)
    else fs.copyFileSync(from, to)
  }
}

function copyTemplate(from, to) {
  ensureDir(path.dirname(to))
  fs.copyFileSync(from, to)
}

const THEME_BLOCK = /\/\* theme:start \*\/[\s\S]*?\/\* theme:end \*\//
const PROJECT_BLOCK = /\/\* project:start \*\/[\s\S]*?\/\* project:end \*\//

// globals.css comes from the template, but a re-run keeps what the project put into it:
// the theme block config-theme filled and the project block (style-guide tokens, base
// rules, utilities). Anything else in an existing file is replaced by the template.
export function mergeGlobalsCss(template, existing) {
  if (existing === undefined) return template
  let css = template
  for (const block of [THEME_BLOCK, PROJECT_BLOCK]) {
    const kept = existing.match(block)
    if (kept) css = css.replace(block, () => kept[0])
  }
  return css
}

function writeGlobalsCss(from, to) {
  ensureDir(path.dirname(to))
  const existing = fs.existsSync(to) ? fs.readFileSync(to, 'utf8') : undefined
  fs.writeFileSync(to, mergeGlobalsCss(fs.readFileSync(from, 'utf8'), existing))
}

// ── Flexible target app resolution ───────────────────────────────────────────
// The frontend app may be named `frontend`, `web` or anything else. Strategy:
//   1. explicit name via argument: `apply.mjs <name>` or `--app=<name>`
//   2. auto-detection: a single Next.js app in apps/ → use it
//   3. ambiguous (0 or >1) → error asking for the name (the agent must ask the user)

function parseAppArg() {
  const args = process.argv.slice(2)
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--app' || a === '--target') return args[i + 1]
    if (a.startsWith('--app=')) return a.slice('--app='.length)
    if (a.startsWith('--target=')) return a.slice('--target='.length)
    if (!a.startsWith('-')) return a
  }
  return null
}

function isNextApp(dir) {
  const pkgPath = path.join(dir, 'package.json')
  const hasNextDep = fs.existsSync(pkgPath) && /"next"\s*:/.test(fs.readFileSync(pkgPath, 'utf8'))
  const hasAppDir = fs.existsSync(path.join(dir, 'src', 'app')) || fs.existsSync(path.join(dir, 'app'))
  return hasNextDep || hasAppDir
}

function listNextApps() {
  if (!fs.existsSync(appsDir)) return []
  return fs
    .readdirSync(appsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => isNextApp(path.join(appsDir, name)))
}

function resolveFrontendDir() {
  const requested = parseAppArg()

  if (requested) {
    const dir = path.join(appsDir, requested)
    if (!fs.existsSync(dir)) {
      throw new Error(`App "${requested}" not found in apps/. Available apps: ${listNextApps().join(', ') || '(none)'}`)
    }
    return dir
  }

  const candidates = listNextApps()
  if (candidates.length === 0) {
    throw new Error(
      'No frontend (Next.js) app found in apps/. Run config-project first, or pass the name: node apply.mjs <app-name>',
    )
  }
  if (candidates.length > 1) {
    throw new Error(
      `Multiple frontend apps found in apps/: ${candidates.join(', ')}. Choose one: node apply.mjs <app-name>`,
    )
  }
  return path.join(appsDir, candidates[0])
}

// srcRoot supports layouts with or without `src/`.
function resolveSrcRoot(frontendDir) {
  return fs.existsSync(path.join(frontendDir, 'src')) ? path.join(frontendDir, 'src') : frontendDir
}

function getPkgName(frontendDir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(frontendDir, 'package.json'), 'utf8'))
  return pkg.name
}

// The display name comes from the /new-project answers. JSON.stringify keeps
// quotes and accents valid inside the TypeScript string literal.
export function renderAppName(source, displayName) {
  return source.replace(/const APP_NAME = [^\n]*;/, () => `const APP_NAME = ${JSON.stringify(displayName)};`)
}

function patchAppLogo(sharedDir, displayName) {
  const logoPath = path.join(sharedDir, 'components', 'branding', 'app-logo.component.tsx')
  fs.writeFileSync(logoPath, renderAppName(fs.readFileSync(logoPath, 'utf8'), displayName), 'utf8')
}

function run(command) {
  execSync(command, { stdio: 'inherit', cwd: root })
}

// Installs only the UI packages the frontend does not declare yet (a declared range, the
// template's or the project's, stays as it is), at the range the project declares elsewhere,
// else the decided version.
export async function installFrontendPackages({
  rootDir,
  frontendDir,
  frontendPkg,
  run = ([command, ...args]) => execFileSync(command, args, { stdio: 'inherit', cwd: rootDir }),
}) {
  const pkg = JSON.parse(fs.readFileSync(path.join(frontendDir, 'package.json'), 'utf8'))
  const declared = { ...pkg.dependencies, ...pkg.devDependencies }
  const missing = FRONTEND_UI_PACKAGES.filter((name) => !declared[name])
  if (missing.length === 0) return
  for (const args of await projectInstallArgs(rootDir, missing)) await run(['npm', 'install', ...args, '--workspace', frontendPkg])
}

async function main() {
  // Read every answer before touching the project, so a missing one changes nothing.
  const displayName = await requireProjectAnswer(root, 'displayName')
  const frontendDir = resolveFrontendDir()
  const srcDir = resolveSrcRoot(frontendDir)
  const appDir = path.join(srcDir, 'app')
  const sharedDir = path.join(srcDir, 'shared')
  const publicDir = path.join(frontendDir, 'public')

  const frontendPkg = getPkgName(frontendDir)
  const assets = path.join(skillDir, 'assets')

  console.log(`→ Applying config-shared-frontend to ${path.relative(root, frontendDir)} (package: ${frontendPkg})`)

  await installFrontendPackages({ rootDir: root, frontendDir, frontendPkg })

  // shared/ — presentation and utilities only. Navigation does NOT live here:
  // routes are application state and live in the (private) layout.
  copyDirContent(path.join(assets, 'shared'), sharedDir)
  patchAppLogo(sharedDir, displayName)

  // public/ — static assets served from the root (e.g. illustrations used by
  // shared components such as empty-dashboard-state). Copies the whole tree.
  const publicAssets = path.join(assets, 'public')
  if (fs.existsSync(publicAssets)) copyDirContent(publicAssets, publicDir)

  // Design-system tokens (shared components use bg-card, text-muted-foreground, etc.).
  // An existing theme block and project block survive the rewrite.
  writeGlobalsCss(path.join(assets, 'app', 'globals.template.css'), path.join(appDir, 'globals.css'))

  // Root layout: <html lang> from next-intl, the theme class from config-theme
  // (`@/app/theme`) and NextIntlClientProvider around the app.
  copyTemplate(path.join(assets, 'app', 'layout.template.tsx'), path.join(appDir, 'layout.tsx'))

  // Next.js routes — landing (root), sign-in (public) and open dashboard (private).
  copyTemplate(path.join(assets, 'app', 'page.template.tsx'), path.join(appDir, 'page.tsx'))
  copyTemplate(
    path.join(assets, 'app', '(private)', 'layout.template.tsx'),
    path.join(appDir, '(private)', 'layout.tsx'),
  )
  copyTemplate(
    path.join(assets, 'app', '(public)', 'layout.template.tsx'),
    path.join(appDir, '(public)', 'layout.tsx'),
  )
  copyTemplate(
    path.join(assets, 'app', '(private)', 'dashboard', 'page.template.tsx'),
    path.join(appDir, '(private)', 'dashboard', 'page.tsx'),
  )
  copyTemplate(
    path.join(assets, 'app', '(public)', 'sign-in', 'page.template.tsx'),
    path.join(appDir, '(public)', 'sign-in', 'page.tsx'),
  )

  run('npm run format')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`[config-shared-frontend] ${error.message}`)
    process.exit(1)
  })
}

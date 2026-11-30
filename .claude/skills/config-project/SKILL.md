---
name: config-project
description: Use when bootstrapping or continuing the TurboRepo monorepo setup (Next.js frontend + NestJS backend), re-applying the base setup safely without overwriting, or standardizing the Turbo `test`/`build` tasks, root scripts, Prettier and app env files.
---

# Config Project

## Overview

A deterministic, idempotent Node script bootstraps the web + backend monorepo. It uses `npx create-turbo@latest` to get the official TurboRepo base (shared configs, `.gitignore`) and reconciles only what is missing in the current folder. When `.git` already exists, the scaffold runs with `--no-git`.

It then creates the frontend/backend only when needed, applies the namespace from `skills.config.json` to every workspace package, and updates only the pending files. Defaults come from `.claude/skills/.env/skills.config.json` and can be overridden by CLI flags.

## Workflow

1. Read defaults (`namespace`, `frontendAppPath`, `backendAppPath`, `frontendPort`, `backendPort`, env var names) from `skills.config.json`.
2. Detect gaps in the Turbo structure; when needed, run `npx create-turbo@latest` and copy only missing files/folders (`packages/eslint-config`, `packages/typescript-config`, `.gitignore`, `.npmrc`, base configs).
3. Remove the default Turbo projects (`apps/docs`, `apps/web`, `packages/ui`) when they are still the untouched template.
4. Create the frontend with `create-next-app --src-dir --skip-install` only if `frontendAppPath` is not yet a Next.js app.
5. Create the backend with `npx @nestjs/cli@latest new --type cjs --no-observe --skip-skills --no-interactive --skip-git --skip-install` (never a globally installed `nest`, which can be an older major) only if `backendAppPath` is not yet a NestJS app, then delete the template's `AGENTS.md`, which tells agents the app sends its telemetry to NestJS Observe (not true without `--observe`). Both scaffolders run in a temp folder, and the app is moved into place only when its scaffolder finished, so an interrupted run leaves no partial app.
6. Apply the namespace to every workspace project (`apps/*`, `modules/*`, `packages/*`), using the `namespace` answer stored by `/new-project` (the script fails when it is not set; it never guesses). Then run `npm install` once at the root.
   The root `.gitignore` gets `.mcp.json`, `.claude/settings.local.json`, the answer files `/new-project` and `config-theme` write as tool input, and `*.tsbuildinfo` (TypeScript build info).
7. Check the versions before installing anything (`.claude/skills/.env/version-check.json`). What the scaffolders installed is the project's scaffold: it is recorded and never questioned or changed. Every package the kit adds takes its latest stable release, and `peerDependencies` are checked both ways inside each workspace. While a conflict is undecided, the script prints it and exits 4. `/new-project` asks the user and runs it again; the re-run resumes idempotently and re-checks the versions the decisions changed.
   A `force-latest` decision writes `legacy-peer-deps=true` to the root `.npmrc` (other lines stay), so npm installs the pair it keeps. Once no decision is `force-latest`, that line is removed again (other lines stay; a file left empty is deleted); a line that was already there before the kit needed it stays.
   `/new-project --redecide <key>` can change a decision until its `verify` step passed. When this script already completed, the bootstrap does not run it again: it re-checks the changed versions, writes each kit package's decided version into the `package.json` files where the kit declared it (same dependency groups; scaffold entries stay, in any workspace), syncs `.npmrc` the same way and, when anything changed, removes `package-lock.json` and every `node_modules` folder and runs one `npm install` at the root.
8. Install only missing dependencies (`turbo`, `ts-node`, `prettier` at the root; `dotenv` in the backend) at the decided versions. Every kit install saves a decided version the same way (`decidedInstallArgs`): `^<version>` when it is the latest stable release, the exact version (`--save-exact`) when the decided version is below its latest stable release (a decision, the Prisma group or the re-check can cause that), so an install without the lockfile cannot float it back up.
9. Update the root `package.json` (`packageManager` stays an exact `npm@<version>`, which Turbo needs; an exact npm in `devEngines.packageManager` becomes `^<version>` so another Node.js release, with its own npm, still runs the project), ensure a root `.prettierrc` and a root `.prettierignore` that skips the style sources `config-theme` copies into `.docs/design-system/<name>/` (existing lines stay), and update `turbo.json` incrementally (`dev` depends on `^build`, so a fresh clone builds `packages/shared` before the apps start). In the backend `package.json`, rewrite the Jest scripts the NestJS template writes as `node <flags> ./node_modules/jest/bin/jest.js` to `NODE_OPTIONS='<flags>' jest`: npm hoists Jest to the root, and Jest needs `--experimental-vm-modules` to load the ESM-only NestJS 12 packages.
10. Ensure `images.remotePatterns` in the frontend `next.config.ts|js|mjs` allows remote images over `http` and `https` with `hostname: "**"`.
11. Upsert frontend/backend `.env` and `.env.example` (extra keys are kept). `DATABASE_URL` is left to `config-prisma`, which picks the Postgres host port. `JWT_SECRET` is written only when `auth` is `jwt` (random secret in `.env`, empty value in `.env.example`, which the backend rejects until it is set); an existing value is never rotated. The script needs the `/new-project` answers and fails before changing anything if `auth` is not set.
12. Patch the backend `main.ts` incrementally (`dotenv/config`, `app.enableCors()`, port from `backendPortEnvVar`).
13. Format the project with `npm run format` at the repository root.

If a frontend/backend folder already exists but is not the expected type (Next/Nest), the script fails instead of overwriting it.

## Commands

```bash
# Default flow (from the repository root)
node .claude/skills/config-project/scripts/project-init.mjs

# Skip the global Nest CLI install (force npx)
node .claude/skills/config-project/scripts/project-init.mjs

# Custom paths and ports
node .claude/skills/config-project/scripts/project-init.mjs \
  --frontend-path apps/frontend \
  --backend-path apps/api \
  --frontend-port 3000 \
  --backend-port 4000

# Custom port/URL env var names
node .claude/skills/config-project/scripts/project-init.mjs \
  --frontend-api-env-var NEXT_PUBLIC_API_URL \
  --backend-port-env-var PORT
```

## Resources

- `scripts/project-init.mjs`: the bootstrap script.
- `references/bootstrap-contract.md`: every file and change the bootstrap applies.
- The script logs to `.log/skills.log` through the shared helpers in `../utils` and ensures `.log/` is in `.gitignore`; overwrites, deletions and forced fallbacks are logged as `[RISK]`.

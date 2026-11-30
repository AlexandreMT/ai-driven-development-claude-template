---
name: config-project
description: Use when re-applying or repairing the base TurboRepo setup of a project made from this kit (Next.js frontend + NestJS backend) without overwriting, or standardizing its Turbo `test`/`build` tasks, root scripts, Prettier, app env files or backend test layout. A new project starts with `/new-project`, which runs this step.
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
7. Check the versions before installing anything and stop with exit 4 while a conflict is undecided (`/new-project` asks the user, records the decision and re-runs this script). Every kit install then uses the decided versions; see `references/bootstrap-contract.md` step 7 for the table, the `force-latest`/`.npmrc` handling and `--redecide`.
8. Install only missing dependencies (`turbo`, `ts-node`, `prettier` at the root; `dotenv` in the backend) at the decided versions.
9. Update the root `package.json`, `.prettierrc`, `.prettierignore` and `turbo.json`, and rewrite the backend's Jest scripts so a hoisted Jest runs them (contract steps 9 to 11). Then move the NestJS template's sample specs into `src/__tests__/unit` and `src/__tests__/e2e`, and point both Jest configs at those folders (`.claude/rules/test-location.md`).
10. Ensure `images.remotePatterns` in the frontend `next.config.ts|js|mjs` allows remote images over `http` and `https` with `hostname: "**"`.
11. Upsert frontend/backend `.env` and `.env.example` (extra keys are kept). `DATABASE_URL` is left to `config-prisma`, which picks the Postgres host port. `JWT_SECRET` is written only when `auth` is `jwt` (random secret in `.env`, empty value in `.env.example`, which the backend rejects until it is set); an existing value is never rotated. The script needs the `/new-project` answers and fails before changing anything if `auth` is not set.
12. Patch the backend `main.ts` incrementally (`dotenv/config`, `app.enableCors()`, port from `backendPortEnvVar`).
13. Format the project with `npm run format` at the repository root.

If a frontend/backend folder already exists but is not the expected type (Next/Nest), the script fails instead of overwriting it.

## Commands

```bash
# Default flow (from the repository root)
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

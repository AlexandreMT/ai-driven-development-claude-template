# TurboRepo Web+Backend Bootstrap Contract

## Goal

Standardize the bootstrap of a TurboRepo monorepo with:

- `<frontendAppPath>` (Next.js)
- `<backendAppPath>` (NestJS without its own git repository)

Defaults come from `skills.config.json`:

- `namespace` (this repo's config: `@literaclubs`; last-resort default: `@namespace`)
- `frontendAppPath` (script default: `apps/frontend`; this repo's config: `apps/frontend`)
- `backendAppPath` (default: `apps/backend`)
- `frontendPort` (default: `3000`)
- `backendPort` (default: `4000`)
- `frontendApiUrlEnvVar` (default: `NEXT_PUBLIC_API_URL`)
- `backendPortEnvVar` (default: `PORT`)

## Steps Applied

1. Detect a missing or incomplete Turbo structure in the current folder and, when needed, run `npx create-turbo@latest` to get the official template.
2. Copy into the current repository only the missing files/folders from the Turbo template (existing files are never overwritten), including:
   - `.gitignore`
   - `.npmrc`
   - `packages/eslint-config`
   - `packages/typescript-config`
   - any other missing default structure
   - when `.git` already exists at the root, the scaffold runs with `--no-git`
3. Before creating the custom apps, remove the default Turbo projects (`apps/docs`, `apps/web` and `packages/ui`) when they are detected as the untouched template.
4. Create `<frontendAppPath>` with `npx create-next-app@latest <frontendName> --yes --use-npm --src-dir` only if the Next.js app does not exist yet.
5. Create `<backendAppPath>` with `nest new <backendName> --skip-git --package-manager npm` (fallback `npx @nestjs/cli@latest`) only if the NestJS app does not exist yet.
6. Ensure every workspace project (`apps/*`, `modules/*`, `packages/*`) is named with the namespace:
   - frontend: `<namespace>/<frontendName>`
   - backend: `<namespace>/<backendName>`
7. Install only missing dependencies, each as `name@<decided version>` from `.claude/skills/.env/version-check.json` (written by `/new-project`'s version check; a missing entry fails the run):
   - root: `turbo`, `ts-node`, `prettier` (dev dependencies)
   - backend: `dotenv`
   - before that, each range the scaffolders declared in the root, frontend and backend workspaces is compared with the decided table; a range that rejects a decided version is a scaffold conflict recorded in the table, and the script exits 4 until the user decided it (`keep-scaffold` keeps the template's range in that workspace, `align` installs the decided version there)
   - then the alignment runs (same dependency group): conflicts decided `align`, and packages whose declared range accepts a decided version below latest.
8. Update the root `package.json`:
   - `name` set (default: `<namespace>/workspace`)
   - `scripts.test = "turbo run test"`
   - `scripts.format = "prettier --write \"**/*.{ts,tsx,md}\""` when missing
   - `private = true`
   - `workspaces` containing `apps/*`, `modules/*` and `packages/*`
   - `devDependencies` containing `turbo`, `ts-node` and `prettier`
9. Ensure a root `.prettierrc` with the workspace's default formatting config.
10. Update `turbo.json`:
    - `tasks.test.cache = false`
    - `tasks.build.outputs` containing `dist/**`
11. Update `<frontendAppPath>/next.config.ts|js|mjs` incrementally so that `images.remotePatterns` has `https` and `http` rules with `hostname: "**"`.
12. Upsert env files (extra keys are kept):
    - `<frontendAppPath>/.env` and `.env.example`:
      - `<frontendApiUrlEnvVar>=http://localhost:<backendPort>`
      - `PORT=<frontendPort>`
    - `<backendAppPath>/.env` and `.env.example`:
      - `<backendPortEnvVar>=<backendPort>`
      - `DATABASE_URL`
      - `JWT_SECRET` only when the `auth` answer is `jwt` (random 64-hex secret in `.env`, `"YOUR_SECRET_HERE"` in `.env.example`); never written for `none`
13. Update `<backendAppPath>/src/main.ts` incrementally with:
    - `import "dotenv/config"`
    - `app.enableCors()`
    - reading `process.env.<backendPortEnvVar>` (default `<backendPort>`)

## Notes

- The script is idempotent: on re-runs it skips steps already satisfied.
- It only deletes existing folders automatically when they are the untouched default Turbo projects (`apps/docs`, `apps/web`, `packages/ui`).
- If a frontend/backend folder already exists but is not the expected type (Next/Nest), the script fails to avoid accidental overwrites.

# TurboRepo Web+Backend Bootstrap Contract

## Goal

Standardize the bootstrap of a TurboRepo monorepo with:

- `<frontendAppPath>` (Next.js)
- `<backendAppPath>` (NestJS without its own git repository)

Defaults come from `skills.config.json`:

- `namespace` (the `/new-project` answer, `@<slug>`, for example `@myproject`; the script fails when it is not set and never guesses)
- `frontendAppPath` (default: `apps/frontend`)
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
4. Create `<frontendAppPath>` with `npx create-next-app@latest <frontendName> --yes --use-npm --src-dir --disable-git --skip-install` only if the Next.js app does not exist yet.
5. Create `<backendAppPath>` with `npx --yes @nestjs/cli@latest new <backendName> --skip-git --skip-install --package-manager npm --type cjs --no-observe --skip-skills --no-interactive` only if the NestJS app does not exist yet. A globally installed `nest` is never used: it can be an older major. `--type cjs` keeps the backend CommonJS and tested with Jest, which the kit's backend skills expect. The template's `<backendAppPath>/AGENTS.md` is deleted: it says the app's production telemetry goes to NestJS Observe and tells agents to link it, which is not true without `--observe`.
   Both scaffolders run in a temp folder; the finished app is moved into place in one rename (through a staging folder next to it across file systems). An interrupted scaffolder leaves no partial app.
6. Ensure every workspace project (`apps/*`, `modules/*`, `packages/*`) is named with the namespace:
   - frontend: `<namespace>/<frontendName>`
   - backend: `<namespace>/<backendName>`
   Then `npm install` runs once at the root (when an app was created or the root has no `node_modules`).
   The root `.gitignore` gets `.mcp.json`, `.claude/settings.local.json`, `.claude/skills/.env/new-project-answers.json`, `.claude/skills/.env/theme-source.txt` and `*.tsbuildinfo` when missing.
7. Check the versions before any kit install. Record what the scaffolders installed in the root, frontend and backend workspaces as the scaffold: the version in `node_modules`, else the newest release of the declared range. These packages are never questioned or changed, except a scaffold tool's peer (below). Then resolve every package the kit adds (`planPackageTargets`) to its latest stable release and check `peerDependencies` inside each workspace: kit against kit, kit against scaffold, and scaffold against kit. The table goes to `.claude/skills/.env/version-check.json`. While a conflict is undecided, the script prints it and exits 4, and `/new-project` asks the user. A re-run resumes idempotently and re-checks the versions the decisions changed.
   A scaffold tool's peer is checked too (`SCAFFOLD_TOOL_PEERS`): a tool that a scaffold package brings in as its own dependency (typescript-eslint, through create-next-app's `eslint-config-next`) is taken at the newest release of the range it is declared with, and its peer range is checked against the peer it loads, the root workspace's when the root declares it (create-turbo's `typescript`), else the one of the workspace that declares the tool's parent. A rejection is a conflict with `via` (the parent): the tool never moves, but `peer-compatible` moves the scaffold's peer. That decision is the only one that changes a scaffold package: `config-project` installs the peer at the decided version, saved exact, in the dependency group the scaffold declared it in; a decision on any other conflict never moves a scaffold package with the same name. After `--redecide`, the bootstrap pins the peer to the new decided version, or, once no decision moves it, puts a pin the kit wrote back to the scaffold's version.
   A `force-latest` decision writes `legacy-peer-deps=true` to the root `.npmrc`, keeping its other lines. The table records who wrote the line (`legacyPeerDeps`: true when the kit added it, false when it was already there). Once no decision is `force-latest`, only the kit's line is removed (other lines stay; a file left with no line is deleted).
   `/new-project --redecide <key>` clears a decision until its `verify` step completed. When this script already completed, the table it installed is kept as `installed`; once the new answer is recorded, the bootstrap re-checks the changed versions, then:
   - writes each kit package's decided range into the `package.json` of every workspace where the kit declared it (the check's `targets`), in each dependency group that has it: `^<version>` at its latest release, the exact version when the decided version is below its latest stable release, so an install without the lockfile cannot float it up. Entries the scaffold declared stay, in any workspace;
   - syncs `.npmrc` as above;
   - when anything changed, records `relayout`, removes `package-lock.json` and every `node_modules` folder (root and each workspace), and runs one `npm install` at the root, so npm lays the tree out by the new peers. `relayout` is removed only after that install succeeded, so an interrupted run finishes on the next one.
   Steps after this one that completed do not run again. A failure there ends with `FAILED align-versions: <message>`.
8. Install only missing dependencies, each as `name@<decided version>` from that table (a missing entry fails the run). Every kit step installs decided versions through `decidedInstallArgs` (or `projectInstallArgs` for a package another workspace may already declare): a version at its latest stable release is saved `^<version>`, one whose decided version is below its latest stable release is saved exact (`--save-exact`; a decision, the Prisma group or the re-check can cause that), the same rule the redecide path writes into the manifests:
   - root: `turbo`, `ts-node`, `prettier` (dev dependencies), when the scaffold has not declared them
   - backend: `dotenv`
9. Update the root `package.json`:
   - `name` set (default: `<namespace>/workspace`)
   - `scripts.test = "turbo run test"`
   - `scripts.format = "prettier --write \"**/*.{ts,tsx,md}\""` when missing
   - `private = true`
   - `workspaces` containing `apps/*`, `modules/*` and `packages/*`
   - `devDependencies` containing `turbo`, `ts-node` and `prettier`
   - `packageManager` an exact `npm@<version>` (Turbo needs it exact); an exact npm in `devEngines.packageManager` becomes `^<version>`, since npm refuses every command when its version does not match (another Node.js release ships another npm)
10. Ensure a root `.prettierrc` with the workspace's default formatting config, and a root `.prettierignore` containing `.docs/design-system/*/` (the style sources `config-theme` copies as-is; existing lines stay).
11. Update `turbo.json`:
    - `tasks.test.cache = false`
    - `tasks.build.outputs` containing `dist/**`
    - `tasks.dev.dependsOn` containing `^build` (still `persistent: true`, `cache: false`), so a fresh clone builds the workspace packages before the apps start
12. Update `<frontendAppPath>/next.config.ts|js|mjs` incrementally so that `images.remotePatterns` has `https` and `http` rules with `hostname: "**"`.
13. Upsert env files (extra keys are kept):
    - `<frontendAppPath>/.env` and `.env.example`:
      - `<frontendApiUrlEnvVar>=http://localhost:<backendPort>/api/v1` (the backend serves every route under `/api/v1`)
      - `PORT=<frontendPort>`
    - `<backendAppPath>/.env` and `.env.example`:
      - `<backendPortEnvVar>=<backendPort>`
      - `DATABASE_URL` is written by `config-prisma` (it picks the Postgres host port)
      - `JWT_SECRET` only when the `auth` answer is `jwt` (random 64-hex secret in `.env`, an empty `JWT_SECRET=""` in `.env.example`); never written for `none`
14. Update `<backendAppPath>/src/main.ts` incrementally with:
    - `import "dotenv/config"`
    - `app.enableCors()`
    - reading `process.env.<backendPortEnvVar>` (default `<backendPort>`)
15. Put the backend tests in `__tests__` folders (`.claude/rules/test-location.md`):
    - `src/app.controller.spec.ts` moves to `src/__tests__/unit/app.controller.spec.ts` and `test/app.e2e-spec.ts` to `src/__tests__/e2e/app.e2e-spec.ts`, with their relative imports fixed (a file already at the target is kept)
    - the `jest` config in `<backendAppPath>/package.json` matches `/__tests__/unit/.*\.spec\.ts$` (rootDir `src`); `test/jest-e2e.json` keeps its place (the `test:e2e` script reads it) and gets rootDir `../src` and testRegex `/__tests__/e2e/.*\.e2e-spec\.ts$`

## Notes

- The script is idempotent: on re-runs it skips steps already satisfied.
- It only deletes existing folders automatically when they are the untouched default Turbo projects (`apps/docs`, `apps/web`, `packages/ui`).
- If a frontend/backend folder already exists but is not the expected type (Next/Nest), the script fails to avoid accidental overwrites.

# project-starter

A starter kit of Claude Code skills and rules. Its `/new-project` skill turns an empty folder into a TurboRepo monorepo:

- `apps/frontend`: Next.js (App Router, Tailwind CSS, next-intl, one theme mode)
- `apps/backend`: NestJS with Prisma and Postgres (Docker Compose), JWT auth optional
- `packages/shared`: shared kernel (`Result`, `Entity`, value objects, repository contracts)
- `.claude/rules` and `.claude/skills`: the conventions and the skills that keep extending the project (`config-new-module`, `module-aggregate`, `create-rule`, ...)

The kit pins no versions: every framework, library and image is the latest stable release at generation time, and the generated project records what was resolved (`package.json` ranges, the Postgres image tag in `apps/backend/docker-compose.yml`). The scaffolders (create-turbo, create-next-app, the Nest CLI) run at `@latest`, and what they install is taken as it is. Before the kit adds anything, `/new-project` cross-checks the `peerDependencies` of every package the kit will add, against the scaffold and against each other. When the latest releases do not work together (for example a ts-jest that does not support the newest TypeScript yet), it explains the conflict and asks how to proceed: keep the package and use the newest peer it supports, use an older release of the package that accepts the peer, or keep both anyway. It also checks the tools a template brings in against what another template installed: create-turbo puts the latest TypeScript in the root, and the typescript-eslint that create-next-app's ESLint config brings can reject it, which breaks the frontend lint; the question then offers to move the root TypeScript to the newest release the tool accepts. After the answers, the versions they changed are checked again. Every install then uses the decided versions. They are recorded, together with the scaffold, in `.claude/skills/.env/version-check.json`, which the project commits.

## Prerequisites

- Node.js 26 LTS (recommended) or 24.15 or newer, and npm: the NestJS 12 CLI needs 24.15+, and Jest needs 24.9+ to load the ESM-only NestJS 12 packages from a CommonJS backend. The generated project accepts any npm of the same major as the one that created it (`devEngines`), so moving between Node.js 24 and 26 does not break it
- Docker, running (Postgres runs in a container, and the bootstrap reads the newest Postgres image)
- Network access (the bootstrap runs create-turbo, create-next-app, the Nest CLI and npm installs)

## Start a project

1. Export the kit's committed files into a folder that holds no project yet:

   ```bash
   mkdir -p ~/Dev/my-project
   git -C ~/Dev/project-starter archive HEAD | tar -x -C ~/Dev/my-project
   ```

   `git archive` copies only what the kit's git tracks, the same file set the smoke test uses. It leaves out `.git` and everything ignored: `node_modules`, `.log/`, `skills.config.local.json`, `bootstrap-state.json` and other local scratch. Do not copy the kit folder itself (`cp -R`, `rsync`): its ignored files would come along, and a stale `bootstrap-state.json` makes `/new-project` skip steps. Commit kit changes before exporting, since uncommitted ones are not included.

   The folder does not need to be empty. `tar -x` overwrites files with the same path (`CLAUDE.md`, `README.md`, `.gitignore`, anything under `.claude/`) and leaves everything else alone, so a `.docs/` folder or a `.mcp.json` stays as it is. If the folder already has a `.claude/` (settings, rules, skills), move it aside before exporting (`mv .claude .claude.before`), then copy back what you still need, such as `settings.local.json`. A `.mcp.json` can hold a token: the kit `.gitignore` (and `config-project`) keeps it out of git, so never force-add it.

2. Open Claude Code in that folder and run `/new-project`.
3. Answer the questions (project name, UI languages, auth, theme). The answers are stored in `.claude/skills/.env/skills.config.json`, then the setup steps run one by one. An interrupted run resumes where it stopped when you run `/new-project` again.

When it finishes, the project builds, passes lint and its tests, and `npm run dev` starts Postgres, the frontend (http://localhost:3000) and the backend (http://localhost:4000, routes under `/api/v1`, Swagger at `/docs`). The kit-only files (`scripts/`, this README) are replaced or removed in the new project.

## Working on the kit

Run the kit tests from the kit root (no network needed):

```bash
node --test ".claude/skills/**/test/*.test.mjs" scripts/kit-hygiene.test.mjs
```

The smoke test copies the kit into a temporary folder, runs the scripted `/new-project` steps with the answers given as flags (theme in default mode), and checks that the result builds and passes lint and its tests. Then it runs the life-of-project skills (`create-module.mjs projects`, then `create-aggregate.mjs --module projects --aggregate task --mode crud`) and checks that `npm install`, `npm run build` and `npm test` still pass. It needs network and Docker and takes several minutes:

```bash
node scripts/smoke-test.mjs --auth jwt --locales pt-BR,en --default-locale pt-BR --with-dev
node scripts/smoke-test.mjs --auth none --locales es --default-locale es
node scripts/smoke-test.mjs --auth jwt --locales pt-BR,en --default-locale pt-BR --version-policy latest
```

- `--version-policy compatible|latest` (default `compatible`) answers the version conflicts the way `/new-project` would ask the user to: `compatible` takes the newest compatible peer (else the older compatible package); `latest` keeps both packages anyway. A choice between two decisions takes the first decision's version (`compatible`) or the highest one (`latest`). It is the only automatic chooser; `/new-project` always asks.
- `--with-dev` also starts `npm run dev` and waits for the frontend (`/` and `/dashboard`) and the backend to answer (ports 3000 and 4000 must be free; Postgres uses the host port the bootstrap picked).
- `--keep` keeps the temporary project (its path is printed) instead of deleting it.

The last line is `SMOKE OK`, or `SMOKE FAILED <check>: <message>` naming the failed check.

## Kit changes and existing projects

A generated project gets a copy of the skills and rules at the time it was created. Improvements to the kit do not reach projects already generated; carry them over by hand when needed.

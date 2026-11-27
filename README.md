# project-starter

A starter kit of Claude Code skills and rules. Its `/new-project` skill turns an empty folder into a TurboRepo monorepo:

- `apps/frontend`: Next.js (App Router, Tailwind v4, next-intl, one theme mode)
- `apps/backend`: NestJS 11 with Prisma 7 and Postgres (Docker Compose), JWT auth optional
- `packages/shared`: shared kernel (`Result`, `Entity`, value objects, repository contracts)
- `.claude/rules` and `.claude/skills`: the conventions and the skills that keep extending the project (`config-new-module`, `module-aggregate`, `create-rule`, ...)

## Prerequisites

- Node.js 22.18 or newer, and npm
- Docker (Postgres runs in a container)
- Network access (the bootstrap runs create-turbo, create-next-app, the Nest CLI and npm installs)

## Start a project

1. Copy the kit, without its `.git` folder, into a folder that holds no project yet:

   ```bash
   mkdir ~/Dev/my-project
   rsync -a --exclude .git ~/Dev/project-starter/ ~/Dev/my-project/
   ```

2. Open Claude Code in that folder and run `/new-project`.
3. Answer the questions (project name, UI languages, auth, theme). The answers are stored in `.claude/skills/.env/skills.config.json`, then the setup steps run one by one. An interrupted run resumes where it stopped when you run `/new-project` again.

When it finishes, the project builds, its tests pass, and `npm run dev` starts Postgres, the frontend (http://localhost:3000) and the backend (http://localhost:4000). The kit-only files (`scripts/`, this README) are replaced or removed in the new project.

## Working on the kit

Run the kit tests from the kit root (no network needed):

```bash
node --test ".claude/skills/**/test/*.test.mjs" scripts/kit-hygiene.test.mjs
```

The smoke test copies the kit into a temporary folder, runs the scripted `/new-project` steps with the answers given as flags (theme in default mode), and checks that the result builds and passes its tests. It needs network and Docker and takes several minutes:

```bash
node scripts/smoke-test.mjs --auth jwt --locales pt-BR,en --default-locale pt-BR --with-dev
node scripts/smoke-test.mjs --auth none --locales es --default-locale es
```

- `--with-dev` also starts `npm run dev` and waits for the frontend (`/` and `/dashboard`) and the backend to answer (ports 3000, 4000 and 5432 must be free).
- `--keep` keeps the temporary project (its path is printed) instead of deleting it.

The last line is `SMOKE OK`, or `SMOKE FAILED <check>: <message>` naming the failed check.

## Kit changes and existing projects

A generated project gets a copy of the skills and rules at the time it was created. Improvements to the kit do not reach projects already generated; carry them over by hand when needed.

---
name: config-prisma
description: Use when adding a module's own `*.model.prisma` file, re-bootstrapping Prisma in the NestJS backend (`apps/backend`), or fixing the database infrastructure (Docker Compose Postgres, `prisma.config.ts`, seed entrypoint, `DbModule`/`PrismaService`). A new project gets Prisma from `/new-project`.
---

# Config Prisma

## Overview

Deterministic, idempotent setup of the Prisma infrastructure in `apps/backend`: a modular schema per domain (`prisma/models/*.model.prisma`), a neutral seed entrypoint (no module tasks), a Nest database module, and Postgres via Docker Compose aligned with `.env`.

The generated `PrismaService` implements `TransactionManager` and exposes `runInTransaction` for transactional use cases (e.g. auth).

## Workflow

1. Confirm the workspace has `apps/backend/package.json`.
2. Run the script from the repository root:

   ```bash
   node .claude/skills/config-prisma/scripts/init-prisma-backend.js --dry-run
   node .claude/skills/config-prisma/scripts/init-prisma-backend.js --apply --install
   npm --workspace apps/backend run prisma:generate   # required before any npm run build
   ```

3. Add per-module Prisma files (repeatable):

   ```bash
   node .claude/skills/config-prisma/scripts/init-prisma-backend.js --apply --module auth --module product
   ```

4. Start the database: `npm --workspace apps/backend run db:start`
5. After a schema change, create the migration and regenerate the client (from the repository root):

   ```bash
   npm --workspace apps/backend run prisma:migrate:dev -- --name <what-changed>
   npm --workspace apps/backend run prisma:generate
   ```

   `prisma migrate reset` drops the local database and every row in it. Run it only when the user asks for a reset, after saying the data will be lost, and from `apps/backend` (where `prisma.config.ts` is): `cd apps/backend && npx prisma migrate reset`.

## What the Script Guarantees

- Database dependencies in `apps/backend/package.json` (`prisma`, `@prisma/client`, `@prisma/adapter-pg`, `pg`, `dotenv`, `tsx`): a missing one gets the version `/new-project`'s version check decided (the three Prisma packages share one version) and `--install` installs it at exactly that version; already-declared versions are kept (no forced upgrade).
- npm scripts: `db:start`, `db:stop`, `db:logs`, `prisma:generate`, `prisma:migrate:*`, `prisma:seed`, `prisma:studio`.
- Root `npm run dev` starts the database before Turbo (`db:start` + `turbo run dev`). `db:start` is `docker compose up -d --wait postgres`, so it returns once Postgres is healthy and the backend never races its start.
- Removes the legacy `prisma:cid` script when present.
- `apps/backend/prisma.config.ts` with `seed: 'npx tsx prisma/seed/main.ts'`.
- `apps/backend/prisma/schema.prisma` with `generator client { provider = "prisma-client-js" }`.
- `apps/backend/prisma/seed/main.ts` (no module seeds) using `PrismaClient` from `@prisma/client` with `PrismaPg`.
- Auto-fixes only legacy seed templates (`generated/client`, `generated/prisma`, `cid`); a modern seed with registered module tasks is never overwritten.
- Never creates or changes module-specific `prisma/seed/tasks/*`.
- A temporary `prisma/models/bootstrap.model.prisma` only while no domain `*.model.prisma` exists.
- Module Prisma files named `<module-name>.model.prisma`.
- `apps/backend/docker-compose.yml` aligned with `DATABASE_URL` from `apps/backend/.env` (fallback: `.env.example`). The Postgres host port is the one of an existing `DATABASE_URL`, else of an existing compose file, else 5432 when free, else the next free port (probed with a listen test); it goes to the compose host side, `DATABASE_URL` in `.env` and `.env.example`, and the log (`Postgres host port: <port>`); the compose project is named `<slug>` and the container `<slug>-postgres` (slug = the `namespace` answer without the leading `@`), so projects never share a compose project or volume. The image is `postgres:<major>-alpine`, with the major of the newest `postgres:alpine` read from the registry at generation time (`docker buildx imagetools inspect`, so the local `postgres:alpine` tag is never pulled or moved; Docker and the network must be up); a re-run keeps the image of an existing compose file, so a data volume never moves to a new major.
- Requires the `/new-project` answers: the script reads `namespace` from `.claude/skills/.env/skills.config.json` before changing anything and fails with `namespace is not set ...; run /new-project` when it is missing.
- `apps/backend/src/db/db.module.ts` and `apps/backend/src/db/prisma.service.ts`, where `PrismaService`:
  - implements `TransactionManager<PrismaTransactionContext>`
  - exposes `runInTransaction`
  - defines `PrismaTransactionContext` with `client: Prisma.TransactionClient`
- `DbModule` added to `apps/backend/src/app.module.ts` when missing.

## Notes

- Safe to run repeatedly; it never duplicates structure.
- Installs using the real workspace name from `apps/backend/package.json` (fallback: `apps/backend`).
- After adding real models, delete `prisma/models/bootstrap.model.prisma` (if present) and create a new migration.
- The script logs to `.log/skills.log` through the shared helpers in `../utils`; overwrites, deletions and forced fallbacks are logged as `[RISK]`.
- See `references/prisma-init-checklist.md` for prerequisites, flags and post-bootstrap steps.

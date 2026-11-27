# Prisma Init Checklist

## Goal

Standardize the Prisma bootstrap in the NestJS backend with:

- a modular schema in `apps/backend/prisma/models/*.model.prisma`
- a technical seed entrypoint in `apps/backend/prisma/seed/main.ts` (no module seeds)
- a Nest database module in `apps/backend/src/db/*` whose `PrismaService` supports `TransactionManager`/`runInTransaction`
- a backend Docker Compose file compatible with `DATABASE_URL`

## Prerequisites

- Workspace with `apps/backend/package.json`
- `DATABASE_URL` defined in `apps/backend/.env` (or `.env.example`)
- Node.js/npm installed
- Docker/Docker Compose installed

## Steps

1. Simulate.
2. Apply the bootstrap and install dependencies.
3. Start Postgres with Docker Compose.
4. Generate the Prisma client.

```bash
node .claude/skills/config-prisma/scripts/init-prisma-backend.js --dry-run
node .claude/skills/config-prisma/scripts/init-prisma-backend.js --apply --install
npm --workspace apps/backend run db:start
npm --workspace apps/backend run prisma:generate
```

## Module Prisma Scaffold

```bash
node .claude/skills/config-prisma/scripts/init-prisma-backend.js --apply --module auth --module stock --module billing
```

## Critical Files

- `apps/backend/package.json`
- `apps/backend/.env`
- `apps/backend/.env.example`
- `apps/backend/docker-compose.yml`
- `apps/backend/prisma.config.ts`
- `apps/backend/prisma/schema.prisma`
- `apps/backend/prisma/seed/main.ts`
- `apps/backend/src/db/db.module.ts`
- `apps/backend/src/db/prisma.service.ts`
- `apps/backend/src/app.module.ts`

## Scope Rules

- Do not add per-module data seeds (`prisma/seed/tasks/*`) at this stage.
- The seed bootstrap stays neutral until specific modules are applied.
- `prisma/models/bootstrap.model.prisma` exists only while there are no domain `*.model.prisma` files.
- Never overwrite a modern `prisma/seed/main.ts` (with `@prisma/client`/`PrismaPg` and module tasks); only legacy templates are fixed.

## Flags

- `--apply`: write changes to disk
- `--dry-run`: simulate changes (default)
- `--install`: run `npm install --workspace <backend-workspace>` using the name in `apps/backend/package.json` (fallback `apps/backend`)
- `--start-db`: run `docker compose up -d --wait postgres` in `apps/backend`
- `--module <name>`: create a per-module Prisma file
- `--prisma-version <semver>`: force a Prisma version; without it the existing backend version is kept, else the version `/new-project`'s version check decided

## Post-Bootstrap

- Add real models in `prisma/models/*.model.prisma`
- Generate migrations (`prisma migrate dev`)
- Implement per-module seeds and register them in `prisma/seed/main.ts`
- Update `*.prisma.ts` adapters to map domain/DTO (see `.claude/rules/backend/prisma-adapter-mapping.md`)
- Delete `prisma/models/bootstrap.model.prisma` once real models exist and generate a replacement migration
- When re-bootstrapping old projects, the script fixes a legacy `prisma/seed/main.ts` that imports `generated/client`, `generated/prisma` or `cid`

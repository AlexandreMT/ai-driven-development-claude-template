# __DISPLAY_NAME__

TurboRepo monorepo with a Next.js frontend, a NestJS backend (Prisma + Postgres) and a shared kernel (`__NAMESPACE__/shared`).

## Getting started

```bash
npm install
npm run dev
```

`npm run dev` starts Postgres through Docker Compose, then the frontend (http://localhost:3000) and the backend (http://localhost:4000).

## Layout

- `apps/frontend`: Next.js (App Router, Tailwind v4, next-intl)
- `apps/backend`: NestJS 11 and Prisma 7
- `packages/shared`: shared kernel
- `modules/*`: domain modules

## Languages

UI languages: __LOCALES__ (default: __DEFAULT_LOCALE__). Messages live in `apps/frontend/messages/<locale>.json`.
<!-- if:auth=jwt -->

## Authentication

The backend protects every route with a JWT guard; open routes are marked `@Public()`. Set `JWT_SECRET` in the backend env file.
<!-- endif -->

## Scripts

- `npm run build`
- `npm test`
- `npm --workspace apps/backend run prisma:generate`

See `CLAUDE.md` for the full reference card and `.claude/rules` for the conventions.

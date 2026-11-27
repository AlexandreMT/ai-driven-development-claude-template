---
name: config-shared-backend
description: Use when setting up or rebuilding the NestJS backend shared layer in `apps/backend/src/shared/` — global exception filter, JWT/Passport auth (strategy, guard, `@Public()`, `@CurrentUser()`), shared request/payload types — or adding `AuthenticatedUser` to `packages/shared`.
---

# Config Shared Backend

## Overview

Deterministically rebuilds `apps/backend/src/shared/` — the NestJS backend shared layer — from the canonical assets in this skill. Afterwards the project has:

- A global exception filter (`ApiExceptionFilter`) that maps `ValidationError` from `packages/shared`, `HttpException` and unexpected errors to one response shape
- A JWT guard (`JwtGuard`) that respects public routes marked with `@Public()`
- A `@CurrentUser()` decorator that reads the authenticated user from the request
- A Passport JWT strategy (`JwtStrategy`) that validates Bearer tokens and fills `request.user`
- Types: `JwtPayload`, `AuthenticatedRequest`, `ApiErrorResponse`
- The `AuthenticatedUser` interface in `packages/shared/src/dto/`
- A global `SharedModule`, registered in `AppModule`

## Usage

Run from the repository root:

```bash
node .claude/skills/config-shared-backend/scripts/apply.js

# Overwrite files even when unchanged
node .claude/skills/config-shared-backend/scripts/apply.js --force
```

Before changing any of these files by hand, read `references/mandatory-readings.md`.

## What the Script Does

1. Resolves the shared package name from the namespace in `skills.config.json`.
2. Installs missing backend dependencies (`@nestjs/jwt`, `@nestjs/passport`, `@nestjs/config`, `passport`, `passport-jwt`, `@types/passport-jwt`).
3. Deletes legacy files with Portuguese names from older versions of this layer, if present.
4. Copies `packages/shared/src/dto/authenticated-user.dto.ts` and ensures `dto/index.ts` and `src/index.ts` export it.
5. Deletes the obsolete `packages/shared/src/base/errors.ts` and its export, if present (the error hierarchy now lives in the shared package itself).
6. Runs `npm run build --workspace packages/shared` so the backend can resolve the types.
7. Copies every file under `apps/backend/src/shared/`.
8. Patches `apps/backend/src/app.module.ts` (imports `SharedModule`) and `apps/backend/src/main.ts` (`app.useGlobalFilters(new ApiExceptionFilter())` before `app.listen`). Both patches are idempotent and skipped with a warning when the file is missing.

Afterwards, run `npm run format` at the repository root.

## Created Structure

```text
packages/shared/src/dto/
  authenticated-user.dto.ts       ← AuthenticatedUser { id, name, email }

apps/backend/src/shared/
  auth/
    jwt.strategy.ts               ← JwtStrategy extends PassportStrategy(Strategy)
    jwt.guard.ts                  ← JwtGuard extends AuthGuard('jwt'), respects @Public()
    auth-user.mapper.ts           ← mapPayloadToAuthenticatedUser(payload: JwtPayload)
    index.ts
  decorators/
    public.decorator.ts           ← @Public() marks open routes (PUBLIC_ROUTE token)
    current-user.decorator.ts     ← @CurrentUser() and @CurrentUser('field')
    index.ts
  errors/
    api-exception.filter.ts       ← ApiExceptionFilter
    api-error-response.type.ts    ← ApiErrorResponse { statusCode, error, message, details?, path?, timestamp }
    index.ts
  types/
    jwt-payload.type.ts           ← JwtPayload { sub, name, email, iat?, exp? }
    authenticated-request.type.ts ← AuthenticatedRequest: Request with user: AuthenticatedUser
    index.ts
  shared.module.ts                ← @Global() SharedModule with JwtStrategy, JwtGuard, JwtModule
```

## Error Response Contract

`ApiExceptionFilter` imports `ValidationError` from the shared package (`{{SHARED_PACKAGE}}`, resolved from `skills.config.json`):

- `ValidationError` — `statusCode` from `exception.status` (default 400), `message: [exception.codes]`, `details: exception.messages`
- `HttpException` — keeps its status; `message` is always `string[]`
- Unexpected errors — 500 with a generic message, never a stack trace

`message` is **always** `string[]`, even for a single error, so the frontend handles every error the same way.

## Guardrails

- Never import from `modules/` inside `apps/backend/src/shared/`.
- Never add module-specific fields to `AuthenticatedUser`.
- Never duplicate error classes that already exist in `packages/shared`; the filter only consumes them.

## Resources

- `assets/` — canonical files, copied as-is (with `{{SHARED_PACKAGE}}` replaced)
- `scripts/apply.js` — the deterministic apply script
- `references/mandatory-readings.md` — what to read before manual changes

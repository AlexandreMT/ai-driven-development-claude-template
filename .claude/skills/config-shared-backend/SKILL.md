---
name: config-shared-backend
description: Use when rebuilding or repairing the NestJS backend shared layer in `apps/backend/src/shared/` — global exception filter, the `/api/v1` route prefix, the Swagger document at `/docs` and, when the project answered `auth: jwt`, JWT/Passport auth (strategy, global guard, `@Public()`, `@CurrentUser()`) and request/payload types. A new project gets it from `/new-project`.
---

# Config Shared Backend

## Overview

Deterministically rebuilds `apps/backend/src/shared/` — the NestJS backend shared layer — from the canonical assets in this skill. The variant follows the `auth` answer in `skills.config.json`.

Always:

- A global exception filter (`ApiExceptionFilter`) that maps `ValidationError` from the shared kernel, `HttpException` and unexpected errors to one response shape
- A global `SharedModule` (loads `ConfigModule`), registered in `AppModule`; the filter is registered in `main.ts`
- The `/api/v1` route prefix: `applyApiPrefix(app)` (`shared/http/api-prefix.config.ts`) sets the global prefix `api` and URI versioning with default version `1`, so `@Controller('tasks')` answers at `/api/v1/tasks`. A controller or route moves to another version with `@Version('2')` or `@Controller({ path, version: '2' })`. `main.ts` and the e2e specs call it before the app starts
- Swagger: `main.ts` builds the OpenAPI document and serves the UI at `/docs` (outside the prefix; the document lists the `/api/v1/...` paths; with the bearer scheme when `auth: jwt`). `ApiErrorResponse` is a class with `@ApiProperty`, so controllers name it as the `type` of their error responses (`.claude/rules/backend/controller-swagger-docs.md`)

Only with `auth: jwt`:

- A JWT guard (`JwtGuard`) registered globally as `APP_GUARD`; routes marked `@Public()` opt out
- A `@CurrentUser()` decorator that reads the authenticated user from the request
- A Passport JWT strategy (`JwtStrategy`) that validates Bearer tokens and fills `request.user`
- Types: `JwtPayload`, `AuthenticatedRequest`

`AuthenticatedUser` and `ValidationError` come from the shared kernel (`config-shared-package`), not from this skill.

## Usage

Run from the repository root:

```bash
node .claude/skills/config-shared-backend/scripts/apply.js

# Overwrite files even when unchanged
node .claude/skills/config-shared-backend/scripts/apply.js --force
```

Before changing any of these files by hand, read `references/mandatory-readings.md`.

## What the Script Does

1. Reads `auth`, `namespace` and `displayName` from `skills.config.json`; if one is missing it stops with `<field> is not set in .claude/skills/.env/skills.config.json; run /new-project` before changing anything. The app and package paths come from the skill config (`backendAppPath`, `sharedModulePath`).
2. Installs missing backend dependencies: `@nestjs/config` and `@nestjs/swagger` always; with `jwt` also `@nestjs/jwt`, `@nestjs/passport`, `passport`, `passport-jwt` and dev `@types/passport-jwt`. With `none` no passport or jwt package is installed.
3. Runs `npm run build --workspace <namespace>/shared` so the backend can resolve the kernel types (skipped with a warning when the package is missing).
4. Copies the files of the chosen variant into `<backendAppPath>/src/shared/` (`{{SHARED_PACKAGE}}` becomes `<namespace>/shared`): `jwt` copies `auth/`, `decorators/`, `errors/`, `http/`, `types/` and `shared.module.jwt.ts` as `shared.module.ts`; `none` copies `errors/`, `http/` and `shared.module.none.ts` as `shared.module.ts`.
5. Patches `app.module.ts` (imports `SharedModule`) and `main.ts`: `app.useGlobalFilters(new ApiExceptionFilter())`, then `applyApiPrefix(app)`, then the Swagger setup with the project's `displayName` as title, all before `app.listen`. `applyApiPrefix(app)` always lands before the Swagger setup, also when `main.ts` already had one, because the document reads the prefix when it is built. The patches are idempotent and skipped with a warning when the file is missing.
6. Writes `<backendAppPath>/src/__tests__/e2e/app.e2e-spec.ts` from `assets/apps/backend/src/__tests__/e2e/app.e2e-spec.<auth>.ts`: the NestJS template's sample calls `GET /` on an app without the prefix. The new spec applies `applyApiPrefix(app)` and calls `GET /api/v1`: with `none` it expects 200 (and 404 on `/`); with `jwt` it checks 401 without a token and with an invalid one, and 200 with a token signed by the app's `JwtService` (so it uses the app's `JWT_SECRET`). It replaces only the untouched template sample; a spec the project changed is kept unless `--force`. Like the app, `npm run test:e2e` needs Postgres running, and `JWT_SECRET` in `<backendAppPath>/.env` with `jwt`.

Afterwards, run `npm run format` at the repository root.

## Created Structure

```text
apps/backend/src/shared/
  auth/                           ← jwt only
    jwt.strategy.ts               ← JwtStrategy extends PassportStrategy(Strategy)
    jwt.guard.ts                  ← JwtGuard extends AuthGuard('jwt'), respects @Public()
    jwt-secret.config.ts          ← readJwtSecret(configService): rejects a missing, empty or under-32-character JWT_SECRET
    auth-user.mapper.ts           ← mapPayloadToAuthenticatedUser(payload: JwtPayload)
    index.ts
  decorators/                     ← jwt only
    public.decorator.ts           ← @Public() marks open routes (PUBLIC_ROUTE token)
    current-user.decorator.ts     ← @CurrentUser() and @CurrentUser('field')
    index.ts
  errors/
    api-exception.filter.ts       ← ApiExceptionFilter
    api-error.response.ts         ← class ApiErrorResponse { statusCode, error, message, details?, path?, timestamp } (Swagger schema)
    index.ts
  http/
    api-prefix.config.ts          ← applyApiPrefix(app): global prefix `api` + URI versioning, default version `1`
    index.ts
  types/                          ← jwt only
    jwt-payload.type.ts           ← JwtPayload { sub, name, email, iat?, exp? }
    authenticated-request.type.ts ← AuthenticatedRequest: Request with user: AuthenticatedUser
    index.ts
  shared.module.ts                ← jwt: @Global() SharedModule with JwtStrategy, JwtGuard (also APP_GUARD), JwtModule
                                    none: @Global() SharedModule with ConfigModule only
```

## Error Response Contract

`ApiExceptionFilter` imports `ValidationError` from the shared kernel (`{{SHARED_PACKAGE}}`, i.e. `<namespace>/shared`):

- `ValidationError` — `statusCode` from `exception.status` (default 400), `message: [exception.codes]`, `details: exception.messages`
- `HttpException` — keeps its status; `message` is always `string[]`
- Unexpected errors — 500 with a generic message, never a stack trace

`message` is **always** `string[]`, even for a single error, so the frontend handles every error the same way.

## Guardrails

- Never import from `modules/` inside `apps/backend/src/shared/`.
- Never add module-specific fields to `AuthenticatedUser`.
- Never duplicate error classes that already exist in the shared kernel; the filter only consumes them.
- Never hard-code `api/v1` in a controller path or call `setGlobalPrefix` elsewhere; the prefix lives only in `applyApiPrefix`, and a new version is a `@Version`, not a new prefix.
- With `auth: none` there is no JWT code, dependency or env var; do not add `@Public()` or `@CurrentUser()`.

## Resources

- `assets/` — canonical files, copied as-is (with `{{SHARED_PACKAGE}}` replaced)
- `scripts/apply.js` — the deterministic apply script
- `references/mandatory-readings.md` — what to read before manual changes

---
name: config-shared-package
description: Use when setting up or re-applying the shared kernel package (`packages/shared`) — Entity, Result, UseCase, value objects, repository contracts, transaction types and `AuthenticatedUser` — and wiring it into the backend and frontend apps.
---

# Config Shared Package

## Overview

Copies the shared domain kernel from this skill's `assets/` into `packages/shared`, names it `<namespace>/shared`, adds it as a dependency of both apps and builds it. Every domain module and both apps depend on it.

## Usage

Run from the repository root (the namespace must already be set by `/new-project`):

```bash
node .claude/skills/config-shared-package/scripts/apply.mjs
```

The script fails with `namespace is not set in .claude/skills/.env/skills.config.json; run /new-project` when the answer is missing; it never guesses.

## What the Script Does

1. Reads the namespace from `.claude/skills/.env/skills.config.json`.
2. Copies every asset file into `packages/shared`, file by file, never overwriting a file that already exists. Re-runs keep project changes.
3. Always sets `package.json` `name` to `<namespace>/shared`.
4. Adds `"<namespace>/shared": "*"` to `dependencies` in `apps/backend/package.json` and `apps/frontend/package.json`.
5. Runs `npm install`, then `npm run build --workspace <namespace>/shared`.

## What the Kernel Contains

- `base`: `Entity`, `Result`, `UseCase`, `ValidationError`, domain errors, metadata, optional helpers, result validator
- `db`: repository contracts, `TransactionManager`, `TransactionContext`
- `query`: query contracts
- `dto`: `AuthenticatedUser`
- `vo`: generic value objects (alias, date-only, day-of-month, description, duration, email, encrypted-password, hash-password, hex-color, id, non-negative, password, person-name, positive-integer, short-description, strong-password, text, url)

Currency-amount and national-ID value objects are not included; a project that needs them adds its own VO.

The package ships its own Jest tests (`npm test` inside `packages/shared`) and declares `typescript` as a dev dependency so it builds both standalone and as a workspace.

## Assets

`assets/` is the package as it lands in `packages/shared`. `package.json` carries the placeholder `__NAMESPACE__/shared`, replaced at copy time. Change the kernel by editing `assets/`, and keep `assets/test` passing standalone:

```bash
T=$(mktemp -d) && cp -R .claude/skills/config-shared-package/assets/. $T && sed -i '' 's#__NAMESPACE__#@kit#' $T/package.json && (cd $T && npm install && npm test)
```

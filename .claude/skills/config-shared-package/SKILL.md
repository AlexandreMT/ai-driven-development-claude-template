---
name: config-shared-package
description: Use when re-applying or changing the shared kernel package (`packages/shared`) — Entity, Result, UseCase, value objects, repository contracts, transaction types and `AuthenticatedUser` — or wiring it into the backend and frontend apps. A new project gets it from `/new-project`.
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
5. Installs the kernel's dev dependencies that `packages/shared/package.json` does not declare yet (`DEV_DEPENDENCIES` in `scripts/apply.mjs`) at the versions `/new-project`'s version check decided (`.claude/skills/.env/version-check.json`), so npm records them; without a decided version it fails instead of guessing. It runs `npm install` first, so npm knows the new workspace before installing into it. Then it runs `npm run build --workspace <namespace>/shared`.

## What the Kernel Contains

- `base`: `Entity`, `Result`, `UseCase`, `ValidationError`, domain errors, metadata, optional helpers, result validator
- `db`: repository contracts, `TransactionManager`, `TransactionContext`
- `query`: query contracts
- `dto`: `AuthenticatedUser`
- `vo`: generic value objects (alias, date-only, day-of-month, description, duration, email, encrypted-password, hash-password, hex-color, id, non-negative, password, person-name, positive-integer, short-description, strong-password, text, url)

Currency-amount and national-ID value objects are not included; a project that needs them adds its own VO.

The package has no runtime dependencies (`Id` uses `crypto.randomUUID()`). It ships its own Jest tests in `src/**/__tests__/unit/` (`npm test` inside `packages/shared`; the build excludes them) and gets `typescript` as its own dev dependency so it builds both standalone and as a workspace.

## Assets

`assets/` is the package as it lands in `packages/shared`. `package.json` carries the placeholder `__NAMESPACE__/shared`, replaced at copy time, and declares no dependency versions. Change the kernel by editing `assets/`, put each test in the `__tests__/unit/` beside the code it tests, and keep them passing standalone (pass `typescript` the range `npm view ts-jest peerDependencies.typescript` prints):

```bash
T=$(mktemp -d) && cp -R .claude/skills/config-shared-package/assets/. $T && sed 's#__NAMESPACE__#@kit#' $T/package.json > $T/package.json.tmp && mv $T/package.json.tmp $T/package.json && (cd $T && npm install -D @types/bcrypt @types/jest @types/node jest ts-jest "typescript@$(npm view ts-jest peerDependencies.typescript)" && npm test)
```

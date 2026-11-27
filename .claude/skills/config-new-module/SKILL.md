---
name: config-new-module
description: Use when the user asks to create a new full-stack module in the monorepo (a domain package in `modules/*`, a NestJS module in `apps/backend/src/modules/*` with its Prisma model, and a frontend module with a dashboard route in `apps/frontend/src/modules/*`).
---

# Config New Module

## Overview

Creates a new module in three synchronized places:

1. A pure domain package in `modules/<module-name>` (TypeScript only, no Nest/Next/React/Prisma dependencies).
2. A backend module in `<backendAppPath>/src/modules/<module-name>` (Nest module + controller + module Prisma provider) plus an initial Prisma model in `<backendAppPath>/prisma/models/<module-name>.model.prisma`.
3. A frontend module in `<frontendAppPath>/src/modules/<module-name>` with `components`, `data` and `pages` folders, and the main route at `<frontendAppPath>/src/app/(private)/<module-name>/page.tsx` when the `(private)` group exists.

The frontend has a **single shell** (`AdminShell`) and a **single navigation menu** declared as `NAVIGATION_SECTIONS` in the `(private)` group layout. Module pages inherit that shell, so **no per-module `layout.tsx` is generated**. The module entry is appended (non-destructively) to `NAVIGATION_SECTIONS`.

All work is done by a cross-platform Node script. Namespace and default paths come from the shared `skills.config.json` (see Shared Config).

## Workflow

1. Read the module name from the user's request (kebab-case, English — see `.claude/rules/naming.md`).
2. Run from the repository root:

   ```bash
   node .claude/skills/config-new-module/scripts/create-module.mjs <module-name>
   ```

3. Check the output against the Output Contract below.
4. If the log shows `[RISK]` for the navigation menu (`NAVIGATION_SECTIONS` not found), tell the user the module was created but not added to the menu.

## Commands

```bash
# Explicit namespace via environment variable
PROJECT_NAMESPACE=@namespace node .claude/skills/config-new-module/scripts/create-module.mjs <module-name>

# Explicit namespace via flag
node .claude/skills/config-new-module/scripts/create-module.mjs <module-name> --scope @namespace

# Overwrite existing module directories
node .claude/skills/config-new-module/scripts/create-module.mjs <module-name> --force
```

Namespace precedence: `--scope` > `PROJECT_NAMESPACE`/`SKILLS_NAMESPACE` > `skills.config.local.json` > `skills.config.json` > `packages/shared/package.json`.

## Output Contract

The script generates exactly:

- `modules/<module-name>/package.json`
- `modules/<module-name>/tsconfig.json`
- `modules/<module-name>/jest.config.ts`
- `modules/<module-name>/src/index.ts` (only the `getModuleName` function)
- `modules/<module-name>/test/index.test.ts`
- `<backendAppPath>/src/modules/<module-name>/<module-name>.controller.ts`
- `<backendAppPath>/src/modules/<module-name>/<module-name>.prisma.ts`
- `<backendAppPath>/src/modules/<module-name>/<module-name>.module.ts`
- `<backendAppPath>/src/modules/<module-name>/index.ts`
- `<backendAppPath>/prisma/models/<module-name>.model.prisma`
- `<frontendAppPath>/src/modules/<module-name>/components/<module-name>-dashboard.component.tsx`
- `<frontendAppPath>/src/modules/<module-name>/data/index.ts`
- `<frontendAppPath>/src/modules/<module-name>/pages/dashboard.page.tsx`
- `<frontendAppPath>/src/modules/<module-name>/index.ts`
- `<frontendAppPath>/src/app/(private)/<module-name>/page.tsx` when `(private)` exists, otherwise `<frontendAppPath>/src/app/<module-name>/page.tsx` (only `page.tsx`, never `layout.tsx`)

And updates:

- `<backendAppPath>/src/app.module.ts` — imports and registers `<ModuleName>Module`.
- `<frontendAppPath>/src/app/(private)/layout.tsx` (or `src/app/layout.tsx` as fallback) — appends the module to `NAVIGATION_SECTIONS` and ensures the `lucide-react` icon import.
- `<backendAppPath>/package.json` and `<frontendAppPath>/package.json` — add the `<scope>/<module-name>` dependency.

See `references/module-template.md` for the full contract of each generated file.

## Dashboard Rule

- When `shared/components/ui/empty-dashboard-state.tsx` exists, `<module-name>-dashboard.component.tsx` renders `EmptyDashboardState` with `moduleName`. Otherwise the script writes a simple local fallback so the app still compiles.
- `moduleName` is optional on `EmptyDashboardState`; without it the default title is kept.

## Navigation Menu Rule

- The single menu is `const NAVIGATION_SECTIONS: SidebarMenuSection[] = [...]` in `app/(private)/layout.tsx`, which feeds the `SidebarMenu` of the `AdminShell`.
- The new item `{ id, label, href: '/<module-name>', icon, match: 'prefix' }` is appended to the end of the **first section's** `items` array. The `lucide-react` icon is chosen deterministically from the module name.
- Menu labels are UI text and stay in PT-BR with correct accents (e.g. `Autenticação`, `Cartões`, `Transações`).
- Registration is **idempotent** (skipped when `/<module-name>` is already present) and **non-destructive** (existing items are never reordered or rewritten).
- When `NAVIGATION_SECTIONS` or its `items` array cannot be found, registration is skipped with a `[RISK]` log; module creation still succeeds.

## Execution Log

The script writes `.log/skills.log` through the shared helpers in `../utils` (markers: `[CMD]`, `[FILE_CREATE]`, `[FILE_UPDATE]`, `[FILE_DELETE]`, `[DIR_CREATE]`, `[RISK]`, `[FAIL]`, `[AI]`) and ensures `.log/` is in `.gitignore`. Overwrites, deletions and forced fallbacks are always logged as `[RISK]`.

## Shared Config

- Versioned config: `.claude/skills/.env/skills.config.json`
- Local override (gitignored): `skills.config.local.json` in the same folder

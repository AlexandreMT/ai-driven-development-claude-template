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
2. Run from the repository root (after `/new-project`, which provides the shared frontend):

   ```bash
   node .claude/skills/config-new-module/scripts/create-module.mjs <module-name>
   ```

3. Check the output against the Output Contract below, then review/translate the new `navigation.items.<module-name>` message in every locale file.
4. If the log shows `[RISK]` for the navigation menu (`NAVIGATION_SECTIONS` not found), tell the user the module was created but not added to the menu. The `navigation.items.<module-name>` key is written to the locale files either way; a `[RISK]` that no locale file exists means the dashboard title has no message yet.

## Commands

```bash
# Overwrite existing module directories
node .claude/skills/config-new-module/scripts/create-module.mjs <module-name> --force
```

The package scope is the `namespace` answer stored by `/new-project` in `.claude/skills/.env/skills.config.json`. When it is not set, the script stops with `namespace is not set in .claude/skills/.env/skills.config.json; run /new-project`.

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
- `<frontendAppPath>/messages/<locale>.json` — adds `navigation.items.<module-name>` when missing, whether or not the menu entry was added.
- `<backendAppPath>/package.json` and `<frontendAppPath>/package.json` — add the `<scope>/<module-name>` dependency.

See `references/module-template.md` for the full contract of each generated file.

## Dashboard Rule

- `<module-name>-dashboard.component.tsx` renders `EmptyDashboardState` (from `@/shared/components/ui/empty-dashboard-state`) with `moduleName={t('navigation.items.<module-name>')}` (`useTranslations` from `next-intl`), so the title follows the translated menu label in each locale.
- The script requires `shared/components/ui/empty-dashboard-state.tsx`. When it is missing it fails before writing anything with `Shared frontend not found; run /new-project first`.

## Navigation Menu Rule

- The single menu is `const NAVIGATION_SECTIONS: SidebarMenuSection[] = [...]` in `app/(private)/layout.tsx`, which feeds the `SidebarMenu` of the `AdminShell`.
- The new item `{ id, labelKey: 'navigation.items.<module-name>', href: '/<module-name>', icon, match: 'prefix' }` is appended to the end of the **first section's** `items` array. The `lucide-react` icon comes from generic keyword rules on the module name (`auth|permission|access|role|security` -> `ShieldCheck`, `user|member|people|team` -> `Users`, `setting|config|preference` -> `Settings`, `report|document|file` -> `FileText`, otherwise `Boxes`).
- Labels are message keys, never literals. The script writes `navigation.items.<module-name>` (the module name in Title Case, e.g. `Project Tasks`) into every `<frontendAppPath>/messages/<locale>.json` where the key is missing.
- **After the run, review and translate** `navigation.items.<module-name>` in each locale file (the log line `[AI] review/translate navigation.items.<module-name> in <files>` lists them).
- Registration is **idempotent** (skipped when `/<module-name>` is already present) and **non-destructive** (existing items are never reordered or rewritten).
- When `NAVIGATION_SECTIONS` or its `items` array cannot be found, registration is skipped with a `[RISK]` log; module creation still succeeds.

## Execution Log

The script writes `.log/skills.log` through the shared helpers in `../utils` (markers: `[CMD]`, `[FILE_CREATE]`, `[FILE_UPDATE]`, `[FILE_DELETE]`, `[DIR_CREATE]`, `[RISK]`, `[FAIL]`, `[AI]`) and ensures `.log/` is in `.gitignore`. Overwrites, deletions and forced fallbacks are always logged as `[RISK]`.

## Shared Config

- Versioned config: `.claude/skills/.env/skills.config.json`
- Local override (gitignored): `skills.config.local.json` in the same folder

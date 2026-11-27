---
name: config-shared-frontend
description: Use when setting up or rebuilding the Next.js frontend shared layer (`src/shared/`: UI components, AdminShell, form validator, i18n, dark-only theme) and the base routes (landing page, `(public)/join`, `(private)/dashboard` with the single navigation menu) in a frontend app of the monorepo.
---

# Config Shared Frontend

## Overview

`scripts/apply.mjs` rebuilds the frontend `shared/` folder and the Next.js route structure from the assets bundled in this skill (`assets/`). It is self-contained and idempotent: it installs dependencies, copies `shared/` and `public/`, writes the route templates and the dark-only `globals.css`, and formats the project.

The script **overwrites** `shared/`, `app/globals.css`, `app/page.tsx` and the `(public)`/`(private)` layouts and pages without asking.

## Architecture Principles

- **Navigation is application state.** Menu items live in `NAVIGATION_SECTIONS` inside `app/(private)/layout.tsx`, never in `shared/`. To change the menu, edit the layout; `shared/` stays untouched.
- **Single menu.** One navigation area, no module rail or second menu. Every item goes in the `sections` passed to `SidebarMenu`.
- **Open dashboard.** The `(private)` group uses `AdminShell` with **no** auth guard; private routes are reachable directly. Logout redirects to `/`.
- **Dark-only theme.** `app/globals.css` defines every token in a fixed dark mode and the root `<html>` always has the `dark` class. No light `:root` and no `prefers-color-scheme`.

## Workflow

1. **Check for existing work.** If the target app already has `src/shared/` or `src/app/(private)/layout.tsx`, tell the user these will be overwritten and get a yes before continuing. Otherwise continue without asking.
2. **Run the script** from the repository root:

   ```bash
   # Auto-detects the frontend when apps/ has exactly one Next.js app
   node .claude/skills/config-shared-frontend/scripts/apply.mjs

   # Or name the target app (frontend, web, ...)
   node .claude/skills/config-shared-frontend/scripts/apply.mjs <app-name>
   ```

   If the script fails because it found zero or several Next.js apps, ask the user which app to use (`AskUserQuestion`) and re-run with that name.
3. **Check the import alias.** If `tsconfig.json` has no `@/*` path, add `"@/*": ["./src/*"]` to `compilerOptions.paths` (all shared imports use `@/shared/...`).
4. **Verify** (replace `{DEST}` with the app folder):

   ```bash
   ls {DEST}/src/shared/components/ui/sidebar-menu.component.tsx {DEST}/src/app/page.tsx \
      "{DEST}/src/app/(private)/layout.tsx" "{DEST}/src/app/(private)/dashboard/page.tsx" \
      "{DEST}/src/app/(public)/layout.tsx" "{DEST}/src/app/(public)/join/page.tsx"
   test ! -d {DEST}/src/shared/navigation && echo "OK: no shared/navigation"
   grep -q "color-scheme: dark" {DEST}/src/app/globals.css && echo "OK: dark-only globals.css"
   grep -q 'className=.*dark' {DEST}/src/app/layout.tsx && echo "OK: <html> has dark class"
   ```

5. **Report** to the user what was created and the next steps:
   1. Edit `NAVIGATION_SECTIONS` in `app/(private)/layout.tsx` for the real menu.
   2. Implement the real form in `app/(public)/join/page.tsx`.
   3. (Optional) Add an auth guard if private routes must be protected.
   4. (Optional) Adjust the brand colors in the `hsl(...)` tokens of `app/globals.css`.

## What the Script Writes

| Source (`assets/`)                          | Target (`{DEST}/src/` or `{DEST}/`) |
| ------------------------------------------- | ----------------------------------- |
| `shared/`                                   | `shared/` (AppLogo gets the app name from `package.json`) |
| `public/`                                   | `{DEST}/public/` (e.g. `illustrations/empty-dashboard-dark.svg`) |
| `app/globals.template.css`                  | `app/globals.css`                   |
| `app/page.template.tsx`                     | `app/page.tsx` (landing hero → `/join`, `/dashboard`) |
| `app/(public)/layout.template.tsx`          | `app/(public)/layout.tsx`           |
| `app/(public)/join/page.template.tsx`       | `app/(public)/join/page.tsx` (example auth screen, no form) |
| `app/(private)/layout.template.tsx`         | `app/(private)/layout.tsx` (`ShellProvider` + `AdminShell` + `NAVIGATION_SECTIONS`) |
| `app/(private)/dashboard/page.template.tsx` | `app/(private)/dashboard/page.tsx`  |

It also adds the `dark` class to `<html>` in `app/layout.tsx`, installs the UI dependencies (`lucide-react`, `radix-ui`, `react-hook-form`, `recharts`, `sonner`, …) in the app's workspace, and runs `npm run format`. Layouts with or without `src/` are supported.

## Rules

- Never recreate `shared/navigation`; navigation lives in the layout.
- Never reintroduce a module rail or second menu in `SidebarMenu`.
- Never add a `RouteGuard` to the `(private)` layout by default.
- Never reintroduce a light `:root` or `prefers-color-scheme`.
- Keep every `@/shared/...` import as is; do not change the alias system.
- UI text in the templates is PT-BR on purpose (`.claude/rules/naming.md` allows Portuguese UI text).

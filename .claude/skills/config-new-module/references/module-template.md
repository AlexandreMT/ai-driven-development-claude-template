# Module Template Contract

## Goal

Generate a new module deterministically in three areas of the monorepo:

- domain package: `modules/<module-name>`
- backend: `<backendAppPath>/src/modules/<module-name>` + `<backendAppPath>/prisma/models/<module-name>.model.prisma`
- frontend: `<frontendAppPath>/src/modules/<module-name>` + route in `<frontendAppPath>/src/app/(private)/<module-name>` when `(private)` exists

## Required Files

### Package

- `package.json`
- `tsconfig.json`
- `jest.config.ts`
- `src/index.ts`
- `src/__tests__/unit/index.test.ts`

### Backend

- `controller/<module-name>.controller.ts`
- `controller/<module-name>.response.ts`
- `controller/__tests__/unit/<module-name>.controller.spec.ts`
- `controller/__tests__/e2e/<module-name>.controller.e2e-spec.ts`
- `provider/<module-name>.prisma.ts`
- `<module-name>.module.ts`
- `index.ts` (re-exports the module)
- `<ModuleName>Module` registered in `<backendAppPath>/src/app.module.ts`
- `<backendAppPath>/prisma/models/<module-name>.model.prisma`
- `<scope>/<module-name>` dependency in `<backendAppPath>/package.json`

### Frontend

- `<frontendAppPath>/src/modules/<module-name>/components/<module-name>-dashboard.component.tsx`
- `<frontendAppPath>/src/modules/<module-name>/data/index.ts`
- `<frontendAppPath>/src/modules/<module-name>/pages/dashboard.page.tsx`
- `<frontendAppPath>/src/modules/<module-name>/index.ts`
- `<frontendAppPath>/src/app/(private)/<module-name>/page.tsx` when `(private)` exists (only `page.tsx`, no per-module `layout.tsx`)
- `(private)` group layout (`<frontendAppPath>/src/app/(private)/layout.tsx`) updated with the module item in `NAVIGATION_SECTIONS` (id/labelKey/href/icon/match) and the `lucide-react` icon import
- `navigation.items.<module-name>` added to every `<frontendAppPath>/messages/<locale>.json` when missing
- `<scope>/<module-name>` dependency in `<frontendAppPath>/package.json`

## Package Rules

- Package name: `<scope>/<module-name>`.
- Required dependency on `<scope>/<basename(sharedModulePath)>`.
- The new module is also added as a dependency to backend and frontend:
  - `<backendAppPath>/package.json` -> `<scope>/<module-name>: "*"`
  - `<frontendAppPath>/package.json` -> `<scope>/<module-name>: "*"`
- Namespace (`<scope>`): the `namespace` answer `/new-project` stored in `.claude/skills/.env/skills.config.json`. When it is not set, the script fails with `namespace is not set in .claude/skills/.env/skills.config.json; run /new-project`; it never guesses.
- Default scripts:
  - `dev: tsc --watch`
  - `build: tsc`
  - `test: jest --coverage`
  - `test:watch: jest --watchAll`
- Dev dependencies: `@types/jest`, `jest`, `ts-jest` and `typescript` at the versions `packages/shared/package.json` declares (recorded by npm when the project was generated); run `npm install` after creating the module

## Source Rules

- `src/index.ts` exports a minimal module API (`getModuleName`).
- `src/__tests__/unit/index.test.ts` tests that minimal API. `jest.config.ts` matches `**/__tests__/unit/**/*.test.ts`, and `tsconfig.json` excludes `src/**/__tests__`, so tests never reach `dist`.

## Backend Rules

- The controller exposes an example `GET /<module-name>` endpoint (served at `/api/v1/<module-name>`, like every route) documented for Swagger: `@ApiTags`, `@ApiOperation({ summary })`, `@ApiOkResponse({ type: <ModuleName>ExampleResponse })`, `@ApiInternalServerErrorResponse({ type: ApiErrorResponse })`, and with `auth: jwt` `@ApiBearerAuth()` and `@ApiUnauthorizedResponse`.
- The controller's unit spec calls it directly; the e2e spec boots `AppModule`, applies the `/api/v1` prefix (`applyApiPrefix`) and calls `/api/v1/<module-name>` (with `jwt`: 401 without a token, 200 with one signed by the app's `JwtService`).
- `<module-name>.prisma.ts` wraps access to `PrismaService`.
- The module declares the controller in `@Module`, imports `DbModule`, and registers/exports the module Prisma provider.
- `<module-name>.model.prisma` exists as a placeholder for the module's models.
- The new module is imported and added to the `imports` array of `AppModule`.

## Frontend Rules

- The project uses a **single shell** (`AdminShell` + `ShellProvider`) and a **single navigation menu** (`NAVIGATION_SECTIONS`), both in the `(private)` group layout. Module pages inherit that shell.
- No per-module `layout.tsx` and no per-module side menu are created.
- The dashboard uses `EmptyDashboardState` from `shared/components/ui/empty-dashboard-state.tsx`, passing `moduleName={t('navigation.items.<module-name>')}` (via `useTranslations`; never a literal label). When that component is missing the script fails with `Shared frontend not found; run /new-project first` before writing anything.
- The dashboard page renders the dashboard component; the module route (`page.tsx`) renders the dashboard page.
- Menu registration appends `{ id, labelKey: 'navigation.items.<module-name>', href: '/<module-name>', icon, match: 'prefix' }` to the end of the first section's `items` array, with a generic keyword-rule `lucide-react` icon (default `Boxes`) imported at the top of the file.
- Registration is idempotent (never duplicates `/<module-name>`) and never reorders or rewrites existing items. Failing to find `NAVIGATION_SECTIONS` is non-fatal (`[RISK]` log).
- `navigation.items.<module-name>` is written to every locale file whether or not the menu entry was added, because the dashboard always reads it. No locale file at all is a `[RISK]` log.
- Menu labels are message keys; the default text is the module name in Title Case and the agent translates it in each locale file after the run.
- Frontend folders and files are lowercase kebab-case; components end in `.component.tsx`, inner pages in `.page.tsx` (see `.claude/rules/naming.md`).

## Flags

- `--force` overwrites the module's package/backend/frontend directories.

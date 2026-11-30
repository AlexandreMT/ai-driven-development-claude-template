# __DISPLAY_NAME__

Reference card for this repository. The working conventions live in `.claude/rules` (path-scoped, loaded when matching files are touched).

## Stack

TurboRepo monorepo: Next.js (App Router, `src/`) with Tailwind CSS and next-intl (no locale routing), NestJS, Prisma + Postgres (Docker Compose), Jest. Versions are the latest stable releases at generation time; `package.json` files and `apps/backend/docker-compose.yml` record them.

## Paths

- `apps/frontend`: Next.js app
- `apps/backend`: NestJS API and Prisma (`apps/backend/prisma`)
- `packages/shared`: shared kernel, package `__NAMESPACE__/shared`
- `modules/*`: domain modules (entities, value objects, use cases, tests)
- `.docs`: project documentation (the leading dot keeps it at the top of the folder view). `.docs/design-system` holds the style material: the sources the theme came from, copied as-is (Prettier skips them), and `style-source.md`. Put new general documentation in `.docs`, not in a `docs/` folder.

## Commands

- `npm run dev`: starts Postgres via Docker and both apps
- `npm run build`
- `npm run lint`
- `npm test`
- `npm --workspace apps/backend run prisma:generate`

## API

- Every backend route answers under `/api/v1` (`applyApiPrefix` in `apps/backend/src/shared/http`): `@Controller('tasks')` is served at `/api/v1/tasks`. Never write `api/v1` in a controller path; a breaking change gets `@Version('2')`.
- Swagger UI at `/docs`; `NEXT_PUBLIC_API_URL` in `apps/frontend/.env` already ends in `/api/v1`.

## Project settings

- UI languages: __LOCALES__ (default: __DEFAULT_LOCALE__); all UI text lives in `apps/frontend/messages/<locale>.json`
- Auth: __AUTH__
<!-- if:auth=jwt -->
- JWT auth is global in the backend (`apps/backend/src/shared`); see `.claude/rules/backend/controller-auth.md`
<!-- endif -->

## Skills

- `config-new-module`: new full-stack module (domain package, Nest module with Prisma model, frontend module)
- `module-aggregate`: new aggregate inside an existing domain module
- `create-rule`: turn a repeated mistake into a `.claude/rules` file
- `config-i18n --add <locale>`: add a UI language
- `config-theme`: re-derive the theme

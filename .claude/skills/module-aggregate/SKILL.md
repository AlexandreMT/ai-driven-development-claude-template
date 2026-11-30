---
name: module-aggregate
description: Use when the user asks to create a new aggregate (entity, repository contract, use cases and their tests) inside an existing domain module in `modules/<module>`.
---

# Module Aggregate

## Overview

`scripts/create-aggregate.mjs` writes the base of an aggregate in `modules/<module>/src/<aggregate>/`. The generated code already follows the domain rules in `.claude/rules/domain/`, so extend it in the same shape instead of rewriting it:

- the entity has a private constructor, `tryCreate` (VOs + `Result.combine`) and `create` (throws);
- use cases take plain fields, never a ready entity, and `execute` is a short sequence of named private steps (`load`, `ensureOwnedBy`, `applyChanges`, ...), each returning `Result`;
- reads go through `Find<Aggregate>ByIdQuery`, which answers a DTO; commands use the repository, which handles entities;
- with `auth: jwt` (read from the `/new-project` answers) the entity has `userId`, and update/delete check ownership before changing anything;
- unit tests and in-memory fakes live in `use-case/__tests__/unit/` and `use-case/__tests__/mock/`, outside every barrel.

## Inputs

1. The module: an existing `modules/<module>` with `src/index.ts`. If it does not exist, offer `/config-new-module` first.
2. The aggregate name (normalized to kebab-case, English, see `.claude/rules/naming.md`).
3. The mode: `crud` (create, update, delete, find-by-id and the query) or `example` (create only). When the request does not say which, ask the user in one question and wait; never pick one.

## Run

From the repository root:

```bash
node .claude/skills/module-aggregate/scripts/create-aggregate.mjs --module <module> --aggregate <aggregate> --mode <crud|example>
```

The script checks everything before writing (module exists, aggregate does not, `auth` answered, shared package found at `sharedModulePath`), prints `created <file>` per file and `DONE (auth: <auth>)`, and logs to `.log/skills.log`. On an error it writes nothing; show the message to the user.

Then run `npm run format` at the repository root and `npm test --workspace <namespace>/<module>`.

## After the scaffold

When the user asks for attributes or rules, put them where the generated code leaves room:

| What | Where |
|---|---|
| An attribute | `<Aggregate>Props`, validated in `tryCreate` with a VO (reuse the shared kernel's VOs) |
| A field the API returns | `<Aggregate>DTO` and the query's `toDTO` |
| A state change | An entity method using `cloneWith`, called from the use case's `applyChanges` |
| A business check | Its own private method in the use case, with a code in the exported `<UseCase>Errors` |

The script never creates controllers, Prisma adapters or migrations; those belong to the backend module (`/config-new-module`).

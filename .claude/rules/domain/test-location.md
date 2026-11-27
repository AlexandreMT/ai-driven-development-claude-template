---
title: Module Tests and In-Memory Fakes Live in modules/<module>/test
impact: MEDIUM
paths:
  - "modules/*/src/**"
  - "modules/*/test/**"
---

# Module Tests and In-Memory Fakes Live in `modules/<module>/test`

Production code stays in `modules/<module>/src/**` and everything test-only goes in `modules/<module>/test/**`: `*.test.ts` files and the in-memory repositories/queries in `test/mock/in-memory-<name>.repository.ts`. A test or fake inside `src/` is exported by the package barrel and ends up in the backend bundle. Use cases are tested against the in-memory fake, which implements the real contract, never against Prisma.

## Incorrect

The fake and the test are placed next to the use case, inside `src`.

```text
modules/project/src/project/use-case/save-project.use-case.ts
modules/project/src/project/use-case/save-project.use-case.test.ts
modules/project/src/project/use-case/in-memory-project.repository.ts
```

## Correct

Tests live in `test/`, and fakes live in `test/mock/`, implementing the contract from `src`.

```text
modules/project/src/project/use-case/save-project.use-case.ts
modules/project/test/save-project.use-case.test.ts
modules/project/test/mock/in-memory-project.repository.ts
```

```ts
// test/mock/in-memory-project.repository.ts
export class InMemoryProjectRepository implements ProjectRepository {
  private readonly items = new Map<string, Project>();
  // ...
}
```

## Reference (example paths)

- `modules/project/test/`
- `modules/task/test/mock/`

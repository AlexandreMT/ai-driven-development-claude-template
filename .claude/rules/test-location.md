---
title: Tests Live in __tests__/unit and __tests__/e2e Next to the Code They Test
impact: MEDIUM
paths:
  - "modules/*/src/**"
  - "packages/shared/src/**"
  - "apps/backend/src/**"
  - "apps/backend/test/**"
---

# Tests Live in `__tests__/unit` and `__tests__/e2e` Next to the Code They Test

Each folder that has tests gets a `__tests__/` folder beside its code, split by kind: `unit/` for unit tests (`*.test.ts` in `modules/*` and `packages/shared`, `*.spec.ts` in the backend) and `e2e/` for HTTP end-to-end tests (`*.e2e-spec.ts`, backend only). In-memory fakes go in `__tests__/mock/` of the folder whose tests use them (usually `use-case/__tests__/mock/`). Jest finds unit and e2e tests by these folders and suffixes, the builds exclude `**/__tests__/**`, and the barrels (`index.ts`) never export from `__tests__`, so nothing test-only reaches a package's `dist` or the backend bundle. A separate root `test/` folder, or a test file loose beside the code, is not run by these configs or is shipped with the build.

## Incorrect

Tests sit in a root `test/` folder, the fake is beside the use case, and the e2e spec is mixed with the unit specs.

```text
modules/project/test/save-project.use-case.test.ts
modules/project/src/project/use-case/in-memory-project.repository.ts
apps/backend/src/modules/project/project.controller.spec.ts
apps/backend/test/project.e2e-spec.ts
```

## Correct

Each kind has its folder inside the `__tests__` beside the code under test.

```text
modules/project/src/project/use-case/save-project.use-case.ts
modules/project/src/project/use-case/__tests__/unit/save-project.use-case.test.ts
modules/project/src/project/use-case/__tests__/mock/in-memory-project.repository.ts
apps/backend/src/modules/project/controller/project.controller.ts
apps/backend/src/modules/project/controller/__tests__/unit/project.controller.spec.ts
apps/backend/src/modules/project/controller/__tests__/e2e/project.controller.e2e-spec.ts
packages/shared/src/vo/__tests__/unit/email.vo.test.ts
```

Use cases are tested against the in-memory fake, which implements the real contract from `provider/`, never against Prisma.

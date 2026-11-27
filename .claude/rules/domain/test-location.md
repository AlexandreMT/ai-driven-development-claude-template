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
modules/account/src/account/use-case/save-account.use-case.ts
modules/account/src/account/use-case/save-account.use-case.test.ts
modules/account/src/account/use-case/in-memory-account.repository.ts
```

## Correct

Tests live in `test/`, and fakes live in `test/mock/`, implementing the contract from `src`.

```text
modules/account/src/account/use-case/save-account.use-case.ts
modules/account/test/save-account.use-case.test.ts
modules/account/test/mock/in-memory-account.repository.ts
```

```ts
// test/mock/in-memory-account.repository.ts
export class InMemoryAccountRepository implements AccountRepository {
  private readonly items = new Map<string, Account>();
  // ...
}
```

## Reference

- `modules/account/test/`
- `modules/transaction/test/mock/`

---
title: Domain Services Are Pure, With No I/O or Injected Dependencies
impact: HIGH
paths:
  - "modules/*/src/**/*.service.ts"
---

# Domain Services Are Pure, With No I/O or Injected Dependencies

A `*.service.ts` inside `modules/*/src` holds a business rule that does not fit a single entity (filtering, calculating, accumulating). It takes data as parameters and returns a value, with no repository, query, `Date.now()`, env, Nest, or Prisma. Name it after the rule (`*Policy`, `*Calculator`, `*Accumulator`) and prefer `static` methods. I/O inside a domain service makes it non-deterministic and hard to test, and duplicates the use case's orchestration role. If the rule needs data, the use case fetches it and passes it in.

## Incorrect

The service injects a repository and reads the clock itself.

```ts
export class StatementFilterPolicy {
  constructor(private readonly transactions: TransactionRepository) {}

  async matchesToday(id: string, filters: StatementFilters): Promise<boolean> {
    const entry = (await this.transactions.findById(id)).instance;
    return entry.date <= new Date() && entry.direction === filters.direction;
  }
}
```

## Correct

The service gets the data and returns a value. Fetching is the use case's job.

```ts
export class StatementFilterPolicy {
  static matches(entry: StatementEntryDTO, filters: StatementFilters): boolean {
    if (filters.direction && entry.direction !== filters.direction) return false;
    if (filters.accountId && entry.accountId !== filters.accountId) return false;
    return true;
  }
}
```

## Reference

- `modules/transaction/src/monthly-statement/model/statement-filter-policy.service.ts`
- `modules/transaction/src/report/model/cash-flow-accumulator.service.ts`

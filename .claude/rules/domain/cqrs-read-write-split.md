---
title: Reads Go Through a Query Returning DTOs; Repositories Handle Entities
impact: HIGH
paths:
  - "modules/*/src/**/provider/*.ts"
  - "modules/*/src/**/use-case/*.use-case.ts"
---

# Reads Go Through a `*Query` Returning DTOs; Repositories Handle Entities

Reads for the API or the frontend (listings, pagination, filters, reports) go through a dedicated `XxxQuery` interface in `provider/xxx.query.ts`, with `execute(...): Promise<Result<DTO>>`. The `*.repository.ts` contract serves commands: it loads and saves **entities** so their invariants are preserved. A repository that returns DTOs, or a listing that loads entities to turn them into JSON, mixes the two sides and forces a full rehydration on every read.

## Incorrect

The repository gets a method that returns a paginated DTO.

```ts
export interface AccountRepository {
  save(account: Account): Promise<Result<void>>;
  findById(id: string): Promise<Result<Account | null>>;
  listByUser(userId: string, page: number): Promise<Result<AccountDTO[]>>;
}
```

## Correct

The listing gets its own query contract. The repository keeps only entities.

```ts
// provider/account.repository.ts
export interface AccountRepository {
  save(account: Account): Promise<Result<void>>;
  findById(id: string): Promise<Result<Account | null>>;
}

// provider/find-accounts-by-user-id.query.ts
export interface FindAccountsByUserIdQuery {
  execute(userId: string, page: number, pageSize: number): Promise<Result<PaginatedResult<AccountDTO>>>;
}
```

## Reference

- `modules/account/src/account/provider/`
- `modules/transaction/src/transaction/provider/list-transactions.query.ts`

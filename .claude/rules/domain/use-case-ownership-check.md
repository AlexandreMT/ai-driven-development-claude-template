---
title: Command Use Cases Verify Record Ownership
impact: CRITICAL
paths:
  - "modules/*/src/**/use-case/*.use-case.ts"
---

# Command Use Cases Verify Record Ownership

All data is per user. Every use case that changes or removes an existing record takes `userId` in its input, loads the record, and checks `entity.userId === input.userId` **before** changing anything. Without this check, anyone who knows another user's record `id` can edit or delete that user's data. The `userId` comes from the token (`@CurrentUser`), never from the request body.

## Incorrect

The record is removed by `id` alone, without checking who owns it.

```ts
export interface DeleteAccountInput {
  id: string;
}

async execute(input: DeleteAccountInput): Promise<Result<void>> {
  const found = await this.accountRepository.findById(input.id);
  if (found.isFailure) return Result.fail(found.errors!);
  if (!found.instance) return Result.fail(DeleteAccountErrors.ACCOUNT_NOT_FOUND);
  const deleted = found.instance.softDelete();
  if (deleted.isFailure) return Result.fail(deleted.errors!);
  return this.accountRepository.save(deleted.instance);
}
```

## Correct

The input carries `userId`, and another user's record is rejected before any change.

```ts
export interface DeleteAccountInput {
  id: string;
  userId: string;
}

// ...after loading the record and handling "not found":
const account = found.instance;
if (account.userId !== input.userId) {
  return Result.fail(DeleteAccountErrors.UNAUTHORIZED);
}
```

## Reference

- `modules/account/src/account/use-case/delete-account.use-case.ts`
- `modules/transaction/src/transaction/use-case/delete-transaction.use-case.ts` (answers `NOT_FOUND` so it does not reveal the record exists)

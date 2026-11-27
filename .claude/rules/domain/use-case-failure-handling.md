---
title: Use Cases Check Every Result and Fail With an Exported Constant
impact: HIGH
paths:
  - "modules/*/src/**/use-case/*.use-case.ts"
---

# Use Cases Check Every `Result` and Fail With an Exported Constant

`execute` returns `Promise<Result<OUT>>` and never throws in the normal flow. Every `Result` from an entity, VO, repository, or query is checked before `.instance` is read. Failures return early with `Result.fail(r.errors!)`, or with a constant from an exported `XxxErrors` object (`as const`), because the controller compares these codes to pick the HTTP status. Both styles already in the project are fine: early return on `isFailure`, or `Result.tryAsync` + `validator.throwsIfFailed()`.

## Incorrect

The use case reads `.instance` without checking for failure and throws a loose string the controller cannot map.

```ts
async execute(input: SaveAccountInput): Promise<Result<void>> {
  const existing = (await this.accountRepository.findById(input.id)).instance;
  if (existing && existing.userId !== input.userId) {
    throw new Error('Not allowed');
  }
  const account = Account.tryCreate({ ...input, isActive: true }).instance;
  return this.accountRepository.save(account);
}
```

## Correct

Every `Result` is checked, and failures come out as `Result.fail` with an exported code.

```ts
export const SaveAccountErrors = { UNAUTHORIZED: 'UNAUTHORIZED' } as const;

async execute(input: SaveAccountInput): Promise<Result<void>> {
  const existingResult = await this.accountRepository.findById(input.id);
  if (existingResult.isFailure) return Result.fail(existingResult.errors!);
  const existing = existingResult.instance;
  if (existing && existing.userId !== input.userId) return Result.fail(SaveAccountErrors.UNAUTHORIZED);

  const accountResult = Account.tryCreate({ ...input, isActive: true });
  if (accountResult.isFailure) return Result.fail(accountResult.errors!);
  return this.accountRepository.save(accountResult.instance);
}
```

## Reference

- `modules/account/src/account/use-case/save-account.use-case.ts`
- `modules/auth/src/app/use-case/create-user.use-case.ts` (`Result.tryAsync` style)

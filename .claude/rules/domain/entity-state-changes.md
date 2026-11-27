---
title: Entity State Changes Go Through Domain Methods and cloneWith
impact: HIGH
paths:
  - "modules/*/src/**/*.entity.ts"
  - "modules/*/src/**/use-case/*.ts"
---

# Entity State Changes Go Through Domain Methods and `cloneWith`

Entities have no setters and no mutable fields. A meaningful state transition is a domain method with a business name (`softDelete`, `deactivate`) that returns `Result<Entity>` via `cloneWith`. `cloneWith` reruns `tryCreate`, so the invariants still hold. Mutating `props` directly skips validation and spreads the rule across use cases.

## Incorrect

The use case mutates the entity's `props` and decides on its own what a soft delete is.

```ts
// delete-account.use-case.ts
const account = existingResult.instance;
(account as any).props.deletedAt = new Date();
(account as any).props.isActive = false;
return this.accountRepository.save(account);
```

## Correct

The entity exposes the transition. The use case only calls it and handles the `Result`.

```ts
// account.entity.ts
softDelete(): Result<Account> {
  return this.cloneWith({ deletedAt: new Date() });
}

// delete-account.use-case.ts
const deleted = account.softDelete();
if (deleted.isFailure) return Result.fail(deleted.errors!);
return this.accountRepository.save(deleted.instance);
```

## Reference

- `modules/account/src/account/use-case/delete-account.use-case.ts`

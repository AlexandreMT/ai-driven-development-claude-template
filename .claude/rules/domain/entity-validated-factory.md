---
title: Entities Are Built Through a VO-Validated tryCreate
impact: HIGH
paths:
  - "modules/*/src/**/*.entity.ts"
---

# Entities Are Built Through a VO-Validated `tryCreate`

Every entity extends `Entity<Type, Props>` from `@poupig/shared`, has a `private` constructor, and exposes `create` (throws) and `tryCreate` (returns `Result`). `tryCreate` validates each attribute with a VO, merges the results with `Result.combine`, and stores the **normalized** value (`vo.instance.value`) in `props`. A public constructor or raw values in `props` let invalid state in, and `cloneWith` and the repositories assume that state was already validated.

## Incorrect

The constructor is public, and the name goes in with no validation or normalization (`'  Nubank '` keeps its spaces).

```ts
export class Account extends Entity<Account, AccountProps> {
  constructor(props: AccountProps) {
    super(props);
  }

  static create(props: AccountProps): Account {
    if (!props.name) throw new Error('name required');
    return new Account(props);
  }
}
```

## Correct

The constructor is private, each attribute goes through a VO, and `props` receives `instance.value`.

```ts
export class Account extends Entity<Account, AccountProps> {
  private constructor(props: AccountProps) {
    super(props);
  }

  static tryCreate(props: AccountProps): Result<Account> {
    const id = Id.tryCreate(props.id);
    const name = AccountName.tryCreate(props.name);
    const combined = Result.combine([id, name]);
    if (combined.isFailure) return Result.fail(combined.errors!);
    return Result.ok(new Account({ ...props, id: id.instance.value, name: name.instance.value }));
  }
}
```

## Reference

- `modules/account/src/account/model/account.entity.ts`
- `packages/shared/src/base/entity.ts`

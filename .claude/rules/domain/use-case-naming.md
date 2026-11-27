---
title: Use Case Names Are Verb + Target, With No UseCase Suffix
impact: LOW
paths:
  - "modules/*/src/**/use-case/*.use-case.ts"
---

# Use Case Names Are Verb + Target, With No `UseCase` Suffix

In poupig, a use case class is named by its intent alone (`SaveAccount`, `DeleteTransaction`, `SummarizeMonthlyCashFlow`) and implements `UseCase<XxxInput, XxxOutput>`. Input and output types use the `Input` and `Output` suffixes. The `UseCase` class suffix and the `In`/`Out` type suffixes come from another project. Mixing the two conventions breaks search and the imports in the controllers.

## Incorrect

It uses the other project's convention: a `UseCase` suffix and `In`/`Out` types.

```ts
export interface CreateAccountIn {
  name: string;
}

export class CreateAccountUseCase implements UseCase<CreateAccountIn, void> {
  // ...
}
```

## Correct

The class is verb + target, and the types end in `Input`/`Output`.

```ts
export interface SaveAccountInput {
  id: string;
  userId: string;
  name: string;
}

export class SaveAccount implements UseCase<SaveAccountInput, void> {
  // ...
}
```

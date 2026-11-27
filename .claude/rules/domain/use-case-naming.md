---
title: Use Case Names Are Verb + Target, With No UseCase Suffix
impact: LOW
paths:
  - "modules/*/src/**/use-case/*.use-case.ts"
---

# Use Case Names Are Verb + Target, With No `UseCase` Suffix

A use case class is named by its intent alone (`SaveProject`, `DeleteTask`, `SummarizeWeeklyProgress`) and implements `UseCase<XxxInput, XxxOutput>`. Input and output types use the `Input` and `Output` suffixes. The `UseCase` class suffix and the `In`/`Out` type suffixes come from another project. Mixing the two conventions breaks search and the imports in the controllers.

## Incorrect

It uses the other project's convention: a `UseCase` suffix and `In`/`Out` types.

```ts
export interface CreateProjectIn {
  name: string;
}

export class CreateProjectUseCase implements UseCase<CreateProjectIn, void> {
  // ...
}
```

## Correct

The class is verb + target, and the types end in `Input`/`Output`.

```ts
export interface SaveProjectInput {
  id: string;
  userId: string;
  name: string;
}

export class SaveProject implements UseCase<SaveProjectInput, void> {
  // ...
}
```

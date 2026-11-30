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
async execute(input: SaveProjectInput): Promise<Result<void>> {
  const existing = (await this.projectRepository.findById(input.id)).instance;
  if (existing?.isArchived) {
    throw new Error('Archived');
  }
  const project = Project.tryCreate({ ...input, isActive: true }).instance;
  return this.projectRepository.save(project);
}
```

## Correct

Every `Result` is checked, and failures come out as `Result.fail` with an exported code.

```ts
export const SaveProjectErrors = { PROJECT_ARCHIVED: 'PROJECT_ARCHIVED' } as const;

async execute(input: SaveProjectInput): Promise<Result<void>> {
  const notArchived = await this.ensureNotArchived(input.id);
  if (notArchived.isFailure) return Result.fail(notArchived.errors!);

  const projectResult = Project.tryCreate({ ...input, isActive: true });
  if (projectResult.isFailure) return Result.fail(projectResult.errors!);
  return this.projectRepository.save(projectResult.instance);
}

private async ensureNotArchived(id: string): Promise<Result<void>> {
  const existingResult = await this.projectRepository.findById(id);
  if (existingResult.isFailure) return Result.fail(existingResult.errors!);
  if (existingResult.instance?.isArchived) return Result.fail(SaveProjectErrors.PROJECT_ARCHIVED);
  return Result.ok();
}
```

## Reference (example paths)

- `modules/project/src/project/use-case/save-project.use-case.ts`
- `modules/task/src/task/use-case/create-task.use-case.ts` (`Result.tryAsync` style)

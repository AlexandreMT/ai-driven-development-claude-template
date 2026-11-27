---
title: Command Use Cases Verify Record Ownership
impact: CRITICAL
paths:
  - "modules/*/src/**/use-case/*.use-case.ts"
---

# Command Use Cases Verify Record Ownership

<!-- if:auth=jwt -->
All data is per user. Every use case that changes or removes an existing record takes `userId` in its input, loads the record, and checks `entity.userId === input.userId` **before** changing anything. Without this check, anyone who knows another user's record `id` can edit or delete that user's data. The `userId` comes from the token (`@CurrentUser`), never from the request body.

The CRUD scaffold that `/module-aggregate` generates has no ownership check. Add `userId` to the entity and to the command inputs, and the check below, to every aggregate that holds user data.
<!-- endif -->
<!-- if:auth=none -->
This project has no authentication yet, so records have no owner. Ownership checks apply when the project adds users: then every use case that changes or removes an existing record takes `userId` in its input, loads the record, and checks `entity.userId === input.userId` **before** changing anything. The `userId` comes from the authenticated user, never from the request body.
<!-- endif -->

## Incorrect

The record is removed by `id` alone, without checking who owns it.

```ts
export interface DeleteProjectInput {
  id: string;
}

async execute(input: DeleteProjectInput): Promise<Result<void>> {
  const found = await this.projectRepository.findById(input.id);
  if (found.isFailure) return Result.fail(found.errors!);
  if (!found.instance) return Result.fail(DeleteProjectErrors.PROJECT_NOT_FOUND);
  const deleted = found.instance.softDelete();
  if (deleted.isFailure) return Result.fail(deleted.errors!);
  return this.projectRepository.save(deleted.instance);
}
```

## Correct

The input carries `userId`, and another user's record is rejected before any change.

```ts
export interface DeleteProjectInput {
  id: string;
  userId: string;
}

// ...after loading the record and handling "not found":
const project = found.instance;
if (project.userId !== input.userId) {
  return Result.fail(DeleteProjectErrors.UNAUTHORIZED);
}
```

## Reference (example paths)

- `modules/project/src/project/use-case/delete-project.use-case.ts`
- `modules/task/src/task/use-case/delete-task.use-case.ts` (answers `NOT_FOUND` so it does not reveal the record exists)

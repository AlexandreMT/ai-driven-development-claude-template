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
// delete-project.use-case.ts
const project = existingResult.instance;
(project as any).props.deletedAt = new Date();
(project as any).props.isActive = false;
return this.projectRepository.save(project);
```

## Correct

The entity exposes the transition. The use case only calls it and handles the `Result`.

```ts
// project.entity.ts
softDelete(): Result<Project> {
  return this.cloneWith({ deletedAt: new Date() });
}

// delete-project.use-case.ts
const deleted = project.softDelete();
if (deleted.isFailure) return Result.fail(deleted.errors!);
return this.projectRepository.save(deleted.instance);
```

## Reference (example paths)

- `modules/project/src/project/use-case/delete-project.use-case.ts`

---
title: Prisma Adapters Map Rows to Entities or DTOs and Return Result
impact: HIGH
paths:
  - "apps/backend/src/**/*.prisma.ts"
---

# Prisma Adapters Map Rows to Entities or DTOs and Return `Result`

A `*.prisma.ts` file implements the module's contracts (repository and `*Query`) and is the only place that knows Prisma. Rows never leave it raw: repository methods turn them into entities with a `toDomain` that calls `Entity.tryCreate`, queries turn them into DTOs with a `toDTO`, and every method returns `Result`, wrapping database calls in `Result.tryAsync`. A raw row leaks `null`s and column names into the domain. An uncaught exception skips the controller's error mapping and becomes a 500.

## Incorrect

The method returns the Prisma row as if it were the entity, and a database failure throws.

```ts
async findById(id: string): Promise<Result<Project | null>> {
  const row = await this.prisma.client.project.findUnique({ where: { id } });
  return Result.ok(row as unknown as Project);
}
```

## Correct

The row goes through `toDomain`, which revalidates with `tryCreate`, and the database call is inside `Result.tryAsync`.

```ts
function toDomain(row: ProjectRow): Result<Project> {
  return Project.tryCreate({ ...row, description: row.description ?? undefined, type: row.type as ProjectType });
}

async findById(id: string): Promise<Result<Project | null>> {
  return Result.tryAsync(async () => {
    const row = await this.prisma.client.project.findUnique({ where: { id } });
    return row ? toDomain(row as ProjectRow) : Result.ok(null);
  });
}
```

## Reference (example paths)

- `apps/backend/src/modules/project/provider/project.prisma.ts`
- `packages/shared/src/base/result.ts` (`tryAsync`)

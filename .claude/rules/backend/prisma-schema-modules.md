---
title: Prisma Models Live in Per-Module Files With snake_case Mapping
impact: MEDIUM
paths:
  - "apps/backend/prisma/**"
---

# Prisma Models Live in Per-Module Files With snake_case Mapping

The schema is modular: `schema.prisma` holds only `generator` and `datasource`. Each module's models and enums live in `apps/backend/prisma/models/<module>.model.prisma`. Fields are camelCase in Prisma and snake_case in the database via `@map`, tables use a singular snake_case `@@map`, and soft-deleted entities have `deletedAt DateTime? @map("deleted_at")`. A model in `schema.prisma` or without `@map` breaks the convention the existing migrations rely on. After changing a model, also update the module's `*.prisma.ts` adapter, the seed when a required field is added, and generate the migration.

## Incorrect

The model is added to `schema.prisma`, with camelCase columns and no table mapping.

```prisma
// apps/backend/prisma/schema.prisma
model Milestone {
  id        String   @id
  userId    String
  targetCount Int
  createdAt DateTime @default(now())
}
```

## Correct

The model goes in the module's file, with `@map` on columns and `@@map` on the table.

```prisma
// apps/backend/prisma/models/milestone.model.prisma
model Milestone {
  id          String    @id
  userId      String    @map("user_id")
  targetCount Int       @map("target_count")
  createdAt   DateTime  @default(now()) @map("created_at")
  deletedAt   DateTime? @map("deleted_at")

  @@map("milestone")
}
```

## Reference (example paths)

- `apps/backend/prisma/models/project.model.prisma`

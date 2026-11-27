---
title: DTOs Are Plain Types, Decoupled From Entities and Prisma
impact: HIGH
paths:
  - "modules/*/src/**/dto/*.dto.ts"
---

# DTOs Are Plain Types, Decoupled From Entities and Prisma

A DTO is a plain `type` holding only serializable data for whoever consumes it (API, frontend). It never extends or aliases the entity class, and it never imports Prisma types. It may derive from `XxxProps` with `Omit`/`Pick` when the projection is close to the domain, or be fully independent when it is not. An entity used as a DTO leaks `props`, getters, and domain methods into the JSON. A Prisma type ties the domain package to the database.

## Incorrect

The DTO reuses the entity class and a Prisma-generated type.

```ts
import type { Project as ProjectRow } from '@prisma/client';
import { Project } from '../model';

export type ProjectDTO = Project;
export type ProjectListDTO = { items: ProjectRow[]; total: number };
```

## Correct

The DTO is a plain type that describes only what the consumer receives.

```ts
import { ProjectType } from '../model/project-type.enum';

export type ProjectDTO = {
  id: string;
  userId: string;
  name: string;
  type: ProjectType;
  color?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};
```

## Reference (example paths)

- `modules/project/src/project/dto/project.dto.ts`
- `modules/task/src/task/dto/task.dto.ts`

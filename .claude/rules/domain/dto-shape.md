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
import type { Account as AccountRow } from '@prisma/client';
import { Account } from '../model';

export type AccountDTO = Account;
export type AccountListDTO = { items: AccountRow[]; total: number };
```

## Correct

The DTO is a plain type that describes only what the consumer receives.

```ts
import { AccountType } from '../model/account-type.enum';

export type AccountDTO = {
  id: string;
  userId: string;
  name: string;
  type: AccountType;
  color?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};
```

## Reference

- `modules/account/src/account/dto/account.dto.ts`
- `modules/category/src/category/dto/category.dto.ts`

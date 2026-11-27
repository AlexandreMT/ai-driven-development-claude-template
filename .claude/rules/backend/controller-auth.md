---
title: Auth Is Global; the User Comes From @CurrentUser
impact: CRITICAL
paths:
  - "apps/backend/src/**/*.controller.ts"
---

# Auth Is Global; the User Comes From `@CurrentUser`

`JwtGuard` is registered as `APP_GUARD` in `app.module.ts`, so every route is already protected. Do not add `@UseGuards(...)`. Mark only intentionally open routes (login, sign-up) with `@Public()`. The user's identity always comes from `@CurrentUser()` (the token). Never take it from the body, query, or a route param, or a client could act on another user's data by sending someone else's `userId`.

## Incorrect

The guard is redundant, and the `userId` comes from the request body.

```ts
@Controller('accounts')
@UseGuards(JwtAuthGuard)
export class AccountController {
  @Post()
  async create(@Body() body: SaveAccountBody & { userId: string }) {
    return new SaveAccount(this.accountPrisma).execute({ id: randomUUID(), ...body });
  }
}
```

## Correct

The global guard handles auth, and the `userId` comes from the token.

```ts
@Controller('accounts')
export class AccountController {
  @Post()
  async create(@Body() body: SaveAccountBody, @CurrentUser() user: AuthUser) {
    return new SaveAccount(this.accountPrisma).execute({ id: randomUUID(), userId: user.id, ...body });
  }
}
```

## Reference

- `apps/backend/src/app.module.ts`
- `apps/backend/src/shared/decorators/` (`CurrentUser`, `Public`)

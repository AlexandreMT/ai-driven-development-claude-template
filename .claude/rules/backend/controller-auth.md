---
title: Auth Is Global; the User Comes From @CurrentUser
impact: CRITICAL
paths:
  - "apps/backend/src/**/*.controller.ts"
---

# Auth Is Global; the User Comes From `@CurrentUser`

`JwtGuard` is registered as `APP_GUARD` in the shared module (`apps/backend/src/shared/shared.module.ts`, imported by `AppModule`), so every route is already protected. Do not add `@UseGuards(...)`. Mark only intentionally open routes (login, sign-up) with `@Public()`. The user's identity always comes from `@CurrentUser()` (the token). Never take it from the body, query, or a route param, or a client could act on another user's data by sending someone else's `userId`.

## Incorrect

The guard is redundant, and the `userId` comes from the request body.

```ts
@Controller('projects')
@UseGuards(JwtAuthGuard)
export class ProjectController {
  @Post()
  async create(@Body() body: SaveProjectBody & { userId: string }) {
    return new SaveProject(this.projectPrisma).execute({ id: randomUUID(), ...body });
  }
}
```

## Correct

The global guard handles auth, and the `userId` comes from the token.

```ts
@Controller('projects')
export class ProjectController {
  @Post()
  async create(@Body() body: SaveProjectBody, @CurrentUser() user: AuthUser) {
    return new SaveProject(this.projectPrisma).execute({ id: randomUUID(), userId: user.id, ...body });
  }
}
```

## Reference (example paths)

- `apps/backend/src/shared/shared.module.ts`
- `apps/backend/src/shared/decorators/` (`CurrentUser`, `Public`)

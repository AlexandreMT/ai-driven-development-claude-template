# Mandatory Readings

Read these files before changing any part of the NestJS backend shared layer by hand:

1. `packages/shared/src/index.ts` — find where `ValidationError` (and any other error classes) are exported from
2. The file that defines `ValidationError` in `packages/shared/src/` — confirm `status`, `codes` and `messages`
3. `packages/shared/src/dto/authenticated-user.dto.ts`
4. `apps/backend/src/app.module.ts`
5. `apps/backend/src/main.ts`
6. `apps/backend/src/shared/shared.module.ts`

Also find and read the `User` entity in the auth module:

- Search `modules/auth/src/` or `apps/backend/src/modules/auth/` for files such as `user.entity.ts`.
- Identify the fields `User` exposes (especially `id`, name and email).
- Check whether it already implements an authenticated-user contract.
- This keeps `AuthenticatedUser` compatible with the real domain class.

Then find and read any existing file about:

- authentication, JWT, tokens or claims
- the logged-in user, `request.user` or `req.user`
- auth guards
- authenticated-context decorators
- request context

Suggested search:

```bash
rg -n --hidden -S "jwt|token|claims|CurrentUser|currentUser|request.user|req.user|passport|AuthGuard|Bearer|Authorization|authenticated user|user context" apps/backend/src modules packages/shared --glob '!**/node_modules/**'
```

Goals of these readings:

- Confirm how the shared error hierarchy works and which HTTP statuses must be respected.
- Find whether the backend bootstrap already has global filters, pipes, interceptors or related setup.
- Spot repeated `try/catch` in controllers that should converge into the global filter.
- Reuse any existing auth infrastructure before creating a new one.
- Infer, when possible, the local shape of `request.user` and of the JWT payload.
- Map the real `User` fields so `AuthenticatedUser` is compatible and sufficient for the guard and the decorator.

If a mandatory file does not exist in the target project:

- stop and re-evaluate the real structure
- find the equivalent file before editing
- record the assumption in the final summary of the run

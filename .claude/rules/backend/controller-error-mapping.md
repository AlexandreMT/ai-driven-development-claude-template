---
title: Controllers Delegate to Use Cases and Map Error Codes to HTTP Exceptions
impact: HIGH
paths:
  - "apps/backend/src/**/*.controller.ts"
---

# Controllers Delegate to Use Cases and Map Error Codes to HTTP Exceptions

A controller turns HTTP into use case input and `Result` into an HTTP response. It holds no business rules and does not touch Prisma directly. Writes go through the use case. Reads go through the adapter's `*Query`. On failure, compare `result.errors` against the exported `XxxErrors` constants and throw the matching Nest exception (`NotFoundException` 404, `ForbiddenException` 403, `BadRequestException` 400), falling back to `BadRequestException(errors)`. Rules in the controller are lost when the use case is reused, and a single generic exception hides the real status from the frontend.

## Incorrect

The controller checks the duplicate itself, calls Prisma directly, and answers 500 for any failure.

<!-- if:auth=jwt -->
```ts
@Post()
async create(@Body() body: SaveProjectBody, @CurrentUser() user: AuthUser) {
  const dup = await this.prisma.client.project.findFirst({ where: { name: body.name, userId: user.id } });
  if (dup) throw new Error('duplicate');
  const result = await new SaveProject(this.projectPrisma).execute({ id: randomUUID(), userId: user.id, ...body });
  if (result.isFailure) throw new InternalServerErrorException();
  return { success: true };
}
```
<!-- endif -->
<!-- if:auth=none -->
```ts
@Post()
async create(@Body() body: SaveProjectBody) {
  const dup = await this.prisma.client.project.findFirst({ where: { name: body.name } });
  if (dup) throw new Error('duplicate');
  const result = await new SaveProject(this.projectPrisma).execute({ id: randomUUID(), ...body });
  if (result.isFailure) throw new InternalServerErrorException();
  return { success: true };
}
```
<!-- endif -->

## Correct

The rule lives in the use case. The controller only translates the code to a status.

<!-- if:auth=jwt -->
```ts
@Post()
@HttpCode(HttpStatus.CREATED)
async create(@Body() body: SaveProjectBody, @CurrentUser() user: AuthUser) {
  const result = await new SaveProject(this.projectPrisma).execute({ id: randomUUID(), userId: user.id, ...body });
  if (result.isFailure) {
    const errors = result.errors ?? [];
    if (errors.includes(SaveProjectErrors.PROJECT_NAME_ALREADY_EXISTS)) {
      throw new BadRequestException(SaveProjectErrors.PROJECT_NAME_ALREADY_EXISTS);
    }
    throw new BadRequestException(errors);
  }
  return { success: true };
}
```
<!-- endif -->
<!-- if:auth=none -->
```ts
@Post()
@HttpCode(HttpStatus.CREATED)
async create(@Body() body: SaveProjectBody) {
  const result = await new SaveProject(this.projectPrisma).execute({ id: randomUUID(), ...body });
  if (result.isFailure) {
    const errors = result.errors ?? [];
    if (errors.includes(SaveProjectErrors.PROJECT_NAME_ALREADY_EXISTS)) {
      throw new BadRequestException(SaveProjectErrors.PROJECT_NAME_ALREADY_EXISTS);
    }
    throw new BadRequestException(errors);
  }
  return { success: true };
}
```
<!-- endif -->

## Reference (example paths)

- `apps/backend/src/modules/project/controller/project.controller.ts`

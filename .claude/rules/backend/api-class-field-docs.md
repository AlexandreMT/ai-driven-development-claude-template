---
title: Request and Response Classes Only Document Their Fields, and the Entity Validates
impact: MEDIUM
paths:
  - "apps/backend/src/**/*.request.ts"
  - "apps/backend/src/**/*.response.ts"
  - "apps/backend/src/**/*.controller.ts"
---

# Request and Response Classes Only Document Their Fields, and the Entity Validates

The classes in `controller/<module>.request.ts` (`XxxBody`) and `controller/<module>.response.ts` (`XxxResponse`) exist so `/docs` shows what to send and what comes back. Every field has one `@ApiProperty` with:

- `example`: a value the VO accepts, since it is what "Try it out" sends;
- `enum` and `enumName` when the field takes predefined values, pointing at the domain's own enum (`<name>.enum.ts`, imported from `__NAMESPACE__/<module>`), never a list typed again in the decorator, which misses the next value the domain adds;
- `format` for ids and dates (`uuid`, `date`, `date-time`);
- `required: false` when the field is optional, and `nullable: true` when the DTO can carry `null`.

A limit (length, range, pattern) appears only when it references a constant the domain exports, as in `maxLength: TASK_TITLE_MAX_LENGTH`. Without that constant, leave the limit out entirely, from the keywords and from `description` alike: a number copied into either one is a second copy of the VO rule. The body lists only what the client sends, so fields the server fills, such as the `id` the controller generates, stay out of it.

The classes do nothing else. Validation stays in the domain: the use case builds the entity with `tryCreate`, its VOs reject an invalid value with an error code, and the controller maps that code to 400 (see `controller-error-mapping.md`). The project installs no `class-validator`, `class-transformer` or `ValidationPipe`. Rules written again in these classes drift from the VOs, so the API and the domain end up accepting different values, and their messages skip the error codes the frontend reads.

## Incorrect

The body repeats the title rules with `class-validator`, which assumes a `ValidationPipe` the project does not have, and the response types the status list by hand and gives no example.

```ts
// task.request.ts
export class CreateTaskBody {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title!: string;
}

// task.response.ts
export class TaskResponse {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: ['open', 'done'] })
  status!: string;

  @ApiProperty()
  completedAt!: string | null;
}
```

## Correct

Every field has an example, the status points at the domain enum, and validation is left to `Task.tryCreate`.

```ts
// task.request.ts
import { ApiProperty } from '@nestjs/swagger';

export class CreateTaskBody {
  @ApiProperty({ example: 'Write the release notes' })
  title!: string;

  @ApiProperty({ example: '2026-12-01', format: 'date', required: false })
  dueDate?: string;
}

// task.response.ts
import { ApiProperty } from '@nestjs/swagger';
import { TaskStatus } from '__NAMESPACE__/task';

export class TaskResponse {
  @ApiProperty({ example: '0b7c1e2a-5f3d-4a8e-9c61-2d4f8e7a1b90', format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Write the release notes' })
  title!: string;

  @ApiProperty({ enum: TaskStatus, enumName: 'TaskStatus', example: TaskStatus.OPEN })
  status!: TaskStatus;

  @ApiProperty({ example: '2026-12-01T14:30:00.000Z', format: 'date-time', nullable: true })
  completedAt!: string | null;
}
```

## Reference (example paths)

- `apps/backend/src/modules/task/controller/task.request.ts`
- `apps/backend/src/modules/task/controller/task.response.ts`
- `modules/task/src/task/model/task-status.enum.ts`

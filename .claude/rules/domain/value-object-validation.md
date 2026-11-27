---
title: VO tryCreate Returns Result.fail With a Named Error Code
impact: HIGH
paths:
  - "modules/*/src/**/*.vo.ts"
  - "packages/shared/src/vo/*.vo.ts"
---

# VO `tryCreate` Returns `Result.fail` With a Named Error Code

Every Value Object has a `private` constructor, `create` (throws via `validator.throwsIfFailed()`), and `tryCreate` (returns `Result`). A broken invariant becomes `Result.fail(CODE)`, with the code in a `private static readonly` SCREAMING_SNAKE_CASE constant. These codes reach the controller and the frontend. Free-text messages or a `throw` inside `tryCreate` break the entity's `Result.combine` and the HTTP error mapping.

## Incorrect

`tryCreate` throws an exception with a free-text message.

```ts
public static tryCreate(value: number): Result<ReminderDay> {
  if (value < 1 || value > 31) {
    throw new Error('Reminder day must be between 1 and 31');
  }
  return Result.ok(new ReminderDay(value));
}
```

## Correct

The failure becomes `Result.fail` with a stable code declared on the class.

```ts
private static readonly REMINDER_DAY_OUT_OF_RANGE = 'REMINDER_DAY_OUT_OF_RANGE';

public static tryCreate(value: number, config?: ValueObjectConfig): Result<ReminderDay> {
  if (value < 1 || value > 31) {
    return Result.fail(ReminderDay.REMINDER_DAY_OUT_OF_RANGE);
  }
  return Result.ok(new ReminderDay(value, config));
}
```

## Reference (example paths)

- `modules/project/src/project/model/reminder-day.vo.ts`
- `packages/shared/src/base/vo.ts`

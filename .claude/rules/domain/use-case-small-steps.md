---
title: execute Is a Short Sequence of Named Private Steps
impact: MEDIUM
paths:
  - "modules/*/src/**/use-case/*.use-case.ts"
---

# `execute` Is a Short Sequence of Named Private Steps

A use case's `execute` reads as the list of what the use case does: it calls one private method per step (`load`, `ensureOwnedBy`, `ensureNotDone`, `validateDueDate`, `applyChanges`, `toOutput`, ...), checks each returned `Result`, and returns early on failure. Every condition, lookup, conversion, and calculation lives in the step that owns it, named for what it checks or produces and returning `Result<T>`. `execute` itself holds no `if` on business data, no `let`, and no inline parsing. A single `execute` that runs every check in a row has to be read to the end to know what the use case does, and its steps cannot be tested or changed one at a time.

## Incorrect

All the checks run inline in `execute`.

```ts
async execute(input: MoveTaskInput): Promise<Result<void>> {
  const taskResult = await this.taskRepository.findById(input.taskId);
  if (taskResult.isFailure) return Result.fail(taskResult.errors);
  const task = taskResult.instance;
  if (!task) return Result.fail(MoveTaskErrors.TASK_NOT_FOUND);
  if (task.userId !== input.userId) return Result.fail(MoveTaskErrors.UNAUTHORIZED);
  if (task.isDone) return Result.fail(MoveTaskErrors.TASK_ALREADY_DONE);
  let dueDate: Date | undefined;
  if (input.dueDate !== undefined) {
    dueDate = new Date(input.dueDate);
    if (dueDate.getTime() < Date.now()) return Result.fail(MoveTaskErrors.DUE_DATE_IN_PAST);
  }
  // ...the same for the target project, then cloneWith and save
}
```

## Correct

`execute` lists the steps; each check is a private method that returns `Result`.

```ts
async execute(input: MoveTaskInput): Promise<Result<void>> {
  const task = await this.loadOwnedTask(input.taskId, input.userId);
  if (task.isFailure) return Result.fail(task.errors);
  const project = await this.loadOpenProject(input.targetProjectId, input.userId);
  if (project.isFailure) return Result.fail(project.errors);
  const dueDate = this.parseDueDate(input.dueDate);
  if (dueDate.isFailure) return Result.fail(dueDate.errors);

  const moved = task.instance.moveTo(project.instance.id, dueDate.instance);
  if (moved.isFailure) return Result.fail(moved.errors);
  return this.taskRepository.save(moved.instance);
}

private parseDueDate(value?: string): Result<Date | undefined> {
  if (value === undefined) return Result.ok(undefined);
  const date = new Date(value);
  if (date.getTime() < Date.now()) return Result.fail(MoveTaskErrors.DUE_DATE_IN_PAST);
  return Result.ok(date);
}
```

## Reference (example paths)

- `.claude/skills/module-aggregate/assets/use-case/update.use-case.ts.tpl` (`load`, `ensureOwnedBy`, `applyChanges`)

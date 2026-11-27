---
title: Domain Services Are Pure, With No I/O or Injected Dependencies
impact: HIGH
paths:
  - "modules/*/src/**/*.service.ts"
---

# Domain Services Are Pure, With No I/O or Injected Dependencies

A `*.service.ts` inside `modules/*/src` holds a business rule that does not fit a single entity (filtering, calculating, accumulating). It takes data as parameters and returns a value, with no repository, query, `Date.now()`, env, Nest, or Prisma. Name it after the rule (`*Policy`, `*Calculator`, `*Accumulator`) and prefer `static` methods. I/O inside a domain service makes it non-deterministic and hard to test, and duplicates the use case's orchestration role. If the rule needs data, the use case fetches it and passes it in.

## Incorrect

The service injects a repository and reads the clock itself.

```ts
export class TaskFilterPolicy {
  constructor(private readonly tasks: TaskRepository) {}

  async matchesToday(id: string, filters: TaskFilters): Promise<boolean> {
    const entry = (await this.tasks.findById(id)).instance;
    return entry.dueDate <= new Date() && entry.status === filters.status;
  }
}
```

## Correct

The service gets the data and returns a value. Fetching is the use case's job.

```ts
export class TaskFilterPolicy {
  static matches(entry: TaskDTO, filters: TaskFilters): boolean {
    if (filters.status && entry.status !== filters.status) return false;
    if (filters.projectId && entry.projectId !== filters.projectId) return false;
    return true;
  }
}
```

## Reference (example paths)

- `modules/task/src/task/model/task-filter-policy.service.ts`
- `modules/task/src/progress/model/weekly-progress-accumulator.service.ts`

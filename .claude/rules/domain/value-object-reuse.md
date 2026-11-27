---
title: Extend Shared VOs Instead of Reimplementing Them
impact: MEDIUM
paths:
  - "modules/*/src/**/*.vo.ts"
---

# Extend Shared VOs Instead of Reimplementing Them

Before creating a module VO, look for an equivalent in `packages/shared/src/vo/` (`Text`, `HexColor`, `DayOfMonth`, `Email`, `Id`…). If the rule is the same with different limits or error codes, extend the shared VO and override only the `protected static` constants. Copying the validation duplicates the rule and lets modules drift apart on normalization (trimming, limits).

## Incorrect

The module VO rewrites from scratch the text validation that `Text` already does.

```ts
export class ProjectName extends ValueObject<string, ValueObjectConfig> {
  public static tryCreate(value: string): Result<ProjectName> {
    const trimmed = value?.trim() ?? '';
    if (trimmed.length < 1) return Result.fail('PROJECT_NAME_TOO_SHORT');
    if (trimmed.length > 100) return Result.fail('PROJECT_NAME_TOO_LONG');
    return Result.ok(new ProjectName(trimmed));
  }
}
```

## Correct

The VO inherits from `Text` and only swaps limits and codes.

```ts
export class ProjectName extends Text {
  protected static override readonly TOO_SHORT: string = 'PROJECT_NAME_TOO_SHORT';
  protected static override readonly TOO_LONG: string = 'PROJECT_NAME_TOO_LONG';
  protected static override readonly DEFAULT_MIN_LENGTH = 1;
  protected static override readonly DEFAULT_MAX_LENGTH = 100;

  public static override tryCreate(value: string): Result<ProjectName> {
    return super.tryCreate(value) as Result<ProjectName>;
  }
}
```

## Reference (example paths)

- `modules/project/src/project/model/project-name.vo.ts`
- `packages/shared/src/vo/text.vo.ts`

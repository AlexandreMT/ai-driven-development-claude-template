---
title: Type Unknown Values With unknown, Never any
impact: MEDIUM
paths:
  - "**/*.{ts,tsx}"
---

# Type Unknown Values With `unknown`, Never `any`

`any` switches off type checking for a value and for everything it flows into, so a wrong field or a changed API compiles and fails at runtime. A value whose type you cannot name is `unknown`, narrowed (`instanceof`, `typeof`, `in`) before use; a shape is a generic, `object` or `Record<string, unknown>`; a caught error is `catch (error: unknown)`. A test that feeds a wrong type to a runtime check casts with `as unknown as <Type>`.

When a type must match every instantiation of a generic, write it with method syntax first (methods are checked bivariantly). Only when nothing else works, keep the `any` with `// eslint-disable-next-line @typescript-eslint/no-explicit-any` and a comment saying why.

## Incorrect

`any` hides that a thrown value, or a response payload, need not have a `message`.

```ts
} catch (error: any) {
  return Result.fail(error.message);
}

const raw = (payload as any).message ?? exception.message;
```

## Correct

The values are `unknown` and are narrowed before use, with an explicit fallback.

```ts
} catch (error: unknown) {
  return Result.fail(error instanceof Error ? error.message : Email.INVALID_EMAIL);
}

const raw = typeof payload === 'string' ? payload : 'message' in payload ? payload.message : undefined;
```

## Reference (example paths)

- `packages/shared/src/vo/email.vo.ts` (`tryCreate`)
- `apps/backend/src/shared/errors/api-exception.filter.ts` (`_messagesOf`)
- `apps/frontend/src/shared/components/form/validator/types.ts` (method syntax instead of `any`)

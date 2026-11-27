---
title: Forms Validate With the Project's v Validator and Shared VOs
impact: MEDIUM
paths:
  - "apps/frontend/src/modules/*/data/*.schema.ts"
  - "apps/frontend/src/modules/*/components/*-form.component.tsx"
---

# Forms Validate With the Project's `v` Validator and Shared VOs

Form schemas live in `apps/frontend/src/modules/<module>/data/<name>.schema.ts` and are built with `v` from `@/shared/components/form/validator`, reusing the VOs from `__NAMESPACE__/shared` as field rules (`{ vo: X, optional: true }` for optional fields). The form type comes from `v.infer<typeof schema>`, and the form connects with `useForm({ resolver: v.resolver(schema) })`. The project does not use Zod. A parallel Zod schema duplicates the VO rules, and frontend and backend start accepting different values.

## Incorrect

The schema uses Zod and reimplements the rules the VOs already enforce.

```ts
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

export const projectSchema = z.object({
  name: z.string().min(1).max(100),
  color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
});
export type ProjectFormData = z.infer<typeof projectSchema>;
```

## Correct

The schema uses `v` with the shared VOs, and the type and resolver come from it.

```ts
import { HexColor, Text } from '__NAMESPACE__/shared';
import { v } from '@/shared/components/form/validator';

export const projectSchema = v.defineObject({
  name: Text,
  color: { vo: HexColor, optional: true },
});
export type ProjectFormData = v.infer<typeof projectSchema>;

// project-form.component.tsx
const form = useForm<ProjectFormData>({ resolver: v.resolver(projectSchema) });
```

## Reference (example paths)

- `apps/frontend/src/modules/project/data/project.schema.ts`
- `apps/frontend/src/shared/components/form/validator/`

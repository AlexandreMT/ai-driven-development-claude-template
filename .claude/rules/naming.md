---
title: English Code Names and kebab-case Files With a Role Suffix
impact: MEDIUM
---

# English Code Names and kebab-case Files With a Role Suffix

Folders, files, classes, types, and identifiers are in English, even when the business conversation is in Portuguese (UI text may be in Portuguese). Files are kebab-case and end with a suffix stating their role, which is what the barrels, the scaffold scripts, and the path-scoped rules rely on:

- Tests: `.test.ts` (domain and kernel) and `.spec.ts` / `.e2e-spec.ts` (backend), inside `__tests__/unit` or `__tests__/e2e` (see `test-location.md`)
- Domain (`modules/*/src`): `.entity.ts`, `.vo.ts`, `.enum.ts`, `.dto.ts`, `.repository.ts`, `.query.ts`, `.use-case.ts`, `.service.ts`, `.errors.ts`, `.constant.ts`
- Backend (`apps/backend/src`): `.controller.ts`, `.request.ts` (body and query classes, `XxxBody`) and `.response.ts` (response classes, `XxxResponse`) in `controller/`, `.prisma.ts` in `provider/`, `.module.ts` at the module root
- Frontend (`apps/frontend/src/modules`): `.component.tsx`, `.page.tsx`, `.schema.ts`, `-api.client.ts`, hooks as `use-*.ts`

## Incorrect

The names are in Portuguese, and the file has no role suffix, so no rule picks it up.

```text
modules/projeto/src/projeto/model/Projeto.ts
modules/projeto/src/projeto/use-case/salvarProjeto.ts
apps/frontend/src/modules/projeto/components/FormularioProjeto.tsx
```

## Correct

The names are in English, kebab-case, with a role suffix.

```text
modules/project/src/project/model/project.entity.ts
modules/project/src/project/use-case/save-project.use-case.ts
apps/frontend/src/modules/project/components/project-form.component.tsx
```

---
title: Frontend Routes Are English kebab-case Paths
impact: MEDIUM
paths:
  - "apps/frontend/src/**/*.{ts,tsx}"
  - ".docs/mockups/**/*.html"
---

# Frontend Routes Are English kebab-case Paths

Every frontend URL is in English and kebab-case: the App Router folders under `apps/frontend/src/app`, every `href`, `redirect()` and `router.push()`, and the routes that mockups in `.docs/mockups` label on their screens. Only the visible text may be in Portuguese (it lives in `messages/<locale>.json`). The auth routes use these names: sign in is `/sign-in` and sign up is `/sign-up`, not `/login`, `/register`, `/join`, or Portuguese words. URLs are code and must not depend on the UI language, which can change with next-intl while the route stays the same.

## Incorrect

The route folder and the link use the Portuguese word shown on the screen.

```tsx
// apps/frontend/src/app/(public)/entrar/page.tsx
<Link href="/cadastro">{t('auth.signUp')}</Link>
```

## Correct

The route is in English; only the label comes from the messages file.

```tsx
// apps/frontend/src/app/(public)/sign-in/page.tsx
<Link href="/sign-up">{t('auth.signUp')}</Link>
```

## Reference (example paths)

- `apps/frontend/src/app/(public)/sign-in/page.tsx`, `apps/frontend/src/app/(public)/sign-up/page.tsx`
- `apps/frontend/src/app/(public)/forgot-password/page.tsx`, `apps/frontend/src/app/(private)/profile/page.tsx`

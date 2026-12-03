---
title: Screens Match Their Mockup and the Style Guide
impact: MEDIUM
paths:
  - "apps/frontend/src/**"
---

# Screens Match Their Mockup and the Style Guide

When a screen has a mockup in `.docs/mockups/<screen>/`, compare font, color, spacing and components against the mockup's HTML and CSS before calling it done. A guide font the theme lacks goes into the theme (`fonts.display` in `config-theme`), and a guide CSS variable goes into the project block of `globals.css` (`/* project:start */` … `/* project:end */`) with its `@theme inline` mapping; neither is swapped for a similar existing color such as `chart-3`, nor loaded with a Google Fonts `@import`. A kit component that differs from the guide (pill tabs where the mockup has underlined ones) is adjusted to the guide. A guide utility whose name collides with a Tailwind built-in (`overline`, `underline`, `truncate`) gets a non-colliding name instead of an `!important` override.

## Incorrect

A nearby theme color stands in for the guide's brand color, and the kit's pill tabs stay as they are.

```tsx
<h1 className="text-chart-3">Welcome back</h1>
<TabsList className="rounded-full bg-muted">
  <TabsTrigger value="sign-in">{t('signIn')}</TabsTrigger>
</TabsList>
```

## Correct

The guide's color exists in `globals.css` (`--brand` mapped to `text-brand`), and the tabs follow the mockup.

```tsx
<h1 className="text-brand">Welcome back</h1>
<TabsList className="border-b bg-transparent">
  <TabsTrigger value="sign-in" className="border-b-2 data-[state=active]:border-accent">{t('signIn')}</TabsTrigger>
</TabsList>
```

## Reference (example paths)

- `.docs/mockups/<screen>/`, `.docs/design-system/`
- `apps/frontend/src/app/globals.css` (guide colors and utilities in the project block)
- `.claude/skills/.env/theme.json` (`fonts.display`)

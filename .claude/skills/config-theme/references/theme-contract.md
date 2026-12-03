# Theme Contract

The fixed target every theme fills, whatever its source. `scripts/apply-theme.mjs` reads a theme file in this shape, fills what is missing from `assets/default-theme.json`, and writes two places in the frontend app:

- `src/app/globals.css`, between `/* theme:start */` and `/* theme:end */`: the token values on `:root` and their Tailwind mappings in `@theme inline` (`--color-<token>`, `--radius-sm|md|lg|xl`, `--font-sans`, `--font-mono` and, with `fonts.display`, `--font-display`). Everything outside the markers is left as it is.
- `src/app/theme.ts`: the `next/font/google` loaders and `themeClassName`, which the root layout puts on `<html>`.

Shared components use only these tokens (Tailwind classes such as `bg-card`, `text-muted-foreground`, `border-sidebar-border`, or `var(--chart-1)` where a class cannot reach, as in Recharts props). They never use fixed palette classes (`zinc-*`, `white`, `rose-*`, ...) or literal colors, so a new theme restyles every screen without touching a component.

## JSON shape

```json
{
  "mode": "dark",
  "fonts": {
    "sans": "Geist",
    "mono": "Geist Mono",
    "display": "Fraunces",
    "displayStyles": ["normal", "italic"],
    "displayAxes": ["opsz"]
  },
  "radius": "0.625rem",
  "colors": {
    "background": "hsl(222.2 84% 4.9%)",
    "foreground": "hsl(210 40% 98%)",
    "...": "one entry per color token below"
  }
}
```

- `mode`: `"dark"` or `"light"` (anything else fails with `mode must be "dark" or "light"`). One mode per project, no toggle. Dark sets `color-scheme: dark` and adds the `dark` class to `<html>`, so `dark:` variants apply; light sets `color-scheme: light` and never adds it.
- `fonts.sans`, `fonts.mono`: Google Fonts family names as `next/font/google` exports them, with spaces (`"IBM Plex Sans"` is imported as `IBM_Plex_Sans`). Prefer variable fonts. A family that is not variable needs its weights: list them in `fonts.sansWeights` / `fonts.monoWeights` (strings such as `["400", "700"]`), and `theme.ts` passes them as the loader's `weight`; without them `next build` fails for that family.
- `fonts.display` (optional): the family for headings. Without it the theme has no display font: no `--font-display` variable, no loader. With it, `theme.ts` gets a `fontDisplay` loader and its class, and Tailwind gets `font-display`. It takes `displayWeights` like the other roles.
- `<role>Styles` and `<role>Axes` (optional, for `sans`, `mono` and `display`, e.g. `displayStyles`, `displayAxes`): non-empty lists. Styles are `"normal"` and/or `"italic"`; axes are four-letter font axes such as `["opsz"]`. `theme.ts` passes them as the loader's `style` and `axes`.
- `radius`: base corner radius (CSS length). `rounded-lg` is the radius, `rounded-md`/`rounded-sm` are 2px/4px smaller, `rounded-xl` 4px larger.
- `colors.<token>`: any CSS color (`hsl(...)`, `oklch(...)`, `#rrggbb`). A token name outside the list below fails (`unknown token colors.<name>`), so a typo never goes unnoticed.

Any key left out keeps the kit default and is listed by the script (and in `.docs/design-system/style-source.md` with `--source`). Values cannot contain `;`, `{`, `}` or comment markers.

## Color tokens

Pairs `<token>` / `<token>-foreground` are a surface and the text drawn on it; keep them readable together.

| Token | Used by |
|---|---|
| `background` / `foreground` | Page body, landing and sign-in pages, `AdminShell` content area and header, outline buttons, inputs, dialog and sheet overlays (`bg-background/80`). `foreground` is the default text and the inset highlight on cards. |
| `card` / `card-foreground` | `Card`, `MetricCard`, the dashboard cards, `NavigationLinkCard`; `card` also separates pie-chart slices. |
| `popover` / `popover-foreground` | `Popover`, `DropdownMenu`, chart tooltips. |
| `primary` / `primary-foreground` | Default `Button`, `Badge`, checkbox and radio checked state, calendar selection, the app logo mark, and the soft glows on the landing page, sign-in page, `AdminShell` and `MetricCard`. |
| `secondary` / `secondary-foreground` | Secondary `Button` and `Badge`. |
| `muted` / `muted-foreground` | Quiet surfaces: list rows, empty states, icon tiles (`bg-muted/40`), skeletons, table row hover; secondary text: subtitles, hints, table headers, axis ticks, section labels. |
| `accent` / `accent-foreground` | Hover and focus of ghost/outline buttons, menu items, combobox options, calendar days. |
| `destructive` / `destructive-foreground` | Delete confirmation button, logout menu item, error boxes, error card variants, `FormErrorMessage`. `destructive` is also used as text, so it must stay readable on `background`. |
| `border` | Every default border (base layer), cards, separators, chart grid lines. |
| `input` | Borders of inputs, selects, textareas, outline buttons. |
| `ring` | Focus rings of inputs, checkboxes, radios, tabs, dialogs. |
| `chart-1` … `chart-5` | Recharts series: `ComposedBarLineChart` bars (`chart-1`) and line (`chart-2`), `PieBreakdownChart` slices without their own color (cycling 1 to 5). |
| `sidebar` / `sidebar-foreground` | `AdminShell` side panel (desktop aside and mobile sheet) and the menu item text. |
| `sidebar-primary` / `sidebar-primary-foreground` | Side panel glow; `sidebar-primary-foreground` is reserved for a filled item on `sidebar-primary` (kept for shadcn/ui sidebar compatibility). |
| `sidebar-accent` / `sidebar-accent-foreground` | Hovered and active menu item. |
| `sidebar-border` | Side panel edge, logo divider, active item border. |
| `sidebar-ring` | Focus ring of menu items. |

## Fonts

`theme.ts` loads the sans and mono families with `variable: '--font-sans'` / `'--font-mono'`, plus the display family with `variable: '--font-display'` when `fonts.display` is set, and `themeClassName` carries their `.variable` classes, two or three (plus `dark ` in dark mode). next/font declares the variables on `<html>` in plain, unlayered CSS; the `@theme inline` entries `--font-sans: var(--font-sans)` only make Tailwind's `font-sans`/`font-mono` utilities (and `font-display`) and its base font read them. Tailwind also emits that self-reference on `:root` inside `@layer theme`, but unlayered CSS wins the cascade over layered CSS, so the next/font value is the one used; without the class the variable falls back to the browser's default sans font.

## Adding a token

A new token means a change in four places: `COLOR_TOKENS` in `scripts/apply-theme.mjs`, `assets/default-theme.json`, the table above, and the components that use it. The test `the default theme fills every contract token` keeps the first two in sync.

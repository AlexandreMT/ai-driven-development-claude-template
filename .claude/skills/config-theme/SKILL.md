---
name: config-theme
description: Use when writing the frontend theme (colors, fonts, radius, dark or light mode) from the kit default or from a style source (a project folder of HTML/CSS, a Figma file, a URL, an image), or when re-deriving the theme of a project already in use.
---

# Config Theme

## Overview

The target is fixed, the source is not. Every theme fills the same contract (`references/theme-contract.md`): `mode` (`dark` or `light`), `fonts.sans`/`fonts.mono` (plus optional `fonts.display`), `radius` and 32 color tokens. `scripts/apply-theme.mjs` turns a theme file in that shape into:

- the block between `/* theme:start */` and `/* theme:end */` in `<frontendAppPath>/src/app/globals.css` (inserted right after `@import "tailwindcss";` when the markers are missing);
- `<frontendAppPath>/src/app/theme.ts` (`next/font/google` loaders and `themeClassName`, used by the root layout on `<html>`).

Nothing else in the project changes. Tokens missing from the theme file keep the kit default (`assets/default-theme.json`) and are printed as `kept the kit default for: ...`. Shared components use only contract tokens, so the theme restyles every screen.

```bash
node .claude/skills/config-theme/scripts/apply-theme.mjs --theme <file> [--source-file <file with where the style came from>]
```

With `--source-file` (or `--source '<text>'`, single-quoted, for a re-derive by hand), the script also writes `.docs/design-system/style-source.md` (the source, the date, the tokens that kept the default, the re-derive command). Free text never goes into a shell command you build: write it to a file with the Write tool and pass `--source-file`.

## Default mode

No questions. From the project root:

```bash
node .claude/skills/config-theme/scripts/apply-theme.mjs --theme .claude/skills/config-theme/assets/default-theme.json
```

`/new-project` runs this itself when the theme answer is `default`.

## Source mode

`/new-project` hands this step to you (`AGENT_STEP config-theme`) when the theme answer is `source`; the source is `theme.source` in `.claude/skills/.env/skills.config.json`.

1. **Bring a local source into the project.** Style material lives in `.docs/design-system/` (with `style-source.md`), so the project keeps what its theme came from. From the project root, run:

   ```bash
   node .claude/skills/config-theme/scripts/import-source.mjs
   ```

   It reads `theme.source` from the stored answers (never from the command line). A local folder or image file outside `.docs/design-system/` is copied to `.docs/design-system/<its name>` (without `node_modules`, `.git` and `.DS_Store`; the original stays where it is) and `theme.source` becomes that project-relative path. A source that already is `.docs/design-system/` or lies inside it stays where it is (`theme.source` only gets the project-relative spelling). A folder that holds `.docs/design-system/` (`.docs`, the project root) cannot be copied into it: `ERROR ... holds .docs/design-system` means asking the user which folder or file inside it has the style. A URL, a Figma file or a text description is left as it is. The last line is `SOURCE <path>`; read the source from there. `ERROR ... already exists` means something else already has that name: ask the user whether to point `theme.source` at it or move it aside.
2. **Read the source** with the tool that fits it:
   - a folder of HTML/CSS (in `.docs/design-system/` after step 1): Read (and Grep) its stylesheets, CSS variables, Tailwind config and font imports;
   - a Figma file: the Figma MCP tools (variables, styles, a frame's design context);
   - a URL: the browser (computed styles of the body, buttons, cards, inputs, menus);
   - screenshots or images: read the image and sample the colors you see;
   - anything else described in text: ask the user only for what you cannot find.
3. **Fill the contract.** Write `.claude/skills/.env/theme.json` in the shape of `references/theme-contract.md`: pick `mode` from the source's page background, map each source color to the token whose role matches (surfaces, text on them, primary action, borders, focus ring, chart series, side panel), keep each `<token>`/`<token>-foreground` pair readable, and use Google Fonts families for `fonts`. Prefer variable fonts; for a family that is not variable, list the weights the source uses in `fonts.sansWeights` / `fonts.monoWeights` (for example `["400", "700"]`), or `next build` fails. `fonts.display` is optional (headings font); each role also accepts `<role>Styles` (`"normal"`/`"italic"`) and `<role>Axes` (such as `["opsz"]`). Leave out what the source does not give you: the script keeps the default and lists it.
4. **Apply:**

   Write the source description (where the style came from, with the `.docs/design-system/` path for a local source) with the Write tool to `.claude/skills/.env/theme-source.txt`, then run:

   ```bash
   node .claude/skills/config-theme/scripts/apply-theme.mjs --theme .claude/skills/.env/theme.json --source-file .claude/skills/.env/theme-source.txt
   ```

5. **Show it.** Start the dev servers with `npm run dev` from the project root (Bash, `run_in_background: true`; `.claude/launch.json` is rendered later in the bootstrap, so it does not exist yet), screenshot `/` and `/dashboard`, and show them to the user with the list of tokens that kept the default. Ask the user to approve; on change requests, edit `theme.json`, re-run step 4 and show again.
6. **Finish.** Stop the dev servers. When bootstrapping, after approval run `node .claude/skills/new-project/scripts/bootstrap.mjs --mark-done config-theme` in the background: it records the step and continues the bootstrap, so handle its last line as `/new-project` step 2 says. Report the tokens that kept the default.

A new kind of source changes only steps 1 and 2, never `apply-theme.mjs`.

## Re-deriving on a project in use

Same command, with the updated theme file (`.docs/design-system/style-source.md` says where the style came from, and gives the command with the source single-quoted). On a project in use, the dev servers can also be started from the configurations in `.claude/launch.json`. Only the marked block in `globals.css` and `src/app/theme.ts` change; project CSS outside the markers stays. When `globals.css` has no markers yet (a project that predates them), the script inserts the block after `@import "tailwindcss";`: then delete the old `:root` token values and the `@theme inline` color, radius and font entries that the block now owns, so they do not override it. Running `config-shared-frontend` again keeps the theme block and the project block (`/* project:start */` … `/* project:end */`) of `globals.css` and rewrites the rest from its template, so guide colors and utilities belong in the project block. `theme.ts` is formatted with the project's Prettier after it is written.

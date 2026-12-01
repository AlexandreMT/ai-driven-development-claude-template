---
name: config-i18n
description: Use when adding a language to a project that is already in use (`--add <locale>`), or re-applying the next-intl message files and locale handling in the frontend (no locale in the URL). A new project gets them from `/new-project`.
---

# Config I18n

## Overview

All UI text goes through message files (`apps/frontend/messages/<locale>.json`), even with a single language. Locale comes from the `NEXT_LOCALE` cookie; routes never carry a locale. The skill applies `next-intl` without i18n routing from the answers in `.claude/skills/.env/skills.config.json` (`locales`, `defaultLocale`, `displayName`); it fails with `<field> is not set ...; run /new-project` when one is missing.

## What it does

- Message files: an existing `messages/<locale>.json` is kept and never rewritten. When `messages/` is empty and the kit ships the locale (`pt-BR`, `en`), the kit file is copied with `metadata.title` set to the display name (JSON-escaped, and ICU-quoted: `'` doubled, `{`, `}`, `<`, `>` quoted, so next-intl prints the name as text). Any other case copies the project's `messages/en.json`, else the default locale's file, else the kit `en.json`, and flags the locale as needing translation.
- Writes `src/i18n/request.ts`, `resolve-locale.ts` and `locale.actions.ts` (`setLocale`) from the assets, and regenerates `src/i18n/locales.ts` (`LOCALES`, `DEFAULT_LOCALE`, `LOCALE_COOKIE`, `AppLocale`) and `src/i18n/messages.ts` (the `MESSAGES` registry) on every run.
- Installs `next-intl` in the frontend workspace when missing (at the range another workspace already declares, else the version in `.claude/skills/.env/version-check.json`; with neither it fails with `next-intl has no decided version; run /new-project`) and wraps the `next.config` export with `createNextIntlPlugin()` (idempotent).

## Message keys

Nested JSON with the namespaces `metadata`, `common`, `errors`, `landing`, `signIn`, `dashboard`, `shell`, `navigation` (`navigation.sections.main`, `navigation.items.<module-name>`) and `components.<camelCaseComponent>`. Code calls `useTranslations()` / `getTranslations()` without a namespace and uses full keys. `errors` holds UPPER_SNAKE keys only: every code the shared kernel emits (dotted codes such as `alias.invalid` become `ALIAS_INVALID`), every code the frontend validator uses, plus `DEFAULT_API_ERROR`, `UNKNOWN_ERROR_CODE` and `DB_ERROR`. A module that adds a navigation entry or error code adds its keys to every message file; `utils/message-files.mjs` (`setMessageIfMissing`) does it without overwriting.

## Commands

```bash
# Apply the configured locales (from the repository root)
node .claude/skills/config-i18n/scripts/apply.mjs

# Add a language to a project already in use
node .claude/skills/config-i18n/scripts/apply.mjs --add es
```

`--add` normalizes the code (`pt_br` becomes `pt-BR`), appends it to `locales` in the config, then applies. Existing message files are untouched.

## Translation step

For a locale without a kit file the script copies the base file and logs `[AI] translate messages/<locale>.json from <source>`. When you see that line (or `needs translation` in the output), translate every value of that file into the target language yourself: keep the keys, the `{placeholder}` names and the JSON structure, and use correct accents and spelling for the language.

## Language switcher

The switcher appears automatically once `LOCALES` has more than one entry; a one-language project shows none. Adding a language therefore needs no component change.

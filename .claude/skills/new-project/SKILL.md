---
name: new-project
description: Use when starting a new project from the starter kit, or resuming an interrupted `/new-project` bootstrap.
---

# New Project

## Overview

Bootstraps a TurboRepo monorepo (Next.js frontend + NestJS backend + shared kernel) from the starter kit. It asks four questions, stores the answers in `.claude/skills/.env/skills.config.json`, then runs the setup steps one by one through `scripts/bootstrap.mjs`. Finished steps are recorded in `.claude/skills/.env/bootstrap-state.json`, so an interrupted run resumes where it stopped.

Not meant to be re-run on a project that is already in use.

## Process

### 1. Collect the answers

Read the stored answers with `readProjectAnswers` (`.claude/skills/utils/project-answers.mjs`). In **one** `AskUserQuestion` round, ask only the ones that are still unanswered:

- **Project name**: then show the derived slug and the package namespace `@<slug>` and ask the user to confirm (or give a `--slug`).
- **Languages**: pt-BR, en, es, other. With more than one, ask which is the default.
- **Auth**: `jwt` (JWT/Passport plumbing) or `none`.
- **Theme**: `default`, or a style source: a project folder, Figma via MCP, a URL, an image, or other. For a source, ask where it is.

### 2. Run the bootstrap

```bash
node .claude/skills/new-project/scripts/bootstrap.mjs --name "<name>" [--slug <slug>] --locales pt-BR,en --default-locale pt-BR --auth jwt|none --theme default|source [--theme-source "<where>"]
```

The flags are merged over the stored answers and saved before any step runs. The last stdout line and the exit code tell what happened:

| Exit | Last line | Action |
|---|---|---|
| 0 | `DONE` | Go to step 4. |
| 1 | `FAILED <stepId>: <message>` | Show the failing step and the message, then stop. Fixing the cause and re-running `/new-project` resumes at that step. |
| 2 | `MISSING <fields>` or `INVALID <message>` | Ask only the missing or invalid answers, then re-run. |
| 1 | `ERROR <message>` | Internal failure unrelated to the answers (for example an unreadable file). Show the message and stop; do not ask the user about answers. |
| 3 | `AGENT_STEP <stepId>` | Do the step (step 3), then re-run. |

### 3. Agent steps

- `config-theme`: follow `.claude/skills/config-theme/SKILL.md` in source mode, using the theme source the user gave.
- `review-translations`: translate each file that the `config-i18n` log lists under `[AI]`.

After the work, run `node .claude/skills/new-project/scripts/bootstrap.mjs --mark-done <stepId>` and re-run the bootstrap as in step 2 (the stored answers are reused, so the answer flags can be omitted).

### 4. Report

On exit 0, report what was created (read `.log/skills.log`) and the next steps:

- `npm run dev` needs Docker running (Postgres).
- Edit `NAVIGATION_SECTIONS` to shape the dashboard menu.
- Use `/config-new-module` to add the first module.

Tell the user the chosen languages only set the app's UI; they do not change the language of the conversation.

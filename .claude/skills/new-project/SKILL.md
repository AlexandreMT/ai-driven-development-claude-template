---
name: new-project
description: Use when starting a new project from the starter kit, or resuming an interrupted `/new-project` bootstrap.
---

# New Project

## Overview

Bootstraps a TurboRepo monorepo (Next.js frontend + NestJS backend + shared kernel) from the starter kit. It asks four questions, stores the answers in `.claude/skills/.env/skills.config.json`, then runs the setup steps one by one through `scripts/bootstrap.mjs`. Finished steps are recorded in `.claude/skills/.env/bootstrap-state.json`, so an interrupted run resumes where it stopped.

Before anything is installed, the first step (`check-versions`) resolves the latest stable release of every package the kit will install, checks each one's `peerDependencies` against the others, and records the result in `.claude/skills/.env/version-check.json`. When releases do not work together, the bootstrap stops and the user decides; every install then uses exactly the decided versions. The table is kept, so a resumed run installs what the user approved instead of newer releases.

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
| 2 | `MISSING <fields>` or `INVALID <message>` | Ask only the missing or invalid answers, then re-run. After `--version-decision`, see step 2a. |
| 1 | `ERROR <message>` | Internal failure unrelated to the answers (for example an unreadable file). Show the message and stop; do not ask the user about answers. |
| 3 | `AGENT_STEP <stepId>` | Do the step (step 3), then re-run. |
| 4 | `DECISION check-versions` | Ask the user about each version conflict (step 2a); recording the answers continues the bootstrap. |

Before the last line, the bootstrap prints every package it keeps below its latest stable release as `name  version  (latest X)`. Show that table to the user.

### 2a. Version conflicts

Read `.claude/skills/.env/version-check.json`. Each entry in `conflicts` whose `<package>><peer>` key has no entry in `decisions` is undecided. Ask about them with `AskUserQuestion`, one question per conflict (several conflicts fit in one round, up to its question limit):

- Explain in plain words which package needs which: "`<package>` `<version>` supports `<peer>` `<peerRange>`, but the latest `<peer>` is `<peerLatest>`."
- One choice per entry in `options`, using its `label` and the exact versions in its `changes`. When `peer-compatible` exists, put it first and add "(Recommended)" to it. `force-latest` warns that the install or the build may fail.

Only the user's answers decide; never pick an option for them, even when one looks obvious. Then record every answer and continue:

```bash
node .claude/skills/new-project/scripts/bootstrap.mjs --version-decision "<package>><peer>=<optionId>" [--version-decision ...]
```

An unknown conflict or option ends with `INVALID <message>` (exit 2): re-read the file and ask again. A recorded decision is never asked again.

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

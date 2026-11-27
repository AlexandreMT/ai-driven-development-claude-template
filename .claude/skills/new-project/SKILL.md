---
name: new-project
description: Use when starting a new project from the starter kit, or resuming an interrupted `/new-project` bootstrap.
---

# New Project

## Overview

Bootstraps a TurboRepo monorepo (Next.js frontend + NestJS backend + shared kernel) from the starter kit. It asks four questions, stores the answers in `.claude/skills/.env/skills.config.json`, then runs the setup steps one by one through `scripts/bootstrap.mjs`. Finished steps are recorded in `.claude/skills/.env/bootstrap-state.json`, so an interrupted run resumes where it stopped.

The scaffolders (create-turbo, create-next-app, the Nest CLI, each at `@latest`) publish a set that works together, so what they install is never questioned. Right after they run, and before the kit installs anything, `config-project` records their packages as the project's scaffold. It then resolves every package the kit adds to its latest stable release and checks `peerDependencies` both ways inside each workspace: kit against kit, kit against scaffold, and scaffold against kit. The result goes to `.claude/skills/.env/version-check.json`. A conflict stops the bootstrap and the user decides; a decision can only move a kit package. After the decisions, the versions they changed are checked again, until nothing is left to decide. Every install then uses exactly the decided versions. The table is kept, so a resumed run installs what the user approved instead of newer releases. It is also committed with the project: skills that add a package later take the range the project already declares, then this table.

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
| 4 | `DECISION config-project` | Ask the user about each undecided version conflict (step 2a); recording the answers continues the bootstrap. |

### 2a. Version conflicts

Read `.claude/skills/.env/version-check.json`. A conflict is undecided when its key has no entry in `decisions`. Ask about all undecided ones with `AskUserQuestion`, one question per conflict (several fit in one round, up to its question limit):

- **Peer conflict** (key `<package>><peer>`): explain in plain words which package needs which: "`<package>` `<version>` supports `<peer>` `<peerRange>`, but `<peer>` is `<peerVersion>`." Name the `workspace`. A package listed in `scaffold` was installed by the template and does not move. Offer one choice per entry in `options`, with its `label` and the exact versions in its `changes`:
  - `peer-compatible` moves the peer. When it exists, put it first and add "(Recommended)".
  - `dependent-compatible` moves the package. Put it first, with "(Recommended)", when there is no `peer-compatible`.
  - `force-latest` keeps both; it warns that the install or the build may fail.
- **Choice** (key `choose:<package>`): two decisions set the same package to different versions. Say which decisions want which version (`versions`), and offer one choice per version.

Only the user's answers decide; never pick an option for them, even when one looks obvious. Then record every answer and continue:

```bash
node .claude/skills/new-project/scripts/bootstrap.mjs --version-decision "<key>=<optionId>" [--version-decision ...]
```

An unknown conflict or option ends with `INVALID <message>` (exit 2): re-read the file and ask again. A recorded decision is never asked again and cannot be changed: answering it differently ends with `INVALID` (exit 2). A new `DECISION` after the answers means the re-check found new conflicts; ask about those the same way.

Before the last line, the bootstrap prints every kit package it keeps below its latest stable release as `name  version  (latest X)`. Show that table to the user.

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

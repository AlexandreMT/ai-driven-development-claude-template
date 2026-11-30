---
name: new-project
description: Use when starting a new project from the starter kit, or resuming an interrupted `/new-project` bootstrap.
---

# New Project

## Overview

Bootstraps a TurboRepo monorepo (Next.js frontend + NestJS backend + shared kernel) from the starter kit. It asks four questions, stores the answers in `.claude/skills/.env/skills.config.json`, then runs the setup steps one by one through `scripts/bootstrap.mjs`. Finished steps are recorded in `.claude/skills/.env/bootstrap-state.json`, so an interrupted run resumes where it stopped.

The scaffolders (create-turbo, create-next-app, the Nest CLI, each at `@latest`) publish a set that works together, so what they install is never questioned. Right after they run, and before the kit installs anything, `config-project` records their packages as the project's scaffold. It then resolves every package the kit adds to its latest stable release and checks `peerDependencies` both ways inside each workspace: kit against kit, kit against scaffold, and scaffold against kit. The result goes to `.claude/skills/.env/version-check.json`. A conflict stops the bootstrap and the user decides; a decision can only move a kit package. After the decisions, the versions they changed are checked again, until nothing is left to decide. Every install then uses exactly the decided versions; a version saved in `package.json` is exact when the decided version is below its latest stable release, and `^<version>` when it is the latest. The table is kept, so a resumed run installs what the user approved instead of newer releases. It is also committed with the project: skills that add a package later take the range the project already declares, then this table.

Not meant to be re-run on a project that is already in use.

## Process

### 1. Collect the answers

Read the stored answers with `readProjectAnswers` (`.claude/skills/utils/project-answers.mjs`). In **one** `AskUserQuestion` round, ask only the ones that are still unanswered:

- **Project name**: then show the derived slug and the package namespace `@<slug>` and ask the user to confirm (or give another slug, the `slug` answer).
- **Languages**: pt-BR, en, es, other. With more than one, ask which is the default.
- **Auth**: `jwt` (JWT/Passport plumbing) or `none`.
- **Theme**: `default`, or a style source: a project folder, Figma via MCP, a URL, an image, or other. For a source, ask where it is.

### 2. Run the bootstrap

Free text (the project name, the theme source) never goes into a shell command. Write the answers with the Write tool to `.claude/skills/.env/new-project-answers.json`, using the flag names as keys (leave out what is not being answered):

```json
{ "name": "<name>", "slug": "<slug>", "locales": "pt-BR,en", "default-locale": "pt-BR", "auth": "jwt", "theme": "source", "theme-source": "<where>" }
```

Then run, with the Bash tool's `run_in_background: true` (create-next-app, the Nest CLI and the installs take longer than a foreground command may run):

```bash
node .claude/skills/new-project/scripts/bootstrap.mjs --answers-file .claude/skills/.env/new-project-answers.json
```

Wait for the notification that the command ended, then read the end of its output. Never poll it in short loops. Every later run in this skill (`--version-decision`, `--redecide`, `--mark-done`, a plain resume) is started the same way, in the background.

The answers are merged over the stored answers and saved before any step runs. An answer that a completed step already used cannot change any more: changing it ends with `INVALID <answer> cannot be changed by the bootstrap after <step>`. Tell the user, and keep the stored answer. Passing the same name again keeps a slug the user confirmed. The last stdout line and the exit code tell what happened:

| Exit | Last line | Action |
|---|---|---|
| 0 | `DONE` | Go to step 4. |
| 1 | `FAILED <stepId>: <message>` | Show the failing step and the message, then stop. Fixing the cause and re-running `/new-project` resumes at that step. For `FAILED verify` after a `force-latest` decision, see step 2a. `FAILED align-versions` means bringing the project in line with a changed decision failed (step 2a); re-running resumes it. |
| 2 | `MISSING <fields>` or `INVALID <message>` | Ask only the missing or invalid answers, write them to the answers file, then re-run. After `--version-decision` or `--redecide`, see step 2a. |
| 1 | `ERROR <message>` | Internal failure unrelated to the answers (for example an unreadable file). Show the message and stop; do not ask the user about answers. |
| 3 | `AGENT_STEP <stepId>` | Do the step (step 3), then re-run. |
| 4 | `DECISION config-project` | Ask the user about each undecided version conflict (step 2a); recording the answers continues the bootstrap. |

### 2a. Version conflicts

Read `.claude/skills/.env/version-check.json`. A conflict is undecided when its key has no entry in `decisions`. Ask about all undecided ones with `AskUserQuestion`, one question per conflict (several fit in one round, up to its question limit):

- **Peer conflict** (key `<package>><peer>`): explain in plain words which package needs which: "`<package>` `<version>` supports `<peer>` `<peerRange>`, but `<peer>` is `<peerVersion>`." Name the `workspace`. A package listed in `scaffold` was installed by the template and does not move. Offer one choice per entry in `options`, with its `label` and the exact versions in its `changes`:
  - `peer-compatible` moves the peer. When it exists, put it first and add "(Recommended)".
  - `dependent-compatible` moves the package. Put it first, with "(Recommended)", when there is no `peer-compatible`.
  - `force-latest` keeps both. Its label says it writes `legacy-peer-deps=true` to the project's root `.npmrc`, so npm installs the pair, that the build or the tests may still fail, and that the choice can be changed with `--redecide` until `verify` passes. Say that to the user.
- **Choice** (key `choose:<package>`): two decisions set the same package to different versions. Say which decisions want which version (`versions`), and offer one choice per version.

Only the user's answers decide; never pick an option for them, even when one looks obvious. Then record every answer and continue:

```bash
node .claude/skills/new-project/scripts/bootstrap.mjs --version-decision "<key>=<optionId>" [--version-decision ...]
```

An unknown conflict or option ends with `INVALID <message>` (exit 2): re-read the file and ask again. A recorded decision is never asked again, and the kit never changes one: answering it differently ends with `INVALID` (exit 2). A new `DECISION` after the answers means the re-check found new conflicts; ask about those the same way.

Only when the user asks to change a recorded decision, clear it, so the conflict is asked again:

```bash
node .claude/skills/new-project/scripts/bootstrap.mjs --redecide "<key>"
```

That works until the `verify` step has completed. It ends with `DECISION config-project` (exit 4): ask about the conflict again as above and record the answer with `--version-decision`. When `config-project` had already completed, the bootstrap then brings the project in line before it continues: it re-checks the changed versions (a new `DECISION` can follow), writes the decided versions into the `package.json` files where the kit declared them, keeps `legacy-peer-deps=true` in `.npmrc` only while some decision is `force-latest` (a line the user wrote stays), and, when anything changed, removes `package-lock.json` and every `node_modules` folder and runs one `npm install` at the root. Then it resumes at the first step that has not completed (`verify` runs again). A failure there ends with `FAILED align-versions: <message>`; re-running resumes it. After `verify` completed, `--redecide` ends with `INVALID <key> cannot be decided again: verify completed, ...` (exit 2).

When the bootstrap ends with `FAILED verify` (or `FAILED config-project`) and `decisions` in `.claude/skills/.env/version-check.json` holds a `force-latest`, tell the user that this choice keeps a peer conflict and is the likely cause, and offer to decide that conflict again. Run `--redecide` only on the user's answer, never on your own.

When `config-project` checks the versions, and again right before `DONE`, the bootstrap prints every kit package it keeps below its latest stable release as `name  version  (latest X)`. Show that table to the user.

### 3. Agent steps

- `config-theme`: follow `.claude/skills/config-theme/SKILL.md` in source mode, using the theme source the user gave.
- `review-translations`: translate each file that the `config-i18n` log lists under `[AI]`.

After the work, run `node .claude/skills/new-project/scripts/bootstrap.mjs --mark-done <stepId>` (in the background, as in step 2). It records the step and continues the bootstrap, so handle its last line as in step 2. The stored answers are reused, so no answers file is needed.

### 4. Report

On exit 0, report what was created (read `.log/skills.log`), the lines printed right before `DONE`, and the next steps:

- The versions kept below their latest release (the table), if any.
- The Postgres host port (`Postgres host port: <port>`). The bootstrap picks 5432, or the next free port when 5432 is taken, and writes it to `apps/backend/docker-compose.yml` and `DATABASE_URL`.
- When the output has `WARNING .mcp.json exists`, warn the user: the file can hold tokens, `.gitignore` keeps it out of git, and it must never be force-added.
- `npm run dev` needs Docker running (Postgres).
- Edit `NAVIGATION_SECTIONS` to shape the dashboard menu.
- Use `/config-new-module` to add the first module.

Tell the user the chosen languages only set the app's UI; they do not change the language of the conversation.

---
name: workflow-init
description: Sets up a new project, or an existing repository, on the workflow kit. Reads what an existing one already does, asks the owner who is on the team, the areas, and which kit plugins to use, writes the answers, runs wf init, and checks the result with wf doctor. Use only when someone invokes /workflow-init.
disable-model-invocation: true
---

# Set up a project on the workflow kit

Run in the new project's root, a git clone. Nothing is committed or pushed without the owner's yes.

## 1. Look first

- `git status` and `git remote -v`. If the folder is not a clone, say so and stop.
- Read what is already there: a README, a `package.json`, an `AGENTS.md` or `CLAUDE.md`, a `docs/` folder. Init keeps every file that exists, except `AGENTS.md` and `CLAUDE.md`, which the docs sync writes (below). Say which ones it will leave alone, so the owner can merge them by hand.
- For a repository with a history, read what it already does, before the kit is installed: `npx --yes --package "git+https://github.com/freeorbit/freeorbit-workflow.git#<tag>" wf init --survey`. It reads the last 50 branch names and commit subjects, the tracker refs in them, whether `AGENTS.md` and `CLAUDE.md` were written by hand, and the hook runner, and prints what each setting would be. Its answers are the recommended ones below.
- A hand-written `AGENTS.md` or `CLAUDE.md` is replaced by the kit's at the first docs sync, after a copy is kept in `docs/archive/agent-rules-<date>/`. Say so, and offer to move its rules into the kit's `wf:local` parts once init has run.
- `node --version` must be 24 or later. A missing tool is named with its install command, never installed.

## 2. Ask once

Ask with the question tool, in batches of up to four, recommending an option for each; setup has no ask page of its own yet:

- **The team.** Each person's name, GitHub handle, email, and roles: `owner`, `designer`, `developer` (or `developer:frontend`, `developer:backend`), `reviewer`. Solo is one person holding every role. A person who never touches the repo, such as a designer in a design tool, has no handle.
- **The areas.** Each part of the product that goes through the four steps alone: an id, a story prefix of two to five capitals, and a docs folder under `docs/`.
- **The parts.** One plugin, `wf`, holds them all; the answer's `plugins` names the parts to keep on, and init switches the rest off in `features`.
  - `core` always. `review` for the code review. `testdata` for synthetic test data. `e2e` for the blind end-to-end tester. `release` for versions and tags.
  - `design` for frames and the screen review, with `design.source` `html` or `png` (pictures exported from a design tool).
  - A stack (`stack-tauri-rust`, `stack-web`) only once Step 3 has chosen it; then set `app.kind` and turn `app` on in `features`.
  - `e2e` needs `testdata`, `review`, and `app`, so init refuses it before a stack is chosen: leave it out, and turn it on in `features` with `app`.
- **The agent tools.** `claude`, `opencode`, `codex`, or several, for `ai.tools`.
- **For a repository with a history**, with the survey's answer recommended:
  - **Branch names.** The kit's `<scope>/<slug>`, or the form the survey found, as `branches.pattern`.
  - **Commit subjects.** Scope first, `{scope}: `, or the project's own form around `{scope}`, as `commits.subject`.
  - **Where work is tracked.** Its statuses can be the build order's groups, as `buildOrder.groups`.
  - **Hooks.** Chain the runner the survey found, as `hooks.chain`, or none.
  - **Base branch.** The one the survey read from, such as `master`, as `"base"` in the answers when it is not `main`. With none, `wf init` takes the remote's default branch.
- **The kit's tag.** The newest release unless the owner names one.

Do not ask what the repo already answers, such as the project's name from its README.

## 3. Write the answers and run init

Write `.cache/workflow-init.json` in this shape, with `config` for any other setting:

```json
{ "project": "Atlas NX", "team": "team",
  "people": [{ "name": "Ana", "handle": "ana-gh", "email": "ana@example.com", "roles": ["owner"] }],
  "scopes": ["app", "review", "workflow"],
  "areas": [{ "id": "app", "prefix": "APP", "docs": "docs/app" }],
  "plugins": ["core", "review", "testdata", "design"],
  "kit": { "tag": "v0.21.0" },
  "config": { "design": { "source": "png" }, "ai": { "tools": ["claude"] } } }
```

A repository with a history adds what the owner chose from the survey under `config`, such as `"branches": { "pattern": "..." }, "commits": { "subject": "{scope}: " }, "hooks": { "chain": "pre-commit" }`.

Then run the kit once from its tag, before it is installed:

```bash
npx --yes --package "git+https://github.com/freeorbit/freeorbit-workflow.git#<tag>" wf init .cache/workflow-init.json
```

It prints each file it wrote or kept. A problem with the answers stops it before anything is written; fix the answers and run it again.

## 4. Install and check

1. The package install, such as `pnpm install`, installs the kit and its `prepare` script turns the branch hooks on.
2. In Claude Code: `claude plugin marketplace add "freeorbit/freeorbit-workflow#<tag>" --scope project`, then `claude plugin install wf@freeorbit-workflow --scope project`. Ask the person to restart Claude Code.
3. `npx wf doctor`. Every line is OK, or its FAIL says what to run. `npx wf doc:check` passes.

## 5. Hand over

- Tell the owner what is next: Step 1 for the first area, its stories and flows (`npx wf ready area`).
- Propose the set-up's commit on a `workflow/<slug>` branch and its pull request, with the `commit` and `pull-request` skills.
- If init or the doctor showed a gap in the kit itself, say so plainly, with the file and what broke.

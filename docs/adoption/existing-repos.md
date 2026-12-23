# An existing repository on the kit

How a project that already has a repository, with its own branch names, commit subjects, hooks, and tracker, takes up the kit, and how its team works on Windows. Written on 2026-12-08 from a read-only survey of a project that is adopting the kit. Phase 1 is built in v1.44.0, and Windows, phase 2, in v1.45.0. The rest of the kit on Windows, phase 3, is [windows.md](../platforms/windows.md), in v1.48.0. Projects made of several repositories are a separate design, in [multi-repo.md](multi-repo.md), on hold.

## Why

`/workflow-init` assumes a new repository on the kit's own conventions. A repository with a history of its own breaks on four of them, and its lead works on Windows, where the kit's core does not run.

- **Branch names.** The hooks refuse any branch not named `<scope>/<slug>`. The project names branches `<user>/<ref>-slug`, and its tools read the ref from them.
- **Commit subjects.** The `commit` and `pull-request` skills start a subject with the scope. The project starts it with a tracker's ref.
- **Hooks.** `wf hooks install` replaces `core.hooksPath`, so a `pre-commit` runner the project already uses stops running.
- **Work on a tracker.** Each item is named by the tracker's ref, which the project's CI and scripts read.
- **Windows.** The core calls `sh`, and two places check for `win32`.

## Branch names

Projects name branches their own way, and their tools read them. The pattern becomes a setting.

- **`branches.pattern`.** A regular expression with named groups: `scope`, `user`, `ref`, `slug`. The default is today's `<scope>/<slug>` rule, with the same messages.
- **A ref in a branch's name.** A branch's `ref` group names it, such as `tom/RUM-699-board-sync`; the kit reads the branch's parts and no more from it.

## Commit subjects

A project whose subjects take another form around the scope, such as `[app] the page prints on one A4 page`, sets it.

- **`commits.subject`.** The subject's lead around `{scope}`, such as `[{scope}] ` or `{scope}: `, the default. Both skills, and the branch they propose, follow it. A tracker's ref no longer leads a subject: `buildOrder.ref`, which it came from, went in v2.7.0.
- **A squash from the merge button.** A repository that merges on GitHub, with `Merge pull request #N` subjects, keeps them; the kit checks only the commits it writes.

## Hooks, chained

- **`hooks.chain`** names a hook runner the project already uses, `"pre-commit"`, `"lefthook"`, or a folder of hook scripts such as `".husky"`, which the kit's hooks run after their own check passes, with git's arguments and input.
- **Only the kit's two hooks chain**, pre-commit and pre-push. A runner's other hooks, such as commit-msg, do not run while `core.hooksPath` points at the kit.

## Chunks with an outside ref

A tracker's item is a chunk, with the kit's `CH-<n>` ID. `buildOrder.ref`, which gave a chunk a Ref column and let `wf ready`, `wf done`, `wf id`, and `wf signoffs` find a chunk by it, went in v2.7.0: no project used it, and `wf signoffs` now finds what holds a branch without it.

- **Statuses in the project's words.** `buildOrder.groups` already takes any names, so a tracker's statuses can be the build order's groups.

## The project's agent files

`wf docs sync` writes `AGENTS.md` and `CLAUDE.md` whole, keeping only what sits between `wf:local` markers. A project with long hand-written files moves its rules into those sections.

- **A backup first.** Before the first sync, `wf init` copies a hand-written `AGENTS.md` or `CLAUDE.md` (one with no `wf:local` markers) to `docs/archive/agent-rules-<date>/`, unchanged, and says so.
- **Moving the rules is a person's work,** with an agent's help: each section of the old file goes to a `wf:local` section, a workflow doc's local section, a log, or a decision. The kit does not guess.

## Codex

`ai.tools` takes `codex`. `wf ai:sync` then writes a pointer stub per kit skill into `.agents/skills/`, which Codex reads, beside `AGENTS.md`, which it already reads.

## Windows

A team member on Windows cannot run the hooks or the checks today.

- **The core on Windows.** Config, `doc:check`, `id`, the hooks under Git for Windows' shell, `check`, the ledger, and `ask` run on Windows. A `windows-latest` job in the kit's CI runs every test file, and the ledger's.
- **One shell everywhere.** A project's commands, in `check.steps`, `tracks`, the scans, and the release, run in a POSIX shell, so they mean the same on every machine: `sh` on Linux and macOS, and on Windows Git for Windows' own `sh`, found beside git, which every clone there has. Not `cmd.exe`. `WF_SH` names another.
- **Python 3** is `python3`, or on Windows the `py` launcher's, and `WF_PYTHON` names another. The ledger's scripts read and write UTF-8 with `\n` line endings whatever the locale.
- **Line endings.** Git for Windows checks text out with `\r\n`. The kit reads a project's files as `\n`, so a synced doc is still in step, and the kit's own files check out with `\n` (its `.gitattributes`), since it copies them into projects.
- **Tools.** `wf tools` finds a program by its Windows ending, such as `.exe` or `.cmd`, and does not ask for a tool only the parts that stay Linux and macOS use (Runs on `unix`).
- **The rest of the kit.** `wf app`, `screens`, `try`, and `design render` run on Windows too, since v1.48.0, as [windows.md](../platforms/windows.md) says. A tauri app is the one exception, left for later there.

## Setting up an existing repository

Since v2.30.0 `/workflow-init` asks these on the page that sets a project up ([settings-page.md](../features/settings-page.md)), which reads the repository itself and starts from what it already does. `wf init --survey` prints the same, read only, for where no page can show.

### What it reads first

For a repository that already exists, the recommended answer to each question is what it already does. A new repository gets the kit's defaults.

- **Branch names.** The last 50 branch names on the remote, through `git for-each-ref`, matched against the kit's default pattern and a few common ones, such as `<user>/<ref>-slug` and `<type>/<slug>`.
- **Commit subjects.** The last 50 on the base branch: does each start with a scope, a tracker's ref, or neither.
- **Agent files.** An `AGENTS.md` or `CLAUDE.md` with no `wf:local` markers is hand-written, so it is backed up.
- **Hooks.** A `.pre-commit-config.yaml`, a `.husky/` folder, a `lefthook.yml`, or a `core.hooksPath` already set.

### What it asks

- **Branch names.** The kit's `<scope>/<slug>`, or the pattern the read found.
- **Commit subjects.** Scope first, or ref first.
- **Hooks.** Chain the runner it found, or none.
- **Where work is tracked.** Whether chunks carry an outside ref, with its pattern, and the tracker's statuses as the build order's groups. The page does not ask it: `wf config set buildOrder.groups` sets them later.

### What it writes

- **The answers file** takes `branches`, `commits`, and `hooks.chain` under `config`, beside today's keys. `wf init` checks them before it writes anything, as it does today.
- **The skills read a setting** with `wf config <key>`, such as `wf config commits.subject`.

## Order of work

Each phase is a minor version, with an upgrade note that says nothing changes for a project that sets none of the new keys.

| Phase | What lands | Done when |
| --- | --- | --- |
| 1 | `branches.pattern`, `commits.subject`, `hooks.chain`, `buildOrder.ref`, `codex` in `ai.tools`, the agent files' backup; init reads an existing repository and asks these | An existing repository takes up the kit with its own branch names, subjects, hooks, and tracker refs |
| 2 | The core on Windows | The CI's Windows job passes |
| 3 | `wf app`, `screens`, `try`, and `design` on Windows ([windows.md](../platforms/windows.md)) | The CI's Windows job runs their tests and the smoke run |

## Keeping today's projects whole

- **The same output.** Before each release, `wf doc:check`, `wf doctor`, `wf check --list-groups`, and `wf config` run read-only in Freeorbit and Atlas NX, and their output is compared with the last release's.
- **The board and the team server do not change.** Atlas NX's monday board and team server keep their settings and their behaviour.

## Weighed and left out

- **`docs.root: "block"`.** The kit would write only its own section of `AGENTS.md` and `CLAUDE.md` and leave the rest alone. The project that asked chose the kit's files whole, with its rules moved into them, so one shape of agent file stays the only one.
- **A `ticket` track.** A fourth track, named by the tracker's ref, with no build order. The project keeps the kit's chunks instead, so a tracker's item is a chunk with a ref.
- **Taking over an outside tracker.** The board sync is one way, from the repository to a client's board. A tracker that a team runs its work from is theirs, and the kit stays out of it.

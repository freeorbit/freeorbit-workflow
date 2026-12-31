# freeorbit-workflow

The Freeorbit agent workflow as one installable Claude Code plugin, `wf`, the scripts it runs, and the same skills for OpenCode. The plan and the audit behind it are `docs/research/workflow-kit.md` and `docs/research/workflow-audit.md` in Freeorbit.

For how the plugin, the `wf` command, the docs, GitHub, the app, and the client board fit together, start with [sync/workflow/overview.md](sync/workflow/overview.md).

## Set up a project

In a clone of the project, new or not, add the plugin for Claude Code, start it, and run `/wf:workflow-init`:

```sh
claude plugin marketplace add freeorbit/freeorbit-workflow --scope project
claude plugin install wf@freeorbit-workflow --scope project
```

It asks on one page, in three steps, who is on the project, what it is made of, and which features to use, begun with what the repository shows. It then lists every file it would write, and writes them only on your yes. Without Claude Code, `wf init --ask` and `wf init --from setup` do the same ([Commands](#commands)).

## Install in a project

The same by hand, or a part of it:

1. Add the package, pinned to the latest tag, the top `## vX.Y.Z` in [CHANGELOG.md](CHANGELOG.md):

   ```sh
   pnpm add -D "freeorbit-workflow@git+https://github.com/freeorbit/freeorbit-workflow.git#vX.Y.Z"
   ```

2. Add the plugin for Claude Code, at project scope so everyone gets it:

   ```sh
   claude plugin marketplace add freeorbit/freeorbit-workflow --scope project
   claude plugin install wf@freeorbit-workflow --scope project
   ```

3. Start a committed `opencode.json` for OpenCode:

   ```json
   { "$schema": "https://opencode.ai/config.json" }
   ```

   Then run `npx wf ai:sync`, which adds the kit's skills paths and writes the OpenCode agents and commands. Turn off what the project does not use with `features` in the config, or on a page with `npx wf features --ask | npx wf ask page -`.

4. Write `.workflow/config.json`: at least `project` and `people`, with `"team": "solo"` for one person. List the project's `areas` (each with its story prefix) and `scopes` (commit and branch prefixes). Run `npx wf docs sync`: it writes `AGENTS.md` with the Who decides block, and the workflow docs. Put `<!-- wf:index words -->`, `workflow`, and `logs` marker pairs in the docs index for its kit tables. Copy `features/review/templates/threat-model.md` to the file `review.threatModel` names when the first area reaches Step 3. `npx wf docs sync` writes `docs/workflow/config.md`, every setting with what it does, its default, and why, and `.workflow/config.schema.json`, which the config names as `$schema` so an editor shows the same on hover.

5. Turn on the branch hooks: add `"prepare": "wf hooks install"` to the package's scripts, so each install runs it, and run `npx wf hooks install` once. `wf init` does both for a new project.

6. `npx wf ai:sync` also writes deny rules for secret files into the committed `.claude/settings.json` and into each OpenCode agent, from the one list in the kit's guard (`SECRET_GLOBS`: `.env`, `.env.*`, `.envrc`, keys, certificates, keystores, SSH keys, `.npmrc`, `.netrc`, `.git-credentials`, `.pgpass`, `.pypirc`, `.vault-token`, `credentials.json`, and Terraform's state and plan files), so no session or agent opens them with Read, Grep, or Glob (audit W-11). A main session's shell is not covered; SECURITY.md says what is. `npx wf ai:check` fails when one is missing.

## Guards

The plugin's PreToolUse hook keeps the blind agents (`e2e-tester`, `test-data-designer`, `screen-reader`, `code-reviewer`, `feedback-reader`) to what their prompts allow: what each may read and search, the tester's few commands, the feedback reader's one file and no other tool, and the reviewer's advisory hosts for its fetches and searches (`review.webDomains`) and the product plan it never reads. A crash in the hook blocks the call: it exits 2, which blocks on any Claude Code build, and `onFailure: block` covers a hook that never starts. Each blind agent also starts without the project's CLAUDE.md. `hooks.blindness: false` turns it off. A guard needs a logged failure or an accepted audit item behind it (W-18).

`node dev/smoke.mjs` runs a new project's first hour end to end with this checkout: init, the checks, the hooks, a question sheet, and the web driver. CI runs it on Linux, macOS, and Windows.

## Commands

| Command | What it does |
| --- | --- |
| `wf doc:find <ID, date, or heading> [path]` | Prints each entry that starts with the query |
| `wf doc:facts [status \| growth]` | Where the work stands, and what the docs cost to load |
| `wf doc:check` | Links, the index (where a folder's README row stands for the files it links), story IDs and Risk lines, chunk tables, block length, dates after today, the kinds, a chunk the branch finishes with no proof of an acceptance line, and the project's extensions. It warns, without failing, for a sentence for the client still to write or to read again, while the board shows them, a test-data file past a page, a flow area past its size or small enough for one file, an ID without its area prefix, and a rule category on no list |
| `wf choose <review \| screens \| chunk \| release \| e2e>` | A choice page's spec for one decision, from the project's own state, to pipe into `wf ask page -`: the review's depth, the screen run, the chunk to start, the release, or the area to walk |
| `wf features [check <id> \| --ask [id] \| --from <id> [--write]]` | Each feature, on or off, and why, from `features` in the config: `auto` is on, or for the board, the team server, and the screen check, follows their setting. `--ask` prints a page of the switches for `wf ask page -`, and `--from` applies its answers, with `--write`. `check` exits 0 when one is on, 1 with the reason when off, for a skill's first step, and 2 when it cannot say: an unknown feature, or a config or settings file it cannot read |
| `wf config [key]` | The project's settings over the defaults, as JSON, or one by its dotted path, such as `commits.subject`; what each does and why is in `docs/workflow/config.md` and the schema's hover |
| `wf config new [<version you had>]` | The settings that arrived after a version, for the features that are on: what each does, its default, and what it is here. With no version, those the schema last committed lacks, as right after an upgrade |
| `wf config --ask [row or setting] [--new <version you had>]` | The settings page, for `npx wf ask page -`: each feature with its switch and settings, the less common ones folded away and all of them found by a search, what each is now, its default, and what is recommended, and what will change. Opened on one row, such as `review`, or the row of a setting |
| `wf config --from settings [--starters] [--write]` | What the page's answers change, as `wf config set` says it, and with `--write` carries out. It stops where a setting was changed in the config too since the page was built |
| `wf config set <key> <value> ... [--starters] [--write]` | Changes settings in `.workflow/config.json`. It checks the keys, words, kinds of value, roles, areas, check groups, the board's names, and what each feature needs first, and says every problem at once; a dry run shows the diff. With `--write` it writes only what differs from the default, keeps the file's layout, runs every sync, and says what is left by hand. Text is written as it is and the rest as JSON, or `-` reads it from stdin. Settings that need each other go in one call. `--starters` makes the files `wf init` would have made for a feature or an area added later |
| `wf config unset <key> ... [--starters] [--write]` | Takes settings out, so they go back to the default; a key the kit does not know too, which mends a config it refuses to load |
| `wf ai:sync`, `wf ai:check` | OpenCode agents and slash commands generated from the project's and the kit's, the skill paths in `opencode.json`, and Codex's skill stubs in `.agents/skills/` |
| `wf scan full \| diff [<since>] [--light] [--performance on\|off] [--verify \| --no-verify]` | The review's scans, from `review.scans` in the config, into `.cache/review-scan`, with the scope list and the diff. A diff run finds its own start, what no run on the branch has read, unless a commit is named |
| `wf review comment --base <commit> [--post --pr <number>]` | The pull request's review comment, from the ledger against the base's: printed, or posted and then edited by the review workflow's comment job |
| `wf review check [--depth light\|deep] [--base <commit>]` | Whether a review run of `review.gates.pr`'s depth covers HEAD, read from the committed ledger; the review workflow runs it on each pull request's head, with the base's config |
| `wf review summary [--post]` | The review ledger's summary for GitHub, printed, or put on the branch `wf/review-summary` by the review summary workflow, with `review.summaryPage` on |
| `wf ledger <arguments>` | Changes the review ledger through `ledger.py`, new findings and runs in the pull request's own file; `summary` builds one page of every finding; `prune` files what closed over a week ago, and folds pull request files as old into one a week; `migrate` moves a ledger from an older layout, once; `uncopy` takes a second copy of a finding out; `own` settles its conflicts in a merge |
| `wf docs sync`, `wf docs languages` | Writes the kit's workflow docs into `docs/workflow/` and its `AGENTS.md` and `CLAUDE.md` into the root, keeping the project's parts between each `wf:local` pair and filling `{{config}}` values and the Who decides block. Rewrites the docs index's `wf:index` tables (words, workflow, logs). A feature switched off in `features` has its lines and its own docs left out. `languages` suggests `review.languages` from the project's files |
| `wf testdata <step> <area> ...` | The project's test-data steps (route, stale, covered, index, journeys, e2e-files, refresh-close), from `testdata.commands`; and the kit's own `trace [area] [--chunk <id>]` (spec rows no code names, and tests that name no row or story; a chunk's walk checks), `proof --chunk <id>` (the chunk's proof file, which `wf done chunk` writes once it passes), `sentences --chunk <id>` (what the client reads on how each line was checked, still to write or to read again, and where a try of the real thing may be written up), `review <area>` (a refresh's rules as an ask page), `drop`, `budget <area> [ids] [--check]` and `delta <area> <file>` (the designer's budgets, held by the tool), `prune <area> [--write]` (check rows no code cites, out of the spec), `rename-ids [area] [--write]` (old IDs qualified with the area's prefix), and `merge <folder>` / `fold <file> <sibling>` (fewer files, every row kept) |
| `wf id <ID> [--all]`, `wf id --clashes [--no-fetch]`, `wf id next <kind> [area] [--count <n>]`, `wf id renumber [--write]` | What an ID is, where it is defined, and each line that cites it, in docs and code; the patterns are in `docs/workflow/ids.md`. `--clashes` lists the IDs this branch adds that `main` or an open branch adds too, and `renumber` gives those new ones. `next` reserves the next ID of a kind in the counter the team shares, the ref `refs/wf/ids` on `origin`, as `wf decision add` and the others do for their own |
| `wf ask templates \| example \| page \| wait \| answers \| record \| export \| import \| live \| reply \| history \| open \| more \| fields \| model-check \| remove \| prune` | Ask pages: any number of questions on one page in the browser pane, from fifteen templates or the project's own in `.workflow/ask-templates/`, with pictures, boxes, pins, compare views, paging, bulk answers, and colour themes. `wait` blocks until the answers are sent and prints them; `record` writes "Later" answers and marked decisions to the logs; `export` makes one offline HTML file; `live` updates a status page while a step runs, `reply` answers under a question, and `history` lists every round sent; `open` opens a page, `more` adds what a person asked for more of to a question or the page, `fields <part>` lists the fields of a template, question type, or block, `model-check --chunk` checks a chunk's data models against its migrations, `remove <id>` removes a page, its answers, and its rounds, here and on the team server, and `prune` removes those answered, archived, or finished that nothing touched for `ask.keep` days, 30 by default, never one an agent waits on. The `ask-page` skill has the spec |
| `wf team serve \| invite <name> (--role <role> \| --client) [--project <key>]... [--days <n>] [--admin] \| revoke <name> \| members` | The team server, for a team working apart and its client, from a project's `teamServer`: `serve` runs it on a host (a container, from `features/team/templates/team-server/Dockerfile`), and an admin's `invite` makes a one-time sign-in link. With it, `wf ask page` publishes there too, `wait` waits on it, and `wf ask record` sends a question left for later to its role. The design and the steps to deploy it are in `docs/features/team-server.md` |
| `wf view serve [--port <n>] \| stop \| setup \| notify` | The shared `ask-pages` server: one per machine on 127.0.0.1, serving each project's `.cache/view` at its own key, with an inbox of every ask at `/`, and taking answers with a per-run token. `serve` starts or joins it, `stop` ends it, `setup` writes it into `.claude/launch.json`, and `notify` sends one desktop notification and says what to check if none shows |
| `wf design render \| check \| storyboard \| annotate` | Design frames to review PNGs (`chromium`), the frame checker at each window size, each area's storyboard, and labelled question sheets (`magick`), from `design` in the config |
| `wf app <start \| run \| stop \| ...>` | Drives the project's app, under a memory cap where systemd runs it (Linux), and as plain processes elsewhere, from `app` in the config, with the project's `app.hooks`: a Tauri app through WebKit's inspector (`app.kind` tauri), or a web app's servers and a headless Chromium through its debugging protocol (web) |
| `wf disk [--dry-run] [GB]` | Removes only the leftovers in `disk`, cheapest first, each time it runs, or only below GB free: test output, old cargo build units whole, and incremental data when space is short. The ask pages in `.cache/view` stay, but those `wf ask prune` would remove on this machine |
| `wf try [scenario \| set] [--<answer> <value> \| --no-<answer>] [--keep \| --dry-run \| --files]` | Opens the project's app for a person at a test-data scenario, in a throwaway folder: the dev command for a Tauri app, or the servers and a browser window of its own for a web app. The scenarios, sets, and questions come from the project's `app.hooks`, and it prints the command that opens the same again |
| `wf screens <--light \| --targeted \| --deep \| --sample @file \| --defer \| <screen> ... \| scope \| --sheets \| --brief \| --accept [--except] \| --check \| --gate <chunk> [--start]>` | The screen review: shoots each screen's Reach through `wf app`, beside its frame, lists what changed since the last accept, and writes briefs for the `screen-reader` agent, from `screens` in the config. A run also takes `--chunk`, `--all`, `--area`, `--force`, `--replace`, `--jobs`, `--show`, and `--stale-app`; the `screen-review` skill says when |
| `wf release <next \| check \| set \| verify \| <step>> ...` | The project's release commands, from `release.commands`, for the release skill, and any step of the project's own named there. Without `next`, the kit lists the versions that may follow from the tags |
| `wf github sync \| check \| track [--body-file <file>] \| ruleset \| labels [--write]` | The `.github` files the `github` switches turn on (the pull request template, the issue forms and their chooser, CODEOWNERS from roles, the check workflow, the track workflow, Dependabot), the board-sync workflow while `board.boardId` is set, drift, whether a pull request's body says its track, the ruleset to apply when the plan has them, and the labels the forms and `github.labels` name, made through `gh` with `--write` |
| `wf decision add <file> "<decision>" "<why>"`, `wf decision supersede <ID> [<ID> ...] <by ID>` | The decisions log, one short table per area and topic, newest on top: the next ID, the word limit, and moving each superseded row to its closed file, in date order. doc:check holds the IDs, the order, the lengths, and that every cited ID exists |
| `wf ready <quick \| chunk \| area> [chunk] [--follow-up]`, `wf done ... [--agreed] [--follow-up] [--bypass-full-check "<reason>"]` | A track's checks before work starts and before its pull request: OK, FAIL, SKIP, or BYPASS for each scripted one, then ASK lines to judge, from `tracks` in the config. A lane, such as `CH-01-fe`, also waits for the rows it waits on and runs the contract's checks from `lanes.contract`. `--follow-up` is a fix to a chunk already done, its row left in the done list. `--bypass-full-check` lets a repository admin, or the one person of a solo project, end a chunk past a full check that fails, when some tests can only run in CI: every other check still holds, and the proof file keeps who, when, and why |
| `wf tools` | What this computer has of the tables in `tools.md`, failing only for a required tool, and whether the branch hooks are on |
| `wf check [--all \| --slow] [--fresh] [--group <name>] [--list-groups] [--stream]` | The project's checks from `check.steps`, one line each with test counts; a slow step runs only with `--all` or `--slow`, a step with `paths` only when the branch changes a matching file (whatever changed with `--all`), and each output is saved under `check.logs`. `--group` runs one group, as one parallel job of the check workflow does, and `--list-groups` names each with its last time; in CI, each step's output shows as it runs. `--fresh` runs a step that passed before with the same inputs, which is otherwise not run again. The design is in `docs/features/check-groups.md` |
| `wf hooks <install \| pre-commit \| pre-push>` | Writes two shims to `.workflow/hooks/` and points `core.hooksPath` at them; they refuse a commit or push to a protected branch (`branches.protected`) and a push of a branch not named `<scope>/<slug>`, or as `branches.pattern` says, then run the runner `hooks.chain` names |
| `wf init --ask` | The page that sets a project up, for `wf ask page -`, in three steps: this project, its features, and a check. It starts from what the repository shows, and needs no install or config first |
| `wf init --from setup [--base <branch>] [--write]` | What the page's answers would write: the config, and each file written, merged, kept, replaced, or left; with `--write`, the set-up itself |
| `wf init <answers.json> [--dry-run] \| --survey [--json]` | `--survey` reads what a repository already does, read only. Otherwise it sets up a new project from the `workflow-init` skill's answers: the config, the logs, each area's first docs, the docs index, the package scripts, and the Claude Code settings, then the docs, agent settings, hooks, and the `.github` files the config turns on. It keeps every file that exists |
| `wf doctor` | Whether a project's set-up is whole: the config, the kit's pin and install, the plugin, the docs, the agent settings, the tools, the hooks, and GitHub |
| `wf question add <chunk \| none> "<question>" <needs> "<from>" [story IDs ...] [--revisit "<when>"]`, `wf question resolve <Q-ID> "<decision>"`, `wf question table`, `wf question inbox \| pull \| publish <Q-ID>` | The open questions log, one table per chunk: the next Q-ID across both logs, and moving an answered row to the resolved log with the date and the decisions it led to. `table` prints the questions this branch asked or answered, with each answer and its decision IDs, for a chunk's pull request body. doc:check holds the shape, the IDs, the roles, and that nothing ticked stays open. `--revisit` gives an untied question its trigger, which `wf doc:facts status` lists. With a team server, `inbox` lists the asks waiting on you there, and `pull` notes the answers to this branch's questions under each, and `publish` puts one question on the team server for its role |
| `wf board read [--story <ID>] [--area <id>] [--from <client>] [--since <day>] [--again]`, `wf board log [add <id> ... \| write <id> <type> "<text>" \| set <id>.<n> <outcome> \| due]`, `wf board mail <file> --from <client> [--story <ID>]`, `wf board feedback [--json \| --brief]`, `wf board drafts <file>`, `wf board reply [--again] <id>[,<id>] <Q-ID ...> \| --noted \| --answered <Q-ID> [--text <file>] [-- <id> ...]`, `wf board reply --edit <id> --text <file>`, `wf board post <ID> --text <file>` | What the client asks on the board, and the bot's replies. `read` runs Claude with no tools on the comments that wait and prints each one's points, checked: a change, fault, question, answer, approval, or information. `log add` keeps them in the feedback log, a row a point with who asked and what came of it, and adds each question to the open questions; `log` lists the rows by story, client, type, or outcome, and `log due` those finished and not closed. `mail` drafts a client's email from a saved file the same way, and never answers one on the board. `feedback` lists the comments themselves. The bot's replies go in one batch: the open questions each was logged as, or noted. The flags narrow each to a story, an area, a client in `board.clients`, or a day, and `--again` adds what was handled there. `--text` gives a reply words of its own, `--edit` puts one the bot gave in other words, and `post` puts a new comment on a story; each is checked, shown, and posted only when run again with the code it printed. `--brief` writes the comments for the blind `feedback-reader` agent and prints none of their words; `drafts` checks the agent's drafts against their shapes. The `board-feedback` skill does it all after a yes in chat. The bot signs as `board.bot.name`, Orbit by default |
| `wf board <setup [--create] \| plan \| sync>` | The stories on the client's monday.com board, one way, from `board` in the config and the token in `board.tokenEnv`: setup checks the columns, labels, and Kanban view, including an Owner column assigned by hand that sync never touches; plan lists each change; sync writes only what differs, with each story's acceptance lines in a pinned comment and its pull request from git history, and never deletes. CI runs sync on each merge, with the token in a GitHub Environment limited to `board.branch`. The design, and the steps to turn it on, are in `docs/features/board-sync.md` |
| `wf signoffs [--chunk <id>] [--bypass "<reason>"]` | The open questions that hold the branch's merge, each waiting on its Needs role: those the branch raised, those under the chunk `--chunk` names, and the `- [ ] needs <role>:` lines open in the pull request body; none in a solo project. Other chunks' questions are listed and hold nothing; with no base branch to compare and no chunk named, every chunk's count. `--bypass` lets a repository admin, one of `people`, merge past the open chunk questions with a line in the body, which counts only while gh confirms that admin |
| `wf roles [--write]` | The Who decides block from `people` and `decisions`, or write it between the `<!-- wf:roles -->` markers in `AGENTS.md` |

The review module's `structure-scan.py` is the scan for a Rust, TypeScript, JavaScript, or Python project, including tests of one shape that one table could hold; its first line names the files it measured, and a section with none of its kind says "not measured". It and `perf-scan.py` skip what `review.diffExclude` leaves out, such as `docs/**` and a project's test fixtures, which `wf scan` passes to every scan in `WF_EXCLUDE`; another stack lists its own under `review.scans.structure`. Its `direct-outdated.py` lists a Cargo workspace's direct dependencies behind the newest on crates.io, which `cargo outdated` misses for inherited ones, from `cargo metadata` on stdin; a project lists it under `review.scans.deps`.

The performance pass's scans go under `review.scans.perf`, and run only when the pass runs. The review module has three. Each writes measured facts, not findings, which the reviewer judges against the hot-paths doc:

- **`perf-scan.py`** (Rust and TypeScript, no compiler): loops that await, call the backend, or do I/O each turn; blocking work in an async fn or a sync Tauri command; whole files read into memory; timers and sleep loops. It leaves out tests and folders that do not ship, such as `tools/`.
- **`perf-clippy.py`** (Rust): Clippy's perf group and the other lints that name a cost, such as `redundant_clone`, `needless_collect`, `large_futures`, and `await_holding_lock`, with every other lint off.
- **`bundle-size.py`** (web, and a Tauri app's frontend): what the build ships by kind, raw and gzipped, the largest files, and what grew, is new, or went since the last measure, kept in `.cache/perf/`. Run the build first.

```json
"perf": [
  { "name": "perf-scan", "run": "\"$PYTHON\" -I \"$KIT/features/review/scripts/perf-scan.py\" $SCAN $FILES" },
  { "name": "perf-clippy", "run": "\"$PYTHON\" -I \"$KIT/features/review/scripts/perf-clippy.py\" $SCAN $FILES > $SCAN/perf-clippy.err 2>&1" },
  { "name": "bundle-size", "run": "pnpm build > $SCAN/build.txt 2>&1 && \"$PYTHON\" -I \"$KIT/features/review/scripts/bundle-size.py\" $SCAN dist" }
]
```

A web app can add Lighthouse CI from its own dev dependencies, such as `pnpm exec lhci autorun --upload.target=filesystem --upload.outputDir=$SCAN/lighthouse`, with its budgets in `lighthouserc`.

A project adds its own checks and status lines with `extensions` in its config: modules that export `checks(context)` and `status(context)`.

## Upgrading

Each kit version, what it changed, and what a project does to upgrade to it are in [CHANGELOG.md](CHANGELOG.md), newest first. After any upgrade, run `npx wf docs sync` and `npx wf doctor`. What the kit means to build next is in [ROADMAP.md](ROADMAP.md).

## Develop

How to report a bug, propose a change, and sign your commits is in [CONTRIBUTING.md](CONTRIBUTING.md).

The kit is laid out by feature: each one's code, commands, skills, agents, hook files, and tests in `features/<id>/`, code no feature owns in `shared/`, what `wf docs sync` writes in `sync/`, the kit's own notes in `docs/`, and its development scripts in `dev/`. [AGENTS.md](AGENTS.md) says where a file goes and what may import what, and [MAP.md](MAP.md) lists every file.

The checks to run before a pull request are in [CONTRIBUTING.md](CONTRIBUTING.md#build-and-test).

A release runs `npm run bump <version> "<title>"`, which writes `version` into `package.json`, `package-lock.json`, `.claude-plugin/marketplace.json`, and `.claude-plugin/plugin.json`, and adds the version's heading at the top of [CHANGELOG.md](CHANGELOG.md). It refuses a version that is not major.minor.patch, with an optional -pre-release, or not after the current one. Write the entry under the heading; the maintainer tags `v<version>` after the merge, and a test holds the versions equal. Projects move to it by changing the tag they pin.

# Hot paths

Where the kit spends a person's time, how large the data it touches gets, and what each path may cost. A performance review of the kit starts here, as a project's starts at the doc its `review.hotPaths` names; the kit has no `.workflow/config.json`, so [AGENTS.md](../../AGENTS.md) points here instead. The rules that follow from it are the `PERF-` rules in [performance-standards.md](../../sync/workflow/performance-standards.md). Measured on 2026-12-18.

## Budgets

What a person waits for, and the most it may take. Each budget is the median above Node's own start on the reference computer: Linux on an AMD Ryzen 7 7800X3D, Node 24.21, where Node starts in about 16 ms.

| What | Budget | How it is measured |
| --- | --- | --- |
| The guard hook, an unguarded call | 10 ms above Node's start, for an input under 100 KB. It reads no file and starts no process. | `node dev/guard-timing.mjs --runs 200`. `features/guard/test/unguarded.test.mjs` holds the no-file rule on every CI platform. |
| The guard hook, a guarded call | 20 ms above Node's start | The same script. `test/guard-timing.test.mjs` holds a loose bound on Linux, macOS, and Windows CI, against Node's start there. |
| The guard hook, a guarded Grep over a folder | 25 ms above Node's start, and 10 ms more per 1,000 files under the folder | The same script, with 300 files. The per-file part was timed once, at 3,000 and 20,000 files. |
| The git hooks, `wf hooks pre-commit` and `pre-push` | 25 ms above Node's start, with no `hooks.chain` runner | `node dev/hooks-timing.mjs --runs 200`. |

### The last measurement

`node dev/guard-timing.mjs --runs 200`, 200 runs of each case, interleaved, on the reference computer.

| Case | Median ms | p95 ms | Median above Node's start | p95 above Node's start |
| --- | --- | --- | --- | --- |
| Node's start (`node -e ""`) | 15.8 | 17.8 | | |
| Unguarded call | 21.3 | 23.5 | 5.5 | 5.7 |
| Guarded Read | 23.0 | 25.2 | 7.2 | 7.3 |
| Guarded Grep over a folder of 300 files | 32.1 | 34.6 | 16.3 | 16.7 |
| Unguarded Write of 1 MB | 26.4 | 30.2 | 10.7 | 12.3 |

A Grep over 3,000 files took 31 ms above Node's start, and over 20,000 files 108 ms: about 5 ms per 1,000 files listed.


`node dev/hooks-timing.mjs --runs 200`, on the same computer, when config moved into `features/config/`, the last of step 5's moves. When git moved into `features/git/`, the same runs were 18.7 and 16.9 ms above Node's start: the tracks, setup, docs, and config moves added about 2 ms between them, so pre-commit has about 4 ms left.

| Case | Median ms | p95 ms | Median above Node's start |
| --- | --- | --- | --- |
| Node's start (`node -e ""`) | 16.2 | 18.5 | |
| `wf hooks pre-commit` | 37.4 | 40.4 | 21.1 |
| `wf hooks pre-push`, nothing pushed | 35.8 | 38.6 | 19.6 |

## How large the data gets

What each hot path reads. The hook and the git hooks keep nothing between calls, since each is a new process; the team server keeps its pages in memory.

| Data | Typical | Largest it must handle |
| --- | --- | --- |
| The hook's input on stdin, a tool call as JSON | Under 2 KB | A Write or Edit of a large file, a few MB. Each MB adds 3 to 5 ms, in the JSON parse. |
| The project's `.workflow/config.json`, read on a guarded call | 0.5 to 20 KB; the largest seen in use is 17 KB | 100 KB |
| `features/`, listed on a guarded call | 17 folders and the registry | 30 |
| Each feature's `guard.json`, read on a guarded call | 5 files, 1 KB in all | 16 KB in all; `test/guard-timing.test.mjs` holds it |
| Files `git ls-files` lists for a guarded Grep over a folder | A few thousand | 50,000, in a large monorepo |
| The kit parts' `commands.mjs`, each imported at every `wf` start, the hooks' too | 15 files | 20; each one adds its import to every commit and push |
| `features/` at every `wf` start, the hooks' too: listed twice, by the registry for each `feature.json` and by `bin/wf.mjs` for each `commands.mjs`, and each `feature.json` read | 17 folders; 9 `feature.json` files | 30 folders; each one adds a check, or a read, to every commit and push |
| A team server's open pages, each a line in every inbox poll | Tens per project | A few hundred; the inbox keeps answered pages 30 days, and a person's view holds 30 at a time on an ask page |
| A team server's members, each looked up by name or by their kit token's hash | Tens | 200, `TEAM_LIMITS.members` |
| A team server's browser sessions, one looked up by its hash on each browser request | A few per member | 2,000: 200 members with 10 each, `TEAM_LIMITS.sessions` |
| A team server's pages answered more than 30 days ago | Most of a long-lived server's pages | Every page ever published; they stay served, but leave the inbox walk |
| The review ledger, which each `wf ledger` command and review gate reads whole | About 50 files and 500 findings, in a project of five after a month | 1,500 files and 5,000 findings. There `wf review check` took 0.5 s and `wf ledger set` 0.7 s (2026-12-30). |

## Hot paths

Each path that runs often or while a person waits. Files are globs in code spans; a light review runs the performance pass when its changes touch one.

| Path | Files | Runs | Data it touches | Budget | Rules |
| --- | --- | --- | --- | --- | --- |
| The guard hook, unguarded calls | `features/guard/guard.mjs`, `features/guard/hooks.json` | A new Node process for every Read, Grep, Glob, Bash, Edit, Write, and web call, in every session.<br>• Most calls are the main session's or an unguarded agent's. | The stdin JSON only: `main()` returns before reading a file. | 10 ms above Node's start; no file, no process | PERF-BOUND, PERF-START |
| The guard hook, guarded calls | `features/guard/guard.mjs`, `features/guard/policy.mjs`, `features/guard/program.mjs`, `features/guard/rg-types.json`, `features/*/guard.json` | Every matching tool call of the five blind agents in `GUARDED`. | The project's config, the `features/` listing, each `guard.json`.<br>• A Grep over a folder also runs `git ls-files` once for each repository in it, and once more, for what git ignores, when its glob names files or an `.ignore` or `.rgignore` there starts a line with `!`.<br>• A Grep with a type reads `rg-types.json` once. | 20 ms above Node's start; a Grep over a folder 25 ms plus 10 ms per 1,000 files | PERF-LOOP, PERF-BOUND, PERF-IPC |
| The git hooks, every commit and push | `bin/wf.mjs`, `features/*/commands.mjs`, `features/git/lib/hooks.mjs`, `features/index.mjs`, `features/config/lib/config.mjs`, `features/config/lib/refs.mjs`, `features/config/lib/types.mjs` | A new Node process for `wf hooks pre-commit` on every commit and `wf hooks pre-push` on every push, which the person waits for. | The `features/` listing and each `feature.json`, at start.<br>• The project's config, for the branch pattern.<br>• The branch name from `git branch --show-current`, or the pushed refs on stdin; then the project's own runner when `hooks.chain` names one. | 25 ms above Node's start | Each part's `commands.mjs` imports only the config and `shared/` at load, and its own code inside each command, so the hooks load nothing of the parts they do not run (PERF-START).<br>• The hooks load the config without the check of each value's kind (`soonRefused`), about 2.5 ms on a 107 KB config, 2026-12-23. |
| The team server's inbox poll | `features/team/lib/server.mjs`, `features/team/lib/server/*.mjs`, `features/ask/lib/view/serve.mjs`, `features/ask/lib/view/serve/*.mjs`, `features/ask/lib/browser/inbox.js`, `features/ask/lib/browser/page/70-asks.js` | Every 4 seconds from each member's open inbox tab, and every 5 seconds from each open ask page, for every member of a project. | Each page's inbox line, made when the page is written and kept in memory: a poll reads no file. A page of questions left for later adds each question's Q-ID, role, chunk, and a 12-hex digest of its words, at most 60 a page, and two counts, brought in and resolved; where each stands is kept in memory for its page.<br>• A page answered more than 30 days ago leaves the walk the first time a poll comes to it; a write to it brings it back. | A poll answers from memory; a line stays under 1 KB but for its later questions, about 60 bytes each | PERF-IPC, PERF-BOUND |
| The local hub's inbox poll | `features/ask/lib/view/serve.mjs`, `features/ask/lib/view/serve/inbox-list.mjs`, `features/ask/lib/browser/inbox.js`, `features/ask/lib/browser/page/70-asks.js` | Every 4 seconds from each open inbox tab, and every 5 seconds from each open ask page, on this machine. | Six stats a page of every project the hub serves: its spec, answers, live status, replies, more, and archive mark, which stamp the page's kept line; the page is read again only when a stamp changed. A page answered more than 30 days ago is still stamped until `wf ask prune` or `wf disk` removes it. | Under 10 ms for 300 pages; 8 stats a page took 4.9 to 8.1 ms at 300, on the hub's event loop | PERF-IPC, PERF-LOOP |
| An ask page's own polls, its live status and its version | `features/ask/lib/view/serve.mjs`, `features/ask/lib/view/command.mjs`, `features/ask/lib/life/live.mjs`, `features/ask/lib/life/more.mjs`, `shared/json.mjs`, `features/team/lib/server.mjs`, `features/ask/lib/browser/page/75-live.js`, `features/ask/lib/browser/page/90-build.js` | `/__ask/<key>/live/<id>` every 2.5 to 6 seconds and `/__ask/<key>/version/<id>` every 5 seconds, from each open ask page, of every person on it. | The page's spec, from memory on a team server.<br>• Its live status, the agent's replies, and its asks for more: on a team server and the local hub alike, a stat of each file, and a read and parse only when its stamp changed (`liveNow`, `repliesNow`, more.mjs, through `keptJson` in `shared/json.mjs`); what is kept is shared by every poll, so frozen. | Answers from memory, on a team server and the local hub: under 0.1 ms but for its stats, with at most 1,000 files, four a page, and 32 MB kept. Measured 8 µs for a status of 200 log lines and 600 replies, where reading both each time took 555 µs. | PERF-IPC, PERF-LOOP |
| The team server's sign-in check, on every request | `features/team/lib/store.mjs`, `features/team/lib/records.mjs`, `features/team/lib/sessions.mjs`, `features/team/lib/server/auth.mjs` | Every request but the host's health probe, the join and sign-in pages' too: a browser's with its session cookie, the kit's with its token. | The secret, hashed once (SHA-256), and found by that hash in a map kept with the sessions, or the members; only the member found is copied. | Under 0.1 ms at 2,000 sessions: measured 4 µs, where a search that hashed for each session and copied every list took 2.2 to 4.5 ms | PERF-LOOP, PERF-BOUND |
| A sign-in with a password | `features/team/lib/store.mjs`, `features/team/lib/passwords.mjs`, `features/team/lib/server/account.mjs` | Each sign-in and invite link joined, at a person's pace; a new kit token checks the password and signs in again, two. A name that is not there takes a member's time, at today's cost. | One scrypt hash (N=2^14, r=8, p=5, 16 MiB), off the event loop, on libuv's pool of 4. | About 175 ms on the reference computer, a new kit token 350; up to 4 at once take about the same, more wait their turn. Each address makes at most 10 tries a minute, and each name 60. | PERF-BOUND |

- **One decision before any read.** The unguarded branch names the agent from stdin and returns: no config, no policy, no `git`. A change that reads before that check moves every call in every session onto the guarded path's cost.
- **One listing per Grep.** A guarded Grep over a folder lists it once with `git ls-files`, and both the secret check and the plan check use that list. The one other listing is of what git ignores, and only when the glob names files or an ignore file reopens one. A third listing, or a stat per file, breaks PERF-LOOP.

## Known costs

Each cost accepted for now, with why and what would remove it. A cost listed here is not a finding unless it has grown.

- **Loading the guard's code.** An unguarded call still loads `guard.mjs` (25 KB), `policy.mjs`, and `node:child_process` before it decides, about 2.5 ms. A small entry that checks `GUARDED` and imports the rest only for a guarded call would remove it; at 2.5 ms a call it is not worth a second file.
- **Reading stdin.** Reading the input as an async stream costs about 3 ms above Node's start on its own. Reading fd 0 at once would be faster, but it is a file read, which the unguarded branch keeps out.
- **Parsing the whole input.** The unguarded branch parses all of stdin to find `agent_type`, so a large Write costs it 3 to 5 ms per MB. Finding the name without the parse would trade that for a parser of its own.
- **Reading the policies on every guarded call.** Each call is a new process, so the policies are read each time. At 1 KB in five files this costs under 2 ms; a single built file would save little.
- **Every part's commands at every start.** `bin/wf.mjs` imports each `features/*/commands.mjs` one after another before it runs any command, the git hooks' too: about 15 small files, already cached config, under 1 ms each. A table of which part owns which command, read before any import, would load only the one that runs, at the cost of a list to keep in step.
- **The review workflow on every edit.** Since v2.16.1, `review.yml` runs when a pull request is edited, as `track.yml` does, so changing the base checks it again. A title or body edit, `wf signoffs --bypass`'s too, reruns both its jobs: each clones the whole history with every file, at `fetch-depth: 0`, and installs the kit. No job can skip an edit that leaves the base alone: a skipped required check counts as passed, and `cancel-in-progress` has the edit's run cancel the push's. Edits come at a person's pace, and the check needs the whole history and its files for its merges, so the cost is the gate's.

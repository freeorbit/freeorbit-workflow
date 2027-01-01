# Overview

How the pieces of the workflow kit fit together, for a person or an agent new to a project that uses it. Each section names the doc that has the detail.

## The pieces

The kit has three parts that work on one project repo:

- **The plugin.** One, `wf`: skills, blind agents, and a guard hook for Claude Code, also shared with OpenCode. They hold the judgement: when to ask, how to review, how to draw a frame.
- **The `wf` command.** `npx wf ...`, installed as the `freeorbit-workflow` package and pinned to a tag. It holds the facts and the mechanics: checks, logs, the next ID, the app driver, GitHub files, and the client board.
- **The docs.** `wf docs sync` writes the workflow docs, this one included, into `docs/workflow/`, and `AGENTS.md` and `CLAUDE.md` into the root. The project's own parts sit between `wf:local` markers and survive each sync.

```mermaid
flowchart LR
  subgraph people ["People"]
    team["Owner, developers, designer, reviewer"]
    client["Client, a guest on the board"]
  end
  subgraph sessions ["Agent sessions: Claude Code or OpenCode"]
    skills["Skills: ask-page, commit, pull-request, code-review-ledger, screen-review, design-frames, design-test-data, e2e-test, release, board-feedback, app-testing"]
    agents["Blind agents: code-reviewer, screen-reader, test-data-designer, e2e-tester, feedback-reader"]
    guard["Guard hook, in Claude Code only: what each blind agent may read and run"]
  end
  wf["npx wf: checks, logs, IDs, app driver, screens, GitHub files, board"]
  subgraph repo ["Project repo"]
    config[".workflow/config.json"]
    rules["AGENTS.md and CLAUDE.md"]
    docs["docs: areas, workflow, log, design"]
    code["App code and test data"]
  end
  subgraph outside ["Outside the repo"]
    github["GitHub: pull requests, rulesets, CI"]
    app["The app under test: web servers and Chromium, or Tauri"]
    board["monday.com client board"]
  end
  team -- "chat, answers, yes or no" --> sessions
  skills --> wf
  agents -. guarded by .-> guard
  wf -- "reads and writes" --> repo
  wf -- "github sync, PRs" --> github
  wf -- "app, screens, try" --> app
  github -- "board-sync on merge to main" --> board
  client -- "comments" --> board
  board -- "wf board feedback" --> wf
```

- `.workflow/config.json` drives everything. `npx wf config` prints the project's settings over the kit's defaults, or one with `npx wf config <key>`, and [config.md](config.md) says what each does, its default, and why.
- Change a setting with `npx wf config set <key> <value>`, which checks it and shows the diff, then again with `--write`. It keeps the file's layout, brings the docs, agent files, and GitHub files in step, and says what is left by hand. `npx wf config unset <key>` goes back to the default.
- After a kit upgrade, `npx wf docs sync` says which settings are new to the project, and `npx wf config new <version>` says what each does.
- To look through the features and every setting, search them, or change several, ask on a page: `npx wf config --ask | npx wf ask page -`, then `npx wf config --from settings`, and again with `--write`. The `workflow-config` skill does it, and suggests what fits the project.
- The skills call `wf` for anything that can be counted or checked, so a model judges facts instead of re-deriving them.
- A blind agent sees only what its prompt allows, so its finding is not shaped by the code or the frame it checks. In Claude Code the guard hook enforces that; OpenCode runs no hooks, so there its prompt is the limit.

## The plugin and its features

One Claude Code plugin, `wf`, holds every skill, blind agent, and the guard; each skill is `/wf:<skill>`. A project turns off what it does not use with `features` in `.workflow/config.json`, as `npx wf features` shows.

| Feature | What it adds | Detail |
| --- | --- | --- |
| Always on | The guard, ask pages, and the commit, pull-request, doc-find, handoff, handoff-resume, workflow-config, workflow-init, workflow-doctor, and ask-page skills | [ai-tools.md](ai-tools.md), [branches.md](branches.md) |
| review | The `code-review-ledger` skill and the read-only `code-reviewer` agent, with the findings ledger | [code-standards.md](code-standards.md), [performance-standards.md](performance-standards.md), [data-standards.md](data-standards.md) <!-- wf:feature review --> |
| design, screens | Frames as HTML or exported PNG, their review pictures, and the screen review with the `screen-reader` agent | [four-steps.md](four-steps.md#step-2-design-frames) <!-- wf:feature design --> |
| testdata | The `test-data-designer` agent and a seeded generator, so development never uses real personal data | [test-data-process.md](test-data-process.md) <!-- wf:feature testdata --> |
| e2e | The `e2e-tester` agent, which follows the stories through the running app | [test-data-process.md](test-data-process.md) <!-- wf:feature e2e --> <!-- wf:feature testdata --> |
| app | How `wf app` drives a web app, with the `web-app-testing` skill, or a Tauri and Rust app, with `app-testing` and `disk-check` for Rust build leftovers | [tools.md](tools.md) <!-- wf:feature app --> |
| release | The release skill and the project's release commands | [releasing.md](releasing.md) <!-- wf:feature release --> |
| team, board | The team server, and the client's board with the `board-feedback` skill and `feedback-reader` agent | [asking.md](asking.md) |

## An area's four steps

Each area of the product goes through the four steps on its own. A later step can send the work back to Step 2.

```mermaid
flowchart LR
  stories["Step 1: stories and flows"] --> frames["Step 2: design frames"]
  frames --> arch["Step 3: architecture, chunks, threat model"]
  arch --> build["Step 4: build, chunk by chunk"]
  build -. a frame or story changes .-> frames
```

- Step 1 writes the area's `user-stories.md` and `user-flows.md`. No screens and no stack yet.
- Step 2 draws a frame for each screen and lists it in `screens.md`, with the stories it shows and the Reach that opens it in the app.
- Step 3 picks the stack, answers the open questions, and adds the area's chunks to the build order.
- Step 4 builds the chunks in that order. The detail is in [four-steps.md](four-steps.md) and [build-order.md](build-order.md).

## A chunk, from start to client

A chunk is a few whole stories, built, checked, reviewed, and merged together. Smaller changes take the quick track, and a new area takes the area track, as in [four-steps.md](four-steps.md#tracks).

```mermaid
flowchart TD
  start["Chunk start: wf ready chunk, wf doc:facts status, screens gate"] --> ask["Ask each open question once, to the role that owns it"]
  ask --> build["Build on an area/slug branch, with synthetic test data"]
  build --> check["Chunk end: wf check --all"]
  check --> review["code-review-ledger: scans, code-reviewer, reviewer's verdicts"]
  review --> screens["screen-review: wf screens, screen-reader, wf screens --accept"]
  screens --> done["wf done chunk: ledger, screen gate, sign-offs"]
  done --> pr["Commit and pull request, on a person's yes"]
  pr --> merge["Squash-merge to main, on the owner's yes"]
  merge --> sync["board-sync workflow: wf board sync"]
  sync --> clientBoard["Client board: stories, Build status, acceptance, delivery note, frames, built screens"]
```

- Nothing is committed to `main`. The branch hooks from `wf hooks install` refuse it, and the ruleset from `wf github ruleset` backs that up.
- `wf signoffs` keeps a merge waiting while a question under the chunk's heading, or one the branch raised, has no answer from its role.
- The chunk's row moves to the done list with a "For the client" sentence, which the board posts once its stories are built.

<!-- wf:feature board -->
## The client board

The board shows the stories one way, from the repo to monday.com. The repo stays the source of truth, and the client's say comes back as rows of the feedback log, with an open question where the team must decide.

```mermaid
flowchart LR
  repoDocs["Stories, done list, screens.md, built pictures"] --> boardSync["wf board sync, from CI"]
  boardSync --> item["One item per story"]
  item --> comment["The client comments"]
  comment --> feedback["wf board read"]
  feedback --> triage["board-feedback skill: a row in feedback.md, and a Q-ID for a question"]
  triage --> reply["wf board reply: Orbit says it was logged, or answers in words a person approved"]
  triage --> repoDocs
```

- `/board-feedback` reads every comment that waits, or one story's, area's, client's, or day's when it is named, and `/board-feedback again <story or area>` those already handled there. It can also post a written answer or a new comment, once a person says yes to the exact words, take in a client's email from a file, and list what is built and not yet told.
- Build status is the repo's, and the last label is Built. Client review belongs to the people and is never synced.
- The token is a person's own. CI reads it from the `board` GitHub Environment, limited to `main`, and a local run reads it from the environment or a gitignored `.env`.
- `board.show` switches each extra on or off: delivery notes, frames, built screens, and client questions.
<!-- /wf:feature board -->

## Where things are kept

| What | Where |
| --- | --- |
| Settings | `.workflow/config.json`, and its schema beside it |
| Rules every chat follows | `AGENTS.md`, with the Who decides block from `people` and `decisions` |
| An area's stories, flows, screen list, and architecture | The area's folder, from `areas` in the config |
| Plans, for work that is not a story | The area's `plans/` folder, or `docs/plans/` for one of no one area, through `wf plan` |
| Runbooks, and the record of each run | `docs/runbooks/`; a script's own guide stays beside the script |
| Frames and their pictures | `design.frames` and `design.review`; accepted built screens in `design.built` |
| Where the work stands | `docs/log/build-order.md` and the done list, through `wf doc:facts status` |
| Agreed decisions | `docs/log/decisions/`, through `wf decision add` |
| Open questions | `docs/log/open-questions.md`, one table per chunk, through `wf question add` |
| What the client asked for, and what came of it | `docs/log/feedback.md`, one table per story, through `wf board log` <!-- wf:feature board --> |
| Review findings | The findings ledger, through `wf ledger` <!-- wf:feature review --> |
| Issues hit and their fixes | `docs/log/troubleshooting.md` |
| Synthetic test data | The area's `test-data/` folder and the generator in `testdata.dir` <!-- wf:feature testdata --> |

## Commands by moment

| Moment | Commands |
| --- | --- |
| Setting up | `wf init`, `wf doctor`, `wf tools`, `wf hooks install`, `wf docs sync`, `wf ai:sync`, `wf github sync`, `wf features` |
| Finding things | `wf doc:find`, `wf doc:facts`, `wf config`, `wf roles`, `wf choose` |
| Starting work | `wf ready <track>`, `wf plan`, `wf screens --gate`, `wf question add`, `wf decision add` |
| Building | `wf app`, `wf try`, `wf testdata`, `wf design render`, `wf check` |
| Ending a chunk | `wf scan`, `wf ledger`, `wf screens`, `wf done <track>`, `wf evidence`, `wf signoffs` |
| Releasing | `wf release` <!-- wf:feature release --> |
| The client board | `wf board setup`, `wf board plan`, `wf board sync`, `wf board read`, `wf board log`, `wf board reply`, `wf board post` <!-- wf:feature board --> |

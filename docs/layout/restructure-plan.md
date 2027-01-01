# The plan: feature switches, one plugin, a layout by feature

Every step from today's kit to the one in [project-structure.md](project-structure.md), in order, with what each pull request holds and when it is done. The why is in that proposal and in [feature-switches.md](feature-switches.md); this file is the what and when. Written on 2026-12-17 at v1.59.1.

## Decided

What the proposal left open, as decided on 2026-12-17.

| Question | Decision |
| --- | --- |
| Switch approach | The feature registry, option B of feature-switches.md |
| One plugin or several | One plugin, `wf`: skills are `/wf:<skill>`, the key `wf@freeorbit-workflow` |
| Layout | A: by feature, with the repository root as the plugin |
| Feature IDs | The folder names: `review`, `testdata`, `design`, `screens`, `app`, `e2e`, `release`, `team`, `board`; `ask` was one until step 5 made it always on (row 10) |
| Where to start | The registry, on today's layout |
| Ideas to build | The version bump script, the `wf features` page, and contracts as files, after research |
| The two app skills | Kept apart: see [The app skills stay two](#the-app-skills-stay-two) |
| `hooks.blindness` | Stays a config key: a project may still turn the guard off |
| An off feature's doc blocks | Dropped, with no line in their place |

## Still open

Each is settled in the step named, before its pull request opens.

1. **Tests' place.** Settled on 2026-12-18: beside the code they test, `shared/test/` and then `features/<id>/test/`; test files are listed in MAP.md by name, with no purpose line of their own.
2. **Choose pages.** Settled on 2026-12-18: in each feature's `choose.mjs`, which moves with it; `plural`, the one helper they shared, is in `shared/words.mjs`.
3. **Release kinds.** Settled on 2026-12-18: the one-plugin release is v2.0.0.

## The order

Each step is one release or more, and the tests pass after each. A step's pull requests land in order; the bump script and the contracts research can land at any time.

```mermaid
flowchart LR
  P0["0. Proposal<br>#227"] --> S1["1. Registry"]
  S1 --> S2["2. wf features page"]
  S1 --> S3["3. One plugin"]
  S3 --> S4["4. shared/ and the map"]
  S4 --> S5["5. Feature moves"]
  S5 --> S6["6. Close"]
  B["Bump script"] -.-> S1
  C1["Contracts research"] -.-> C2["Contracts built"]
  S5 --> C2
```

## 0. The proposal

- **Pull request.** #227: project-structure.md and this plan.
- **Done when.** Merged; the roadmap's feature-switches entry points here.

## Any time: the version bump script

The smallest piece, and every later release uses it. In pull request #228.

- **What.** `npm run bump <version>` writes `version` in `package.json`, `.claude-plugin/marketplace.json`, and every `plugin.json`, and adds `## v<version>` at the top of CHANGELOG.md when it is not there.
  - It refuses a version that is not semver, or not after the current one, and prints each file it changed.
  - The test that holds the versions equal stays; it now also runs the script on a copy.
- **Where.** `dev/bump.mjs`, `scripts/bump.mjs` until step 6. The README's Develop section and CONTRIBUTING name it.
- **Release.** None: it changes nothing a project sees.

## 1. The registry

Feature-switches' phase 1, on today's layout. After it, each feature has a switch every tool reads, and an upgrade changes nothing until a switch is set. Three pull requests.

### 1A. The registry and the switch

- **Registry.** `lib/features.mjs` lists each feature: its ID, a one-line summary, what it requires, and its parts: commands, docs, doc blocks, gates, doc:check groups, skills, agents, and config keys.
- **Config.** `features` in `.workflow/config.json`, each `"auto"`, `"on"`, or `"off"`, with its defaults, descriptions, and schema entry. Words, not `true` and `false`, so a switch is one of the config's choices like any other. `auto` is on when its plugin is enabled, or for `board`, `team`, and `screens` when their config is set.
- **Commands.** `wf features` prints each feature, on or off, and why. `wf features check <id>` exits 0 when on and 1 with the reason when off, for skills to call.
- **Doctor.** Fails a feature that is on while one it requires is off, and lists the features that are off.
- **Registry test.** Fails any `wf` command, kit doc, skill, agent, or gate that belongs to no feature or to two, with a short list for the always-on parts.

### 1B. Docs follow the switch

- **Blocks.** Kit docs mark a feature's lines with `<!-- wf:feature <id> -->` and `<!-- /wf:feature <id> -->`: AGENTS.md's chunk-end and picture lines, four-steps, overview, tools, writing-docs, and asking.
- **Sync.** `wf docs sync` keeps a block when its feature is on and drops it when off, and removes the marker lines as it writes. Each doc keeps its header path.
- **Whole docs.** A doc one feature owns is written only when it is on. `docs.synced` stays as a project's own narrowing, applied after the registry.
- **Data.** Turning a feature off removes no data. A doc it owned is removed only when it has no `wf:local` parts; otherwise sync keeps it and says so.
- **Test.** A project with every feature on syncs byte for byte the docs it gets today.

### 1C. Commands, gates, skills, and agent files follow the switch

- **Commands.** `wf scan`, `ledger`, `testdata`, `design`, `screens`, `app`, `try`, `release`, `ask`, `team`, `board`, and their `choose` pages refuse with the reason when their feature is off.
- **Gates.** `reviewed`, `checksProven`, and `screenGate` skip with the reason (since v2.44.0, `linesProven` stands in for `checksProven`); doc:check's frame, test-data, and board checks skip.
- **Skills.** Each skill of a switchable feature starts with `npx wf features check <id>`, and stops with the reason when it is off.
- **ai:sync.** OpenCode and Codex get only the skills of features that are on.
- **Off with open items.** The doctor warns for a feature turned off with open items, such as an open ledger finding or an unanswered ask page.
- **Combinations.** Tests for each feature off alone, all off, all on, and each requires edge.
- **Release.** A minor version. Its changelog says nothing changes until a switch is set, and what a project with a plugin already off sees after `wf docs sync`.

## 2. The `wf features` page

Needs step 1, and `ask` on.

- **What.** `wf features --ask` prints a page's spec, for `wf ask page -`: one grid, a row per feature with its summary and what it requires, and a column each for auto, on, and off.
- **Answers.** `wf features --from <id> --write`, after the wait, writes `features` into `.workflow/config.json`, then runs `wf docs sync` and `wf ai:sync`, and prints what changed, as `wf testdata drop --from` applies a page.
- **Checks.** A pick that breaks a requires edge is named and not written; each row says what the feature needs.
- **Release.** A minor version.

## 3. One plugin

The `wf` plugin, still on today's folders: `plugin.json` lists each `plugins/<name>/skills` folder and each agent file, so no skill moves yet.

- **Marketplace.** One entry, `wf`, with `"source": "./"`, and `.claude-plugin/plugin.json` at the root. The 8 `plugins/*/.claude-plugin/` manifests go.
- **The CLI stays in `bin/`.** Decided on 2026-12-18: a root plugin's `bin/` goes on Claude's Bash PATH, but the file is `wf.mjs`, so no second `wf` shadows `npx wf`; and every project's `.claude/launch.json` runs `bin/wf.mjs` for the ask-pages server, which a move would break.
- **The deny rules.** Since 1C, `wf ai:sync` writes `Skill(<plugin>:<skill>)` for each off feature's skills; with one plugin they become `Skill(wf:<skill>)`, and the old ones are taken out.
- **Upgrade.** `wf ai:sync` replaces the 8 `<plugin>@freeorbit-workflow` keys in `enabledPlugins` with `wf@freeorbit-workflow`, and writes an explicit `features` value for each feature from the plugins that were on.
  - After this, `auto` means on, or for `board`, `team`, and `screens`, on when their config is set.
- **Kit.** `wf init`'s plugin answer becomes the features answer; the doctor checks the one plugin; the README's install shrinks to one line; overview.md, CONTRIBUTING, and SECURITY name the new paths.
- **Tests.** A plugin-manifest test holds `plugin.json`'s lists to the skill folders and agent files; `claude plugin validate .` runs in CI as now.
- **Release.** Breaking: every skill is `/wf:<skill>`. The changelog gives the install line, and says `wf ai:sync` rewrites the settings.

## 4. `shared/` and the map

- **`shared/`.** `process`, `shell`, `files`, `lock`, `html`, `windows`, and `lib/browser/` move, with their tests.
- **Header lines.** Every code file starts with one comment line saying what it does; most `lib/` files already do. A test fails a file without one.
- **MAP.md.** `npm run map` writes every file and its line, by folder. A test fails a stale map.
- **The kit's AGENTS.md.** The layout rule, the import rule, the checks to run, and where things go; `CLAUDE.md` is `@AGENTS.md`.
- **Import rule.** A test lists imports that break it, as a warning for now: `shared/` imports no feature, and a feature imports only `shared/`, the always-on parts, and what it requires.
- **Strays.** `views.json` goes.
- **Release.** None, or a patch if a path a project sees moved.

## 5. Feature moves

One feature per pull request, leaves first, each on a quiet `main`, with no open branch touching that feature.

- **The move script.** `node dev/move.mjs <from> <to> ... --write` runs `git mv` and rewrites every import that names a moved path, and lists each other mention, such as a path joined from parts, for a person to fix. By hand after it: the feature's skills folder and agents in `.claude-plugin/plugin.json`, which a test holds to the folders.
- **Each move adds** `feature.json`, its entry taken out of the registry's inline list (then `lib/features.mjs`), and its hook-point files as it needs them: `commands.mjs`, `choose.mjs`, then `gates.mjs`, `docchecks.mjs`, `doctor.mjs`, `asks.mjs`, `guard.json`.
- **Found from the folder.** `features/index.mjs` reads each `features/*/feature.json`, `bin/wf.mjs` takes in each `commands.mjs`, and `wf choose` each `choose.mjs` by the feature's id, so a move edits none of them.

| Order | Feature | Notes |
| --- | --- | --- |
| 1 | release | done: `feature.json`, `commands.mjs`, `choose.mjs`, `lib/`, `skills/`, `test/`; the move script is `scripts/move.mjs`, from step 4, now `dev/move.mjs` |
| 2 | e2e | done: `feature.json`, `choose.mjs`, `skills/`, `agents/`; its contract with the review ledger is noted for the contracts work |
| 3 | team | done: `feature.json`, `commands.mjs`, `lib/`, `templates/team-server/`, `test/`; the image is built from `features/team/templates/team-server/Dockerfile` |
| 4 | board | done: `feature.json`, `commands.mjs`, `lib/`, `skills/board-feedback/`, `agents/feedback-reader.md`, `test/` with its fixtures; feedback-reader's guard policy moves with step 11, as e2e-tester's does |
| 5 | testdata | done: `feature.json`, `commands.mjs`, `lib/`, `skills/`, `agents/`, `test/`; its docs stay in `docs/workflow/` until step 13, and test-data-designer's guard policy moves with step 11 |
| 6 | design | done: `feature.json`, `commands.mjs`, `lib/`, `skills/design-frames/`, `test/`. `annotate-kinds.json` and its reader went to `shared/` as `shared/kinds.mjs`, since design's sheets and the ask pages' pins both use the kinds and neither feature requires the other; `shared/browser/headless.mjs` stays shared, since ask's and team's browser tests open Chromium through it. Its screens tests went to `test/screens-pictures.test.mjs`, and on with screens to `features/screens/test/pictures.test.mjs`. Its `feature.json` names no config key: `design.base` and `design.browser` serve always-on parts, so the `design` key stays with them until they move |
| 7 | screens | done: `feature.json`, `commands.mjs`, `choose.mjs`, `lib/`, `skills/screen-review/`, `agents/screen-reader.md`, `test/`. The screen list's parser, `lib/screens/list.mjs`, went to the always-on `lib/docs/screens.mjs`, since design, board, ask's chunk page, and screens all read `screens.md`; that ends design's import of screens. screen-reader's guard policy moves with step 11 |
| 8 | app | done: `feature.json`, `commands.mjs`, `lib/` with `try/`, `disk.mjs`, and `settle.mjs` from `shared/browser/`, `skills/` with both stacks' skills, `test/` with its web-app fixture; `plugins/stack-*` are gone, and `strayArgs` went to `shared/process.mjs` for `wf disk`. Left for later: `wf disk` keeps and prunes ask pages through ask's store and prune, a crossing step 10 settles, by an always-on list of what ask keeps or by app requiring ask. Then `lib/` grouped its 17 files beside `try/`: `page/` holds what reads and acts on the app's page (`page.mjs`, `inspector.mjs`, `input.mjs`, `keys.mjs`, `clickTarget.mjs`, `steps.mjs`, `stitch.mjs`, `settle.mjs`), `units/` what starts, holds, and stops the app's processes (`start.mjs`, `runner.mjs`, `supervisor.mjs`, `holder.mjs`, `beat.mjs`, `cause.mjs`), and `driver.mjs`, `appsettings.mjs`, and `disk.mjs` stay at the top |
| 9 | review | done: `feature.json`, `commands.mjs` with `scan` and `ledger`, `choose.mjs`, `lib/` with `review.mjs` and `languages.mjs`, `scripts/` with the Python scanners and their tests, `skills/`, `agents/`, `templates/` with the threat-model and hot-paths templates, `test/`. A project's scans name the scanners by path, so `wf scan` reads `$KIT/plugins/review/scripts/` as `$KIT/features/review/scripts/` and `wf ai:sync` rewrites it in the config, until 3.0; `wf docs languages` needs review on. code-reviewer's guard policy moves with step 11 |
| 10 | ask | done, as an always-on part: `commands.mjs` with `ask`, `view`, and `choose`, `lib/` with `browser/`, `view/`, and `choose/`, `skills/ask-page/`, `test/`, and no `feature.json`. Every choice page, the features page, the doctor, init, design's sheets, and `wf disk` use ask pages, so ask is no longer a switch: its parts are in `ALWAYS_ON`, `features.ask` is a retired key, and `wf features check ask` says it is always on; 2.1.1 then dropped the retired key, so a config that sets it is refused. That settles the crossings into ask, `wf disk`'s among them |
| 11 | guard | done, as an always-on part: `features/guard/` holds `guard.mjs`, `hooks.json`, and `test/`, with no `feature.json`. Each blind agent's policy is in its feature's `guard.json`, with `{areas}/`, `{config <key>}`, `{config <key> or <default>}`, `{plan}`, and `{config <key> or WEB_DOMAINS}` for what comes from the config, read by `policy.mjs`; `GUARDED` stays in the guard, so a call is judged before anything is read and a policy gone or broken blocks the agent. `FEEDBACK_FILE` went to board |
| 12 | git, checks, tracks, setup | the always-on parts, one pull request each, with no `feature.json`. git done: `features/git/` holds `commands.mjs` with `github` and `hooks`, `lib/` with `refs.mjs`, `hooks.mjs`, and the three `github*.mjs`, `skills/` with commit, pull-request, handoff, and handoff-resume, and `test/`. checks done: `features/checks/` holds `commands.mjs` with `check`, `lib/` with `checks.mjs`, `checkgroups.mjs`, and `checkpass.mjs`, and `test/`; no release, as no path a project sees moved. `extensions.mjs` stays in `lib/` for docs, row 13, since only doc:check and doc:facts load it. tracks done: `features/tracks/` holds `commands.mjs` with `ready`, `done`, and `signoffs`, `lib/` with `tracks.mjs` and `signoffs.mjs`, and `test/`; no release. `lanes.mjs` stays in `lib/` for docs, row 13: it is the build order's chunk IDs and lane rules, and the docs code imports it, so in tracks it would make docs, which every part imports, import tracks. Tracks' `changedFiles` went to git as `branchChanges` in `features/git/lib/changes.mjs`, which checks uses too. setup done: `features/setup/` holds `commands.mjs` with `ai:sync`, `ai:check`, `init`, `doctor`, and `tools`, `lib/` with the six setup modules, `skills/` with workflow-init and workflow-doctor, and `test/` with its Claude Code fixtures; `KIT_ROOT` went to `shared/kit.mjs`, since every part finds the kit's files from it; and the doc-find skill's evals, which nothing ran, are gone. Row 12 is done |
| 13 | docs, config | last, since every other part imports them; one pull request each, with no `feature.json`. docs done: `features/docs/` holds `commands.mjs` with `doc:find`, `doc:facts`, `doc:check`, `docs`, `id`, `decision`, and `question`, `lib/` with the docs code, `lanes.mjs`, and `extensions.mjs`, `lib/sync/` with `wf docs sync`, `lib/logs/` with the questions and decisions logs, `lib/ids/` with IDs, `wf id`, and the ID clash check, `skills/doc-find/`, and `test/` with its questions fixtures; doc:check's tests left config's test for `test/check.test.mjs`. With doc-find, `plugins/` holds nothing the kit ships: the package and the team server's image no longer copy it. config done: `features/config/` holds `commands.mjs` with `config`, `roles`, and `features`, and `lib/` with the config, its defaults, descriptions, and reference doc (`doc.mjs`), the roles, the switches, and the features page; the registry is `features/index.mjs`, and `platform.mjs`, which reads only `shared/`, went to `shared/`. With config, `bin/wf.mjs` holds no command, and `lib/` holds only ask's style placeholder; the team server's image no longer copies it. The placeholder went in v2.1.8, earlier than 3.0, since no project ran a 2.x kit yet, and `lib/` with it |

## 6. Close

Done in v2.2.0: no import crosses from one feature into another it does not require, and `test/layout.test.mjs` fails one that does: the `.env` token reader went to `shared/`, `repoUrl` to git, the built pictures' paths to docs' screen list, and language detection to docs; every other call goes through a feature's hook file (`docchecks.mjs`, `gates.mjs`, `doctor.mjs`, `asks.mjs`), which the registry's `hook()` gives only while the feature is on. `scripts/` is `dev/`, the two top-level templates are docs' own, the synced docs are in `sync/` (their first line still names `docs/<group>/`, so a project's docs do not change with the folder), and the kit's notes in `docs/` are sorted by what they are about. README, CONTRIBUTING, and AGENTS.md name the layout, and the roadmap entry is closed.

- **Rules fail.** The import rule and the owner rule turn from warnings into failures.
- **Last moves.** Synced docs to `sync/`, `scripts/` to `dev/`; `templates/` goes, as `lib/` and `plugins/` did in step 5.
- **Docs.** README, CONTRIBUTING, overview.md, and the issues skill name the new layout; the roadmap entry closes.
- **Release.** A minor version, or none if no project-facing path moved.

## Contracts

Where one feature reads another's output, the format becomes a written contract. Research comes first, so no contract ever limits what a feature can pass.

### C1. Research

A design note, `docs/features/contracts.md`, before any code.

- **Inventory.** Every place one feature reads another's output: e2e drafts into the review ledger, the screen check reading review coverage, the board reading screen lists and built pictures, test-data journeys read by e2e, ask pages published to the team server, and choose specs read by ask.
- **What to learn.** How others keep such formats open: JSON Schema with open content, the tolerant reader, versioned envelopes, extension fields, and consumer-driven contract tests.
- **Rules to settle.** A contract states the least a reader needs and never forbids more; a writer may add fields freely; only removing or changing a field's meaning is breaking.
- **Done when.** The note proposes the shape, the versioning, and the test, with each flow's contract sketched.

### C2. Build

After the features involved have moved, so each contract sits with its owner.

- **Where.** `features/<owner>/contract.mjs`: the schema, a reader that keeps unknown fields, and a version.
- **Tests.** A writer's output passes the reader's contract, in each pair's tests.

## The app skills stay two

`app-testing`, for Tauri, and `web-app-testing` stay separate skills in the `app` feature, rather than merging into one.

- **Both at once.** A Tauri app's front-end can run in a browser from its dev server, and the web driver is the one that sends keys, which WebKit's inspector cannot.
- **Two apps.** A repository may hold a desktop app and a web app. `app.kind` takes one value today; a list is a later change, outside this plan.
- **Under the switch.** Each skill stops with the reason when `app.kind` does not name its kind.

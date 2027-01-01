# One plugin, and a layout by feature

A proposal: merge the kit's 8 plugins into one, and lay the repository out so each feature's parts sit in one folder. It builds on [feature-switches.md](feature-switches.md) and assumes its option B, the feature registry. Written on 2026-12-17 at v1.59.1; nothing here is built yet.

## The short answer

- **One plugin: yes.** Once the registry switches each feature, plugins are a second, coarser switch that disagrees with it. One plugin leaves one switch, one install line, and 3 version files instead of 10.
- **The cost.** Claude Code cannot unload one skill of an installed plugin, so an off feature's skills stay listed. A deny rule per skill, written by `wf ai:sync`, and a first step in each skill cover it.
- **The layout: by feature.** `features/<id>/` holds a feature's code, commands, skills, agents, guard policy, scripts, templates, and tests. `shared/` holds code that knows no feature. `sync/` holds what `wf docs sync` writes into a project.
- **The map.** Every file starts with a one-line comment saying what it does, and `MAP.md` lists them, generated and held by a test.
- **The spike passed.** On 2026-12-17 a test plugin with the repository root as its folder installed, loaded skills from feature folders, and honoured a skill deny rule. Its results are in [Spike results](#spike-results).

## Why one plugin

The audit found 8 plugins against about 20 features, with `core` holding five features that are not core. With the registry, each feature has its own switch in `.workflow/config.json`, which every tool reads, CI included. Plugins then switch only Claude Code's half, per computer.

| | 8 plugins and the registry | One plugin and the registry |
| --- | --- | --- |
| Switches | two that must agree: `enabledPlugins` and `features` | one: `features` |
| `auto` | on when its plugin is enabled | gone; the value is explicit, set once on upgrade |
| Install | 8 `claude plugin install` lines, stack adapters by hand | 1 line |
| Versions | 10 files bumped in step | 3: `package.json`, `plugin.json`, `marketplace.json` |
| Doctor | checks each plugin's version against the pin | checks one |
| Cross-plugin skills (hotspot 7) | undeclared chains | none: every skill is in the same plugin |
| Guard (hotspot 3) | one plugin holds four plugins' agent policies | each feature's policy sits in its folder |
| An off feature in Claude Code | its skills are not loaded | its skills are listed but denied |

### Pros

- **One source of truth.** What is on is in the committed config, the same for Claude Code, OpenCode, Codex, CI, and every computer.
- **Simpler installs.** A new project runs one install; the doctor no longer chases a missing `e2e` or `release`, as in Atlas NX on 2026-11-12.
- **Fewer moving parts.** Version bumps, the marketplace, the plugin validate step, and the doctor's plugin checks all shrink to one.
- **Freedom to restructure.** Plugin folders no longer fix where files live, which is what makes the layout below possible.

### Cons

- **No native per-skill off.** Claude Code's `skillOverrides` does not reach marketplace plugin skills. An off feature's skill descriptions still cost context, and a person can still type its name.
  - The cost is small: all 23 skills and 6 agents cost about 2,500 tokens a session, measured with `claude plugin details`; `core` alone is about 730.
- **A breaking rename.** `/core:commit` becomes `/wf:commit`, and every project's `enabledPlugins` changes. `wf ai:sync` can rewrite the settings; habits and docs that name `/core:` cannot be rewritten for people.
- **No partial installs for outsiders.** Someone wanting only the review skills gets the whole plugin. Freeorbit's projects install most plugins already.
- **Bigger blast radius.** A broken skill file fails the one plugin's load, not just its module. `claude plugin validate` in CI already guards this.

### What covers the cons

1. `wf ai:sync` writes `permissions.deny: ["Skill(wf:<skill>)"]` into the committed `.claude/settings.json` for each off feature's skills, as it writes the secret deny rules now. The spike showed it stops Claude from starting the skill.
2. Each skill that belongs to a switchable feature starts with `npx wf features check <id>`, and stops with the reason when it is off. The deny rule does not stop a person typing `/wf:<skill>`, so this step is what covers them, and OpenCode and Codex.
3. `wf ai:sync` drops an off feature's skills from `opencode.json` and its Codex stubs, as it drops an off plugin's today.
4. The upgrade turns the old `enabledPlugins` into explicit `features` values once, so a project keeps what it had.

### The alternative: keep plugins, declare dependencies

Claude Code's `plugin.json` now takes `dependencies`, which fixes the undeclared chains (hotspot 7) without a merge. It keeps native unloading of an off plugin's skills. It also keeps two switches, 8 installs, and plugin boundaries that cut through features. Choose it only if unloading skills matters more than one switch.

## Why the layout should change

Today a file's place follows four different rules, so neither a person nor an agent can guess it.

- **Code** is by feature in `lib/`, mostly: 17 folders and 20 loose files, some of which belong to a feature (`review.mjs`, `release.mjs`, `disk.mjs`, `languages.mjs`).
- **Skills and agents** are by plugin, which is not by feature: `core` holds ask pages and the board, `design` holds the screen check.
- **Docs** mix two audiences in one `docs/`: what projects get (`workflow/`, `root/`, `languages/`, `data-engines/`) and the kit's own design notes (`design/`).
- **Tests** are 103 flat files in `test/`, grouped only by name prefix; the review's Python tests live in its plugin and ship with it.
- **Paths cross.** `lib/` reads `plugins/review/scripts`, `plugins/design/annotate-kinds.json`, and the ask-page examples, and five modules import from the guard by path (hotspot 4).
- **Imports cross.** `docs` imports `board`, `design`, and `testdata`; `config` imports `view`; `setup` imports `board`. Nothing says which way an import may go.
- **Strays.** `views.json` is an empty tracked file at the root; `bin/wf.mjs` is 492 lines of one dispatch table.

## The proposed layout

One rule decides where a file goes: **which feature owns it, then what kind of file it is.** Code that no feature owns goes in `shared/`; text a project receives goes in `sync/`.

```text
freeorbit-workflow/
├── .claude-plugin/
│   ├── marketplace.json        one entry, "wf", source "./"
│   └── plugin.json             name "wf", version, each feature's skills folder, and each agent file
├── AGENTS.md                   how to work on the kit: the layout rule, the import rule, the checks
├── CLAUDE.md                   one line: @AGENTS.md
├── MAP.md                      generated: every file and its one-line purpose, by folder
├── README.md, CHANGELOG.md, ROADMAP.md, CONTRIBUTING.md, SECURITY.md, CODE_OF_CONDUCT.md, LICENSE
├── package.json                bin "wf" → cli/wf.mjs
├── cli/
│   └── wf.mjs                  reads the registry, loads the feature's commands, refuses an off one with why
├── features/
│   ├── index.mjs               the registry: reads every feature.json, resolves auto, checks requires
│   ├── config/                 always on: the config, defaults, schema, descriptions
│   ├── docs/                   always on: sync, check, facts, find, the index, IDs, decisions, questions, lanes, extensions
│   ├── tracks/                 always on: ready, done, their lane gates, signoffs
│   ├── proof/                  always on: how a chunk's acceptance lines are shown, which testdata's trace builds on
│   ├── checks/                 always on: wf check, its groups and remembered passes
│   ├── git/                    always on: branch hooks, refs, a branch's changes, .github files; commit, pull-request, handoff skills
│   ├── setup/                  always on: init, doctor, tools, ai:sync; workflow-init, workflow-doctor skills
│   ├── guard/                  always on: the PreToolUse hook, SECRET_GLOBS, each feature's policies gathered
│   ├── review/                 scan, ledger, languages; code-review-ledger, code-reviewer; the Python scanners
│   ├── testdata/
│   ├── design/                 frames, render, annotate, storyboards; design-frames
│   ├── screens/                the screen check; screen-review, screen-reader
│   ├── app/                    wf app, try, disk; the Tauri and web drivers; app-testing, web-app-testing, disk-check
│   ├── e2e/
│   ├── release/
│   ├── ask/                    ask pages, the view server, choose pages; ask-page
│   ├── team/                   the team server; its Dockerfile template
│   └── board/                  the client board; board-feedback, feedback-reader
├── shared/                     knows no feature: process, shell, files, lock, html, windows, browser (CDP), its tests
├── sync/                       what wf docs sync writes, laid out as it lands in a project
│   ├── AGENTS.md, CLAUDE.md
│   └── docs/workflow/          the workflow docs, languages/, data-engines/ (built: sync/workflow/, root/, languages/, data-engines/)
├── docs/                       the kit's own docs only: layout/ (such as this one), features/, platforms/, adoption/, performance/
├── dev/                        kit development only, never run in a project: smoke.mjs, issues.mjs
└── .github/
```

### Inside a feature

Every feature folder has the same shape. Each name is fixed, and any may be absent.

```text
features/review/
├── feature.json        the registry entry (below)
├── commands.mjs        the wf commands it adds: { scan, ledger }
├── gates.mjs           the track gates it adds: reviewed
├── docchecks.mjs       what it adds to doc:check
├── doctor.mjs          what it adds to wf doctor
├── asks.mjs            what it adds to ask pages
├── files.mjs           the files it writes into a project: its GitHub workflow, its starter docs
├── choose.mjs          wf choose review
├── guard.json          its blind agents' policies, which the guard gathers
├── lib/                its code: scan.mjs, ledger.mjs, languages.mjs
├── scripts/            non-JS helpers: ledger.py, scan, perf and structure scanners
├── skills/code-review-ledger/SKILL.md
├── agents/code-reviewer.md
├── templates/          files it copies into a project: threat-model.md, hot-paths.md
└── test/               its Node and Python tests and fixtures
```

`feature.json` is the registry entry the feature-switches design calls for, kept beside what it lists:

```json
{
  "id": "release",
  "summary": "Releases: wf release, the release skill, and releasing.md.",
  "requires": [],
  "auto": { "plugins": ["release"] },
  "parts": { "commands": ["release"], "skills": ["release"], "agents": [], "docs": ["releasing"], "gates": [], "config": ["release"] }
}
```

`parts` lists what the switch turns off; a kit test holds every command, skill, agent, doc, gate, and config key to exactly one feature, so a list cannot drift from the files. The registry, the CLI, and `wf choose` find a feature's `feature.json`, `commands.mjs`, and `choose.mjs` from its folder. `auto.plugins` names the 1.x plugins that turned it on, for a project not yet moved to the one plugin.

`plugin.json` must name each agent file, since Claude Code takes no folder there. A test holds its `skills` and `agents` lists to the feature folders, so a new skill or agent cannot be left out.

### The rules a test holds

- **Every file has an owner.** A file is in `shared/`, a feature, `sync/`, `docs/`, `dev/`, `bin/`, `test/`, or a short list of root files. A test fails any other (`test/layout.test.mjs`).
- **Imports go one way.** `shared/` imports no feature. A feature imports `shared/`, the always-on features, and those in its `requires`. A test reads the imports.
- **Every synced doc and block has one feature.** The registry test from feature-switches.md, now reading `feature.json`.
- **Every file says what it does.** Its first comment line, which `MAP.md` collects; a test fails a missing line or a stale map.
- **Hook points are files, not imports.** The tracks find `gates.mjs`, doc:check finds `docchecks.mjs`, wf doctor finds `doctor.mjs`, ask pages find `asks.mjs`, wf github sync and wf init find `files.mjs`, the guard finds `guard.json`; `hook(id, name, on)` in the registry gives none while the feature is off. A feature that is off is skipped at that one place; wf github sync alone asks every feature's `files.mjs`, through `everyHook`, and turns each file of a feature that is off off itself, so it removes what the feature wrote.

### Why synced docs stay in one tree

A synced doc links its neighbours by relative path, as it will sit in the project, and most docs mix several features, such as four-steps.md. Scattering them across feature folders would break both. So `sync/` mirrors the project, and `feature.json` says which docs and `wf:feature` blocks a feature owns.

### What a project sees after the move

A project with every feature on gets the same files, in the same places, with the same text as before the move, but for each line that names a kit file the move put elsewhere, which its release's changelog lists. Where a doc lands comes from the project's config, such as `docs.workflow`, never from where the kit keeps it. Two rules for `wf docs sync` hold the text the same:

- **The header keeps its path.** Each synced doc's first line names its kit file, as `<!-- From the freeorbit-workflow kit's docs/workflow/tools.md. … -->`. It keeps that text after the doc moves to `sync/`, so the first sync after the move changes no line.
  - The path is a label nobody follows. Changing it later is its own release, with a changelog line saying every synced doc's first line changes.
- **Feature markers stay in the kit.** Sync removes each `<!-- wf:feature <id> -->` and `<!-- /wf:feature <id> -->` line as it writes, keeping the lines between them when the feature is on.
  - Unlike `wf:local`, which marks the project's own parts, these markers mean nothing in the project, and copying them would change every doc that has one.

Only a feature turned off changes a project's docs: its blocks are dropped, and a doc it owns whole, such as releasing.md, is no longer written. That is the feature switches' design, not this move.

### Why the repository root is the plugin

Claude Code copies only the plugin's own folder on install, and rejects paths that leave it. With the root as the plugin, `plugin.json` lists `./features/review/skills` and the like, so a feature's skills sit in its folder. The guard keeps `SECRET_GLOBS` and reads each feature's policy from its `guard.json` as data, ending hotspot 4 (restructure-plan row 11).

What the root plugin brings, as the spike found:

- **The whole repository is copied** into Claude Code's cache per version: every tracked file, without `.git`, about 4.6 MB with tests against about 600 KB for today's 8 plugins. Claude Code has no ignore file.
- **A plugin's `bin/` goes first on the Bash PATH.** That is why the CLI moves to `cli/`: a second `wf` on PATH would bypass the project's pinned version.
- **A `package.json` with a lockfile** led to no install and no error, since the kit has no dependencies. A dependency added later would be installed into every copy.

## Layouts weighed

| | A. By feature, root plugin (proposed) | B. By feature, plugin folder apart | C. Tidy by kind |
| --- | --- | --- | --- |
| Idea | All of a feature in `features/<id>/` | Code in `features/<id>/`; skills, agents, hook in `plugin/<id>/` | Keep `lib/`; one `plugin/skills`, `plugin/agents`; tests in `test/<feature>/` |
| Where a skill is | `features/review/skills/` | `plugin/review/skills/` | `plugin/skills/` |
| Folders to touch per feature change | 1 | 2, parallel names | 3 to 4 |
| Plugin copy | whole repo | only `plugin/` | only `plugin/` |
| Guard shares code | yes | no: stays self-contained | no |
| Hotspots ended | 3, 4, 5, 6 by structure | 3, 5, 6; 4 in part | 5 by the registry only |
| Effort | 3 to 4 releases | 3 releases | 1 release |
| Risk | low after the spike: a bigger cache copy | low | low; the layout stays mixed |

### A. By feature, root plugin

- **Pro.** One folder answers "what is review, and where is all of it"; moving, splitting, or deleting a feature is one `git mv`.
- **Pro.** The registry's hook points become folder conventions, so a new feature cannot skip a switch check.
- **Con.** The biggest move: every path in docs, tests, skills, and the changelog's pointers changes.
- **Con.** Relies on behaviour the docs do not state, which the spike saw but a Claude Code release could change: the whole-repo copy and the lockfile.

### B. By feature, plugin folder apart

- **Pro.** The plugin copy holds only what Claude Code loads, matching the real split: the plugin and the npm package are installed apart.
- **Pro.** No undocumented behaviour beyond custom skill paths.
- **Con.** Two trees with the same feature names; a change to a skill and its command spans both.
- **Con.** The guard stays one self-contained file with every feature's policy, so hotspot 3 stays half-fixed.

### C. Tidy by kind

- **Pro.** Small and safe: merge plugins, split `docs/`, group tests, drop strays.
- **Con.** Leaves the four placement rules in place, and the import tangle with no rule to stop it.

**Proposed: A.** The spike found it workable. B stays the fallback if Claude Code changes how it copies a root plugin; both share `features/`, `shared/`, `sync/`, and the map, so falling back moves only skills, agents, and the hook.

## Spike results

A test marketplace on 2026-12-17, with Claude Code 2.1.351, in a throwaway config folder. Its plugin `wf` had the repository root as its folder, two features, a guard importing `shared/`, `bin/`, `cli/`, and a lockfile. It was installed from a local git server, so it went through the cache copy as a GitHub install does.

| Question | Result |
| --- | --- |
| Does a root plugin install and validate? | Yes, with `"source": "./"`. |
| What does the cache copy hold? | Every tracked file, without `.git` or ignored files. |
| Skills from several feature folders? | Yes: `"skills": ["./features/review/skills", ...]` found each. |
| Agents from feature folders? | Only file by file: a folder fails validation, "must end with .md". |
| Can the guard import shared code? | Yes: the cached hook imported `../../../shared/` and ran. |
| Does a lockfile without dependencies install anything? | No: no `node_modules`, no error. |
| Does `Skill(wf:<skill>)` in `permissions.deny` stop a plugin skill? | For Claude: yes, "Skill execution blocked by permission rules".<br>• A person typing `/wf:<skill>` still runs it. |
| Is the plugin's `bin/` on the Bash PATH? | Yes, ahead of the project's: `command -v wf` found the plugin's. |
| What do the kit's skills cost now? | About 2,500 tokens a session for all 8 plugins; core about 730. |

The first test of the deny rule passed for the wrong reason: the skill's description held the answer, so Claude never started the skill. The run that counts kept the answer only in the skill's body.

## Where each thing moves

| Now | Then |
| --- | --- |
| `bin/wf.mjs` | `cli/wf.mjs`, thin; each command's body moves to its feature's `commands.mjs` |
| `lib/config/`, `roles.mjs` | `features/config/`, with `switches.mjs` and `featurespage.mjs`; the registry, `lib/features.mjs`, went to `features/index.mjs`, and `platform.mjs` to `shared/` (restructure-plan row 13) |
| `lib/docs/`, `lib/logs/`, `ids.mjs`, `idfind.mjs`, `idclash.mjs` | `features/docs/`, with the sync in `lib/sync/`, the logs in `lib/logs/`, and the IDs in `lib/ids/`; `lanes.mjs`, `extensions.mjs`, and doc-find went there too, and `plugins/` is gone (restructure-plan row 13) |
| `tracks.mjs`, `logs/signoffs.mjs` | `features/tracks/`; `lanes.mjs` goes with docs instead, which the docs code imports (restructure-plan row 12) |
| `checks.mjs`, `checkgroups.mjs`, `checkpass.mjs` | `features/checks/`; `extensions.mjs` goes with docs instead, its only user (restructure-plan row 12) |
| `lib/setup/hooks.mjs`, `github*.mjs`, `refs.mjs`; commit, pull-request, handoff skills | `features/git/` |
| `lib/setup/` rest; workflow-init, workflow-doctor | `features/setup/` |
| `plugins/core/hooks/` | `features/guard/` |
| `review.mjs`, `languages.mjs`, `plugins/review/` | `features/review/`; detecting a project's languages, which `wf docs languages` does, went to `features/docs/lib/languages.mjs` (restructure-plan step 6) |
| `lib/testdata/`, `plugins/testdata/` | `features/testdata/` |
| `lib/design/`, design-frames | `features/design/`; `annotate-kinds.json` went to `shared/` instead (restructure-plan row 6) |
| `lib/screens/`, screen-review, screen-reader | `features/screens/`; `lib/screens/list.mjs` went to the docs, now `features/docs/lib/screens.mjs`, instead (restructure-plan row 7) |
| `lib/app/`, `lib/try/`, `disk.mjs`, both stack plugins | `features/app/` |
| `plugins/e2e/`, `lib/choose/e2e.mjs` | `features/e2e/` |
| `release.mjs`, `plugins/release/`, `lib/choose/release.mjs` | `features/release/` |
| `lib/ask/`, `lib/view/`, ask-page skill, `lib/choose/` helpers | `features/ask/`, always on rather than a switch (restructure-plan row 10) |
| `lib/team/`, `templates/team-server/` | `features/team/` |
| `lib/board/`, board-feedback, feedback-reader | `features/board/`; the `.env` token reader went to `shared/envfile.mjs`, `repoUrl` to `features/git/lib/remote.mjs`, and the built pictures' paths to `features/docs/lib/screens.mjs` (restructure-plan step 6) |
| `process`, `shell`, `files`, `lock`, `html`, `windows`, `lib/browser/` | `shared/` |
| `docs/workflow/`, `languages/`, `data-engines/`, `docs/root/` | `sync/` |
| `docs/design/` | `docs/`, the kit's own docs, sorted into `layout/`, `features/`, `platforms/`, `adoption/`, and `performance/` (restructure-plan step 6) |
| `templates/*.md` | the owning feature's `templates/` |
| `test/<prefix>-*.test.mjs` | the owning feature's `test/` |
| `scripts/` | `dev/` |
| `views.json` | removed |

## Getting there

Each step is its own release, and tests stay green after each.

1. **Spike.** Done on 2026-12-17; A is workable, as [Spike results](#spike-results) says.
2. **Registry.** Feature-switches phase 1 on today's layout: `features` in the config, `wf:feature` doc blocks, `wf features check`. Plugins still load as now.
3. **One plugin.** The `wf` plugin with every skill and agent; `wf ai:sync` rewrites `enabledPlugins` and seeds `features` from the old plugins, and writes the skill deny rules. The README's install shrinks to one line.
4. **Shared and the map.** Move `shared/`, add the header-line test and `MAP.md`, the kit's own `AGENTS.md`, and the import rule as a warning.
5. **One feature at a time.** `git mv` into `features/<id>/`, imports rewritten by a script, its `feature.json`, then its tests. Start with a leaf, such as release, and end with docs and config.
6. **Close.** The import rule and the owner rule turn from warnings to failures; `sync/` and `dev/` move; the old folders go.

A move lands on a quiet `main`, with no open branch touching that feature, since a rename conflicts with every edit in flight.

## Ideas beyond the brief

- **Name the plugin `wf`.** It matches the CLI, so `/wf:commit` and `npx wf` read as one tool. `freeorbit` is the other choice.
- **Merge the two app skills.** Not taken: a project can need both, as [restructure-plan.md](restructure-plan.md#the-app-skills-stay-two) says.
- **Hold versions with a script.** `npm run bump <version>` writes the 3 version files and the changelog heading.
- **A `wf features` page.** `wf features` prints each feature, on or off, and why; `--ask` makes it an ask page of toggles with what each turns off.
- **Contracts as files.** Where one feature reads another's output, as e2e writes the ledger, the format lives in the owner's `contract.mjs` with its test, ending the unwritten contracts the audit found. Research comes first, so a contract never limits what a feature passes.

## Decided and open

What was decided on 2026-12-17, what is still open, and every step to build it are in [restructure-plan.md](restructure-plan.md).

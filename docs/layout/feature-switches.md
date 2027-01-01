# Feature switches: an audit of the kit's modularity

Which features the kit has, which plugin ships each, what depends on what, and where turning one off breaks another. Then the options weighed for a switch per feature, and the one proposed. Audited on 2026-12-16 at v1.54.0; nothing here is built yet, and [ROADMAP.md](../../ROADMAP.md) holds it for later.

## The short answer

The kit has 8 plugins but about 20 features, and the two do not line up. A plugin switch reaches only Claude Code's skills, agents, and hook, and what `wf ai:sync` writes for OpenCode and Codex.

Everything else ignores it. The `wf` CLI ships every command, `wf docs sync` writes every doc, `doc:check` runs every feature's checks, and `wf done chunk` still demands a code review. So a plugin turned off leaves its commands, docs, and gates behind.

## Features and where they ship

The plugin column is where the Claude Code side lives. The commands and `lib/` code ship with the npm package whatever is installed.

| Feature | Plugin | Skills and agents | `wf` commands | Synced docs | Gate it adds |
| --- | --- | --- | --- | --- | --- |
| Guard (blind agents) | core | hook `guard.mjs` | none | AGENTS.md | blocks blind agents' calls |
| Secret deny rules | core (list), `lib/setup/ai.mjs` (writer) | none | `ai:sync`, `ai:check` | none | settings deny rules |
| Commit, PR, handoff | core | commit, pull-request, handoff, handoff-resume | none | branches.md | none |
| Docs system and logs | core | doc-find | `doc:*`, `docs sync`, `decision`, `question`, `id`, `roles` | most of `docs/workflow` | `docCheck` |
| Tracks and lanes | core | none | `ready`, `done`, `signoffs` | four-steps, build-order | the track gates |
| Branch hooks, GitHub files | core | none | `hooks`, `github` | branches.md | pre-commit, pre-push |
| Checks | core | none | `check` | tools.md | `quickCheck` |
| Init and doctor | core | workflow-init, workflow-doctor | `init`, `doctor`, `tools` | none | none |
| Ask pages | core | ask-page | `ask`, `view`, `choose` | asking.md, AGENTS.md | none |
| Team server | core, through ask-page | none | `team`, `question inbox` | none | none |
| Client board | core | board-feedback, feedback-reader | `board` | overview, writing-docs | board-sync workflow |
| Code review | review | code-review-ledger, code-reviewer | `scan`, `ledger` | code-, performance-, data-standards, `languages/`, `data-engines/` | `reviewed` |
| Test data | testdata | design-test-data, test-data-designer | `testdata` | test-data-process, test-data-formats, project-kinds | `checksProven` |
| Design frames | design | design-frames | `design` | four-steps | frame checks in `doc:check` |
| Screen check | design | screen-review, screen-reader | `screens` | four-steps | `screenGate` |
| App driver | stack-tauri-rust, stack-web | app-testing, web-app-testing, disk-check | `app`, `try`, `disk` | tools.md | none |
| End-to-end tests | e2e | e2e-test, e2e-tester | `choose e2e` | overview | none |
| Release | release | release | `release` | releasing.md | none |
| OpenCode and Codex files | core | none | `ai:sync` | ai-tools.md | none |

`core` holds five features that are not core: ask pages, the team server, the client board, init, and the OpenCode and Codex files. `design` holds two: frames and the screen check.

## What depends on what

Few features need each other:

- **End-to-end tests** need test data (the journeys), the app driver, and the code review (the ledger takes their drafts).
- **The screen check** needs design frames and the app driver.
- **The team server** needs ask pages.

The coupling runs the other way. The always-on base demands a code review at chunk end, and AGENTS.md tells every agent to make pictures with `wf design annotate`, so neither review nor design can be turned off cleanly.

## Where turning one off breaks another

Worst first.

| # | Hotspot | Where | When the feature is off |
| --- | --- | --- | --- |
| 1 | The chunk track requires a review | gate `reviewed` in `lib/tracks.mjs` | `wf done chunk` never passes. The test-data and screen gates have a skip; this one has none. |
| 2 | Synced docs assume every plugin | AGENTS.md, four-steps.md, overview.md; `lib/docs/docsync.mjs` never reads the enabled plugins | Agents are told to run skills the project does not have. `docs.synced` is a separate list, out of step with the plugins. |
| 3 | The guard knows every plugin's agents | `GUARDED` and the policies in `plugins/core/hooks/guard.mjs` | A new blind agent in any plugin needs an edit to `core`; four plugins' agent policies live outside them. |
| 4 | `lib/` reads plugin folders by path | `plugins/review/scripts`, `plugins/design/annotate-kinds.json`, the ask-page examples; five modules import `SECRET_GLOBS` from the guard | Plugin folders cannot move, split, or be left out of the package. |
| 5 | The CLI ships every command | `bin/wf.mjs` | `wf scan`, `ledger`, `screens`, `release`, and `board` run with their plugin off, and nothing tells an agent the feature is off. |
| 6 | Features import each other in `lib/` | `screens` on `board` and `review`; `docs/check` on `board`, `design`, `testdata`; `ask` on `team`; `disk` on `ask`, `app`, `view`; `choose` on five features | Each import is a place a switch must be checked. |
| 7 | Skills chain across plugins with nothing declared | e2e, screen-review, and the stack plugins name other plugins' skills | Plugin manifests declare no dependency, and `wf init` checks only that `core` is there. |
| 8 | Four places say what is on | `enabledPlugins`; init's `plugins` answer, read once; config that is empty when off; explicit switches | No one list. The doctor wants the review rubrics even when `docs.synced` leaves them out on purpose. |

## What can be switched today

Four kinds of switch, each reaching a different part of the kit.

| Switch | What it turns off | What it leaves on |
| --- | --- | --- |
| `enabledPlugins` in `.claude/settings.json` | Claude Code's skills, agents, and hook; `wf ai:sync` drops the plugin's OpenCode and Codex files | commands, synced docs, `doc:check` rules, track gates, guard policies |
| `docs.synced` | which kit docs `wf docs sync` writes | AGENTS.md lines that cite the docs left out |
| Empty config: `board.boardId`, `teamServer.url`, `screens.scope`, `release.doc` | the feature's commands, gates, or workflow | the skills and docs that describe it |
| One behaviour each: `testdata.chunkChecks`, `review.performance`, `review.verify`, `review.languages`, `ask.off`, `github.*`, `ai.tools` | that behaviour | the rest of the feature |
| `hooks.blindness: false` | the whole guard | nothing; it should not be a config key |

Nothing switches off the review gate, the design and review rules in AGENTS.md, the frame and test-data checks in `doc:check`, or any `wf` command.

## Options weighed

| | A. Plugins are the switch | B. A feature registry and a `features` key | C. A plugin per feature | D. Plugins own their code |
| --- | --- | --- | --- | --- |
| Idea | Every part of the kit reads `enabledPlugins` and skips what is off | `lib/features.mjs` lists each feature's parts and what it requires; config switches each | Split `core` and `design` until each feature is a plugin | Each plugin holds its own `lib/`, commands, docs, and guard policy; `wf` loads commands from enabled plugins |
| Switches | 8 | about 10, some inside a plugin | 11 to 12 | as C |
| Hotspots fixed | 1, 2, and 5 in part | 1, 2, 5, 6, 7, 8; then 3 and 4 | 7, and 3 in part | all |
| On upgrade | docs shrink for a project missing a plugin | nothing changes until a switch is set | every project re-enables plugins under new names | paths in docs, scans, and skills move |
| Without Claude Code | in part: OpenCode and CI read the committed settings | yes: the switch is in `.workflow/config.json` | as A | as A |
| Effort | about 1 release | 2 to 3 releases, phased | 1 to 2 releases | 4 or more |
| Risk | low | medium: feature blocks touch every synced doc | medium: 13 manifests to bump, more installs | high: a long refactor while features keep landing |

**Proposed: B.** It is the only option with a switch per feature, and its registry is one list a test can hold every command, doc, skill, agent, and gate to. That test keeps the kit modular as features land. C's splits can follow inside B where a feature has skills of its own.

A fits if the aim is only that a plugin turned off leaves nothing behind. D fits only if the kit splits into separately versioned packages.

## The proposed design

One key in `.workflow/config.json`, each feature `"auto"`, `true`, or `false`:

```json
{
  "features": {
    "review": "auto", "testdata": "auto", "design": "auto", "screens": "auto", "app": "auto",
    "e2e": "auto", "release": "auto", "askPages": "auto", "teamServer": "auto", "board": "auto"
  }
}
```

- **`auto`.** A plugin's feature is on when its plugin is in `enabledPlugins`; the board, team server, and screen check when their config is set. So an upgrade changes nothing until someone sets a switch.
- **Seen and checked.** `wf config features` prints each value with why. `wf doctor` fails a feature that is on while one it requires is off.
- **Never switched.** The guard, the secret deny rules, commit and PR, the docs system, tracks, branch hooks, checks, init, and doctor. `hooks.blindness` leaves the config for a variable only the kit's tests set.

### What each switch turns off

| Feature | Requires | Skills and agents | Commands | Synced docs | Gates and checks |
| --- | --- | --- | --- | --- | --- |
| review | none | code-review-ledger, code-reviewer | `scan`, `ledger` refuse with a reason | the standards, `languages/`, `data-engines/`, AGENTS.md's chunk-end line | `reviewed` skips; the doctor stops wanting rubrics |
| testdata | none | design-test-data, test-data-designer | `testdata` | test-data-process, test-data-formats, project-kinds | `checksProven` gives way to the always-on `linesProven`, by `tracks.proof`, since v2.44.0; `sentencesWritten`, always on since v2.45.0, asks for the plain sentences by `tracks.sentences`; the test-data checks skip |
| design | none | design-frames | `design` | four-steps' design step; AGENTS.md's picture rule | frame checks skip |
| screens | design, app | screen-review, screen-reader | `screens` | four-steps' screen steps | `screenGate` skips |
| app | none | app-testing, web-app-testing | `app`, `try` | tools.md's app part | none |
| e2e | testdata, app, review | e2e-test, e2e-tester | `choose e2e` | overview's e2e lines | none |
| release | none | release | `release`, `choose release` | releasing.md | none |
| askPages | none | ask-page | `ask`, `view` | asking.md's page rules; questions go in the chat | none |
| teamServer | askPages | none | `team`, `question inbox` | none | none |
| board | none | board-feedback, feedback-reader | `board` | overview's and writing-docs' board lines | board checks; `wf github sync` removes the board-sync workflow |

- **Docs.** Kit docs mark a feature's lines with `<!-- wf:feature review -->` and `<!-- /wf:feature review -->`. `wf docs sync` keeps a block when the feature is on and drops it when off, as it fills `wf:local` parts now. A whole doc belongs to a feature in the registry, which replaces `docs.synced`.
- **Skills.** A plugin's skills are read from the installed plugin, not synced, so their text cannot change per project. A skill that uses another feature asks `npx wf features check <id>` first, and skips that step when it is off.

### Upgrading

1. The first release adds the registry, `features` with every value `auto`, and the doc blocks. A project runs `npx wf docs sync` and `npx wf ai:sync` as after any upgrade; its docs change only where a plugin is already off.
2. Turning a feature off never deletes its data: the ledger, test-data specs, frames, and logs stay. A doc the feature owned is removed only when it has no `wf:local` parts; otherwise sync keeps it and says so.
3. Turning on a feature that needs a plugin: the doctor names the install command, and `wf ai:sync` adds the plugin to `enabledPlugins`.

## To keep in mind

- **Plugins cannot share code when installed.** An installed plugin holds only its own folder, which is why the guard is one self-contained file. Moving each agent's policy into its plugin means a guard hook per plugin, or `wf ai:sync` writing the policies into the project for the one guard.
- **The guard guards Claude Code only.** OpenCode and Codex get the prompts' limits and the secret deny rules, not the hook.
- **Install state is per computer.** Claude Code's installed plugins live in each person's config folder, and CI has none, so the committed config must be what says a feature is on.
- **Contracts between features are unwritten.** End-to-end tests write the review ledger's format, the screen check reads review coverage, and the board reads screen lists and built pictures; none of these is versioned or tested as a contract.
- **Combinations.** Ten switches make 1,024 combinations. Test each feature off alone, all off, all on, and each `requires` edge, plus the registry test that fails a part with no feature.
- **Docs and the changelog.** Each feature block keeps to the 60-word limit on its own. The changelog entry says what a project with a plugin already off will see change after `wf docs sync`.
- **Off is not done.** A feature turned off with open items, such as an open ledger finding or an unanswered ask page, is a warning in the doctor.
- **Versions.** Every release bumps 10 files in step; C would make it 13. A small bump script would end the manual step.

## Open

1. The approach: A, B, C, or D.
2. Which features get a switch: the ten above, or fewer, with design and screens, or ask pages and the team server, as one each.
3. Whether `hooks.blindness` leaves the config.
4. Whether the board and ask pages move out of `core` into plugins of their own, or stay behind switches.
5. Whether an off feature's doc blocks are dropped, or kept with a line saying it is off.

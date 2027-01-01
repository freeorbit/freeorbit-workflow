# Working on the kit

How to change the freeorbit-workflow kit itself: where a file goes, what it may import, and what to run before a pull request. This is the kit's own guide; the `AGENTS.md` a project gets is `sync/root/AGENTS.md`, which `wf docs sync` writes there.

## Finding things

[MAP.md](MAP.md) lists every file by folder with what it is for. Search it for a folder's `## <folder>/` heading, or for a word, before searching the code; it is long, so never read it whole. Run `npm run map` after adding, moving, or removing a file, or changing its first line.

- **The plan.** [restructure-plan.md](docs/layout/restructure-plan.md) says where the layout is going, and which step it is at.
- **The hot paths.** [hot-paths.md](docs/performance/hot-paths.md) is the kit's hot-paths doc, the one a project's `review.hotPaths` would name: the guard hook's budgets, and `node dev/guard-timing.mjs` to measure them.
- **The features.** `features/index.mjs` is the registry: each feature's commands, skills, agents, docs, gates, and config keys, its entry in `features/<id>/feature.json`, which the registry reads from the folder. A new part belongs to one feature, or to `ALWAYS_ON`, or a kit test fails.

## Where a file goes

A file goes where its owner's other files are; this table says where each kind lives now.

| A file that is | Goes in |
| --- | --- |
| Code no feature owns: processes, the shell, files, locks, HTML, words, Windows, the browser's protocol | `shared/`, its tests in `shared/test/` |
| Code of a feature, or of an always-on part such as ask, docs, or config (no `feature.json`; its parts are in `ALWAYS_ON`) | `features/<id>/`: `feature.json` (its registry entry), `commands.mjs`, `choose.mjs`, its hook files (`docchecks.mjs`, `gates.mjs`, `doctor.mjs`, `asks.mjs`, `files.mjs`, `evidence.mjs`, `spec.mjs`, each naming what `lib/` offers that part), `lib/`, `scripts/` (what runs in a project outside Node, with its Python tests beside it), `skills/`, `agents/`, `templates/`, `test/` |
| A skill or an agent | its feature's `skills/` or `agents/`; every skills folder and agent is listed in `.claude-plugin/plugin.json` |
| The guard | `features/guard/`: `guard.mjs`, the hook, `policy.mjs`, which reads the policies, `program.mjs`, its PATH lookup, and `hooks.json` |
| A blind agent's policy, what it may read, search, run, and fetch | its feature's `guard.json`, keyed by the agent's name; the agent's name goes in `GUARDED` in `features/guard/guard.mjs` too |
| A doc a project receives | `sync/workflow/`, `sync/root/`, `sync/languages/`, or `sync/data-engines/` |
| A doc about the kit itself, such as a design | `docs/`, by what it is about: `layout/`, how the kit's files are laid out and switched; `features/`, one feature's design; `platforms/`, where the kit runs; `adoption/`, the kit in a project that already has its ways; `performance/`, hot paths and budgets. One that fits none starts its own folder |
| A template a command copies into a project, or a project builds from | its feature's `templates/` |
| A script for the kit's own development, never run in a project | `dev/` |
| A test | beside the code it tests: `shared/test/`, `features/<id>/test/`, or `test/` for tests of the kit's own scripts and of more than one part; a Python test beside its script, run by `npm test` and CI's Windows job |

- **One line on what it is for.** Every code file that ships starts with a comment whose first sentence says what the file does; `MAP.md` shows it, and a kit test fails a file without one. Tests are named for what they test instead.
- **A move** uses `node dev/move.mjs <from> <to> ... --write`, which runs `git mv` and rewrites every import that points at the moved path.

## What may import what

Imports go one way, from a feature to the shared code it builds on, so a feature can move or switch off alone.

- **`shared/`** imports only Node's own modules, other `shared/` files, and the guard's PATH lookup (`features/guard/program.mjs`), which imports only Node, not the whole guard, which would load on every `wf` start. A kit test fails any other import.
- **The guard** imports only Node's own modules, so it runs from Claude Code's plugin copy whatever else breaks. It reads each feature's `guard.json` as data, and a policy it cannot find or apply blocks the agent.
- **`features/index.mjs`**, the registry, imports no kit code, only Node's, and reads each `feature.json` as data, so the config can read its IDs and switch words. A test holds this, and the guard's imports.
- **A feature's `commands.mjs`** imports its own code inside each command, since `bin/wf.mjs` loads every one at start, the branch hooks' runs too. A test holds this.
- **A feature** imports `shared/`, the always-on parts, and the features it requires. `test/layout.test.mjs` fails an import that crosses into a feature it does not require.
- **An always-on part, or a feature another does not require, calls a feature** through its hook file: `hook(id, name, on)` in `features/index.mjs` gives the file while the feature is in `on`, the features that are on, and null while it is off; `on` is `featuresOn` in `features/config/lib/switches.mjs`, the one rule `wf` refuses a command by, never a set built by hand, but for `wf init`'s `initFeatures`, the same rule before init has written `.claude/settings.json`; `HOOKS` names each hook and what it may export, and a test holds every hook file to it. A hook file is loaded with `require`, so nothing it reaches may await at its top.

## Before a pull request

The checks to run are in [CONTRIBUTING.md](CONTRIBUTING.md#build-and-test), with the branch names, the commit format, and sign-off.

- **A new setting** gets its description, and its plain words in `features/config/lib/morewords.mjs`, for a person new to the kit, and a group on the settings page in `features/config/lib/settingsmap.mjs`; then, once the version is bumped, `node dev/since.mjs`, which records the version it arrived in.
- **A change a project sees** is a release: `npm run bump <version> "<title>"`, then the entry under that heading in [CHANGELOG.md](CHANGELOG.md).

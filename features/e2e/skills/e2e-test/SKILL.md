---
name: e2e-test
description: >-
  Tests the app or one area end to end, as a person would: a blind tester
  agent walks each test-data journey through the running app on its synthetic
  scenario, checks every story's acceptance lines on screen, and opens the
  files the app writes. Each draft is replayed before it counts, then goes into
  the review ledger as an E2E- finding for the reviewer's verdict. Journeys
  that need a real outside service are deferred only on the owner's yes.
  Manual only: use when someone asks for an end-to-end, E2E, or integration
  test, or to test an area or the app as a user would.
disable-model-invocation: true
---

# End-to-end test

**First, check the switch:** run `npx wf features check e2e`. If it exits 1, this project has e2e off: stop, and give the person the line it printed. If it exits 2, show that line and stop, since the config cannot be read.

Unit tests check the code, and `screen-review` checks how each screen looks. This walks the journeys through the running app, the way a person would, and finds what neither sees. It is a hypothesis under test: the run log, `logs.e2eRuns` in `.workflow/config.json`, says whether it earns its cost.

The tester is the `e2e-tester` agent. It reads no code, so it tests what the stories promise, not what the code meant. Only this skill writes the ledger and the run log.

It needs the app driver (`wf app`, with `app` on), the project's test-data commands (`testdata.commands`: `journeys` and `e2e-files`), and the review ledger (`logs.ledger`), which `npx wf ledger` writes while review is on, as e2e needs it. `npx wf config` prints them all.

## 1. Scope

The person asking names the area: an area id from `areas` in the config. When they have not, ask on the choice page, `npx wf choose e2e | npx wf ask page -`: each area with its journeys counted, and the `npx wf testdata journeys <area>` command this step runs. Then list, without asking:

- **The journeys.** Each `### DS-<prefix>-<n>.` section (`### D<n>.` in a spec not yet renamed) in the area files of `<area docs>/test-data/`, with its `Covers:` line. Leave out a journey whose stories are all in chunks not built yet.
- **Starts and fixtures.** `npx wf testdata journeys <area>` prints each journey's `Starts from:` states with the scenario that holds each, and each fixture's `Reach`. Note every state or stored fixture with "no scenario", and every "not set". Typed and date fixtures go to the tester.
- **Uncovered lines.** Every acceptance line in the area's `user-stories.md` that no journey's `Covers:` names.
- **Outside services.** A journey that needs a real provider, a real account, real data, a downloaded model, or a network service with no local stand-in. The open questions log lists the known ones. A local stand-in or a stub is not an outside service, so a journey that uses one is not deferred.

## 2. Ask

### First: build the missing test data?

When any built journey's state or stored fixture has "no scenario", ask the owner this first, on its own, as the asking rules say: the question tool, or an ask page when the journeys and their states make a table. Name the journeys and the states each needs.

- **Build them first** (recommended). Build the scenarios now with the `design-test-data` skill, each naming its state, then run `journeys` again. Several states are still built here, one after another, before the walk.
- **Defer.** Build nothing now. Each missing state stays as "no scenario", and its journeys are left out of this run.

Skip this question when nothing is missing.

### Then: which journeys?

One batch, each question to the role that owns it, as the asking rules say: the question tool for four or fewer quick ones, else a `batch` ask page by role:

- **Which journeys.**
  - After building, or when nothing was missing: offer all the built journeys (recommended), or one chunk's.
  - After a defer: offer to run with what is available, the journeys whose states all have a scenario (recommended), or one chunk's of those, or to stop.
- Each journey that needs an outside service: defer it, or say what stand-in to use. Recommend defer. A deferred journey gets an open question if it has none: `npx wf question add none "<journey>: test with the real <service>" owner "<from>"`.
- Each uncovered acceptance line: walk it from the story alone, or ask the `design-test-data` skill for a journey later. Recommend walk it.
- "Not set" starts or reaches: ask the designer to fill them in the next refresh, and walk on the closest scenario now. Recommend that.

Do not walk a journey that waits on an answer.

## 3. Prepare

### What the tester can do

The tester runs only `wf app` and reads only its area's docs and the docs in `e2e.reads`. Besides clicking and typing, it has `back`, the browser's Back. Anything else a journey needs a person to do outside the page, such as waiting a day, comes from the project:

- A project that offers such a step, such as a dev-only route that moves its fake clock, writes it in a doc in `e2e.reads`, often the app-testing doc: an "App steps" section with each step's name, when a journey uses it, and the exact line to run.
- The line is a `wf app` command, so the tester never needs a shell or the code. For a clock route on the app's own origin, whose reply shows the new time:

  ```bash
  npx wf app eval 'fetch("/api/dev/clock", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ seconds: 86400 }) }).then((r) => r.json())'
  ```
- Wrap the script in single quotes, so the double quotes inside it reach the page. The same script also runs as a `run` step, `'eval <script>'`.
- List each script the tester may eval, the stubs' and the app steps', in `e2e.evals`, with `<name>` for a part that changes: in quotes, such as `'<path>'` for a stub's file in the run's folder, it takes a file under `.cache/e2e/`, or a word of letters, digits, `_` and `-`, or an IPv4 address; anywhere else, such as a port, digits alone. Give a path one `<name>`, not `<dir>/<file>`. The guard then refuses any other script; left unset, only the tester's prompt holds it to the docs.
- Only steps that exist in the test build, never one that reaches a real service. Before the walk, list each journey whose "A passing run shows" lines need a step no doc offers, and ask the owner whether to add the step to the doc first, or leave those lines unchecked.

### Build and files

Build the app as the project's app-testing doc says (`app.doc`): the driver runs the binary as it is, and an old binary can fail on newer data. Then write the tester's files:

```bash
E="$(pwd -W 2>/dev/null || pwd)/.cache/e2e/$(date +%F)-<area>"   # absolute, for the picker stub; Git Bash's pwd -W gives C:/..., which Windows programs read; .cache is ignored by git
rm -rf "$E" && mkdir -p "$E"
npx wf testdata e2e-files <area> --out "$E"   # the area's fixtures, and each quick profile's archives
```

The tester cannot run the generator, so everything it picks must be in `$E` before the walk. The command's last line lists the typed fixtures with no file of their name. A typed text needs none. A fixture that is picked as a file and has none cannot be walked: leave it out, name it in the report at the end, and ask whether to build it.

## 4. Walk

Run the `e2e-tester` agent with only these lines. Do not add what you expect it to find, or anything about the code:

```text
Area: <area>
Journeys: <DS-ids, and each uncovered line to walk from the story>
Scenarios: <for each journey, its Starts from state and the scenario that holds it, from the journeys report, such as "DS-DR-15: due-within-seven-days -> downlink-mixed-overview">
Fixtures: <for each journey, its typed and date fixture IDs, each picked one with its file in $E>
Deferred: <DS-ids, or none>
Files: <$E>
```

One app window runs at a time, so journeys run in one agent, one after another. With more than `e2e.journeysPerAgent`, split them across agents run one after the other, so no one context grows too large. In Claude Code, pass the model `e2e.testerModel`; in OpenCode, use the session model.

## 5. Replay

Each draft must reproduce before it counts. Replay its `Replay:` steps yourself:

```bash
npx wf app start --fresh --scenario <scenario>
npx wf app run '<step>' '<step>' 'lines <text from the evidence>'
npx wf app stop
```

- **Reproduces:** keep it.
- **Does not reproduce, or the steps fail before the fault:** drop it, and keep its title and reason for the report at the end.
- **An Info draft about the story itself:** keep it without a replay. It is a question for the owner, not a fault.

Read each kept draft against its story before it goes on. A draft that the story does not support, such as a wish beyond its acceptance lines, becomes Info with that said in its note.

## 6. Ledger

Write the kept drafts to `.cache/e2e/findings.json` and add them with the review ledger's tool, so they live with every other finding:

```bash
npx wf ledger add .cache/e2e/findings.json   # prints each new E2E- ID
npx wf ledger check
```

Do not touch `Last reviewed` or `Deep reviewed`. An E2E run is not a code review.

## 7. Ask for verdicts

Ask the reviewer once, as the asking rules say: the question tool for four or fewer quick ones, else one `triage` ask page with these options as its `verdicts`. One question per new E2E- finding, with its ID, severity, title, and the evidence in a line. Options: Accept, fix now; Accept, fix later; Defer; Reject. Recommend one and say why. Write each answer with `npx wf ledger set <ID> --status <accepted|deferred|rejected> --decision "<answer>, <date>."`.

Accepted findings are work. Fix the small ones now with the owner's yes, and replay their steps to show the fix. A larger one is proposed as a session of its own. A fixed one becomes `fixed` with the commit in its note, and the next code review or E2E run confirms it.

## 8. Log the run

Add one row to the run log: the date, the area and journeys, drafts, kept after replay, accepted, how many a unit test or the screen review would also have caught, and the run's tokens if they can be read. The row is what shows whether this is worth keeping. A project with no run log yet starts it with this header:

```markdown
| Date | Area and journeys | Drafts | Kept after replay | Accepted | Also caught elsewhere | Tokens |
| --- | --- | --- | --- | --- | --- | --- |
```

## Do not

- Do not let the tester read code, the ledger, or this chat's reasoning.
- Do not use `--real`, real personal data, or a real outside service. Every file comes from the project's synthetic test data.
- Do not count a draft that did not replay.
- Do not run it unasked: it costs about as much as building a chunk.

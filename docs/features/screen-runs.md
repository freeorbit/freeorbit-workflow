# Screen runs between light and deep

Two more runs for the chunk-end screen review, for when shared code reaches most screens. Written on 2026-12-06 from the kit's code and one project's scope module and logs; no run was timed for it.

The page's part is built (v1.37.0), and the targeted run in the kit (v1.38.0), where it waits for a project's module to trace a change. The sample run is built (v1.39.0).

## What a project met

The choice page offered nothing between no screens and all of them.

- **The page.** Light: 0 screens. Deep: 419 screens, 418 of them only through shared code, about 21 min. Defer, already used once.
- **Why the light list was empty.** The project's `screens.scope` module reads imports by file. A file that pages in more than one place import is deep, and the shell, the tokens, the app's own styles, and the shared frame styles reach every screen.
- **One changed rule reaches all.** The module knows which file changed, not which part of it, so one token or one class in a shared file lists every screen that shows the file.
- **What a deep run costs.** The project's log has two deep runs of 310 screens lost at about 35 min together, 100 screens shot again in about 12 min, and 45 in about 4 min.
- **The page's time is not measured.** It is 3 seconds a screen, whatever `screens.runs.review.jobs` says, so the 21 min above is a guess. The log's runs took 5 to 7 seconds a screen.
- **Reading follows shooting.** A run lists a screen to read only when a picture's hash changed since its accept. A shared change that moves nothing costs machine time alone; one that moves every screen also costs a reader for each.

## What the three runs cannot say

Light, deep, and defer leave two questions the page cannot answer.

- **"Shared" is two cases under one count.** A file several pages import has a true list of screens, often short. A file every screen shows has no list but all of them. The page shows one number for both.
- **Nothing is quick and still looks.** Deep looks at everything, and defer looks at nothing. A person who wants to know in two minutes whether the change broke anything has no run to pick.

## The runs proposed

The three runs stay as they are. Two more are offered when they can do something.

| Run | Shoots | Who names the screens | An accept marks |
|---|---|---|---|
| Light | Screens a change reaches in one place | The scope module | What it shot |
| Targeted, built | The light list, and deep screens the changed part reaches | The scope module | What it shot |
| Sample, built | A short list, a few from each group | The agent, checked by the kit | What it shot |
| Deep | Every screen due | The scope module | What it shot |
| Defer | Nothing | — | Nothing |

- **One rule for marks.** Every run marks only the screens it shot, as a light run does today. A screen no run shot stays due on the deep list, so no screen is cleared on a trace's or a model's word alone.

### Targeted

A list the project's module gives when it can place the change inside a shared file.

- **The contract.** `lists()` may also give `targeted`, a map like `deep` of the screens on its deep list that the changed part reaches, and `untraced`, the changed files it could not narrow. A module that gives neither changes nothing.
  - `lists()` is given `trace`: true when the kit will read the two, for a targeted run, a sample run (whose closing line says what to run next), `scope`, and the page. A light or deep run and an accept pass false, so the module traces nothing for them.
  - The kit takes a screen from `targeted` only when the module's own lists have it as due, so a trace can leave a screen out and never add one.
- **What the run takes.** The light list and those screens. A screen left out of an accept, and one never accepted, are on the deep list only, as they are for a light run.
- **When the row shows.** When the list is longer than the light one and shorter than the deep one. With files in `untraced`, the row names them and says a targeted run does not cover them.
- **When it is recommended.** In place of a deep run that shared code alone asks for, when no file is untraced and no screen waits for an accept or was left out of one. With an untraced file the page offers it and recommends deep.
- **The command.** `npx wf screens --targeted`, shown and shot as a review run, with the same options as light and deep. Accepted, it is the chunk-end run and clears a deferral, as a light run does. `scope --names targeted` lists its screens.
- **How a module might trace**, for the project above:
  - A stylesheet: the custom properties and class selectors in the changed lines, then the files that use each, then their screens through the import graph it already builds.
  - A script: the exported names the changed lines sit in, then the files that import those names. The module already follows named imports through re-exports.
  - Changed lines in no named thing, such as a reset, an element selector, or a helper every export calls, put the file in `untraced`.
- **What it can miss.** A class name built at run time, and a style a parent hands down to a child it does not name. This is why the screens it leaves out stay due.

### Sample

A short list the agent picks, to look at something soon.

- **Who picks.** The agent, in the screen-review skill, before it builds the page, when the deep list is over twice the cap. It reads `wf screens scope` and the diff, and groups the deep list by what the change could move: a layout, a component, an area.
- **What it writes.** `.cache/screens/sample.txt`: one screen a line, under `#` lines that each say why the names below were picked. The cap is `screens.sample`, 24 by default.
- **What the kit checks.** `npx wf choose screens --sample @<file>` and the run both stop, saying what is wrong, unless the file names a screen, no more than the cap, and each is on the deep list. `wf choose` itself calls no model.
  - The path is a plain one inside the project, since it sits in the command the page returns. A link out of the project, or a file over 64 KB, is not read.
  - A line that is no screen of the project is counted and never said back, so a file named by mistake, such as one that holds a secret, is not printed by the check that refuses it.
- **The page shows the pick.** A table under the runs has a row for each screen, with its group's reason on the first, so the person reads all of what will be shot and can ask for others before sending.
- **The command.** `npx wf screens --sample @<file>`. It is a review run: it waits for the code review, and shows where `screens.runs.review` says, headless for a web app and on virtual displays otherwise by default, as a run by name follows `screens.runs.build`.
- **What the result says.**
  - No sampled picture changed: the run says so, and that the rest of the deep list is still due.
  - Any changed: the run says to run deep, or targeted when there is one, before anything is accepted.
  - A screen failed to shoot, or could not be reached: the sample is not whole, and says nothing yet.
  - Only a deep run takes every screen left. A targeted run, where there is one, is named as the next look.
- **Its own list.** It takes no `--area`, which would shoot part of it. It does not shoot over a light, targeted, or deep run not yet accepted, as a run by name does not. Its time is not kept as a measure: a few screens are mostly the apps starting.
- **Not the chunk end's run.** An accept marks the screens it shot. It is not the last run and clears no deferral, since the review the chunk end asks for has not happened.
- **Never the kit's recommendation.** The page recommends light, targeted, or deep, each from a list. The agent may recommend a sample in its note, with its reason.

## The page

Three changes to the page, apart from the new rows. These are built.

- **A row that can do nothing is not offered.** With no screens on the light list, the page has no Light row, and its first line says why.
- **The shared count is split.** "Every screen shows it" and "Several places import it" are two tiles, each with its files, and `scope` prints both. A file several places import shows how many screens it reaches, the widest first, since one file is often behind most of a long list.
  - A file is every screen's when it reaches each of the project's screens. Screens marked at different commits can leave it short of that, and it then counts as several places'.
- **Times are measured.** A light, targeted, or deep run keeps its seconds a screen, its jobs, and where it showed in `.cache/screens/times.json`. The page reckons from the last one, and says "a guess" until there is one.
  - Only a run of ten screens or more that took Default alone and shot every screen is kept. A failed run stops early or waits out timeouts, and more pictures a screen is another pace.
  - The file is this checkout's, not the shared record's: a time is a fact about one computer.

## What was weighed

Each of these was considered and left out of the proposal.

- **Marking the screens a trace leaves out.** It would empty the deep list at once. A wrong trace would then hide a change for good, with nothing to say a screen was never looked at.
- **A clean sample clearing the deep list.** A sample is evidence, not a list of what the change reaches, so the same objection holds.
- **The model picking inside `wf choose`.** The kit's commands give the same answer for the same project. The pick is the agent's, written to a file a person can read.
- **More jobs, to make deep quick.** The project's log has a deep run at 4 jobs losing two screens to first-load timeouts, and 3 jobs shooting all 310. More at once is not free.
- **A looser picture compare.** Counting a picture as unchanged within a few pixels would cut the reading, not the shooting, and belongs to a proposal of its own.

## Open

Questions the build needs answered first.

- **The sample's cap.** 24 is a guess at two minutes of shooting. The measured seconds a screen should set it.
- **Targeted with untraced files.** Built as offered with its warning, and not recommended. Whether it should be held back until the module can place every change is still open.
- **A sample and a deferral.** Built so that it does: a sample clears no deferral, and a defer after a clean sample counts, since the deep list is as long as it was. Whether a clean sample should soften that is still open.

## Order to build

Each step is useful without the next.

1. The page: the dead row, the split count, and measured times. The kit alone. Built in v1.37.0.
2. Targeted: the contract, the run, and the row in the kit, built in v1.38.0; then the trace in a project's module, not written yet. The changelog's v1.40.0 entry has the steps for a project's agent, with a first real run of each.
3. Sample: the skill's step, the check in `wf choose`, the run, and the result's words. Built in v1.39.0.

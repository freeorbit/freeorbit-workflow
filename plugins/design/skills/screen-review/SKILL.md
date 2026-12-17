---
name: screen-review
description: >-
  The one screen check. A run is light (screens one change reaches on its
  own), targeted (those a traced change to shared code reaches), deep (also
  screens reached through shared code), a sample the agent picks, or
  deferred, and
  takes Default: the app's window beside its frame, as a new install shows it.
  It takes Narrow (the whole page) and the Stress look only when asked, in a
  project that sets them. A blind screen-reader
  agent names each difference from the frame and each fault (clipping,
  wrapping, things out of view), and the main session reads every flag. Use
  while building a screen, at chunk end after the code review when UI files or
  frames changed, and when the designer reports a visual issue or asks whether
  a screen looks right.
---

# Screen review

**First, check the switch:** run `npx wf features check screens`. If it exits 1, this project has screens off: stop, and give the person the line it printed. If it exits 2, show that line and stop, since the config cannot be read. Its ask pages need ask pages on too: when `npx wf features check ask` exits 1, ask each of those questions in the chat instead, and skip piping into `wf ask page`.

This looks at screens against their frames. It does not test flows; for that, use the project's app-testing skill, `app-testing` or `web-app-testing`. It drives the app through `wf app`, and its settings are `screens` in `.workflow/config.json` (`npx wf config` prints them).

Each kind of run says where its apps show and how many at once, in `screens.runs`: `review` for a chunk-end `--light`, `--targeted`, or `--deep` run and for a sample, `build` for named screens, `--chunk`, or `--all`.

- `show` is `screen` (one app on the person's screen, to watch), `virtual` (each app on its own KWin virtual display, off it), `headless` (a web app's browser with no window), or `auto` (headless for a web app, virtual for any other). `--show` overrides it for one run.
- `jobs` is the most apps at once with `virtual` or `headless`, held to the number of cores; `--jobs` overrides it for one run. `screen` is always one app.
- Each run says on its first line where it shows and how many apps. Without `kwin_wayland`, a `virtual` run shows on the person's screen, one app at a time, and says so.

- Each screen takes one app session a viewport: the Reach is walked once and the picture taken. With `--stress`, the stress look is then put on the same page and taken again.
- Each app builds a scenario once for the run, and copies it for every start.

## The screen list

Every row in every area's screen list (`<area docs>/design/screens.md`) is a screen, and each has a **Reach**: the test-data scenario, then `app-testing` run steps, joined by ` › `.

```text
`downlink-wait-mixed › go #/plugins/downlink/requests › click Brightcart`
```

- **Frame tables** hold design frames. A Reach opens the closest scenario on the frame's state.
- **Unreached frames.** `none, <chunk>: <reason>` means no scenario reaches that state yet, names the open chunk that will, and says what it needs. `cannot: <reason>` is a state run steps cannot hold at all, such as a hover.
- **The gate.** `npx wf screens --gate <chunk>` lists each frame showing the chunk's stories that has no plan to be reached.
  - At chunk end, before the code review, a frame fails when it is not reached and does not wait on a later chunk.
  - At chunk start, `--gate <chunk> --start` lets a frame wait on this chunk, which is where it gets reached.
  - At both, a frame with no Reach fails.
- **"Screens with no frame"** holds test states no frame draws. They are checked for faults and against their last accepted pictures.
- `npx wf screens --check` belongs in the project's checks, and needs `screens.scenarios`, a command that prints the scenario names. It fails on a frame row with no Reach, a Reach naming no scenario, a scenario on no row, and a `none` with no chunk or a done one. A new frame or scenario gets its row in the same change.

## Who writes the Reach, and when

| When | Who | What |
| --- | --- | --- |
| A frame is drawn (Step 2) | Whoever draws it, in the same change | Its row gets a Reach, usually `none, <chunk>: <reason>`, since no scenario holds the state yet. The `design-frames` skill says so. |
| Chunk start | The agent runs the gate; the designer decides | `--gate <chunk> --start` lists this chunk's frames with no Reach or no chunk to reach them. Each is reached in this chunk, or waits on a later chunk with the designer's yes. |
| A scenario is built | The developer, in the same change | It becomes the Reach of each frame whose state it holds, or a row under "Screens with no frame". The `design-test-data` skill says so. |
| A screen renders | The developer | Write the Reach's run steps and check them with `npx wf screens <screen>` before building the next screen. |
| Every check | `npx wf screens --check` | Fails a row with no Reach, a Reach naming no scenario, a scenario on no row, a `none` with no chunk, or one waiting on a done chunk. |
| Chunk end | The agent, then the designer | The gate passes before the code review; then the review below. A pair in the wrong state means the Reach is fixed, not the frame. |

The project's four-steps doc runs the gate at chunk start and chunk end. A Reach never moves to a later chunk without the designer's yes.

## The pictures

Each run takes Default, as a new install shows it. Narrow and the stress look are a project's own: each is off until `screens.narrow` or `screens.stress` is set, and then taken only when the designer asks. In a project that sets neither, never offer them.

A web app's pictures are taken with reduced motion: its pages read `prefers-reduced-motion: reduce` (`screens.reducedMotion`, on by default), so no picture catches a row rising or a shimmer moving. The project's CSS must honour it, turning its moves off under `@media (prefers-reduced-motion: reduce)`; a screen that still moves shows *app changed* every run. Never make the app detect the kit's browser instead. A desktop (Tauri) app's pictures follow the desktop's own motion setting.

- **Default**: the app's own window, beside its frame.
- **Narrow**: `screens.narrow`, the whole page scrolled and joined. Only when asked for. The flags name every viewport to take: `--wide --narrow` for both, `--narrow` alone for Narrow only.
- **Stress look**: `screens.stress`, the choices most likely to break, together. Only when the designer asks for it: add `--stress` with the viewports, such as `--wide --stress`.

**Reading a pair.** The scenario is the closest one, not a copy of the frame's data.

- Names, counts, and text lengths differ. Set those aside.
- The state must match: the step, the open panel, the branch. When it does not, fix the Reach.
- Everything around the data must match the frame.
- When the data itself causes a fault, such as a long name wrapping badly, raise it with the designer and ask how to fix it.

A screen is listed to read when its app pictures **or its frame** changed since the last accept, or it is new: *app changed*, *frame changed*, *both*, or *new*. *Frame changed* means the design moved, so the code follows the frame, or the frame change goes to the designer.

## Light and deep

`npx wf screens scope` gives two lists, and about how long each takes, from the project's `screens.scope` module.

- **Each screen has its own mark**: the commit each of its pictures was last accepted at. A screen is due when a change that reaches it landed after its own mark, so an accepted run moves the screens it took and leaves the rest as they were. Pictures nothing has reached since their marks move with it, when the run was shot with no uncommitted changes, so the marks stay a few commits.
- **A screen never accepted stays due**, on the deep list, until an accept takes it: through a deferral, a merge, and other runs' accepts. So does one whose mark was lost, such as to a deleted worktree's commit. `scope` names both, the first 30 of each, and counts lost Narrow and Stress marks, which are due when a run takes those pictures. A light run takes one only while a change reaches it in one place.
  - The record is this computer's, so on a new computer or a fresh clone every screen is on the deep list until one deep run is accepted.
  - An accept and a defer keep each mark's commit by a local ref under `refs/wf/marks/`, so git's cleanup after a squash merge loses no mark. A plain push does not send them.
  - A screen nothing reaches has no picture to accept: the first accepted run that held it marks it as looked at.
- **Uncommitted changes need no commit first.** A run shot with them is shot at a snapshot of the working tree, taken before its first picture, and the accept marks it. Committed as they were shot, the changes leave those screens accepted; a change made after the snapshot makes them due, as it should.
  - The snapshot is a local commit under `refs/wf/screens/`. A plain push sends branches only, so it stays on this computer; a mirror push, or a refspec of `refs/*`, would send it. An untracked file whose name may hold a secret, or one over 5 MB, is left out and named.
  - An accept drops a snapshot no mark names once it is 14 days old. To drop them all, `git for-each-ref --format='%(refname)' refs/wf/screens/ | xargs -n1 git update-ref -d`; the screens marked there show due again.
  - The project's `screens.scope` module must count the working tree and untracked files in what changed since a mark, as `git diff --name-only <mark>` plus `git ls-files --others --exclude-standard` does.
- **Light**: screens a changed file reaches in one place only, such as its own page, its route, or its frame.
- **Targeted**: the light list, and the deep screens the changed part of a shared file reaches, such as the pages that use the one class that changed. Only a project whose `screens.scope` module gives `targeted` has it.
  - The rest of the deep list stays due: a run marks what it shot, and no screen is cleared on a trace's word.
  - Files the module could not narrow are `untraced`, and a targeted run does not cover what they reach; `scope` and the page name them.
- **Deep**: every screen due, with those a changed file reaches in more than one place, such as a shared component, the shell, the tokens, or the shared frame styles. A light run takes its screens off this list too.
- An accept and a defer lock the record. A second one waits, and says so after two seconds; it takes over only a lock over a minute old, left by a run that died, and otherwise gives up after 70 seconds having written nothing, to be run again.
- The state lives on this computer in the main checkout's `.cache/screens/state.json`, with the accepted pictures. Every worktree reads and writes that one record, so a run accepted in a worktree counts everywhere and outlives it.

## While building

As soon as a screen renders, check it on its own, and fix what differs before building the next one. Accepting it moves that screen's mark, so it leaves both lists:

```bash
npx wf screens <screen>
```

## At chunk end

After the code review and the fixes for its findings, when UI files or frames changed. Never start it while the code review runs, because a fix can change a screen. The gate, `npx wf screens --gate <chunk>`, has passed before the code review, as the project's four-steps doc orders it.

1. **Rebuild the app**, so the pictures are of the fixed code. With `app.build` set, `wf screens` builds it itself before it shoots; with `app.sources`, it refuses a binary older than what it is built from.
2. **Scope.** Run `npx wf screens scope`. Both lists empty: stop here, unless a backend change altered words on a screen; then run those screens by name.
3. **Ask the designer** on the choice page: `npx wf choose screens | npx wf ask page -`, then the `ask-page` skill's steps.
   - **Pick a sample first** when the deep list is over twice `screens.sample`, so the page offers a quick look beside the long run:
     - Read `scope`'s shared files and the diff, and group the deep list (`scope --names deep`) by what the change could move: a layout, a component, an area.
     - Write `.cache/screens/sample.txt`, one screen a line, a few from each group, under a `#` line that says why that group. Stay within `screens.sample`.
     - Build the page with `npx wf choose screens --sample @.cache/screens/sample.txt | npx wf ask page -`. It stops, saying what is wrong, when a name is not on the deep list or the file is over the cap.
   - The page shows the pick in a table under the runs. It never recommends the sample; say in your note when you would start with it, and why.
   - The page shows both lists' counts and times, how many only shared code reaches, how many were never accepted or lost their mark, and whether the code review covers HEAD. Each run, light, targeted where there is one, deep, or defer, shows its command; where the apps show, the areas, and the pictures the project sets are options.
   - A light run with no screens is not offered; the page says there is none.
   - A targeted run is offered when the module traced the change to fewer screens than the deep list. The page recommends it in place of a deep run that shared code alone asks for, unless a file is untraced or a screen waits for an accept.
   - Shared code shows as two counts with their files: what every screen shows, such as the shell or the tokens, and what several places import, whose screens are a shorter list. `scope` prints both.
   - It recommends light; deep when the light list is empty and the deep one is not, or when a light run would leave at least as many screens as it takes, through shared code or as never accepted.
   - Before a deep run, check how much of the usage limit is left. A time is reckoned from the last light, targeted, or deep run on this computer, kept in `.cache/screens/times.json`; until one of ten screens or more shoots every screen here, taking Default alone, the page says the time is a guess.
   - Defer runs `npx wf screens --defer` and shoots nothing. The lists keep growing until a run.
   - With no browser pane, ask in the chat with the same runs and options.
   - A sample is a look, not the review. Its run ends by saying whether a sampled screen changed: when one did, run the wider run it names before accepting anything. Its accept marks only what it shot, is not the chunk end's run, and clears no deferral, so ask again for the run that is.
     - It takes no `--area`, and does not shoot over a light, targeted, or deep run not yet accepted. A sample with a screen that failed or could not be reached is not whole, and says nothing about the change.
4. **Run** the command the page returns, `Command:` at the head of its answers, such as `npx wf screens --light`. Do not ask which pictures: both take Default. Only when the designer asks for other pictures, name every viewport to take, such as `--wide --narrow`, and add `--stress` for the stress look.
   - `--chunk N`, `--all`, and names check just those screens; accepting them moves their marks. These, and `--area` alone, refuse while a light, targeted, or deep run, or a sample, is not yet accepted, since they would replace it as the run to accept: accept what was read first, then shoot. `--replace` drops the run.
   - `--area <id>` narrows any run to that area's screens, such as `--deep --area uplink`; several are joined by commas, and `scope --area <id>` shows that part of each list. Use it when the designer asks for one area. Its accept marks that area's screens; elsewhere, only pictures nothing has reached since their marks move with it.
   - `--light`, `--targeted`, `--deep`, and `--sample` refuse until the code review ledger has reviewed or deferred at HEAD. `--force` is for a run the designer asks for outside chunk end.
5. **Triage.** Run `npx wf screens --brief`. It writes the listed screens into briefs of up to 24 pictures each, so 24 screens at one picture a screen, and prints the reader's model. Start one `screen-reader` agent a brief, all at once, on that model, each with the prompt `Brief: <path>` and nothing else. Each returns one line a screen: `same`, `differs`, `fault`, or `could not read`.
6. **Look.** Read in full every pair a reader flagged, every *frame changed* pair, and every picture a reader could not read. Enlarge a doubtful spot: crop and scale into `.cache/view/`, since the image reader caches by path.

   ```bash
   magick <picture> -crop 700x300+500+400 +repage -scale 300% .cache/view/crop-1.png
   ```

   A reader's flag that is not there in full is dropped. Name any you dropped in the report.
7. **Fix or record.**
   - Fix a difference or fault now, and run those screens again: first accept the rest of the run with `npx wf screens --accept --except <screen> ...`, so the run is kept, then shoot those screens by name.
   - A difference the designer accepts goes in the frame or in the decisions log, never only in the code.
   - To ask the designer about differences, use a `compare` ask page, one pair a difference, from `npx wf design annotate --ask` with an amber `drift` or red `bug` box, and the choice each needs as its question. Without a browser pane, send the annotate sheet first, and name where to look.
   - A fault you do not fix goes in the open questions log.
8. **Report.** Tell the designer each screen read, with a line on what you saw, which lines came from a reader only, and what you did not read at full size. Give the reached count from the run's last line, and name any frame still waiting on this chunk.
9. **Accept** only once every flagged screen was read and its faults fixed: `npx wf screens --accept`.
   - It accepts only the last run's screens, and only the pictures taken in it.
   - **A partial accept**, when some screens wait on a fix, such as a fix chunk: `npx wf screens --accept --except <screen> ...` leaves those out, and `npx wf screens --accept <screen> ...` takes only those. A long list goes in a file, one name a line, as `@<file>`.
     - Accept a screen only when it was read as step 6 says and has no fault left. Leave out every screen with a reader's flag you have not read, a fault, a wrong state, or a frame difference the designer has not settled; a *frame changed* pair is read in full even when its reader said `same`.
     - A screen left out stays so until an accept takes its Default. An accept on a branch that does not list it or cannot reach it, one that leaves it out again, and one of only its Narrow or Stress pictures do not clear it; it shows as held only where it can be shot. An accept that takes its Default clears it on any branch, so on a branch without the fault name it in `--except`.
     - Each screen left out goes in the fix chunk or the open questions log, as step 7 says.
     - The screens taken are marked; the changed screens left out keep their marks, so they stay listed to read and due until an accept takes them, from this run or a named run.
   - Each picture taken is marked at the commit the run was shot at. A screen that did not shoot keeps its mark and stays due until accepted; one the run could not reach is marked, since it was looked at. A light, targeted, or deep run also clears any deferral.
   - Accepted hashes stay on this computer, in the main checkout, so on a new computer every screen is new.
10. **Stage the built pictures.** While the board shows built screens, the accept copies each screen's Default picture to `design.built`. A picture the same as the one there, differing only in how its letters are drawn as when another computer shot it, is not copied; nor is one whose change is as small as a letter or two, a small icon, or a thin band's slight tint, so after such a change look at the picture. When pictures nobody changed are still copied on each run, raise `design.samePicture.built` in the config. Commit those with the chunk, so the board shows them once the story is Built.

The designer can also ask for a review at any time. Ask the same question, light, targeted, or deep, without defer. `npx wf screens --sheets` puts the listed pictures six to a sheet, for a quick look by hand.

## Do not

- Do not accept a run whose flags you have not read.
- Do not run every screen for a change that cannot reach them.
- Do not defer without the designer's answer.
- Do not change a frame to match the code without the designer's yes.

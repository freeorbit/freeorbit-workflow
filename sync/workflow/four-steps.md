# Four steps

The project is built in four steps, and each area goes through them on its own. The areas are listed in `areas` in `.workflow/config.json`. Finish a step before starting the next one for that area.

<!-- wf:local areas -->

## The four steps

### Step 1. User stories and flows

Who the user is, what they are trying to finish, and the path they take. Written as stories with acceptance criteria and as mermaid flows. No screens yet, and no tech stack.

- With testdata on, the blind designer's story check reads the new stories and returns a few ranked questions about their gaps and contradictions. The story's owner ends each high-risk acceptance line with `Risk: high (<why>)`. <!-- wf:feature testdata -->
- An area whose rules come from source documents, such as a domain product's, starts with Step 0, source analysis, as [project-kinds.md](project-kinds.md) says. <!-- wf:feature testdata -->

### Step 2. Design frames

Screens and interaction for the stories from Step 1, drawn as frames that the designer reviews. Design follows the stories. It does not invent a new journey.

<!-- wf:local step-2 -->

### Step 3. Architecture

Where code lives, how the parts talk, and the tech stack. Open questions from Step 1 get answered here, or get an explicit "still open" with a reason.

- When Step 3 picks the stack, set `app.kind` to `tauri` or `web`, and `features.app` to on if it is off, as `npx wf features` shows, so the app driver and its skills come on.
- Step 3 ends by adding the area's chunks to [build-order.md]({{path:buildOrder.file}}), following [Making or updating an area's order](build-order.md#making-or-updating-an-areas-order).
- It lists each outside thing the stories need, such as a server, a model, a sign-in, a file picker, or another computer, and the chunk whose stand-in lets a scenario reach those screens.

Each area also designs its data in Step 3, before any chunk builds it, in its own `data-model.md` from the kit's `features/docs/templates/data-model.md`, beside `architecture.md`.

- **What it holds.** Where the data lives, the entities and how they relate, each table's fields, keys, and constraints, the index each hot path's query needs, which fields are sensitive, how long rows are kept and what a delete takes with it, and how migrations run.
- **A design, not the SQL.** The area's first build chunk writes the schema and its migrations from it, and the code review checks them against it, by CS-DATA in [code-standards.md](code-standards.md). <!-- wf:feature review -->
- **If it stores nothing,** the file says so in one line, with why.
- **Its conventions.** The model follows [data-standards.md](data-standards.md). When the area picks a store the project has not used yet, its engine, such as `postgres` or `sqlite`, is added to `review.dataEngines` and `npx wf docs sync` writes its conventions there. The project's part of that doc sets table names to singular or plural. <!-- wf:feature review -->
- **Its languages.** When the area picks its stack, each language its code is in, with the globs of its files, is set in `review.languages`, as `npx wf docs languages` suggests, and `npx wf docs sync` writes each one's rubric. <!-- wf:feature review -->
- **At a glance.** The model starts with At a glance, splits its tables into parts with a small diagram each, and keeps one-row tables under one `### Single rows` per part. `doc:check` warns when the first section is another, a diagram is too large, or one file holds too many tables.
- **Reviewed with the architecture.** The agent drafts it from the stories, the architecture, the threat model, and the hot-paths doc, and the owner reviews it with the rest of the step. A choice of store, or of what is kept and for how long, is asked with the rest of the step's questions.
- `npx wf doc:check` fails while an area is past Step 3 and its `data-model.md` is missing or still the template. An area whose Architecture step is dated before 2026-11-21, when the kit added this, or not dated, is warned instead.

The first area to finish Step 3 also drafts the threat model, from the kit's `features/review/templates/threat-model.md`, into the file `review.threatModel` names.

- It says what is protected, who could attack it, and each boundary where trust changes.
- The agent drafts it from the architecture and the stories, and the owner reviews it with the rest of the step.
- A later area adds its own assets and boundaries.
- `npx wf doc:check` fails while an area is past Step 3 and the threat model is missing or still the template.

It drafts the hot-paths doc beside it, from the kit's `features/review/templates/hot-paths.md`, into the file `review.hotPaths` names.

- It says what the person waits for and each budget, how large the data gets, and each hot path with its files.
- The agent drafts it from the architecture and the stories, and the owner reviews it with the threat model.
- A later area adds its own paths.
- With `review.hotPaths` set, `npx wf doc:check` fails while an area is past Step 3 and that doc is missing or still the template. `wf init` sets it; a project without it has no hot-paths check.

<!-- wf:local step-3 -->

### Step 4. Implementation

Build what Step 2 and Step 3 describe, in the order from [build-order.md]({{path:buildOrder.file}}). Stories are the acceptance check. Each chunk opens with the [chunk-start check](#chunk-start), and checks the stories against the frames again while it builds.

## Per area

Each area repeats the four steps on its own. An area is not started at Step 3 because another area reached Step 3; it has its own Step 1.

<!-- wf:local per-area -->

## Steps can be revisited

The frames are a first pass. They are simpler than the product will be, and they change as the requirements and the understanding grow.

Step 2 can be reopened after Step 3 or Step 4. A return to Step 2 is followed by updating Step 3 and Step 4 for what changed. The old frames and the old architecture are not final.

The same loop applies to each area on its own. Revising one area does not reopen another area's steps.

A story added to an area past its Step 3 gets a chunk row in the same pass, as in [the build order](build-order.md#making-or-updating-an-areas-order). It does not wait for the next chunk start.

When a frame, story, or architecture note changes, update the matching doc in the same pass: the area's screen list, the frames doc if the file layout changes, and the decisions log (`wf decision add`) only when something is actually agreed.

<!-- wf:local revisit -->

## Tracks

Each change takes one of three tracks, so the ceremony fits its size.

- `npx wf ready <track> [chunk]` runs the scripted checks before work starts, and `npx wf done <track> [chunk]` before the pull request. Each check prints OK, WARN, FAIL, or SKIP, and a bypassed full check BYPASS. A WARN holds nothing up: read it, and put right what you can.
- Each ASK line is a judgement the agent answers itself, and raises with the owner when the answer is no.

| Track | For | Steps |
| --- | --- | --- |
| Quick | A fix to docs, tools, or the workflow's own files | A branch, the change, the project's quick check (`tracks.check`), and a pull request.<br>• No chunk start or end, code review, or screen check |
| Chunk | A few whole stories in one area past Step 3 | Chunk start, the build, and chunk end, below |
| Area | A new area, or one going back to Step 1 | The four steps, above, then each of its chunks on the chunk track |

- A quick change stays within `tracks.quickPaths`, and outside `tracks.notQuick`, such as a test-data spec. One that reaches app code, a story, or a screen is a chunk, and `wf done quick` fails on it. A frame under `docs/` is a quick path, so redraw one on the chunk it belongs to.
- The chunk track's done list runs the project's full check (`tracks.fullCheck`). It checks that no sign-off is open and, with the review and the screen check on, that the ledger covers HEAD and the screen gate passes.
- When a track is in doubt, take the larger one. A chunk that turns out small costs a review, and a quick change that was really a chunk skips one.

<!-- wf:local tracks -->

## Chunk start

Before anything in a chunk is built, run `npx wf doc:facts status` for where things stand, and start the chunk's branch, as in [branches.md](branches.md).

When the person has not named the chunk, ask which on the choice page, `npx wf choose chunk | npx wf ask page -`. It lists each chunk that can start, any in progress, and a quick fix, each with its `wf ready` command.

A chunk split into lanes runs chunk start and end once per lane, as in [build-order.md](build-order.md#lanes). Then, in order:

- Check the stories against the frames, below.
- Put any story added or changed since the last chunk start into the [build order](build-order.md#making-or-updating-an-areas-order): an existing chunk or a new row. Move this chunk's row to In progress.
- If the chunk builds on an outside service, make one real call first and read that service's rules for clients. A stand-in proves only what it was told. The chunk that first uses an outside thing also builds its stand-in, so a scenario can reach the screens behind it. A test-only stub is not enough.
- With testdata on, run `npx wf testdata stale <area> --chunks <this>,<next>`, and refresh each story it lists with the `design-test-data` skill. <!-- wf:feature testdata -->
- With the screen check on, run `npx wf screens --gate <this> --start`, as `wf ready chunk` does. It fails a frame of this chunk's stories with no Reach, or `none` naming no chunk. A frame waiting on this chunk is reached in it; one waiting on a later chunk needs the designer's yes below. <!-- wf:feature screens -->
- Read the status's `Revisit` lines. Each untied question whose trigger may now hold goes to its role in the questions below, and one that holds moves under this chunk's heading. Give a trigger to each question under `No revisit trigger`, or ask its role for one.

- Decide whether the chunk needs a plan, by `tracks.plan`, as in [A chunk's plans and runbooks](writing-docs.md#a-chunks-plans-and-runbooks). When its work goes beyond its stories, offer the owner a short one with the questions below; only they may skip it.
  - Before you build, write in its note the plan's path, the IDs of the decisions it was agreed in, or `Plan: none, <why>`.
  - Once a plan is written, run `npx wf plan <chunk>` and put right what it says, before you build.

<!-- wf:local chunk-start -->

- Before building a guard, a check, a tool, or test data to make a check easier, say what it protects, what it costs, and what would show it is not worth keeping. Put it to the owner with the questions below.
- Ask once, in one set of questions, each to the role that owns it: each drift with its suggested fix, each change to the build order, and each question the steps above raised. Work that depends on none of the answers can go on.
  - On an ask page, that is a `batch` page by role, with the order as a `rank` question. The open questions whose trigger holds go on a `triage` page, and a plan to approve on a `plan` page.
  - A test-data refresh's rules go on their own page: `npx wf testdata review <area> --chunk <this> | npx wf ask page -` for the owner's, and `--team` for the craft rules. A solo project gets one page, with the craft rules as one row. <!-- wf:feature testdata -->
- Last, run `npx wf ready chunk <this>`. Fix each FAIL and answer each ASK before anything is built.

## Chunk end

Before the commit proposal, in this order. The parts below say how.

1. When UI files or frames changed: `npx wf screens --gate <chunk>` passes. <!-- wf:feature screens -->
2. Run the project's full check, `tracks.fullCheck`.
3. Run the `code-review-ledger` skill in diff mode, and fix the findings the reviewer accepts. With `review.gates.commit` on, commit the chunk's code with the `commit` skill instead: its review is this one. <!-- wf:feature review -->
4. When UI files or frames changed: run the `screen-review` skill, after any accepted review findings are fixed and never beside the review. <!-- wf:feature screens -->
5. `npx wf testdata trace --chunk <chunk>` lists no held line or rule proven by nothing. <!-- wf:feature testdata -->
   - While no area has a test-data spec, it lists each line nothing shows, whatever its risk. Put each right, as in [With no test-data spec](#with-no-test-data-spec). <!-- wf:feature testdata -->
5. `npx wf evidence --chunk <chunk>` names each acceptance line nothing shows. Put each right, as in [Acceptance lines proven](#acceptance-lines-proven). <!-- wf:feature !testdata -->
   - `npx wf proof sentences --chunk <chunk>` lists no sentence to write, as in [A plain sentence for each check](#a-plain-sentence-for-each-check). Write them here, before the full check runs again in `npx wf done chunk`.
   - The same command ends with the runbooks, plans, and notes where someone may have written up trying the chunk's lines for real. Read them, and add what counts, as in [Live checks](#live-checks). None is fine.
6. Move the chunk's row, and give the owner each `walk` line to sign off, as below.
7. Run `npx wf done chunk <chunk>`. Fix each FAIL and answer each ASK. It runs the full check again as the gate, but not a step with `paths` that passed above with the same inputs. It also checks that the migrations build each data model the chunk's datamodel pages approved (`npx wf ask model-check --chunk <chunk>`).
   - When the full check fails only for tests that can run nowhere but CI, and they passed there, a repository admin may bypass it: `npx wf done chunk <chunk> --bypass-full-check "<reason>"`. In a solo project, the one person may.
   - The reason names the tests and the CI run they passed in. Every other check still holds, and the chunk's proof file keeps who, when, and why.
   - Never bypass on your own: only when the owner asks, or says yes to it and gives the reason in chat.
8. Run `npx wf evidence --chunk <chunk>`, as in [The evidence](#the-evidence), and put right what it says is missing.
9. Commit with the `commit` skill, then propose the pull request with the `pull-request` skill.

<!-- wf:feature review -->
### The code review

The `code-review-ledger` skill runs in diff mode.

- The reviewer picks a deep or light run, or defers it to a later run, which then reviews every deferred chunk at once. A light run is logged in the ledger, and the next deep run covers it.
- It runs the scans and the read-only `code-reviewer` agent, writes its findings to the pull request's own file of the review ledger, which `npx wf ledger summary` puts in one page with the rest, and asks the reviewer once to accept, defer, or reject each new one.
- The rubrics are [code-standards.md](code-standards.md), [data-standards.md](data-standards.md), and [performance-standards.md](performance-standards.md). The reviewer can also ask for a full review at any time.
- `review.gates.chunk` `"light"` or `"deep"` asks the chunk end for that run or a deeper one, with no deferral. With `review.gates.commit` on, the `commit` skill reviews each code commit too.
- With `review.gates.pr` on, every pull request's head needs a run, a deep one for `"deep"`, on any track; CI's review job checks it with `npx wf review check`.
  - Commit the code before the run, so the run names it. After it, only the ledger and what the review leaves out, such as the done list, may change before the push; a lockfile or other file `review.depFiles` names needs a new run.
<!-- /wf:feature review -->

### Acceptance lines proven

<!-- wf:feature testdata -->
This holds while an area has a test-data spec, a `test-data/README.md` in its docs folder. Tables with no such file, or an empty one, are no spec. Until an area has one, go by [With no test-data spec](#with-no-test-data-spec).

`npx wf testdata trace --chunk <chunk>` sorts the acceptance lines of the chunk's stories, and their accepted rules. `wf done chunk` waits until no high-risk line, and no product or safety rule, is proven by nothing (`testdata.chunkChecks`).

- **High-risk lines are held.** A line tagged `Risk: high`, or any line of a story tagged high as a whole, needs one of the proofs below.
- **Low-risk lines are counted.** One no test cites is not guaranteed a test: the trace gives their count, and `--all` lists them. `testdata.chunkScope: "all"` holds every line instead.
  - While `board.proof` is on, the client reads "No separate check for this one" under such a line. Where a client would worry at that, such as at backups, tag the line `Risk: high` before the chunk starts, or give it a `walk` row in the area's proof table, so it goes on the sign-off page. <!-- wf:feature board -->
- **Craft rules** are the team's and not gated.

Each line or rule is:

- proven: a test or a scenario cites its ID, such as `// GM-07.3`;
- walk: only a walk by hand proves it, so it goes on the sign-off page; once done there, its By becomes `walked <chunk>`;
- later: its By names a later chunk, as a parked rule's does;
- covered: its By names a rule whose one test covers it in every state, and a test cites that rule;
- disputed: a `dispute` row in its gaps table says it is wrong, for the next refresh.

A line's By is its row in the area's proof table, `| Line | By |`, as [test-data-formats.md](test-data-formats.md) says. For one proven by nothing, cite it in the test that already shows it first. A new test is only for what no test shows, as CS-TEST says.

#### With no test-data spec

<!-- /wf:feature testdata -->
`npx wf evidence --chunk <chunk>` names each acceptance line of the chunk's stories that nothing shows, whatever its risk, and each line another chunk left to this one. `npx wf done chunk` names them too, then writes how each line was shown in the chunk's proof file, `<chunk>.md` under `npx wf config logs.proof`.

`tracks.proof` says what such a line does there, and at `npx wf doc:check` for a chunk the branch moves to the done list:

- `"warn"`, the default, names it and holds nothing up.
- `"fail"` holds the chunk, and fails the check.
- `"off"` says nothing. The proof file is still written, and the evidence page still names the line.

A line is shown, or left open on purpose, by one of these:

- **A test names its ID,** such as `GM-07.3`, in its name or a comment, in any language. Name it in the test that already shows it first. A new test is only for what no test shows.
  - Write each ID whole. Of "GM-07.2 to 4", or "GM-07.2 and 3", only GM-07.2 is read.
  - What counts is a file in a `test`, `tests`, `e2e`, or `scenarios` folder, or a program named as a test, such as `test.sh`, `test-sign-in.sh`, `tests.py`, `sign_in_test`, `sign_in_spec.rb`, or `SignInTest.kt`.
  - Docs, images, fixtures, and files over 1 MB or that are no text do not count. A data file or a page, such as `openapi-spec.yaml`, counts only in one of those folders.
- **The owner signs it off** on the sign-off page, by its ID. That counts for every chunk of the story, and needs no row. An objection stands over a test until the line is signed off again.
  - When one chunk's page holds an objection and another's a sign-off of the same day, the objection stands, since which came last is not known. The message names the page that holds it. Signing off there settles it, and so does any chunk's page on a later day.
  - A sign-off typed by hand, or merged badly, that says neither done nor object, or has no real date, leaves the line open until it is put right, since it may be an objection.
- **A row leaves it open,** `| Line | By |`, under `## Lines no test shows` in the chunk's proof file. Make the file if it is not there yet.
  - `walk`, for one only a walk by hand can show. It goes on the sign-off page.
  - The ID of a later open chunk, or of another lane still open, when that one's code is what can show it. That chunk is asked about the line when it closes, whichever story it builds.
  - A line left to a chunk built in lanes is asked about once every lane is closed, of each lane the branch closed, unless one of them showed it, or left it to a walk or to another open chunk.

A follow-up to a chunk already done is held only for a line its proof file says was shown, and nothing shows any more.

- `npx wf evidence --chunk <chunk>` names such a line too. The others still open are named, and hold nothing up.
- From when an area had a spec, what the file says a person showed stands, and so does a rule's test while a test still names the rule.

Once testdata is on and an area has a test-data spec, these rows are not read. Move those of an open chunk to the area's proof table.

### A plain sentence for each check

"Checked by an automated test" tells a reader little. So each acceptance line a test shows gets a sentence of what the test tried and what happened:

> We used a code twice, used an old code after asking for a newer one, and used one after 10 minutes. Each was refused.

The chunk's evidence page shows it, beside plain words for each line that was signed off, left to a later chunk, or is still open. It is for whoever did not read the tests: the owner, also when they work alone.

- While `board.proof` is `"steps"`, the client's board says it too, under the line. <!-- wf:feature board -->
- **Where.** `npx wf proof sentences --chunk <chunk>` keeps a row for each under `## Client sentences` in the chunk's proof file, and lists the tests that prove it. Write the Sentence cell, and leave the Stamp cell alone.
- **From the test's code,** not only its name. Say only what it shows, never what the line promises beyond that.
- **In plain words,** at most 300 characters: no ID, file name, or code. The command says what it refuses, and why.
- **A stand-in is said.** When the test ran against a stand-in for a real service, end with that: "This used a stand-in for the email service, not the live one."
- **Read again after a change.** Once a line's words or its tests change, the command puts `REREAD:` before its sentence, and it is no longer shown. Put the sentence right, then take the mark off. `npx wf doc:check` warns until then.
  - A test the kit does not know by name counts as its whole file, so any change in that file asks for it.
- **A story in several chunks** starts from the sentences its last chunk wrote.

`tracks.sentences` says what one still to write does at `npx wf done chunk`, and at `npx wf doc:check` for a chunk the branch moves to the done list:

- `"warn"`, the default, names it and holds nothing up.
- `"fail"` holds the chunk, and fails the check.
- `"off"` asks for none.
- Where an area has a test-data spec and `board.proof` is `"steps"`, `testdata.chunkChecks` decides instead. At `"fail"`, its default, `npx wf done chunk` waits on them. <!-- wf:feature testdata --> <!-- wf:feature board -->

Whoever reviews the pull request reads each beside its tests, which the proof file names above it; the code review does not read it.

A chunk already done can have them too:

- When it closed with no proof file, run `npx wf proof --chunk <chunk>` first. It goes by the code and the sign-offs as they are now, and the file says the day, and that no gate was run for it.
- Then run `npx wf proof sentences --chunk <chunk>`, write each, and commit the file.

### Live checks

A test may run on stand-ins. When someone tried the real thing and wrote it up, the evidence page says that too, under "Runs of the real thing". For example:

> Tried on a test system on 31 Dec 2026: We asked for a code with a real email. It arrived, and signed us in 25 seconds later.

- While `board.proof` is `"steps"`, the client reads it too, under the test's sentence. The board shows a line's newest, whichever of its story's chunks has it. <!-- wf:feature board -->
- **What counts.** A dated record of what was tried and what happened. Not a step marked Done, a list of what a good answer looks like, or how it should work.
- **Read the run itself,** and match it to the line's words, not to an ID beside it. When it shows only part of the line, say only that part. When it tried something near the line, such as another limit, it is not that line's.
- **Where** is `live` only for the system customers use. A dev or staging site is `test`, even with real services, and a restore or failover practice is `drill`.
- **Name no person,** customer, company, address, supplier, server, or version, and leave out limits, server timings, and faults. The command refuses a name in `people` and a commit, and no check knows the rest.
- **It is no sign-off.** It ticks no line and counts as no check, so a line only a person can prove still goes on the sign-off page.
- **A run that shows the line failing** is no live check: take the line's older ones out, and raise it.
- **Written up later,** even once the chunk is done: in the pull request that writes the run up, add the row to that chunk's proof file and run `npx wf proof sentences --chunk <chunk>`.

The command holds a row to its Source once, a doc and the heading the run is under, which must name its day, then stamps it. It cannot tell a true record from a plan, so whoever reviews the pull request reads each beside its source.

<!-- wf:feature screens -->
### Screens

A chunk that changed UI files or frames also checks its screens:

- Before the code review, `npx wf screens --gate <chunk>` passes: every frame showing the chunk's stories is reached, or waits on a later chunk the designer agreed to. A frame shared by two chunks is reached by the first to end, or handed to the later one.
- Once the code review's accepted findings are fixed, run the `screen-review` skill, never at the same time as the code review, since a fix can change a screen.
- Fix or record each difference it finds before the commit. A difference the designer accepts goes in the frame or the decisions log, never only in the code.
<!-- /wf:feature screens -->

### The evidence

`npx wf evidence --chunk <chunk>` puts everything that shows the chunk works on one page, `.cache/evidence/<chunk>.md`, with what is still missing at the top. It has the chunk's checks, runs of the real thing, code review, screens, plans, pull requests, and questions, with links to the records.

- **Show its top to the owner** with the pull request: what each part says, and what is missing, in the words it prints.
- **It is built new each time** and never committed, so run it again after a change, or for a chunk done long ago. A chunk in lanes gets a page for each lane, and one over them all.
- **How much it shows** is the project's choice. A part in `tracks.evidence.full` has all its tables, one in `tracks.evidence.leaveOut` is not shown, and any other is cut to a summary. What is left to do is listed whatever they say, and so is a bypassed check.
- **It is no gate.** It names what the repository does not show. A run on a live system often comes after the merge, so write it up then, and run this again.

<!-- wf:local chunk-end -->

### The row, the sign-off, and the pull request

Move the chunk's row in [build-order.md]({{path:buildOrder.file}}#chunks): to Waiting if something about the chunk is left to check, or to [chunks-done.md]({{path:buildOrder.done}}) if not.

- A row moved to the done list gets a Detail of only the date it was built and its pull request, such as `Built 2026-11-26, #297`, and any `Plan:` and `Runbook:` pieces, each a `<br>•` bullet. Its note in the area's file shrinks to one line, and keeps its `Plan:` and `Runbook:` lines.
- It also gets its "For the client" sentence: what the client can now do, in plain words, with no ids, such as "You can sign in with your work email and password." The client's board posts it when the chunk's stories are built.
- When the owner checks what is left by hand, ask on a `signoff` page, one check for each `walk` line the trace lists, by its ID, so each is done or objected to with a note. <!-- wf:feature testdata -->
- When the owner checks what is left by hand, ask on a `signoff` page, one check for each line `npx wf evidence --chunk <chunk>` asks the owner to try, by its ID, so each is done or objected to with a note. <!-- wf:feature !testdata -->
  - A low-risk line with a `walk` row is on it too. The low-risk lines with no test and no row get one line of text with their count, and no check each. <!-- wf:feature testdata -->
  - Give the page the chunk, as `chunk`, and each check the line's ID, as `id`. `npx wf ask record` then keeps each walk in the chunk's proof file, under `npx wf config logs.proof`: the verdict, who walked it, when, and the note.
  - With a test-data spec, the line's By still becomes `walked <chunk>` by hand. <!-- wf:feature testdata -->
- Once every check of `npx wf done chunk` passes, it writes the chunk's part of that proof file: how each acceptance line and rule was proven, a test by its name, a walk as it was signed off. Commit it with the chunk; a rerun writes the same file.
  - `npx wf doc:check` fails a chunk the branch moves to the done list while that file leaves out an acceptance line. With no test-data spec, it warns or fails as `tracks.proof` says. <!-- wf:feature testdata -->
  - `npx wf doc:check` looks at each chunk the branch moves to the done list, and warns or fails, as `tracks.proof` says, when that file leaves out an acceptance line or says nothing shows one. <!-- wf:feature !testdata -->

After the commit, propose the chunk's pull request with the `pull-request` skill. Its body lists the questions asked in the chunk, from `npx wf question table`, so each question asked in chat along the way is logged with `npx wf question add` when it is asked. It is squash-merged on the owner's yes, as in [branches.md](branches.md).

If the chunk wasted real effort, add a row to [efficiency-log.md]({{path:logs.efficiencyLog}}). No waste, no row.

## Check stories against frames

Stories and frames drift apart as both grow. Each chunk checks them in both directions, at its start and again while the screen is built and compared to its frame:

- A story or acceptance line with no frame showing it. For example, a story lets the user reorder, but no frame shows how.
- A frame element with no story behind it. For example, a button, filter, count, or state that no acceptance line asks for.
- A frame and a story that disagree, in wording, order, or behavior.
- A flow step with no screen, or a screen no flow reaches.

<!-- wf:local drift -->

When the check finds a drift, stop the part of the chunk that depends on it.

- Tell the designer what drifted, with the story ID and the frame name, and ask how to close it.
- Suggest one fix and say why: draw a frame, change the story, or drop the element. Do not settle it by building a guess.
- Work that does not depend on it can go on.

Log the open drift in [open-questions.md]({{path:logs.openQuestions}}) until it is answered. Once it is, the fix goes back through Step 1 or Step 2, then the chunk continues.

## What to do with an idea that arrives early

If a tech choice, a library, or a behavior shows up during Step 1 or Step 2, write it in [open-questions.md]({{path:logs.openQuestions}}). Do not treat it as decided. Agreed decisions go in the decisions log (`wf decision add`).

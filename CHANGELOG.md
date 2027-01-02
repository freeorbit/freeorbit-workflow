# Changelog

What each kit version changed, newest first, and what a project does to upgrade to it. A version that changes a project's own files says what to do. After any upgrade, run `npx wf docs sync` and `npx wf doctor`.

To upgrade, pin the version's tag in the project, as [Install in a project](README.md#install-in-a-project) shows.

## v2.49.1: the team server's image starts again

An image built from the kit's Dockerfile for the team server stopped as it started, from v2.47.0 on, with `ENOENT: no such file or directory, scandir '/kit/sync/languages/'`. The settings page reads its lists of languages and docs from `sync/` as it loads, and the image did not copy that folder.

### Upgrading

1. Pin `v2.49.1` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. A project that runs the team server builds its image again. The pages and answers it has stored need no change.

### Fixed

- **The team server's image copies `sync/`,** so it starts. A kit test now starts the server from only what the image copies, so a folder left out fails there first.

## v2.49.0: a plan is checked once it is written, and free but for its steps

An agent wrote a chunk's plan in the wrong folder, with no step to follow, by copying the plan of the chunk before, and built from it. `wf ready chunk` had named the right place, but it runs before the plan is there, and nothing looked at the plan after: `wf plan` ended well, and `wf doc:check` was silent. Now each of them says what the plan lacks. A plan that no client reads is also no longer held to what a client may read.

### Upgrading

1. Pin `v2.49.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Nothing has to be set. `tracks.plan` is still `"suggest"` by default, and the new warnings hold nothing up.
3. A plan in `board.workItems.plans` with several tables of steps in one phase now puts them all on the client's board, where only the first was. Run `npx wf board plan` to see what is new, before the next sync. `npx wf doc:check` now checks those tables too. It also fails such a plan for:
   - a tag other than `<br>` in words the client reads;
   - a code block or a comment between a phase's heading and its steps, in a paragraph of its own;
   - a tag on a line of its own before a table of steps, such as `<details>`;
   - a comment in a phase that starts after other words and does not end on its line;
   - a code block or a comment that never ends, and a line over 20,000 characters, anywhere in the plan.
4. `npx wf doc:check` may warn of an open chunk's plan. Move it to the folder it names, put right the links to it, and give it its steps. A finished chunk's plan need not move.

### Added

- **A warning for an open chunk's plan outside a `plans/` folder, or with no steps,** at `wf ready chunk`, `wf done chunk`, and `wf doc:check`, under `mandatory` too. `wf plan` says the same, and exits 1.
- **The offer at `wf ready chunk` says what to do:** the template to copy, the file to write, and `wf plan <chunk>` to run once it is written.
- **The plan template shows what else a plan may hold:** what was found, how it works, risks and assumptions, and what is left out. Each may be taken out, and others added.
- **A warning when an open chunk's plan has a step ID that another plan has,** as one begun as a copy does. It failed only once both were on the board.
- **`wf plan` counts what must be reworded** before a client can read a plan that is not on the board. It is a note, and the command still exits 0.

### Changed

- **A plan only the team reads is held to its phases and steps alone.** Its steps may hold commands, paths, links, and IDs, its phases any text and tables, and its table columns of its own, and `Unblocks` may name steps and chunks. The rules on a client's words stay for a plan in `board.workItems.plans`, and for `wf plan --paste`.
- **A plan can go on the board later with its steps and IDs as they are.** Columns of the team's own, a table of its own before the steps, and a step or a chunk under `Unblocks` failed a listed plan. They are now left off the board, and `wf board plan` and `wf plan` note each. What the client reads is still held: a phase has one paragraph of one sentence before its steps, and any notes go after them. A misspelled column, such as `Unblock`, is noted too, and no longer fails.
- **A `Plan:` line that names no doc is a WARN** at `wf ready chunk` and `wf done chunk` under `suggest`. It was said after an OK.

### Fixed

- **A second table of steps in a phase was left out** of the client's board and of `wf plan --paste`, and nothing said so. Every one is read now. A table with steps that lacks one of their columns, and a row cut off from its table by a blank line, are faults, since those steps would be lost. `wf plan` and `wf board plan` name any other table in a phase as not read, and any other row, wherever it is, with a step ID of its area that is no step of the plan.
- **A comment in a step's cell went to the client's board** with the rest of the cell. What is in a comment, or in a code block of any kind, is now never read from a plan. One that never ends is a fault, and so is a comment in a phase that starts after other words and does not end on its line.
- **A very long line of spaces, brackets, or backticks** held up every check that reads the plan.

## v2.48.0: a plan is asked about everywhere it helps, and has a place

The kit offered a plan at a chunk's start, and nothing noticed when the offer went unanswered. A quick change or a follow-up to a live system was never asked at all, a plan approved on an ask page did not count, and nothing said where a plan or a runbook goes. Now each of those is closed, with no new setting.

### Upgrading

1. Pin `v2.48.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Nothing has to be set or moved. `tracks.plan` is still `"suggest"` by default, which holds nothing up, and a plan or a runbook kept somewhere else is found as before.
3. A project with a rule of its own on where plans go can take it out of `AGENTS.md`, if it says the same.

### Added

- **`wf done chunk` asks again** when nothing says whether the chunk was planned.
- **A quick change and a follow-up are asked at `wf ready`** whether they change a live system, move data, need someone else's hands, or do what cannot easily be undone. Naming the runbook they follow in the pull request answers it, and nothing waits on it.
- **A `Plan:` line may name decisions,** such as `Plan: D-APP-012 to D-APP-015`, for a plan agreed on an ask page. `wf plan` and `wf evidence` show them, and one that is not in the log is said.
- **One more reason to plan a chunk:** it does what cannot easily be undone.
- **A place for each.** A plan goes in the area's `plans/` folder, or in `docs/plans/` when it is of no one area, and a runbook in `docs/runbooks/`. `AGENTS.md`, the overview, and `writing-docs.md` say so, and `wf ready chunk` and `wf plan` name the chunk's own folder.

### Changed

- **A chunk with no plan reads the same whatever the reason:** "None: <why>" on the evidence page, and "no plan: <why>" in `wf plan`, `wf ready`, and `wf done`. They said none was needed, even of one the owner skipped.
- **Only the owner skips a plan** that one of the reasons calls for, and the chunk's note says so before anything is built.
- **A link to a decision in a `Plan:` line** is that decision. It was read as the whole decisions file being the plan, and a line that names that file and no decision is now said to be wrong, which fails `mandatory`.

## v2.47.0: one page to set a project up and to change any setting

The settings page was a long list of sections that folded, most of its settings in one heap under More settings, and 30 of them, the people and the checks among them, could not be changed there at all. Setting a project up was another page, in three steps. Now there is one page: on a new project it shows a few things to check and sets the project up, and from then on it is where any setting is changed.

### Upgrading

1. Pin `v2.47.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. No setting was added, moved, or renamed, and no value changes. `npx wf config --ask | npx wf ask page -` opens the new page.
3. A set-up page open from an older kit is asked again: `wf init --ask | wf ask page -`, then `wf init --from settings`, where it was `--from setup`.

### Added

- **Twelve pages instead of one list,** in four families, each with named groups, and an overview first: what needs filling in, what the agent does, what is recommended and why, what is new, and what was changed from the default.
- **Every setting can be changed on the page.** Each list of entries has a field for everything an entry holds: the people, the parts of the product, each with a kind of its own if it differs, the checks, scans, languages, servers, labels, clients, plans, and commands. What an entry holds that the page does not know is kept. Only the board service is not there to pick, as there is one.
- **A search in a person's own words.** "cheaper", "add person", and "who approves" find the setting they mean, the likeliest first, and it is changed right there.
- **All settings,** in one table: those changed here, those recommended, or every one, each with its default.
- **A last look before anything is sent:** every change, old and new, with what it runs, deletes, or stops checking.
- **What goes with a change is said.** A new main branch that nothing protects, or that the client's board does not follow yet, has a button that puts it right. A setting that does nothing as the project is says why.
- **Settings that depend on each other agree before they are sent.** A role just added is there to give, and must be somebody's; a part just added can have a plan; a check group must have a check in it; and one person cannot be picked while two are listed. Adding the second person says so by itself. Each of these was refused only after the page was sent, with every other change in it.
- **What the config would refuse is said before anything is sent,** over the list of changes, with everything kept on the page to put right.
- **The project's own scripts are offered as its checks,** from `package.json`, while it runs only the one for docs; and `release` as a word a branch may start with, while releases are on.
- **What a setting still lacks is said,** such as a lockfile with the kit in it, without which the review check does not reach GitHub.
- **What the config has wrong already is listed first,** each with the way to its setting, and the dry run of a change names each file that turning a feature off deletes.
- **`areas[].code`,** the folders a part's code is in, which `wf testdata rename-ids` has always read, is described and on the page.

### Changed

- **`wf config --ask`** opens on a page, a feature, or a setting, by its name. In a project with no settings yet it prints the page that sets it up, as `wf init --ask` does, and `wf config --from settings` sets it up, as `wf init --from` does.
- **An emptied list is empty.** It went back to its default, so none of the files left out of reviews, for one, could be picked on the page. "Use the default" brings the default back.
- **Numbers, addresses, names, and patterns are checked as they are typed.**
- **How questions reach each person** can be left to each again, once the project has set it.
- **A feature set on or off by hand** says so, and can go back to following its plugin or its setting.
- **R and Shift+R do nothing on the page.** They picked recommendations in sections that were closed, unseen.
- **The words of about 230 settings** are corrected or say more, held to what the code does.

### Fixed

- **Set-up let admins merge past the rules unseen.** With one reviewer among several people it turned `github.adminBypass` on, whatever the page showed. Set up from the page, it is now as the page shows it, and offered with the reason.
- **A long README line could hang set-up** for many seconds, as could a long table name in a TOML file.
- A config with a value of the wrong kind, such as a role that is no word, kept the page from opening, which is where it can be put right.
- The arrow of a section did nothing when it was pressed.
- A role with a specialty, a role of the project's own, or a kind of choice it added could keep the page from opening, or was not shown.

## v2.46.0: choose what the evidence page shows

The code review's table of findings was the longest thing on a chunk's evidence page, and most of it was low faults already put off. Now the page sums the review up, and a project says which parts show all their tables and which are left out.

### Upgrading

1. Pin `v2.46.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. **To keep every finding on the page,** run `npx wf config set tracks.evidence.full '["checks","runs","review","screens","plan","pullRequests","questions","feedback"]' --write`. The list is the whole list, so a part it does not name is cut short. Everyone upgrades first, as an older kit refuses a setting it does not know.

### Added

- **`tracks.evidence.full`:** the parts of the page shown with all their tables: `checks`, `runs`, `review`, `screens`, `plan`, `pullRequests`, `questions`, and `feedback`. Every one but `review` is in it by default. A part not in it is one sentence at the top of the page; the code review keeps a summary too.
- **`tracks.evidence.leaveOut`:** the parts not shown at all, none by default. The page names them, and still says of them what may not go unsaid: a bypassed check, a pull request with no review, findings put off, and what is not known.

What is left to do is listed under "Still missing" whatever these say. On the settings page, picking no part is kept as none.

### Changed

- **The code review on `npx wf evidence --chunk <id>`** is a summary: the reviews that ran, how many findings of each severity there were and where they stand, and each finding still to settle. What the command prints changes only when a part is left out.

## v2.45.0: what each check showed, in a plain sentence, in every project

The plain sentence of what a test tried and what happened was asked for only with a client's board and test data on. With either off, the last column of a chunk's evidence page was blank, and nothing said why. Now every project is asked for them, and the page has plain words for every acceptance line.

### Upgrading

1. Pin `v2.45.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. **Where an area has a test-data spec and `board.proof` is `"steps"`:** the chunk end waits on the sentences as before, by `testdata.chunkChecks`, and there is nothing to set.
3. **Everywhere else,** with a spec or not: `npx wf done chunk` warns of each line a test shows that has no sentence, and holds nothing up. `npx wf proof sentences --chunk <id>` lists them. To hold the chunk until each is written, set `tracks.sentences` to `"fail"`; to be asked for none, `"off"`. Everyone upgrades first, as an older kit refuses a setting it does not know.
4. **Chunks already done** are not asked about, but on their own evidence page. To fill one in, run `npx wf proof --chunk <id>` when it has no proof file, then `npx wf proof sentences --chunk <id>`, and commit the file.
   - A file that a script wrote for a chunk already done says in its opening words that `wf done chunk` wrote it once every gate passed. Add a `## Written later` heading to it, with a line such as "On 2027-01-01, by hand. No gate was run for it.", and the next command that writes the file puts the opening right. Give the day as 2027-01-01.
5. What a board is sent for the same proof files does not change.

### Added

- **`npx wf proof sentences --chunk <id>`:** what `npx wf testdata sentences` does, with testdata and the board off too. The older name still works while testdata is on.
- **`npx wf proof --chunk <id>`:** writes how each acceptance line of a chunk already done is shown, for one that closed with no proof file. It goes by the code and the sign-offs as they are that day, and the file says so under `## Written later`, as it does for rows the command changes later. `npx wf done chunk`, with `--follow-up` too, takes that out once it passes. An open chunk is left to `npx wf done chunk`.
- **`tracks.sentences`:** `"off"`, `"warn"`, the default, or `"fail"`: what a line a test shows does at `npx wf done chunk`, and at doc:check for a chunk the branch closes, while it has no sentence.

### Changed

- **`npx wf evidence --chunk <id>`** says in plain words how each line was checked: the sentence for one a test shows, who signed it off, that it waits for a person, or that it is planned for a later part. They are the words the client's board uses. The column is headed "What the client reads" for a done chunk while the board shows them, and "In plain words" everywhere else. There it also says when a test covers a line and no chunk end is known to have passed with it, when that test is gone, and when a test changed since its sentence was written. The sentences still to write are named under what is missing, unless `tracks.sentences` is `"off"`.
- **doc:check** warns in every project of a sentence whose tests or line the branch changed, and of a live check not held to its source, as it did only with a board and a spec.
- **`npx wf testdata proof --chunk <id>`,** run by itself for a chunk already done, says in the file that it was written later, when it writes or changes a row.
- **The sentence of a line that a rule's test shows,** in a done chunk's file, is no longer marked to be read again while a test still names the rule, in a project with testdata on and no spec. The board then shows it.
- **An objection** on the sign-off page leaves the line's sentence as it is. The command said that no test proved the line, and marked the sentence to be read again.
- **A proof file with a merge conflict still in it** is refused by every command that writes the chunk's rows, as `sentences` refused it.
- **The opening words of a proof file** with sentences no longer say that they are for the board, so it changes by that line when it is next written. One with only sentences or sign-offs so far says that the rest is still to come.
- **Messages** name `wf proof` where they named `wf testdata proof` and `wf testdata sentences`.

## v2.44.0: how each promise was checked is kept without test data too

With test data off, or on with no test-data spec, `npx wf done chunk` passed without a word on the acceptance lines nothing shows, and how the others were checked was written nowhere. Now it names each line nothing shows, and writes how each line was shown. Where an area has a test-data spec, what is checked and written does not change, but for the fixes below; the settings page and the synced docs gain words.

### Upgrading

1. Pin `v2.44.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. **With a test-data spec,** in an area with a docs folder and while testdata is on: nothing changes in what is checked or written but the fixes at the end, and there is nothing to set. `docs/workflow/` and the settings page say what holds with no spec, and name `tracks.proof`, which does nothing here.
3. **With testdata off, or no spec:** `npx wf done chunk` writes `docs/log/proof/<chunk>.md`. Commit it with the chunk. It warns of each acceptance line nothing shows, whatever its risk, and holds nothing up. The first chunk may name nearly all its lines, since nothing asked for them before. For each, do one of these:
   - name it in the test that already shows it, in the test's name or a comment, in any language, each ID whole: of "GM-01.2 to 4" only GM-01.2 is read. `docs/workflow/four-steps.md` says which files count as tests;
   - have the owner sign it off by its ID on the sign-off page;
   - give it a row under `## Lines no test shows` in the chunk's proof file, `| Line | By |`, with `walk` or a later open chunk.

   An area has a spec once its docs folder has a `test-data/README.md`. A `test-data/` folder that has tables but no `README.md`, or an empty one, counts as no spec, so the `walk`, chunk, rule, and dispute rows in it are no longer read: add the file to keep being judged by them. With testdata off, no `test-data/` folder is read. `docs/workflow/four-steps.md` has the rules, under Acceptance lines proven.
4. To hold the chunk until each line is shown, set `tracks.proof` to `"fail"`; to hear nothing of it, `"off"`. Everyone upgrades first, as an older kit refuses a setting it does not know.
5. Chunks already done are left alone: a follow-up to one with no proof file is not held, doc:check does not name it, and `npx wf evidence` says "Not known" with nothing missing. A chunk that a branch not yet merged moved to the done list gets a warning.
6. **With `board.proof` on, and no spec:** each chunk closed from now on adds how its lines were checked to its stories' pinned comments, which may notify the people following them. `npx wf board plan` lists the edits first. Everyone upgrades together, the board's CI job too: a sync on an older version puts other words there.

### Added

- **`tracks.proof`:** `"off"`, `"warn"`, the default, or `"fail"`: what an acceptance line nothing shows does at `npx wf done chunk` and at doc:check, where no test-data spec decides.
- **WARN,** beside OK, FAIL, SKIP, and BYPASS, in what `npx wf done` prints: something to look at that holds nothing up.
- **A sign-off counts by itself** there, in whichever chunk or lane of the story it was given, or on a page for the whole chunk its lanes are of. An objection stands over a test until the line is signed off again, and over a sign-off of the same day in another chunk; the message names the page that holds it. A sign-off that says neither done nor object, or has no real date, leaves the line open until its row is put right.
- **A line left to a later chunk** there is asked about when that one closes, whichever story it builds: at its chunk end, in doc:check, and on its evidence page. One left to a chunk built in lanes is asked about once every lane is closed.
- **A follow-up** there is held only for a line its chunk's proof file says was shown, and nothing shows any more. It warns of the others still open. After a spec is gone, what the file says a person showed, or a rule's test that is still there, stands.

### Changed

- **`npx wf evidence --chunk <id>`** there reads each line of an open chunk, or of one this branch closed, from the code as it is now. It names those nothing shows, so what the agent shows you with a chunk's pull request names them too, and it asks for `npx wf done chunk <id>` again where the proof file says otherwise. The page of a chunk done before counts a line that a test, or another chunk, has shown since, and names one its file says was shown and nothing shows any more.
- **doc:check** there looks at each chunk the branch moved to the done list, as it did only with a spec: one whose proof file leaves a line out, or says that nothing shows one. With `tracks.proof` at `"fail"`, a chunk closed at `"warn"`, or by hand, does not pass in CI until each line is shown.
- **The board** there takes a line's latest sign-off, in whichever chunk of the story it was given, over a row that says otherwise, and a test that names the line now over one that shows nothing. On a finished story, a line nothing checked reads "Not checked on its own.", or "Not checked yet." when it is marked high-risk.
- **The question about the walk checks,** which `npx wf done chunk` asks, comes there only while a line waits for the owner to try it.
- **`npx wf testdata trace --chunk` and `npx wf testdata proof`** go by the same rules while no area has a spec. With testdata off they still refuse, and now say which two commands to use instead.

### Fixed

- **A proof file that is a link out of the project,** or in a folder that is one, is refused by `npx wf done chunk`, `npx wf testdata proof` and `sentences`, and `npx wf ask record`, in every project. They wrote through it, over a file outside the project.
- **`npx wf testdata trace --chunk`** prints a line's words, and its By, without the characters that move a terminal, in every project.
- **doc:check** no longer reads a date to come, or a story ID, in the name of a test that a proof file quotes, in every project. It failed on a file that `npx wf done chunk` had just written, such as for a test named "refuses a card that expires 2030-06-30".

## v2.43.0: the client sees each promise apart from how it was checked

In the pinned comment, an acceptance line and how it was checked were two points of one list, in the same black text, and hard to tell apart. Now the criteria come first, alone, and how each was checked has a part of its own.

### Upgrading

1. Pin `v2.43.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Nothing has to be set. For another look, set `board.proofLayout` or `board.proofMarks` before the first sync. While `board.proof` is on, the next `npx wf board sync` edits the pinned comment of every story that shows its proof, whatever the look, which may notify the people following it. `npx wf board plan` lists them first. A project on v2.41.0 or older can go straight to this version, so that they are edited once.
3. Everyone upgrades together, the board's CI job too: a sync on an older version puts the old look back.

### Added

- **`board.proofLayout`:** where the client reads how each line was checked. `"after"`, the default, gives the acceptance criteria first, alone, so they copy out clean, then each again with how it was checked. `"list"` is one list, each line once. `"quoted"` puts how it was checked in grey under each line.
- **`board.proofMarks`:** `"color"`, the default, thin marks: a green ✓ checked, an amber … to come, a red ↻ being looked at again, – no separate check, and ○ not checked. Or `"plain"`, with no colour, or `"none"`. Each goes with each layout.

### Changed

- **The line is in bold where how it was checked is under it,** so the two do not blend.
- **The count is only "How it was checked: 5 of 6".** Each line says where it stands, so v2.42.0's "3 with no separate check" is gone from it. The delivery note gives no count, and says "The pinned comment says whether each point was checked, and how."
- **"Walked" is gone from what the client reads,** as it is the team's word. It now says "Sam, the owner, checked this by hand on 20 Dec", or "Waiting for someone to check it by hand."
- **A walk's note** ends inside its quotes, and keeps its "?" or "!".

## v2.42.0: a line with no check of its own reads as a choice

With `testdata.chunkScope` at `"high"`, a line nobody marked high-risk may have no test, by choice. The client read "Not checked on its own." under it, as if it had been missed.

### Upgrading

1. Pin `v2.42.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Nothing to set. While `board.proof` is on, the next `npx wf board sync` edits the pinned comment of each story with such a line, which may notify the people following it. `npx wf board plan` lists them first.
3. Everyone upgrades together, the board's CI job too: a sync on an older version puts the old words back.

### Changed

- **A line the proof file says was not checked,** as nobody marked it high-risk, reads "No separate check for this one. We focus our checks on the points with the most risk." Above a live check, it reads "No separate check for this one, but we have tried it."
- **The count names those lines apart:** "How it was checked: 2 of 5 checked, 3 with no separate check". The delivery note does too. With none, both read as before.
- **Such a line reads "Not checked yet."** while another chunk of its story is open, which may still test it, and when it was marked high-risk after its chunk was done.
- **A line someone walked and signed off** reads "Walked by", and counts as checked, even where the proof file says it was not checked.
- **A line no proof file names** still reads "Not checked on its own."

## v2.41.0: plan risky work, and see all of a chunk's evidence on one page

A plan for risky work was made only when someone thought of it, runs of the real thing went unwritten, and what shows a chunk works was spread over a dozen files. Now the agent offers a plan where one helps, a run has one table to go in, and one page gathers it all, with what is missing first.

### Upgrading

1. Pin `v2.41.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. `tracks.plan` starts at `"suggest"`: `npx wf ready chunk` asks for a plan to be offered where one may help, and skipping it holds nothing up. Set `"off"` to hear nothing of it, or `"mandatory"` to need a plan or a reason for none.
3. With `"mandatory"`, a chunk already in progress needs its `Plan:` line before `npx wf done chunk` passes. The FAIL says what to write, and where.
4. If the project's own local parts say a done chunk's note keeps one line only, let it keep its `Plan:` and `Runbook:` lines too.

### Added

- **`tracks.plan`,** `off`, `suggest`, or `mandatory`: whether a chunk's work beyond its stories is planned before it starts. `Plan: none, <why>` always answers it. A small change and a follow-up are never asked.
- **A chunk's plans and runbooks, as many as it has,** from `Plan:` and `Runbook:` lines in its note or its row, and from docs named after it, such as `ch-12-move.md`.
- **`npx wf plan <chunk or path>`** prints a plan's steps, their IDs, and where each stands, with or without a board. `--paste` prints rows to paste into monday or a sheet.
- **`npx wf evidence --chunk <id>`** puts a chunk's checks, runs, code review, screens, plans, pull requests, questions, and client feedback on one page under `.cache/evidence/`. A blind agent is kept from it, as from the stories. It works for chunks done before this version, and says "Not known" where no record was kept. A chunk in lanes gets a page for each, and one over them all.
- **A table for runs,** `| Date | Where | Tried | What happened | Differed |`, and a runbook template that has it. `npx wf doc:check` warns of a row with a cell left blank. Older records in their own shape are left alone.

### Changed

- **The plan template starts with the riskiest thing,** tried for real and small.
- **`npx wf testdata sentences --chunk` finds a doc named after two chunks,** such as `ch-12-13-move.md`, for both.
- **Characters that do not show are taken out of the review comment and the ledger's summary page on GitHub,** where one could turn the text around or hide a word.

## v2.40.0: the client reads when someone tried it for real

A sentence for the client came only from a line's tests, which may run on stand-ins. What a runbook or a plan recorded of someone trying the real thing never reached them. Now it can, beside the test: "Tried on a test system on 31 Dec 2026: We asked for a code with a real email. It arrived, and signed us in."

### Upgrading

1. Pin `v2.40.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Everyone upgrades before the first live check is added: a board sync on v2.39.0 takes it off the client's comment again, and v2.38.0 or older drops it from the file.
3. Nothing to set. It shows while `board.proof` is `"steps"`. To add one to a chunk already done, run `npx wf testdata sentences --chunk <id>` and follow what it prints.

### Added

- **`npx wf testdata sentences --chunk <id>` lists where a try may be written up:** the runbooks, plans, and notes with a dated line on the chunk or its stories, by heading and line number, the one named after the chunk first.
- **A `## Live checks` part in the proof file,** which an agent fills from those: what happened, where it ran (`live`, `test`, or `drill`), its day, and the doc and heading that record it. The command refuses a day the source does not name, a name in `people`, a commit, and what a sentence is refused for. It then links the source and stamps the row.
- **The board shows a line's newest live check under how it was checked.** It ticks no line and counts as no check. Above one, "Not checked yet." reads "Not fully checked yet."

### Changed

- **A sentence is read again when its line's sub-points change,** not only its first words. A line with none keeps its stamp.
- **`wf done chunk` waits on a live check that is there and not right,** as on a sentence, and never on there being none. `wf doc:check` warns of one in a chunk already done.

## v2.39.1: a too-large send to an ask page is told so, not cut off

The ask pages' server, and the team server, closed the connection as soon as a request's body passed its limit.

### Upgrading

Pin `v2.39.1` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`. A team server takes the fix when it is deployed again.

### Fixed

- **Answers over 1 MB are refused with that reason.** The server hung up while the page was still sending, so the reason was often lost, and the page said "Can't reach the server" and kept trying. In a check with 2 MB sends, 65 of 100 lost the reply; now none do. The server reads such a send to its end, keeps none of it, and then answers. The same holds for every other size limit there.
- **The request after a refused one no longer fails.** The server said it kept the connection open, then closed it, so a later request sent on it could fail with a connection reset.
- **A publish cut off midway no longer blocks the team server.** It takes one publish at a time, and kept waiting for the rest of a send whose client had left, so every later one was told "another page is being published" until the server restarted.

## v2.39.0: the client reads a plain sentence on how each line was checked

With `board.proof` at `"steps"`, the client's board said "Checked by a test." under most lines, or gave a developer's test name. Now it says what was tried and what happened: "We used a code twice. The second time, it was refused."

### Upgrading

1. Pin `v2.39.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Everyone upgrades before the first sentences are written: an older kit that rewrites a chunk's proof file drops them.
3. With `board.proof` on, the next `npx wf board sync` edits the pinned comment of every story that shows how it was checked, once, and monday may tell the people following those items. Run `npx wf board plan` first to see how many.
4. Chunks closed before this version read "Checked by an automated test." To give one its sentences, run `npx wf testdata sentences --chunk <id>`, write them, and commit the file. For a story built in several chunks, use the last one done, whose sentences the board shows; the command says so when there is a later one. `npx wf testdata proof --chunk <id>` names its Python tests in the team's table.

### Added

- **`npx wf testdata sentences --chunk <id>`** keeps a row for each acceptance line a test proves, under `## Client sentences` in the chunk's proof file, and lists the tests to write it from. It refuses an ID, a path, code, or contact details, by name. A later chunk of the same story starts from the sentences already written.
- **`wf done chunk` waits on them,** through `wf testdata trace --chunk`, while the board is on and `board.proof` is `"steps"`, as `testdata.chunkChecks` says. A follow-up to a chunk closed with none is not held.
- **A sentence is read again after a change.** Once a line's words or its tests change, the command marks its sentence `REREAD:`, and the board leaves it out until the mark is taken off. A line reworded has its old sentence left out at once. `wf doc:check` warns of a done chunk's sentence whose tests or words the branch changed, of a chunk the branch closes with one missing, and of a line another chunk left to one the branch closes.
- **Python tests, and JavaScript tests over a list of cases (`it.each`), are read by name.** The proof file said only "the test file" for them.

### Changed

- **The pinned comment lists each acceptance line once,** with its mark before it and how it was checked under it. It listed them all twice.
- **No test's name goes to the board.** With no sentence, a line says "Checked by an automated test.", and in a chunk whose full check was bypassed, "Covered by an automated test."
- **"Coming in a later chunk." is now "Not checked yet: planned for a later part of the work.",** and "Not checked yet." once that chunk is no longer open.
- **A citation in or just above a test in a `test_*.py` file proves its line wherever the file is.** It had to be under a `tests`, `e2e`, or `scenarios` folder. `wf testdata trace` counts Python tests too, so its count of tests that name no row rises in a Python project.

### Fixed

- **A note, or a sentence, with more shapes of code or contact details stays off the board:** a component's name, `auth.login`, `users.csv`, a lane such as `CH-12-fe`, and a phone number with dots. An iPhone, a date, and "file(s)" no longer read as code.
- `wf doc:check` holds no cell of a proof file to `docs.cellWords`, in a project that holds `docs/log`: a command writes its tables.
- A JavaScript test written on one line, or closing on a deeper line, was read as citing what the next test cites.
- A rewrite of a proof file keeps a part a newer kit added.

## v2.38.0: wf ledger prune folds old pull request files into one a week

Since v2.36.0 each reviewed pull request adds a file to `logs.ledgerReviews`, and nothing took one out: a project of five would gain about 50 in a busy week.

### Upgrading

1. Pin `v2.38.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Everyone upgrades before the first prune that folds. An older kit reads a week's file, but `wf ledger own` there does not settle a merge with one.

### Changed

- **`npx wf ledger prune` folds pull request files too,** once it has filed what closed. The files of one week, each with no run or deferral for over 7 days, become that week's file, such as `2026-W53.md`. Every finding is kept word for word, with every light run and each commit a run was last at, so the gate, the scan, and the counts read as before. The week's file names the files folded into it. What goes is each file's branch name, and the `Last run` line of all but the newest: git history has them. A file still on its branch, a week with only one, and a file with text of a person's own stay as they are, the last named.
- **`npx wf ledger summary` says how many files wait to be folded.**
- **`npx wf ledger own` settles a merge with a base that has folded a file.** A verdict this branch gave a finding there goes to where the finding is now. A branch built on one that landed drops its old copy of that one's file. It also runs right after the merge is committed, not only during it. In 77 past ledger changes of that project, at most 9 would have met such a conflict if each pull request had been open for 3 days; half are open for under 20 minutes.
- **The review gate fails a verdict git carried into the closed files,** which it can with no conflict, taking a folded file for one renamed there, and says to run `npx wf ledger own`.

### Fixed

- The newest deep run is the one of the latest day. A file with an older deep run and a later light one stood before it.
- `wf ledger own` left a branch's findings there twice when a branch built on it had landed them and the base had filed them since.

## v2.37.0: a review reads only what no run on the branch has read

A light run started from the newest `Last reviewed` line in the ledger. On a new branch that was another pull request's commit, and after a merge of `main` the run read all that `main` had brought, though each part had its own review. Replayed over 86 past runs in a project of five, a branch's 38 later runs would have read 9,600 changed lines, not 20,900; one of them 8, not 6,607. Its 48 first runs change little, 22,000 for 22,800.

### Upgrading

1. Pin `v2.37.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Nothing to set. It holds while `review.gates.pr` is on; with it off, a run starts where it did.

### Changed

- **`npx wf scan diff` finds its own start,** and prints it with the range to record. A light run starts where the branch parts from the base, or from the branch's own last run with the base merged in since, by git. After a merge with no conflict there is nothing to read; after a conflict resolved by hand, the files that conflicted. When git here cannot tell, as in a clone with no copy of the base, it stops and says what to do. Naming a commit, `npx wf scan diff <since>`, works as before.
- **A light run no longer reads code that reached the base with no review,** as a bot's pull request or an admin's merge can bring. The scan names those commits, and the choice page counts them; a deep run reads them, from the last deep run as before. With no deep run recorded, a deep run stops and asks for a full one, `npx wf scan full`.
- **A run on a branch leaves out only what the base's `review.diffExclude` does too,** as the gate already judged. A glob the branch adds takes effect once it lands.
- **The skills review a pull request once, before anyone is asked to approve it,** not after each push. They bring the base in only for a real conflict, by a merge, not a rebase, which leaves CI no commit the review ran at. After it they run `npx wf review check`, and offer a new review only when that fails.
- **A deep run on a branch reads what a light one would as well,** since code a merge took back can read as it did at the last deep run. Files a change takes out, which no scope lists, are in `changes.diff` on a deep run too, and the scan counts them.

### Fixed

- A file two branches changed, one deleting it, was not in the scope of the review the gate asked for when the merge kept it, since its text was the branch's own. Each file a merge conflicted in is in scope now, whatever its diff shows.
- The choice page failed in a clone that did not hold the last run's commit. It offers the runs that can start there.
- A submodule's new commit counts as code to the gate and the scan even where `.gitmodules` says to ignore it.

## v2.36.0: a review ledger file for each pull request, so two rarely conflict over it

Every review run rewrote the top of the one shared ledger, so two open pull requests conflicted as soon as one merged, with nothing in common in their code. GitHub runs no check while a pull request conflicts, and resolving it could lose the branch's own proof of review. Replaying 92 merges of `main` in a project of five: 78 conflicted in the ledger. With a file for each pull request, 4 do, each where both sides changed one finding. A branch built on another can still conflict when the lower one lands; `npx wf ledger own` settles that too.

### Upgrading

1. Pin `v2.36.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync`, `npx wf ai:sync`, and `npx wf github sync`.
2. In the same pull request, run `npx wf ledger migrate`. It takes the summary tables out of `logs.ledger` and leaves each finding's section. The closed files stay as they are.
3. On each branch already open that ran a review or changed the ledger, once that has merged: `git merge --no-commit --no-ff origin/main`, the package install, `npx wf ledger own`, then `git add` what it names and commit the merge. Do it whether or not the ledger conflicts. It moves what the branch added, its runs too, into its own file. Its review still covers it, unless code conflicted too. GitHub may ask for the approval again.
4. For the summary on GitHub, set `review.summaryPage` to `true` and run `npx wf github sync`. Its job may write to the repository.
5. A project that keeps its ledger out of git adds `docs/log/review/reviews/` to `.gitignore`, unless it ignores the whole folder; `wf ledger` stops until it does.

### Added

- **One file for each pull request,** in `logs.ledgerReviews`: its review runs and the findings they raised. Work on the base branch itself shares one a week.
- **`npx wf ledger summary` builds one page of every finding,** `.cache/review-summary.md`, and prints where the reviews stand.
- **`review.summaryPage`,** off by default, puts that page on GitHub, on the branch `wf/review-summary`, each time the base branch's ledger changes. The review comment links to it.
- **`npx wf ledger own`** settles the ledger's conflicts in a merge: on a branch open at the upgrade, or one built on another that has landed.
- **`npx wf ledger uncopy <ID>`** takes a finding out of the pull request's own file when another file has it too, and says what it held, to be said again with `set`.
- The review gate fails a pull request that would leave one ID on two findings, or two copies of one, which git now merges with no conflict.

### Changed

- **A finding changes where it stands.** Fixing or closing one moves nothing. `npx wf ledger prune` files those closed over 7 days ago in the closed files, on a branch of its own, and drops verified and superseded ones as `logs.ledgerKeep` says. Before, each closed finding moved at once.
- **The review gate takes any run the pull request recorded,** so a merge of the base with no conflict in code needs no new review, whichever side's ledger text is kept.
- **Only `npx wf ledger prune` writes the closed files.** A filed finding that comes back, or whose words change, is copied to the pull request's own file, whose copy is the one read.
- A deep run names the light runs it covers, in place of clearing their table.
- The review agent reads the summary page, in place of the ledger and its closed file.
- `wf ledger check` and every change refuse a ledger file with git's conflict marks in it.
- `wf ledger add` refuses a prefix that is no ID's, such as `CS-MOD`, whose finding no command could then find.
- The review comment no longer lists findings as "not kept": one the pull request lacked could be the base's own since.

## v2.35.2: the docs index leaves out a log git ignores, as doc:check does

A public repository can keep its review ledger out of git, since open findings are its weaknesses. There `npx wf docs sync` listed the ledger in the docs index, and `npx wf doc:check` and `npx wf doctor` then failed the index as out of date, which another sync never cleared.

### Upgrading

1. Pin `v2.35.2` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Nothing to set. In a project that git-ignores a log, the sync takes its row out of the index.

### Fixed

- **`npx wf docs sync` lists only the files `npx wf doc:check` sees:** those git tracks, or would take. A log git ignores gets no row in the index, and one that is tracked all the same keeps its row.

## v2.35.1: a browser that fails to start says why at once, and a stuck one is ended

A macOS CI run of the kit's own tests hung for 16 minutes after one of two browsers did not start, and nothing said why it had not. The design tools open their browser through the same code.

### Upgrading

1. Pin `v2.35.1` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Nothing to set.

### Fixed

- **A browser that stops as it starts fails at once,** with its exit code or the signal that stopped it, and the last lines it printed. `wf design render`, `wf design check`, and `wf design annotate` used to wait 30 seconds, then say only that its debugging port did not open. A launcher that exits with 0 while its browser starts is still waited for.
- **A browser whose debugging port opens and never answers fails after 5 seconds.** The first request to it had no limit of its own.
- **A browser that a launcher started is closed too.** It used to run on after each command, as only the launcher was stopped.
- **A failed start keeps its reason** when the browser's profile cannot be removed after it. The removal's error used to take its place.
- **A browser that ignores the request to stop is killed after 3 seconds.** It used to run on, and could keep the command from ending.
- **A command ends as soon as its browser has.** It used to stay up to 3 seconds longer, also when the browser was not found.

## v2.35.0: a Lua rubric for the code review

A project's Lua had no rubric of its own. The dotfiles project's editor config is Lua, where a wrong comparison or a backtick in a file's name goes unseen by the generic rules.

### Upgrading

1. Pin `v2.35.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. **A project with Lua:** run `npx wf docs languages`, add the `lua` globs it suggests to `review.languages`, and run `npx wf docs sync` again. Any other project has nothing to set.

### Added

- **`languages/lua.md`**, the `LUA-` rules for Lua on its own or in a program such as Neovim, each sharpening a generic one. Structure: a linter, locals, modules, types, errors, what counts as false, lists, callbacks, autocommands, deprecated calls, and tests. Security: processes, editor commands, loading code, modules from the current folder, patterns, paths, temp files, secrets, TLS, and pinned plugins. Performance: start-up, blocking the editor, limits, events that fire often, closing what is opened, work that grows, and slow patterns.
- **`wf docs languages`** suggests `lua` for a project with a `.lua` or `.rockspec` file. A Lua script with no extension is added to its globs by hand.

## v2.34.0: a shell rubric for the code review

A project's shell code had no rubric of its own: a review judged it by the generic rules, which say nothing of quoting, `set -e`, or a trap. The dotfiles project is mostly bash and zsh, and needs one.

### Upgrading

1. Pin `v2.34.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. **A project with shell code:** run `npx wf docs languages`, add the `shell` globs it suggests to `review.languages`, less any script the project does not write itself, such as `gradlew`, and run `npx wf docs sync` again. Any other project has nothing to set.

### Added

- **`languages/shell.md`**, the `SH-` rules for sh, bash, and zsh, each sharpening a generic one. Structure: ShellCheck, the shell a script names, failures that stop it or are handled, sourced files, usage, clean-up traps, running twice, and tests away from the real home folder. Security: quoting, outside text that becomes code, options, file names, deletes, temp files, secrets, root, and downloads. Performance: a program started per item, a shell's start files, waits, streams, and background jobs.
- **`wf docs languages`** suggests `shell` for a project with a `.sh`, `.bash`, `.zsh`, or `.bats` file. It also names a shell's start files, such as `.zshrc` or chezmoi's `dot_zshrc`, and scripts with no dot in their name whose first line names a shell: a folder with nothing but shell in it as one glob, such as `bin/*`, and any other script by its path, so run the command again after adding one there. The branch hooks the kit writes are left out.

## v2.33.0: every setting is on the settings page, with a search

The settings page showed the 50 settings most projects change, and the rest could only be read in a long doc and changed by their path. Now every setting is on it, in plain words, and a search finds any of them. This was the last part of the design in [docs/features/settings-page.md](docs/features/settings-page.md).

### Upgrading

1. Pin `v2.33.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Nothing to set.

### Added

- **More settings, in each row.** The less common settings of a feature are under its main ones, folded away, each with its name, what it does, and what each choice brings. All 247 have such words now, and a kit test fails for one that has none.
- **A search,** at the top of the page or with `/`. It looks through each setting's name, key, words, choices, and value, and shows only what it finds, in its row. Esc puts the page back.
- **Two rows,** Checks and Docs and logs. The list of checks, the setting projects change most, is at the top of the first.

### Changed

- **A suggested list** shows its entries a line each, with what is added and taken out, beside a field you can change yourself.
- `wf config --ask <setting>` opens the page on the row of any setting.

### Fixed

- **A setting set by hand to empty,** such as a list to `[]`, can be put back to its default on the page. The pick was dropped without a word.
- **A wrong word in `ask.off`** is refused when it is set. It was written, and stopped every ask page after.

## v2.32.0: an upgrade says which settings are new

A new setting came in at its default and only the changelog said so, so a project upgrading several versions seldom learned what it could now choose. Now the upgrade says which settings are new to it, and the settings page marks them. Step 7, the last, of the design in [docs/features/settings-page.md](docs/features/settings-page.md).

### Upgrading

1. Pin `v2.32.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Nothing to set. When `wf docs sync` says settings are new, `npx wf config new <version>` says what each does.

### Added

- **`wf docs sync` says what is new to the project**, by comparing the settings schema it replaces with the kit's own. It works from any version whose schema is in the project, and leaves out a feature that is off.
- **`wf config new [<version you had>]`** lists each setting that arrived after that version, the newest first: what it does, the words it takes, its default, and what it is here. With no version it starts from the schema last committed, so it needs none until the upgrade is committed.
- **`wf config --ask --new <version>`** marks them on the settings page, opens it on the first, and goes from one to the next. One the page has no control for is shown as it is, to ask about in place.
- **The `workflow-config` skill** looks through them after an upgrade and suggests only what fits the project.

### Changed

- **The settings page and the set-up say things plainly.** People new to the kit read every word of both, and what they stumbled on is rewritten: each setting's name, what it does, and what each choice brings, costs, sends, or deletes. 44 more settings have such words, and a kit test asks for them of each new one.
- **A suggestion names its value.** One that is on or off, a word, a number, or a text shows its own choices, and its button says what it does, such as Set to Off, where it said Use it. A list is still shown before and after, now with only the entries that change marked.
- **Picking every recommendation says what it leaves out**, by name, for you to look at one by one.
- **More is to be read first:** what must be reviewed or proven, when it is made less.
- **The set-up says what it changes:** that names and emails are saved in the repository, and that the kit's git hooks replace yours and refuse a commit made straight to the main branch.

### Fixed

- `wf` cut off what it printed into a pipe after 64 KB.
- A feature suggested off said that pages would be sent to the team server.

## v2.31.0: the agent suggests settings on the open page

On the settings page the agent could answer only in words, so the person had to find the setting it meant and change it. Now it puts what it recommends at the setting itself, with why, to take or leave. Step 5 of the design in [docs/features/settings-page.md](docs/features/settings-page.md).

### Upgrading

1. Pin `v2.31.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Nothing to set. Ask Claude to look through the workflow's settings, or run `/wf:workflow-config`.

### Added

- **`wf ask more <id> <row | --page> --recommend <json | file | ->`** puts settings the agent recommends on an open settings page, each with why. Each shows at its setting, with Use it, and under the reply, and no pick changes by itself. A feature can be recommended on or off too.
- **Any setting can be suggested.** One the page has no control for, such as the list of checks, comes with its whole new value, before and after.
- **Each is checked first:** a real setting, a value it can hold, and a reason, or nothing of the reply is sent. One the config would refuse on its own is said to the agent.
- **Some are read first.** A suggestion that runs something, loosens a protection, decides what is deleted, or sends pages or stories elsewhere says so. It is used only at its setting or switch, never from under the reply or with every recommendation at once.
- **The `workflow-config` skill** says when to change a setting in the chat and when on the page, what is worth suggesting, and what to ask again before writing.

## v2.30.0: a project is set up on one page, in three steps

Setting a project up took several rounds of questions in the chat, four at a time, and an answers file written by the agent. Now `/workflow-init` asks on one page, begun with what the repository shows, and says every file it would write before it writes one. Step 6 of the design in [docs/features/settings-page.md](docs/features/settings-page.md).

### Upgrading

1. Pin `v2.30.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Nothing to set. A project that is set up already has nothing to do with this; its settings are on `npx wf config --ask`.

### Added

- **`wf init --ask`** prints the page that sets a project up, for `wf ask page -`, in three steps: this project, its features, and a check of it all. It needs no install and no config first.
- **It starts from what the repository shows,** and says where each was seen: the name in the README, you from your git settings, each app of a monorepo as a part of the product, the branch names, the hook runner, the database, and the kind of app. With no app yet, app testing and end-to-end tests start off.
- **People and parts of the product** are lists on the page. A part's story prefix and docs folder follow from its name, and with two people or more every role must be held by someone.
- **`wf init --from setup [--base <branch>] [--write]`** prints the config as it will be and each file written, merged, kept, replaced, or left, and with `--write` sets the project up as `wf init <answers.json>` does, which takes `--dry-run` for the same list.
- **Ask pages** take `"steps": true` on a `settings` page, a `rows` setting, and a `start` for what is picked from the beginning.

### Changed

- **A repository whose work lands on `master`,** or another branch, is set up on it where git's `origin/HEAD` is not set, as after a first push. It used to be taken for `main`, and the hooks let a direct commit through.
- **A set-up that would stop part way,** at a file where a folder goes or an `opencode.json` that is not JSON, stops before it writes anything. An action the project's own workflows name by a tag is said, and no longer ends it with exit 1.
- **A hooks folder named by `core.hooksPath`** is recommended for `hooks.chain`, on the settings page too, so it goes on running.
- **`/workflow-init`** asks on that page, and runs the plugin's own copy of the kit until the project has one, so nothing is downloaded to ask. The question tool is for where no page can show.

## v2.29.0: the features and their settings on one page

Features could be switched on a page, but not set, and a setting was changed one command at a time by someone who knew its name. Now one page shows each feature with its switch and its main settings, what each is now, its default, and what is recommended here and why. Steps 3 and 4 of the design in [docs/features/settings-page.md](docs/features/settings-page.md).

### Upgrading

1. Pin `v2.29.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Nothing to set. To look through your settings: `npx wf config --ask | npx wf ask page -`, then `npx wf ask wait settings`, then `npx wf config --from settings`, and again with `--write`.

### Added

- **`wf config --ask [row or setting]`** prints the settings page, for `wf ask page -`: a row for each feature, then for the project, git, GitHub, and how questions reach you. Each opens in place into its main settings, with words written for someone new to the kit. It opens on one row, as in `wf config --ask review`.
- **Turning a feature on** turns on what it needs, says so in both rows, and asks for what must be filled in. What will change stays beside the rows, with Undo on each change you made.
- **Recommendations** come from the project's own files and people, each with its reason and where that was seen. None starts picked, and a setting with nothing to go on has none.
- **`wf config --from settings [--starters] [--write]`** carries out the page's answers as `wf config set` does: checked first, a dry run with the diff, then written and synced. It stops where the config was changed too since the page was built.
- **A `settings` template and question type** for ask pages, on this machine only.

### Not yet

- The page has the main settings. Every other one is changed with `npx wf config set`, and its meaning is in `docs/workflow/config.md`.

## v2.28.0: change any setting from the terminal or the chat

A setting was changed by a hand edit of `.workflow/config.json`, then the right syncs, and a value of the wrong kind passed for 263 of the 306 settings. Now one command checks a change, shows it, writes it, and brings the project in step. Step 2 of the design in [docs/features/settings-page.md](docs/features/settings-page.md).

### Upgrading

1. Pin `v2.28.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Run `npx wf config`. A line that ends "It loads for now; a later version of the kit refuses it" names a value to mend, with `npx wf config set <key> <value>`. Your project keeps working until then: the next release refuses it.

### Added

- **`wf config set <key> <value> ...` and `wf config unset <key> ...`** change settings. Each is a dry run with the file's diff until `--write`. It writes only what differs from the default, and only the lines of that setting change. A value of `-` is read from stdin, and settings that need each other go in one call.
- **Everything is checked first, and every problem said at once:** unknown keys, words, kinds of value, roles, areas, check groups, the board's names, and what each feature needs.
- **It mends a config the kit refuses to load.** What was wrong before is said, and does not stop a change to something else.
- **After a write it syncs** the docs, agent files, and GitHub files, and says what is left by hand: the branch ruleset, the labels, a file or an area whose setting now names another place.
- **`--starters`** makes the files `wf init` would have made for a feature turned on later, or an area added later, and sets what they need. Without it they are only named, with the command that makes them.

### Changed

- **A value of the wrong kind is warned of** when the config loads, such as text where a number goes. So is a word that is none of a setting's own in `team`, `kind`, `github.plan`, `ai.tools`, `testdata.chunkChecks`, `testdata.chunkScope`, `board.provider`, `board.screenshots.rows`, and `board.proof`. The git hooks do not check it, so a commit takes no longer.
- **An editor** marks both in `.workflow/config.json`, and says what each word means on hover.
- **`wf features --from`** writes through the same code, so it keeps the file's layout, and names the starter files of a feature it turns on.
- **`wf init`** refuses answers with either.

## v2.27.1: setup and the features page leave a project that works

Five faults found while designing a settings page ([docs/features/settings-page.md](docs/features/settings-page.md)): setup could leave a project broken from its first run, and switching features on a page could undo a hand edit or leave a workflow behind.

### Upgrading

1. Pin `v2.27.1` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Nothing to set. If you turned a feature off on a page before, run `npx wf github check`: it names a workflow that stayed behind, and `npx wf github sync` removes it. If you applied a branch ruleset while the feature was on, apply it again from `npx wf github ruleset`, as it may still require the check that went.

### Fixed

- **`wf init` refuses a feature without what it needs,** such as `e2e` with no stack picked, before it writes anything. It used to set the project up, and `wf doctor` failed.
- **`wf features --from` no longer undoes a hand edit.** A switch changed in the config after the page was built is kept, and said, when the page left it alone. One changed to different words in both stops the write, with exit 2. And a features page built again starts from the config as it is, not from the picks sent before.
- **`wf features --from --write` brings the GitHub files in step too.** It used to leave the workflow of a feature turned off, whose check then failed each pull request. It also says when the branch ruleset must be applied again, and to run `wf doc:check`.
- **An ask page built before the kit is installed is served.** Its address used to give a 404 until `.workflow/config.json` was there.
- **A follow-up question taken away and brought back at once stays.** The move that closed it used to hide it again when it ended. In subtle motion it now only fades.

## v2.27.0: clients are told when what they asked for is built, and their emails are feedback too

The bot told a client their request was logged, and nobody told them when it was built. And feedback that came by email had no way in but to be typed on the board, where every other guest reads it. Now the requests whose work is finished are listed until they are closed, and a client's email is read from a file and logged as a comment is. Step 4, the last, of the design in `docs/features/board-feedback.md`.

### Upgrading

1. Pin `v2.27.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. Nothing to set. An email is taken from a client named in `board.clients`.

### Added

- **`wf board log due`** lists the requests that are finished, by the done list and the build order, or whose question is resolved, while their row still says planned or asked, with who else asked for the same. Setting the row's outcome closes it. `wf board read` ends with how many there are, and `/board-feedback` drafts the reply for each.
- **`wf board mail <file> --from <client>`** drafts a client's email, saved as `.eml` or its text as `.txt`, with the blind reader, for `wf board log add`. What the client wrote is told from the thread under it, and attachments are counted, not read. It opens no mailbox.
- **`wf board mail --answer <id> --text <file>`** checks an answer's words and prints them for a person to send. An email is never answered on the board.
- **`wf board log set`** takes several rows at once, with commas between them.

### Changed

- **A row is not planned under work that is finished.** A change to a built story would read as done the moment it was agreed, so `wf board log add` and `set` ask for the chunk that will take it, or for how it will be done: `planned "none: a quick fix"`.
- **A question a client's email raised** is not asked on the board, whatever its Needs says; `wf board plan` names it.

## v2.26.0: board feedback is logged by type and by client, in a log of its own

Board feedback had one place to go: the open questions log. One project's 89 comments became 146 questions, most of them requests for a change reworded as "Should…?", with nothing to say which client asked. Now each thing a comment asks is a row of a feedback log, with its type, who asked, and what came of it, and only a real question becomes one. Step 3 of the design in `docs/features/board-feedback.md`.

### Upgrading

1. Pin `v2.26.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf ai:sync`.
2. The first `wf board log add` makes `docs/log/feedback.md`; commit it with the open questions log. In a public repository, set `logs.feedback` to a path under `.cache/` to keep it out of git; then only that checkout knows what was logged.
3. To tell clients apart, name them in `board.clients` in `.workflow/config.json`, such as `{ "acme": ["12345678", "@acme.com"] }`: monday user IDs in quotes, emails, or a whole domain. A client's founder in `board.readFrom` moves there. Use IDs in a public repository.
4. `wf board read` runs the `claude` command on the comments. Where it cannot, the `feedback-reader` agent does the same, as before.

### Added

- **`wf board read`** drafts the comments that wait, 30 at a time, and prints each one's points: a change, fault, question, answer, approval, or information. It joins a request to one made before, and finds the open question a comment answers in any thread. `/board-feedback` uses it.
- **`wf board log`**: `add` logs the points, and adds each question to the open questions log with its Q-ID; `write` logs one in a person's words, where the reader could not draft it; `set` says what came of a row, such as `planned CH-12`; and alone it lists the rows, by story, area, client, day, type, or outcome.
- **`board.clients`**: each client's label with its people. Every comment of theirs is read, guest or member, logged as `client (acme, monday)`, and answered as a client.
- **`--from <client>` and `--since <day>`** on `read`, `feedback`, and `log`, beside `--story` and `--area`.
- **`logs.feedback`**, `docs/log/feedback.md` by default. `wf doc:check` holds its shape, and leaves alone the IDs and links a client named. A project that sets `docs.history` itself adds the log to it.

### Changed

- **Each comment is handled by its own row** once the log exists, not by any bot reply after it in its thread. A reply to one comment no longer needs every other in its thread answered too, and an edit waits until it is logged again. A comment the bot answered before the log began is as it was, and a project that never logs keeps the old rules.
- **`wf board reply` takes a logged comment only**, once the log exists.
- **The reader's drafts** have a new shape, points in place of one kind a comment. A draft that fails its checks no longer takes the good ones with it.
- **`wf board feedback --json` and `--brief`** say `client` where they said `guest`, with the client's label.

### Security

- **The reader's reply no longer passes through the session** that holds the shell, and its words reach the logs from a file, never a command line. `wf board read` runs it with every tool off and without the monday token.
- **A reader's text is refused** with a character that does not show, a link, an address, HTML, the author's name, or twenty of the comment's words in a row, as well as what it was refused for before.

## v2.25.0: the bot answers in words a person approved, changes a reply it gave, and posts a new comment on a story

The bot could say three things to a client: logged as Q-012, noted, and thanks for the answer. What the team understood, what happens next, or why not had to be typed on monday by hand, and a reply it gave could not be changed. Now a reply or a new comment takes words of its own, shown to a person first. Step 2 of the design in `docs/features/board-feedback.md`.

### Upgrading

1. Pin `v2.25.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync`.
2. Nothing to set. The bot's set replies are as they were.
3. The first time, try a written reply and an edit on a comment that matters little. Neither was posted to a live board before this release.

### Added

- **`wf board reply <id> [Q-ID ...] --text <file>`** answers in the file's words: paragraphs, `- ` bullets, and `**bold**`, at most 1500 characters. The first run shows the exact words and a code, and posts nothing. The same command with `--write <code>` posts them, and only them.
- **`wf board reply --edit <id> --text <file>`** puts a reply the bot gave in other words, in place, and keeps its Q-IDs. It takes the comment's ID, or the reply's own when several follow the comment.
- **`wf board post <ID> --text <file>`** puts a new comment on a story or a work item. It answers no comment, and the same words are refused twice on one item.
- **`wf board reply <id>,<id> ...`** answers several comments of one thread with one reply, in set words or its own, so the client gets one notice.
- **`/board-feedback`** suggests a written reply for a request or an issue, shows it whole before the yes, and takes "change what Orbit said on ..." and "post a note on APP-01".

### Changed

- **`wf board feedback --brief --again`** lists the IDs of the bot's `replies` to each comment, for an edit.

### Security

- **What a written reply may hold.** The words come only from a file under `.cache/board/words/`, and are refused with what looks like a link, a web or email address, a file name or path, code, a character that does not show, or an ID but a story's. No check knows every address or what words mean, so the person reads them whole.
- **Read back.** A written comment monday did not keep as sent fails the run, and says how it differs.

## v2.24.0: board feedback for one story or area, a second look at what was handled, and no comment hidden by a reply

`wf board feedback` read every comment that waited or none, and one already handled could not be read again. One bot reply also marks every earlier comment in its thread as handled, so a reply to one could hide another nobody had read. Now a run takes one story or area, `--again` brings back what was handled there, and a reply that would hide a comment is refused. Step 1 of the design in `docs/features/board-feedback.md`.

### Upgrading

1. Pin `v2.24.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync`.
2. Nothing to set. The first run may list fewer edited comments, since a reply under a comment no longer counts as an edit.
3. A script that reads `wf board feedback --brief` finds no `item` in its entries now: an item's name is a guest's to change. `wf board reply` prints the comment's ID, not its author's name.

### Added

- **`wf board feedback --story <ID>` and `--area <id>`**, each as often as needed, read those stories, work items, and areas alone. An area is named by its id or prefix, and takes its work items too. A story or area with no item on the board is an error, never "no new comments".
- **`--again`**, with a story or an area, lists the comments already handled there too: when, as which Q-IDs, whether it was edited since, and whether its thread had fewer replies than comments, so it may never have been read. Over 50 across several stories, it names the stories to take one by one. `wf board reply --again <id> ...` replies to one.
- **`/board-feedback APP-01`, `/board-feedback billing`, and `/board-feedback again APP-01`** do the same from chat. With no scope and more than 15 comments waiting, it gives the counts by area and asks which first.
- **What a run leaves out is counted**: comments outside the scope, those handled, those on items with no Story ID or Work ID, the team's own, and items with 100 comments, whose older ones monday does not give.
- **A reply to an edited comment**: "thanks, the team has seen your change. It is under Q-004, and the team will reply here." Its row is still updated by hand.

### Fixed

- **A reply no longer hides a comment.** `wf board reply` refuses a batch that leaves out a waiting comment in a thread it replies in, and names it. It also refuses a comment `wf board feedback` never showed in this checkout, or one changed since, so run it before the first reply after upgrading. A comment that comes while a batch is posted is named after it.
- **A comment is edited only when its words are.** The kit read `updated_at`, which monday also moves for a reply under a comment, so a top-level comment could read as edited as soon as the bot answered it, on every run. It reads `edited_at` now.
- **An edited comment stops showing** once a reply follows the edit. Before, nothing cleared it.
- **An edited comment names the Q-IDs of all the replies after it**, up to the next comment. A batch of replies in one thread gave each comment the first reply's Q-IDs.
- **A batch monday stops partway** says how many replies were posted, which one to look for on the board, and the command for either case.

### Security

- **An item's name and a comment's author** are no longer printed by `wf board feedback --brief` and `wf board reply`, so a guest's own words do not reach the session that runs them.

## v2.23.0: an admin can end a chunk past a full check only CI can pass, with the reason on record

`wf done chunk` runs the project's full check and takes its exit code. In a project with a few tests that only CI can run, such as one that needs a tool the laptop's system does not package, it could never pass there. The chunk was then closed by hand, which skipped the other checks and the proof file too. Now a repository admin can bypass the full check alone, with a reason that is kept.

### Upgrading

1. Pin `v2.23.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync`. Nothing changes until someone gives the new flag.

### Added

- **`wf done chunk <id> --bypass-full-check "<reason>"`** ends a chunk though `tracks.fullCheck` fails. Every other check must still pass.
  - **Who:** the signed-in `gh` user, while the config's `people` lists them and `gh` confirms they are an admin of the repository now, the rule of `wf signoffs --bypass`. In a solo project, the one person, with no `gh` needed. One that does not count stops before any check runs, and says why.
  - **On record:** the chunk's proof file, under `logs.proof`, gets a Bypassed part with who, when, and why, committed with the chunk. `wf testdata proof` and `wf ask record` keep it.
  - **Only when needed:** the full check still runs. When it passes, no bypass is kept, and an earlier one is taken out of the file. A run with `--follow-up` leaves the chunk's own bypass, and adds a row for its own.
  - **On the board**, with `board.proof` on, a line of such a chunk that a test proves reads "Covered by a test.", not "Checked by a test.", so the client is not told it passed. It still counts as checked.

### Security

- **`wf signoffs`** asks `gh` about the project's own repository, never the one `GH_REPO` names, when it reads the pull request, confirms an admin's bypass, and writes it. Each question waits 30 seconds at most, and a `gh` that does not answer about the pull request fails the command, never passes as no open sign-off.

## v2.22.0: doc:check fails a chunk closed with no proof of its acceptance lines, and the board names built stories with none

`wf done chunk` writes how each acceptance line was proven, and nothing else could tell whether it ran. A chunk whose row was moved to the done list by hand had no such table, or a file with only its walks, and passed `wf doc:check`, `wf signoffs`, and `wf review check`, locally and in CI. With `board.proof` on, the story's comment then left the part out with no word. Now `wf doc:check` fails such a chunk, and `wf board plan` and `sync` name the built stories with no proof.

### Upgrading

1. Pin `v2.22.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync` and `npx wf github sync`.
   - **An open branch that already moved a chunk to the done list by hand** fails `wf doc:check` until its proof is written: run `npx wf done chunk <id>`, or `npx wf testdata proof --chunk <id>`, which writes the table alone and says "not proven" where nothing proves a line, and commit the file. Chunks done on the base already are left alone.
   - **With check groups**, the sync has the job that runs `wf doc:check` check out two commits, so it can read the base's done list. A step that runs it through a script of another name is not seen: put `wf doc:check` in the step's command. Without the base it warns that it cannot tell, and does not fail.
   - **`testdata.chunkChecks`** eases this as it does the chunk end: `"warn"` makes it a warning, `"off"` turns it off. A project with no test-data spec is not checked.

### Added

- **`wf doc:check`** fails a chunk the branch adds to the done list whose proof file, under `logs.proof`, is missing or has no row for an acceptance line of its stories, and names the lines and the commands that write it. A new row whose chunk cell is not an ID alone, such as `**CH-12**`, fails too, since no file can be found for it.
- **`wf board plan` and `wf board sync`** print one line naming the built stories whose proof no committed file holds, while `board.proof` is on. The client's comment is unchanged.

### Changed

- **`wf done chunk`** sets `WF_CLOSING` for the checks it runs, so a `wf doc:check` among them asks for no proof: that run writes it at its end, and the next `wf doc:check` holds it.
- **What a branch changed, on a pull request in CI**, is read from the merge base when the workflow checked out the branch's own head, not GitHub's merge commit. A merge of `main` into the branch was taken for GitHub's, so `wf check` could skip a step whose files changed.

## v2.21.1: the review gate fails when git cannot read the base's config, rather than taking it for none

From v2.15.2 on, `npx wf review check --base` took a base's config that git lists but cannot fetch for a base with no config: the defaults, where the gate is off. So the check passed with no review. It happens in a private repository whose checkout leaves out what each file holds (`filter: blob:none`), when the pull request's config differs from the base's. The `review.yml` that v2.13.0 to v2.15.2 wrote checks out that way; the one written since v2.15.3 does not. Now the check fails, and says why.

### Upgrading

1. Pin `v2.21.1` in `package.json` and `.claude/settings.json`, and run the package install. Run `npx wf github sync` so the track and review workflows install the new commit.
   - **A `review.yml` from v2.13.0 to v2.15.2** keeps running the kit it was written with until that sync, whatever `package.json` pins, so in a private repository a pull request whose `.workflow/config.json` differs from the base's can still pass with no review. If yours was that old, look at the merged pull requests that changed the config, and those behind a change to it on the base.
   - **A project whose `.workflow` is a symbolic link or a submodule** now fails the check, where it passed as off. Make it a folder.

### Security

- **`npx wf review check --base <commit>`** takes the defaults only when the base's list of files has no `.workflow/config.json`, and no `.workflow` that is a link or a submodule. A config that is there and cannot be read fails the check, as a base git does not hold does, and the message names `filter: blob:none` and `npx wf github sync`.
- **`npx wf review comment`** reads the ledger's paths from the base's config as the check does, and from the defaults when the base has none or it cannot be read. It used the pull request's own config in both cases.

## v2.21.0: a new ID is reserved in a counter the team shares, so branches made side by side never take the same one

Each branch took the next free number in its own checkout, so two branches made side by side took the same decision, question, finding, or chunk ID, and the second to merge renumbered its own by hand, sometimes onto a number a third branch had. Now `wf` reserves each number first, in one counter on `origin` that every clone, worktree, and agent shares.

### Upgrading

1. Pin `v2.21.0` in `package.json` and `.claude/settings.json`, run the package install, then `npx wf docs sync`.
   - **No ID changes.** The counter starts past every number on any branch and worktree the first run can see. Nothing is migrated.
   - **`wf decision add`, `wf question add`, `wf ledger add`, `wf ask record`, and `wf testdata budget` now push to `origin`**, one small commit to the ref `refs/wf/ids`, which is no branch and no tag. Each takes about three seconds more. The push skips the project's pre-push hook. Set `ids.shared` to `false` to push nothing.
   - **A branch still on an older version** takes its next number as before, so it can clash until it has this one. `wf id --clashes` still finds it.
   - **Numbers skip** when work is dropped, or when a test-data run uses fewer than it was given. An ID was never promised to follow the last.
2. Where an ID is written by hand, a story, a chunk, or a plan step, take it from `npx wf id next`.

### Added

- **The shared counter** (`features/docs/lib/ids/reserve.mjs`, design in `docs/features/shared-ids.md`). A push goes in only while the counter is as it was read, so of two at once one is refused and reads again. With no network, no right to push, or after a minute of others going first, the number is the next past everything in sight, and a line on stderr says it is not reserved.
- **`wf id next <kind> [area] [--count <n>]`** reserves the next ID of any kind and prints it.
- **`wf id renumber [--write]`** gives this branch's clashing IDs new, reserved ones, only on the lines this branch added. Without `--write` it lists them. A chunk with no letters before its number, such as `37n` or `38`, a plan's phase, and an ID that came with an open branch this one is built on are left for a person.
- **`ids.shared`**, on by default.

### Changed

- **`wf testdata budget` gives the designer a run of IDs**, such as `R-GM-13 to R-GM-32`, reserved for it. What is left is kept in `.cache/id-blocks.json` for the next run in that checkout.
- **`wf ledger add` takes `--first <ID>`** in `ledger.py`, the reserved ID a prefix starts from.

### Fixed

- **`wf id --clashes` never asks for a password**: a desktop's password window opened when git held no sign-in for `origin`.
- **A decisions file past `D-<prefix>-999`** is in order with `D-<prefix>-1000` on top; the order was compared as text.

## v2.20.0: board feedback reads a comment that starts with the bot's name and a comma, and every comment of a person board.readFrom lists

A team member's comment reached `wf board feedback` only when it started with the bot's name and a colon, such as `Orbit: …`. A board's team wrote `Orbit, please …` instead, and every such comment was skipped without a word. Now a comma counts as a colon does. A client's founder may also be a monday member, not a guest, and write to the bot without its name first; `board.readFrom` lists such people by email, and each of their comments is read until the bot replies, as a guest's is.

### Upgrading

1. Pin `v2.20.0` in `package.json` and `.claude/settings.json`, and run the package install.
   - **A comment that starts with the bot's name and a comma**, in any case, such as `Orbit, please add…`, is now listed by `wf board feedback` as one with a colon is, with the name and comma cut. One already on the board with no bot reply after it is listed on the next run, so the first one may be long.
2. To read every comment of some people, list their emails, as monday has them, in `board.readFrom` in `.workflow/config.json`, such as `"readFrom": ["founder@client.com"]`. Each is matched without case or spaces around it. Leave it empty, the default, and nothing changes.
   - While it lists someone, `wf board feedback` and `wf board reply` ask monday for each comment author's email; `sync`, `plan`, and `setup` never do. The token must be able to read the people's emails, as a member's own token can.

### Added

- **`board.readFrom`**: the emails of the people whose every comment on a synced item feedback reads, marked `team` as any member's and given the bot's team wording. The match is on the email monday gives, never the name, which a person sets, and the email goes into neither the brief nor the lines. `wf doc:check` and every board command refuse a value that is not a list of emails.

### Changed

- **The bot's name and a comma** start a comment addressed to it, as its name and a colon do (`addressed` in `features/board/lib/feedback.mjs`). Only at the start, so a comment that just names the bot stays the team's own.

## v2.19.0: an ask page's ledger table is review's, the local hub reads a poll's files only when they change, and wf config checks e2e.evals

An ask page's `ledger` table read the review ledger by hand, with rules of its own, and showed it while review was off. Now review reads it, by the rule its gates and comment use, and the table is empty while review is off. The local hub still read and parsed an open page's live status and replies on each poll, which the team server had stopped doing in v2.18.1; now it reads them only when they change. A bad `e2e.evals` showed only as a blocked e2e tester; now the config's check says it.

### Upgrading

1. Pin `v2.19.0` in `package.json` and `.claude/settings.json`, and run the package install.
   - **An ask page with a table block of the `ledger` source** shows "Review is off in this project." while the review feature is off, whatever the ledger holds; `wf doctor` still warns of open findings left while review is off. The table lists the rows `ledger.py` writes, each ID a link to its details, as the review gates read them; a row written by hand with a bare ID is no longer listed, in the table or in `wf doctor`'s count of open findings left while review is off.
   - **`e2e.evals`** that is set and is not a list of scripts, each a string, is now a config problem, which `wf doctor` and every command that loads the config report. Set it to `null` or a list, such as `["document.title"]`.

### Changed

- **The local hub's polls read memory**, as the team server's do: `/__ask/<key>/live/<id>` stats the page's status and replies and parses one only once it changed. The live status, the replies, and the asks for more share one kept cache (`shared/json.mjs`), at most 1,000 files, four a page, and 32 MB, what it keeps frozen. The local inbox stats a page's spec and answers once each on a poll, not twice.
- **A pull request body's comments are read in one pass**, wherever its `Track:` line is read: `wf github track`, `wf signoffs`, and the board. A body of many `<!--` never closed took time that grew as its length squared, about 165 ms at GitHub's longest; now it grows with its length, under 1 ms. Each comment still runs from its `<!--` to the first `-->` after it.
- **A table row that ends in an escaped pipe**, `| a | b \|` with no closing pipe, keeps the pipe in its last cell, in the docs' table reader, which the test data's tables, their Category column, and the long-cell check read.
- **The code**, with no route, check, or message changed but the ledger table's:
  - `wf ask` (`features/ask/lib/index.mjs`, 699 lines) is `features/ask/lib/command.mjs`, with each subcommand in `features/ask/lib/command/`: build, talk, wait, answers, record, and remove.
  - The data model's files are in `features/ask/lib/erd/`, and a page's life (its store, live status, more, later, prune, and answers) in `features/ask/lib/life/`.
  - An answer's check is one step for each of its fields.
  - Today's date, as a person writes it, is in `shared/dates.mjs`, so the docs' checker and its sync no longer import each other.
  - One JSON reader with a fallback, `shared/json.mjs`, takes the place of four copies and reads past a byte-order mark, and a page's build time, which an archive mark names, is worked out in one place (`builtAt`).
  - `dev/map.mjs` lists a file in conflict mid-merge once, not once for each stage.
- **The tests**: `features/ask/test/ask.test.mjs` (1,075 lines) is split by what it tests; a long body's cost in `wf github track` is held to linear growth, each size timed long enough to measure, not to a time a slow runner can pass.

## v2.18.2: blind agents keep out of git's own folder

A blind agent could read `.git/config`, which can hold a token in a remote URL: the code reviewer may read every file, and the guard let a Read, a Grep, or a Glob name git's own folder. Claude Code's Grep leaves `.git` out of a folder search, but a glob that names it, such as `*` or `**`, reads it again. Now the guard keeps every blind agent out of git's own folder.

### Upgrading

1. Pin `v2.18.2` in `package.json` and `.claude/settings.json`, and run the package install. Nothing in the project changes.

### Security

- **No blind agent reads git's own folder.** A Read, Grep, or Glob of a path in `.git`, in any repository in the project, whatever its case and through any link, is refused. A Grep over a folder that holds a repository's `.git` is refused when its glob could name `.git`, such as `*`, `**`, `**/*`, or `.git/`; a glob that names files, such as `*.rs`, passes as before. A Glob that reaches `.git` past a wildcard may still list the names there, never what they hold.

### Fixed

- **`ledger.py set` and `check`** stop with a sentence that says what to add when a finding's details have no Status row, or the ledger has no `## Open` heading, not a Python traceback.

## v2.18.1: the team server finds a sign-in by its hash, and its ask pages' polls read no file that did not change

A team server checked each browser request's session by hashing its cookie once for every session kept, and copied every member and session on each check: about 2.5 ms a request at 2,000 sessions. Its inbox walked every page ever published, its open ask pages read and parsed their live status and replies on each poll, and `wf question` opened one request for each page at once. Now a request's secret is hashed once and found by that hash, answered pages past 30 days leave the inbox walk, a page's poll reads a file only when it changed, and `wf question` sends six at a time. The server's routes, the local hub's, and the team's records are split into files by what each owns, each check kept as it was and in its order.

### Upgrading

1. Pin `v2.18.1` in `package.json` and `.claude/settings.json`, and run the package install. Nothing else changes.
   - A team server runs it as before, `npx wf team serve`, from the same data folder; nothing in it is rewritten.

### Security

- **A sign-in with a name that is not there takes a member's time.** Its decoy scrypt ran at the first version's cost (p=1), about a fifth of a member's (p=5), so how long `POST /__team/login` took told which names exist. It now runs at today's cost. A member whose password was kept at an older cost still answers at that cost until a new invite link sets a new one.
- **The team's records kept in memory are frozen**, as each request's sign-in check now shares them, so no request can change what another sees.

### Changed

- **A sign-in check costs one hash and a lookup.** A browser's session and a kit's token are found by their SHA-256 in a map kept with the records, rebuilt on each write, and only the member found is copied: 4 µs at 2,000 sessions, where it took 2.2 to 4.5 ms.
- **The inbox walk leaves out pages answered more than 30 days ago.** Each stays served at its address and in the agent's wait; a write to it brings it back into the inbox. The page answered long ago is no longer copied before it is skipped.
- **An ask page's polls read memory.** On a team server, `/__ask/<key>/live/<id>` stats the page's status and replies, and reads one only when it changed, as the asks for more already were: 8 µs, where reading a large status and its replies took 555 µs. The local hub reads them as before.
- **An inbox page's short list** is split by state, not by a search of the waiting ones for each other item: 0.1 ms for 2,000 items, where it took 0.7 ms.
- **`wf question inbox`, `pull`, and `publish`** send at most six requests to the team server at once.
- **The hot-paths doc** prices the sign-in check, a password's sign-in (one scrypt, about 175 ms), and an ask page's own polls, and says how many members and sessions a team server holds.
- **A live poll's kept files** are at most 500 and 32 MB, and a file over 3.2 MB is read each time.
- **The code** of the team server (`teamServe`, 501 lines) is in `features/team/lib/server/`: the pages in memory, who a request is, and the account, admin, kit, and working-together routes. The local hub's `serve` keeps its router, with its files, writes, archive, and inbox list in `features/ask/lib/view/serve/`. The team's records, its working-together state (`features/team/lib/collab/`), and `wf question` are split the same way. No route, check, or message changed.

## v2.18.0: every review gate reads one rule after the run, a crashed scan keeps its traceback, and the structure scan measures JavaScript and Python

The review gates disagreed on what may follow the reviewed commit: `npx wf review check`, the commit's and the pull request's gate, allowed the ledger and what `review.diffExclude` leaves out, such as docs, while the chunk track's `reviewed` gate and the screen review's wait allowed only the ledger. So a docs commit after a run passed `wf review check` and failed `wf done chunk`. Now every gate uses the one rule `wf review check` uses. A scan that crashed lost its traceback, and `wf scan` called its exit "often means found something"; now its errors are kept and its last error line printed. The structure scan counted only `.rs`, `.ts`, and `.tsx` files, so for a JavaScript or Python project every count read 0 as if measured; now it measures those too, and says "not measured" where a project has no files of a kind.

### Upgrading

1. Pin `v2.18.0` in `package.json` and `.claude/settings.json`, and run the package install. Nothing in the project changes.
   - **The chunk's `reviewed` gate and the screen review** pass on a run followed by commits that change only the ledger and what `review.diffExclude` leaves out, but no file `review.depFiles` names, as `wf review check` without `--base` does. They hold each merge after the run to git's own merge of its parents, as that check does, so a clean merge of the base after the run no longer fails them, and one that resolves a conflict by hand or keeps one side still does. A `review.depFiles` file committed as a symbolic link leaves only a run at HEAD covering it.
   - **`npx wf scan`** writes what each scan prints to stderr to `.cache/review-scan/<name>.err`, its last 256 KiB, after anything the scan wrote there itself. A scan that exits non-zero and leaves no file named for it in the folder adds `It left no file named for it, so it may have crashed; its last error, with the rest in .cache/review-scan/<name>.err: ...` to its line; a scan that writes its output under another name, such as `npm audit > $SCAN/npm-audit.json` named `audit`, reads the same, so its line still says to read its output. What the `.err` file holds has an address's user and password, and the value after a name such as `token` or `Authorization`, hidden, since the reviewer reads the folder. Each result in `scan()`'s `ran` list has the last error line third.
   - **`structure-scan.py`** measures `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`, and `.py` files beside `.rs`, `.ts`, and `.tsx`. A JavaScript function is a `function` declaration or a `const` bound to an arrow function with a block body; a Python one is a `def`, held to a docstring or a `#` comment above it, and a public `class` is held to a docstring. Python tests are the `test` functions in `_test.py` files. `structure.txt` starts with a line naming the extensions it read and how many files of each it measured, and a section with no files of its kind, such as the Rust error sections in a project with no Rust, says `not measured, no Rust files in scope` instead of `0`. The comments section is now titled `Public functions and classes with no comment (CS-CMT)`.
   - **`ledger.py add`** reads each prefix's last number once, and files the findings in one edit; what it writes is unchanged.

### Security

- **The structure scan reads no link.** A tracked symbolic link, which could lead to a file outside the project, is left out of every count, as `perf-scan.py` already left it out; the scan now reads six more kinds of file.
- **A scan's errors are kept with credentials hidden.** The reviewer reads the scan folder, so the `.err` files hide an address's user and password and the value after a name such as `token`, `password`, `secret`, `api_key`, or `Authorization`. A secret printed in another shape is not hidden; `SECURITY.md` says so.
- **The error line `wf scan` prints is plain text**: colour codes are dropped, and every other control character, the C1 ones included, and each mark that turns text's direction, shows as `?`.

### Fixed

- **One rule for what follows a run.** `reviewIgnored(config)` in `features/review/lib/gate.mjs` builds the files every gate ignores after a run; `wf review check`, the chunk's `reviewed` gate, and `reviewCoversHead`, which the screen review asks, use it.
- **The review comment's git calls end in a minute, the check's included.** The comment's gate verdict ran `wf review check`'s merges and logs with no timeout; now each ends after one minute, and the verdict reads `git <command> did not answer within 60 seconds here, so the gate could not decide: run the check again`, rather than the job waiting or blaming the checkout or git's version.
- **The choice page counts every light run waiting.** It counted only the Light runs table's rows that start with a backtick; it now reads the table as the review comment does.

### Changed

- `features/review/lib/review.mjs` is split into `scan.mjs` (`wf scan`), `ledgerrun.mjs` (`wf ledger`), and `gate.mjs` (the gates). `features/review/lib/ledger.mjs` is the one reader of the ledger's Markdown: its state lines, Light runs table, summary rows, open findings, and detail tables, for the gates, the choice page, and the comment. `features/ask/lib/sources.mjs` still reads it its own way until a later release moves it onto `openFindings`.
- `shared/process.mjs` gives `gitRun(root, args, { timeout, maxBuffer, input })` and `zPaths`, which the review's git calls share in place of four wrappers of their own.
- `reviewComment` is built by section. `ledger.py`'s Markdown helpers are in `ledger_md.py`, beside it.
- `mergesOwn` still runs `git merge-tree` and `git diff` per merge after a run: `git log --remerge-diff`, one call for every merge, lists no file for a conflict that leaves no markers, such as a file one side deletes and the other changes, which the gate counts.

## v2.17.0: the guard closes gaps in what the blind agents can reach

A deep review of the guard found ways past it. A blind agent's Grep with any `type` skipped the secret and plan checks, though ripgrep's `sh` type reads `.env`, `json` reads `credentials.json`, and `all` reads every typed file. A Grep glob of two patterns, `*.rs .env` or `*.rs,.env`, or one with a backslash, `\.env`, named a secret file the guard did not see, and a folder's submodules and nested clones were never listed, though ripgrep reads into them. `SECRET_GLOBS` left out direnv's `.envrc`, which often exports a token. A submodule's `.workflow/config.json`, or one beside a `.git` file a fixture wrote, could set the guard's policy, `hooks.blindness: false` included, and a worktree's relative `gitdir` was read from the wrong folder. And the e2e tester could run any script in the page with `wf app eval`, held only by its prompt. A `wf` start also no longer loads the whole guard.

### Upgrading

1. Pin `v2.17.0` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf ai:sync`, which writes deny rules for the three new secret names; `npx wf ai:check` fails until then.
3. To hold the e2e tester's `eval` to your stubs and app steps, list each script in `e2e.evals`, with `<name>` for a part that changes:

   ```json
   "e2e": { "evals": ["window.__pickStub = { save: '<path>' }", "invoke('send', { port: <port> })"] }
   ```

   A `<name>` alone in a quoted string takes a file under `.cache/e2e/`, through any link, or a word of letters, digits, `_` and `-`, or an IPv4 address, such as a host; one anywhere else, outside quotes or beside another `<name>` in one string, takes digits alone. Give a path one `<name>`. Left unset, as it is by default, the tester's prompt alone holds `eval`, as before.

- A blind agent's Grep is refused where the folder holds a secret or plan file that its `type` reads, that its glob names though git ignores it, or where a nested clone or a submodule inside it holds one; the message says to narrow it with a glob or another type. A type the guard's table lacks, or `all`, is refused there too, as is a glob with a backslash.

### Security

- **A Grep's `type` is read as ripgrep reads it.** The guard holds ripgrep 16's file names for 49 common types, in `features/guard/rg-types.json`, and narrows the secret and plan files by them. A glob wins over a type, and a `!` glob leaves files out before the type narrows the rest, as in ripgrep.
- **A Grep's glob is read as Claude Code passes it**: each pattern a space or a comma outside braces separates is checked alone, and the whole as well. A backslash, which ripgrep reads as an escape, is refused.
- **A Grep's folder is listed as ripgrep reads it**, into each submodule and nested clone by its own git, four deep; a folder inside one is listed from it. With a glob that names files, or an `.ignore` or `.rgignore` line starting with `!`, the files git ignores count too, since ripgrep reads them then, and a folder git ignores whole that the glob names is refused, as the guard cannot list it.
- **More secret names.** `SECRET_GLOBS` adds `.envrc`, direnv's, `.pypirc`, PyPI's upload token, and `.vault-token`, HashiCorp Vault's. The guard, `wf ai:sync`'s deny rules, and the ask pages' code check take them from that list.
- **Only a worktree of the project sets the guard's policy.** A folder's config counts only when its `.git` names a gitdir under the project's `.git/worktrees/`, read from that folder when relative, and that gitdir's own `gitdir` file leads back to it, as git checks. A submodule's, under `.git/modules/`, and a `.git` file a fixture or a tool wrote do not.
- **The e2e tester's eval can be held by the guard.** With `e2e.evals` set, `wf app eval` and each `eval` step of a `run` must be one of its scripts; the guard reads a step as the app does, and matches without a pattern that could backtrack.
- **Outside it:** a later ripgrep that adds a secret's name to a type the guard's table holds would read it until the table is updated, and with `e2e.evals` unset the prompt alone holds `eval`; `SECURITY.md` lists both as accepted risks.

### Performance

- **`wf` loads less on each start.** `shared/shell.mjs` takes git's PATH lookup from `features/guard/program.mjs`, which imports only Node, so a `wf` run, a git hook's included, no longer loads the guard and its policy loader.
- **The guard tests a file's name against every secret glob at once**, one RegExp rather than one per glob, and reads its ripgrep table only on a Grep with a type.

## v2.16.5: wf github sync writes a feature's workflow only while wf runs its command, and wf init writes the review's docs only with the review

With `review.gates.pr` set and the wf plugin turned off in `.claude/settings.json`, `npx wf github sync` still wrote `.github/workflows/review.yml`, whose `wf review check` then refused in CI as "review is off" and failed every pull request. Sync, the ruleset, and `wf doctor` now read which features are on the way `wf` does, from `features` and `.claude/settings.json`. And `npx wf init` wrote the threat model and the hot paths doc into a project that started without the review; it no longer does.

### Upgrading

1. Pin `v2.16.5` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf github check`. A project that turns the wf plugin off in its committed `.claude/settings.json` while `review.gates.pr` or `review.prComment` is set sees `review.yml: review is off, as npx wf features says`: run `npx wf github sync` to remove it, and `npx wf github ruleset` no longer requires the `review` check, so apply the ruleset again. Every other project's generated files are byte for byte the same.

### Fixed

- **One rule says which features are on.** `wf github sync`, `wf github check`, `wf github ruleset`, and `wf doctor`'s review workflow line read `features` and `.claude/settings.json` as `wf` does when it refuses a command, so no workflow is written for a command CI would refuse. A project that keeps `.claude/settings.json` out of git turns a feature off for sync and not in CI, which writes no workflow rather than one that cannot pass.
- **The board-sync workflow's package install is checked only while the board is on.** A pnpm project without `packageManager` and with the board switched off no longer stops `wf github sync`.
- **`wf init` writes `review.threatModel`, `review.hotPaths`, and their starter docs only while the review is picked**, as design's screen lists come only with design; the docs index names them only then.

### Changed

- **`npx wf choose` lists chunk start first, then each feature's choice point in the registry's order**: chunk, review, screens, e2e, release. A new feature's point is listed with no list to change.

## v2.16.4: the review's diff shows a code file's change that .gitattributes marks binary

A committed `.gitattributes` that marks a code file `-diff` or `binary`, such as `*.mjs -diff`, made `.cache/review-scan/changes.diff`, the diff a light run's reviewer starts from, show its change as `Binary files a/x and b/x differ`, so the reviewer never saw the code. Now each change git shows as binary is made again as text, and shown so when git's text holds no NUL byte; a real binary, such as an image, still shows only as changed.

### Upgrading

1. Pin `v2.16.4` in `package.json` and `.claude/settings.json`, and run the package install. Nothing else changes.
   - A light run whose change git shows as binary costs one `git cat-file` and one more `git diff` for each batch of such files, and reads none of them itself.
   - The check covers 256 KiB of such changes, both sides of each counted in order; one past it, such as a large image or a minified bundle marked `-diff`, stays binary.
   - Each change that still shows only as binary is named in lines starting `# ` at the top of `changes.diff`, for the reviewer to read in the work tree when it is not an image or other binary.

### Security

- **A `binary` or `-diff` attribute cannot hide a text file's change from the review's diff.** `npx wf scan diff --light` asks git which changes it shows as binary, makes those again with `--text`, and keeps git's text for each that holds no NUL byte, tracked or untracked, a rename staying a rename.
- **Nor can a `working-tree-encoding`**, such as UTF-16, that makes the file on disk look binary: git's own output is what is checked, both sides converted as git converts them, and the kit reads no file for it, so a link in the work tree leads nowhere.
- **A change git still shows as binary is named** at the top of `changes.diff`: a code file with a NUL byte in it, or saved as UTF-16 with no attribute to say so, is binary to git, and a run of an older kit showed no sign of it beyond `Binary files ... differ`.
- **Outside it:** a file behind a `filter` attribute, such as Git LFS, is diffed as git stores it, the pointer, as before; `SECURITY.md` says so.

## v2.16.3: the code review that a lockfile change asks for reads the lockfile's change

Since v2.16.2 a change to a lockfile needs a review run, but `review.diffExclude` still leaves lockfiles out of the reviewer's scope and diff, and only the scans under `review.scans.deps`, none by default, read them. So a run on a lockfile that only swapped a `resolved` address or an `integrity` hash at the same version saw nothing, reported no new findings, and passed the gate. Now `npx wf scan diff` writes the change to such a file to `.cache/review-scan/deps.diff`, with what to look at first, and the security pass reads it.

### Upgrading

1. Pin `v2.16.3` in `package.json` and `.claude/settings.json`, and run the package install; the review skill and the `code-reviewer` agent come with the plugin.
   - A light or deep run whose change reaches a `review.depFiles` file that `review.diffExclude` leaves out writes `deps.diff`, and its `Scope:` line names it. The review skill names it on the security pass's prompt as `Dependency diff:`, and on the verify pass's when a draft cites it, and runs the security pass alone when it is all the run has to read.
   - Its **Look at these first** list is what its checks found, comparing each side of the lockfile by entry: a host the lockfile did not use, a source other than a registry, a registry tarball whose path names another package, and a source or hash that changes at the same version. npm's `package-lock.json` and `npm-shrinkwrap.json`, and Bun's `bun.lock`, are compared as `JSON.parse` reads them; Yarn's `yarn.lock` and pnpm's `pnpm-lock.yaml` by indentation, each entry's fields in any order. **The change** below it is the `-U0` diff, leaving out only a dependency's range lines, cut at 256 KiB with a line that says so; the checks run on the whole change. Bun's binary `bun.lockb` shows only as changed: commit `bun.lock` for a change the pass can read.
   - Nothing changes in the gate, which still cannot tell that the security pass ran, as it cannot tell any run did. A deps scan under `review.scans.deps`, such as `npm audit`, still finds advisories, which `deps.diff` does not.

### Security

- **The security pass reads a lockfile's change.** A package whose source moves to another host, or whose hash changes at the same version, is a `SEC-` finding against the rubric's rule for pinned bytes, `SEC-SUPPLY` in the kit's rubric.
- **An escaped or repeated key cannot hide it in npm's or Bun's lockfile**, since `deps.diff` compares what `JSON.parse` reads, as the package manager does. In Yarn's and pnpm's, a reorder or a comment changes nothing, and a field given twice, a key no quote rule reads, an escape, or a YAML anchor, alias, or tag is listed first.
- **A host is the one `URL` reads**, as npm's and Yarn's fetchers read it, so `https://evil.example?@registry.npmjs.org/...` counts as `evil.example`; an address with a user part, or one `URL` cannot read, is listed.
- **The committed change and the one not committed yet are apart**, so a work tree that undoes a committed swap cannot hide it from the run that marks the commit reviewed, and a moved lockfile is compared with its old path.
- **A `.gitattributes` cannot hide it.** `deps.diff`, and now the review's `changes.diff`, are made with no text conversion or external diff driver, and `deps.diff` with `--text`, so a lockfile marked `binary` or `-diff` shows its lines. A failed git command fails the scan, rather than reading as no change.

### Fixes

- **The light run's diff** lists an untracked file whose name has a letter outside ASCII, which git quoted, so it was left out.

## v2.16.2: the review gate counts a change to a lockfile or a dependency manifest as code

`review.diffExclude` leaves `package-lock.json`, `pnpm-lock.yaml`, and `yarn.lock` out of the review's diff by default, for the dependency scans to judge. The review gates took that list as what needs no review too. So a pull request that only changed a lockfile's `resolved` or `integrity` passed with no review needed, though the lockfile decides what `npm ci` installs and runs. Now a file `review.depFiles` names is code to the gates, wherever `review.diffExclude` matches it.

### Upgrading

1. Pin `v2.16.2` in `package.json` and `.claude/settings.json`, and run the package install. Run `npx wf github sync` so the track and review workflows install the new commit.
   - A pull request, or with `review.gates.commit` on a commit, that changes a lockfile now needs a review run, and so does one that changes a `package.json` or lockfile under `docs/**` or another `review.diffExclude` glob, such as a docs site's. `review.depFiles` matches by file name wherever the file is.
   - The run's diff still leaves lockfiles out. What reads them is `review.scans.deps`, which is empty by default: list a scan there, such as `npm audit`, or the run checks no lockfile's content. `npx wf scan diff` now says so when a dependency file changed and no deps scan is listed.
   - A lockfile or `package.json` committed as a symbolic link fails the gate until it is committed as a file, at the head or, with `--base`, in the tree the pull request would merge to.
   - The defaults add `npm-shrinkwrap.json`, `bun.lock`, and `bun.lockb` to `review.depFiles`, and their `**/` globs to `review.diffExclude`, as the other lockfiles are. A project that sets either list keeps its own: add them there to match. A lockfile it leaves out of `review.depFiles` and keeps in `review.diffExclude` still needs no review, and the deps scans skip it.

### Security

- **`npx wf review check`**, the pull request gate with `--base` and the commit gate with `--depth`, counts a file whose name `review.depFiles` lists as code, even when `review.diffExclude` matches it: a branch that changes only a lockfile is not one that changes no code, a commit to a lockfile after the reviewed commit needs a new run, and so does a merge whose lockfile conflict was resolved by hand. The ledger's own files are still left out.
- **A dependency file that is a symbolic link** at the head fails the check, and with `--base` one in git's merge of the base and the head, so a link already on the base counts. The gate counts a lockfile by its name, so a lockfile that links to a file under `docs/**` would have let that file's later edits pass as docs, though the install reads them.
- The gate sees only the superproject's own files by name: a submodule's files, and a lockfile a package manager's config renames, such as Yarn's `lockfileFilename`, are outside it.

## v2.16.1: the pull request's review gate checks against the base branch's tip, and again when the base changes

The review gate is sound only against the base it is given, and `review.yml` gave it the event's `base.sha`, which GitHub does not move each time the base branch moves, even on a push to the head. Checked against an older base, a head that merged the newer one with `git merge -s ours`, or that held the reviewed tree on top of it, passed, and squashing it took the newer base's code back. Changing a pull request's base ran nothing, so its green check stayed.

### Upgrading

1. Pin `v2.16.1` in `package.json` and `.claude/settings.json`, and run the package install. Run `npx wf github sync`, which rewrites `review.yml` as below; until then `npx wf doctor` names it as out of date. The track workflow installs the new commit too.

### Security

- **`review.yml`** gives `wf review check --base` the tip of the branch the pull request targets when the job runs, not `github.event.pull_request.base.sha`. A step of its own asks GitHub for the branch, so the `review` job now has `pull-requests: read`. With the kit's ruleset, which takes squash merges alone and no force push, a head holds only base commits pushed before it, so the tip the job fetches after the push holds them all. The comment job compares with the same tip.
- **`review.yml`** runs when a pull request is edited too, so a changed base is checked again, with its own config. Editing the title or body reruns it as well: no job is skipped for an edit, since a skipped required check counts as passed. GitHub runs no workflow while a pull request has a merge conflict, so one moved to a base it conflicts with keeps its old check until a push or an edit; [SECURITY.md](SECURITY.md) lists it under Known risks, accepted.
- The ruleset still does not require a branch to be up to date before it merges. A base that moves after the check, with no push to the head, is merged into by git's own merge, and the head holds none of its commits to take back.

## v2.16.0: the pull request's review comment puts its own findings first, with the gate's verdict and where each finding is

The review comment listed every open finding in the ledger in one table, so a pull request's reviewer could not tell its own findings from the project's backlog, nor where each was, nor whether the gate passed.

### Upgrading

1. Pin `v2.16.0` in `package.json` and `.claude/settings.json`, and run the package install. Run `npx wf github sync` so the track and review workflows install the new commit.
2. Nothing else: with `review.prComment` on, the next push edits the comment into the new layout.

### Changed

- **The verdict first**: the review gate's result and why, as `wf review check --base` gives it, or that the gate is off; this pull request's counts, its open findings by severity; and the base and head compared.
- **Open findings by scope.** A finding is this pull request's when a run on it raised it, absent from the base's ledger, and its Where names a file it changes, or no file, such as an advisory:
  - **Open, from this pull request**, with each finding's Evidence, Why it matters, and Suggestion folded below;
  - **Open, raised during this pull request outside the files it changes**;
  - **Already open, in files this pull request changes**;
  - **Already open elsewhere**, folded.
- **Fixed findings apart**: raised and fixed in this pull request, and older findings fixed in it, what was done naming the fixing commit once.
- **A Where column** in every table, linked to the file at the head when the head holds it, and the worst findings first.
- **The review's state in plain words**, after the findings: the last review run, the last reviewed commit, the last deep review, a review deferred at a chunk end, and the light reviews since the last deep one.
- A part with nothing in it is left out, but for this pull request's own. Each goes in whole while the comment fits GitHub's size, and one that would not is named, so no table or fold is cut open.

### Security

- The comment's only links are the kit's own: a Where of a path's characters, with no `..`, to a file the head holds, in the same repository. Finding IDs are made plain, so one such as `GH-1` reads as no issue reference.

## v2.15.3: the pull request's review gate fails a merge after the review that is not git's own merge of its parents

v2.15.2 left a gap open: after a review, a merge of the base that kept the branch's side, such as `git merge -s ours`, put the base's older code back with no new review, since such a merge lists no file under `git log --cc`. The gate now holds each merge after the review to the merge git itself would make.

### Upgrading

1. Pin `v2.15.3` in `package.json` and `.claude/settings.json`, and run the package install. Run `npx wf github sync` so the track and review workflows install the new commit.
   - The sync also has `review.yml`'s check fetch what each file holds, not only the history (`filter: blob:none` is gone), since the check now merges. Without it, a private repository's check fails once it must merge, as for a docs-only pull request or a merge after the run; `npx wf doctor` names the file until it is synced.

### Security

- **`npx wf review check`**, after the reviewed commit, holds each merge to git's own merge of its parents, `git merge-tree --write-tree`: it passes when that merge has no conflict outside the ledger and what `review.diffExclude` leaves out, and the merge commit's tree differs from it only there. A merge that keeps one side, or a conflict resolved by hand, fails until a run at or after it; a clean merge of the base still adds nothing. A conflict whose file reads as one side, such as a file the base deleted and the branch changed, counts too. A merge of more than two parents, which `merge-tree` cannot make, must differ from each parent only there, so in practice it needs a run at or after it.
- **`npx wf review check --base <commit>`** judges a branch that changes no code by what merging it into the base changes, git's own merge of the two, not by `git diff <base>...HEAD`. That diff starts from one merge base, so after a criss-cross merge a head could show no code there and still take back the base's code once merged, and pass with no review, from v2.15.2 on.
- **A reviewed commit off HEAD's history**, after a squash merge or a rebase, covers HEAD with `--base` only when HEAD is also git's own merge of it with the base HEAD holds, so a head that keeps the reviewed tree over the base's newer code fails. Without `--base`, as at a commit or a chunk end, the head's code being the code reviewed is enough, as before.
- **`review.yml`** checks out the head with what each file holds, which the merges read.
- The check needs git 2.38 or later with `--base`, as CI runs it, and when a merge follows the reviewed commit. With an older git, a branch that changes no code no longer passes without a review, and a merge after the run, or a head off the reviewed commit's history, fails the check, which says it needs 2.38. GitHub's runners have a newer git.

## v2.15.2: the pull request's review gate passes a branch that changes no code, and a review survives a squash merge or a rebase

A project that squash-merges its pull requests found v2.13.0's gate failed every pull request after one: the ledger's `Last reviewed` names a commit from the merged branch, which `main`'s history does not hold, so even a docs change failed until someone ran a review at `main`. A rebased branch failed the same way. Now a pull request that changes no code passes, and a reviewed commit off the history still covers a head whose code is the same.

### Upgrading

1. Pin `v2.15.2` in `package.json` and `.claude/settings.json`, and run the package install. Run `npx wf github sync` so the track and review workflows install the new commit.

### Fixed

- **`npx wf review check --base <commit>`** passes when the branch's net change, `git diff <base>...HEAD` as the pull request shows it, is only to the ledger and what `review.diffExclude` leaves out, whatever the ledger names. It says the branch changes only those, and that no review is needed. A merge that keeps the branch's side over the base's newer code, such as `git merge -s ours`, shows that code as changed, so it fails.
- **A reviewed commit off HEAD's history**, after a squash merge or a rebase, covers HEAD when git still holds it and HEAD's tree differs from it only in the ledger and what the review leaves out. The code at HEAD is then the code reviewed. A base that moved on with code fails it, since that code shows in the difference; run a review at the head.
  - When git does not hold it, as in CI's clone once the merged branch is deleted, the check fails as before, and now says the commit is not on this history, perhaps after a squash merge or a rebase.
  - The commit gate's `npx wf review check --depth`, and the chunk end's `reviewed` gate, which holds to the ledger alone, take such a commit the same way, so a review on a branch still covers `main` after it is squash-merged.
- **A path outside ASCII**, such as `docs/café.md`, counts as what the review leaves out when it is: git quoted it before, so it never matched, and a docs commit with such a name failed the gate.

### Security

- **`npx wf review check --base`** fails when git here cannot read the base's config, as when it does not hold the base, or the config does not parse, and says so. It used the pull request's own config then, which could turn its own gate off. A base with no config has the defaults.

## v2.15.1: a config the kit refuses says to run the package install when the project pins a newer kit

A worktree keeps its own `node_modules`, so one made before an upgrade still runs the older kit. That kit refused the newer kit's settings as unknown keys and said no more, so the setting looked wrong rather than the install. The hint below comes from v2.15.1 on: a worktree still running an older kit gives the bare refusal, as before.

### Upgrading

1. Pin `v2.15.1` in `package.json` and `.claude/settings.json`, and run the package install. Run `npx wf github sync` so the track and review workflows install the new commit.
2. In each worktree, run the package install after pulling an upgrade.

### Fixed

- When `.workflow/config.json` has an unknown key or a value the kit refuses, and `package.json` pins `freeorbit-workflow` to a newer version than the kit running, the error says so, names both versions, and says to run the package install. The pinned version is read from a tag (`#v2.15.0`), a git range (`#semver:^2.15.0`), or an npm range with one lowest version (`^2.15.0`, `>=2.15.0`), a pre-release among them, and a pre-release kit is older than its release. A pin to a commit or a folder, a range with an upper bound, or two pre-releases of one version give no hint.
- `wf doctor` reads the kit's tag from `dependencies` too, when `devDependencies` has none, as the hint does.

## v2.15.0: each code commit can be reviewed, and a chunk end can require a review's depth

Step 4, the last, of the review design (`docs/features/review-gates.md`). A review ran at chunk end, where the choice page could defer it again and again, and at a pull request with v2.13.0's gate. Now a project can have each code commit reviewed, and a chunk end held to a depth.

### Upgrading

1. Pin `v2.15.0` in `package.json` and `.claude/settings.json`, and run the package install. Run `npx wf github sync` so the track and review workflows install the new commit.
2. Nothing else changes until you set them: `review.gates.commit` is `"off"` and `review.gates.chunk` is `"choose"` by default.
3. To review each code commit, set `"review": { "gates": { "commit": "light" } }`, or `"deep"`. To hold the chunk end to a depth, set `"chunk": "light"` or `"deep"` beside it.

### Added

- **`review.gates.commit`**: `"off"`, `"light"`, or `"deep"`. The `commit` skill checks with `npx wf review check --depth` whether the commits before were reviewed, and says so in its proposal; it commits, reviews the new commit at that depth with no choice page, which covers those before it too, and commits the ledger alone, by its paths, after it. A commit that changes only the ledger, or only what `review.diffExclude` leaves out, `docs/**` by default, needs none. A commit made by hand skips it, and `review.gates.pr` catches it.
  - Each is a model run of two to four passes, as a chunk end's review is, so the cost grows with the commits. At a chunk end, the commit's review is the chunk's, at the deeper of the two depths, so a chunk is reviewed once.
  - The yes to a commit covers its ledger's commit and no other: a fix's commit needs its own yes.
- **`review.gates.chunk`**: `"choose"`, the choice page as it was, or `"light"` or `"deep"`. The page then offers that run and deeper ones, with no deferral, and `wf done chunk`'s `reviewed` gate passes no deferral, and with `"deep"` only a deep or full run.

### Changed

- The design's commit gate reviewed the staged change and kept its tree; it is built as a review of the commit just made, which v2.13.0's gate already asks for, so nothing new is kept in the ledger.

## v2.14.0: each pull request can carry one comment with what the code review found and what was done

Step 3 of the review design (`docs/features/review-gates.md`). A pull request's reviewer saw neither what the code review found nor what was done with it. Now a project can have it in one comment on each pull request, kept current.

### Upgrading

1. Pin `v2.14.0` in `package.json` and `.claude/settings.json`, and run the package install. Run `npx wf github sync` so the track and review workflows install the new commit.
2. Nothing else changes until you set it: `review.prComment` is `false` by default.
3. To turn it on, with this version installed, set `"review": { "prComment": true }` in `.workflow/config.json`, and run `npx wf github sync`, which writes the comment job into `.github/workflows/review.yml`. With `"logs": { "ledgerKeep": "archive" }` (v2.12.0), the comment shows each fixed finding's details; with `"drop"`, it lists those dropped by ID. `npx wf review comment --base <commit>` prints it locally.

### Added

- **`review.prComment`**: one comment on each pull request, posted and then edited on each push, from the ledger at the head against the base's, never written by a model:
  - the last run, with its passes and models, and the ledger's state lines and the light runs waiting;
  - **Fixed in this pull request**, a table with each finding's `Fixed in` commit and what was done;
  - the findings verified or superseded and dropped, by ID, with `"drop"`;
  - **Closed by a decision in this pull request**, with each decision;
  - **Open**, with each decision, a new one marked, and the counts.
  - the findings superseded in the pull request, by ID;
  - Each table shows 50 rows, then says how many more; each cell is made plain, so no tag, link, image, bare address, mention, issue reference, or code span renders.
- **The comment job** in `review.yml`, beside the gate's job, or alone: the only job that may write pull requests, never required, and skipped for a bot's or a fork's pull request. It edits only the Actions bot's comment with its mark. The gate alone still asks only for v2.13.0.
- **`npx wf review comment --base <commit> [--post --pr <number>]`** prints the comment, or posts it with `gh`.

## v2.13.0: a pull request's head can be held to a code review, checked in CI

Step 2 of the review design (`docs/features/review-gates.md`). The review was held only at chunk end, so a quick change, and a push after the review, reached `main` unreviewed. Now a project can require a review at every pull request's head.

### Upgrading

1. Pin `v2.13.0` in `package.json` and `.claude/settings.json`, and run the package install. Run `npx wf github sync` so the track workflow installs the new commit.
2. Run `npx wf docs sync`: `four-steps.md`, the `code-review-ledger` skill, and the `pull-request` skill change.
3. Nothing else changes until you set it: `review.gates.pr` is `"off"` by default. Turned on, it is read from each pull request's base, so it holds from the pull request after the one that turns it on.
4. To turn it on, set `"review": { "gates": { "pr": "light" } }` in `.workflow/config.json`, or `"deep"`, then run `npx wf github sync`, which writes `.github/workflows/review.yml`, and `npx wf github ruleset` for the ruleset to require its `review` check. Before each push, `npx wf review check` says whether a run covers HEAD.

### Added

- **`review.gates.pr`**: `"off"`, `"light"`, or `"deep"`, the least run that must cover a pull request's head. A deep or full run passes a light gate; a deferral passes neither.
- **`npx wf review check [--depth light|deep] [--base <commit>]`**: reads the committed ledger. Light needs `Last reviewed`, deep `Deep reviewed`, naming HEAD, or a commit followed only by changes to the ledger and to what `review.diffExclude` leaves out, such as the done list and the proof file. With `--base`, the gate's settings are the base's config, and the base's commits merged in are not counted: a clean merge adds nothing, a conflict's fix does. Commit the code before the run, so the run names it.
- **The review workflow**, `review.yml`, on each pull request's open, push, and reopen: the pull request's own head with its whole history, the kit alone at the lockfile's commit, commits and trees only, no model and no secret, and the base's commit, so a pull request's config change does not change its own check. A bot's pull request skips it. `wf github ruleset` requires its `review` context while the gate is on, and `wf doctor` checks the file is in step.
- **`npx wf ledger state --run`** records the run's depth, passes, and models on a `Last run:` line, which the `code-review-ledger` skill passes, for the review comment step 3 adds.
- The `pull-request` skill runs `npx wf review check` before pushing while the gate is on.

## v2.12.0: fixed review findings can be archived, with an age cap, and each names the commit that fixed it

Step 1 of the review design (`docs/features/review-gates.md`). A verified or superseded finding was always dropped, so nothing showed what a review had fixed. Now a project can keep them.

### Upgrading

1. Pin `v2.12.0` in `package.json` and `.claude/settings.json`, and run the package install. Run `npx wf github sync` so the track workflow installs the new commit.
2. Run `npx wf docs sync`: the `code-review-ledger` skill and its ledger format change.
3. Nothing else changes until you set it: `logs.ledgerKeep` is `"drop"` by default, as before.
4. To keep them, set `"logs": { "ledgerKeep": "archive" }` in `.workflow/config.json`, and `"ledgerKeepFor": "90d"` to have `npx wf ledger prune` drop the ones that closed longer ago. Findings dropped before stay dropped: git history has them. To go back, set `"drop"` and run `npx wf ledger prune`, which drops the archived ones.

### Added

- **`logs.ledgerKeep`**: `"drop"`, or `"archive"`, which files a verified or superseded finding in the closed summary and the period's details file, as a rejected one is. The closed file's intro says which.
- **`logs.ledgerKeepFor`**: with `"archive"`, `""` for no limit, or days or weeks, such as `"90d"` or `"12w"`; it is what bounds the closed summary, which gains a row for each. `npx wf ledger prune` drops an archived verified or superseded finding that closed longer ago, and keeps its ID on the Highest IDs line. A rejected or accepted finding is never pruned.
- **`Fixed in`**: `npx wf ledger set <ID> --status fixed --fixed-in <commit>` records what the run that saw the finding gone reviewed. The `code-review-ledger` skill passes it.
- Every `wf` command refuses a config whose `logs.ledgerKeep` or `logs.ledgerKeepFor` is none of these, naming it, or a `logs.ledgerKeepFor` while nothing is archived.

### Changed

- A finding open again loses its `Fixed in`, and a decision that becomes verified or superseded is kept from that day.
- `npx wf ledger check`, and the check every `wf ledger` change runs, reads each file once: 4,000 closed findings take a fraction of a second, where each row searched them all again.

## v2.11.0: the board can show how each acceptance line of a story was checked

Step 4, the last, of the story proof design (`docs/features/story-proof.md`, issue #272). The proof files v2.10.0 writes stayed in the repo. With `board.proof` on, a story's pinned comment says how each of its acceptance lines was checked, and its delivery note gives the count.

### Upgrading

1. Pin `v2.11.0` in `package.json` and `.claude/settings.json`, and run the package install. Run `npx wf github sync` so the track workflow installs the new commit.
2. Nothing else changes until the switch is on: `board.proof` is `"off"` by default.
3. To turn it on, set `"board": { "proof": "summary" }` in `.workflow/config.json`, or `"steps"` for a test's name and a walk's note too. `npx wf board plan` shows each story's comment to edit. A story shows the part once a committed proof file names one of its lines.

### Added

- **`board.proof`**: `"off"`, `"summary"`, or `"steps"`. The pinned comment gains a "How it was checked: 4 of 5" part below the lines and the pull requests, one line each:
  - ✓ checked by a test, or walked, by whom and on what day;
  - … coming in a later chunk, or waiting for a walk-through;
  - ✗ disputed, or objected to on the sign-off page;
  - – not checked on its own, or not checked yet when nothing proved it.
  - A line's latest word wins: done lanes in the done list's order, then open ones, a later lane's row replacing an earlier one's. A line's latest walk counts for a row from its own lane's file or a later one, and an objection that late stands over a test.
- **What reaches the client.** A test's name and a walk's note go only with `"steps"`, and only when they pass the work item check: no ID, link, backtick, or path, and no code, email address, or phone number. "Coming in" names only one of the story's own chunks. A walker's name goes only when `people` lists them, else their role alone. A line that fails reads "Checked by a test." or "Walked".
- **The delivery note** says how many of the story's lines were checked, with `board.proof` on and a proof file naming the story.
- `wf doc:check` and `wf board` name a `board.proof` that is none of the three.

## v2.10.0: wf done chunk writes how each acceptance line was proven, and the sign-off page keeps each walk

Step 3 of the story proof design (`docs/features/story-proof.md`, issue #272). A chunk end proved every acceptance line and dropped the record: the trace only printed, and a walk left one word, `walked <chunk>`. Now each chunk has a proof file, committed with it, which step 4 will show on the board.

### Upgrading

1. Pin `v2.10.0` in `package.json` and `.claude/settings.json`, and run the package install. Run `npx wf github sync` so the track workflow installs the new commit.
2. Run `npx wf docs sync`: `four-steps.md` changes.
3. From the next chunk end, `npx wf done chunk` writes `docs/log/proof/<chunk>.md` once it passes, with testdata on and a test-data spec in the project: commit it with the chunk. `logs.proof` names another folder.
4. On a chunk's sign-off page, give the page its `chunk` and each check the acceptance line's ID as its `id`, so `npx wf ask record` keeps each walk.

### Added

- **The proof file**, one per chunk and one per lane, so parallel lanes never write one file: per story, each acceptance line, and each rule, with how it was proven and by what.
  - A test by its name and place, a Rust test's snake_case read as words; a whole test file by its path; a rule's test for a line its By hands to a rule.
  - A walk as it was signed off, with who, when, and the note; an objection as an objection; a line for later, disputed, or not checked, as the trace sorts it.
  - `wf doc:check` asks no index row for it.
  - `npx wf done chunk` writes it once every check passed, through testdata's new `afterDone` hook, and a rerun writes the same file. `npx wf testdata proof --chunk <id>` writes it alone.
- **Walks kept.** `npx wf ask record` on a chunk's sign-off page keeps each check named by an acceptance line's ID in the file's Walks part: the verdict, who walked it, the day it was recorded, and the note, made plain. Who is the team server's answerer, or on a local page git's user, as the person in `people`, with their first role; a team page with no answerer says "unknown". A page's `chunk` must be a chunk's id.

### Changed

- `wf testdata trace --chunk` counts a line whose By says `walked <this chunk>` as proven, so the chunk end passes before its row moves.

## v2.9.0: a story's pinned comment can list every pull request of its chunks

Step 2 of the story proof design (`docs/features/story-proof.md`, issue #272). A story's board item showed one pull request, the one that closed the chunk finished last. With `board.show.pullRequests` on, its pinned comment also lists every pull request of its chunks: the build, the review's fixes, and the follow-ups after the chunk was done.

### Upgrading

1. Pin `v2.9.0` in `package.json` and `.claude/settings.json`, and run the package install. Run `npx wf github sync` so the track workflow installs the new commit.
2. Nothing else changes until the switch is on: `board.show.pullRequests` is off by default, since a client may not care for pull requests.
3. To turn it on, set `"board": { "show": { "pullRequests": true } }` in `.workflow/config.json`, and run `npx wf github sync`: the board-sync workflow gains `pull-requests: read` and gives `gh` the job's own token. `npx wf board plan` shows each story's comment to edit.

### Added

- **Every pull request of a story's chunks**, in its pinned comment, under a "Pull requests" heading: a line per chunk, each number a link, the one that closed it marked "(closed it)".
  - Read from each squash commit's Track: line on the checked-out branch's first-parent history, in one `git log`.
  - One merged up to the first Track: commit's day is found by its branch's name, `chunk-<id>`, the id itself, or `chunk-<number>` for a CH- chunk, through `gh`, in one search, oldest first, at most a thousand results and a minute. Under `branches.pattern` it is not.
  - When `gh` cannot read them, each chunk keeps the one that closed it, and the comment and plan say so. A comment already on the board keeps its list while `gh` fails, so it does not flip back and forth.
- **`board.show.pullRequests`**, off by default.

### Changed

- The board-sync workflow, with the switch on, may read pull requests with the job's own token.
- Reading a chunk's pull request from history takes a log longer than a megabyte.

## v2.8.0: a pull request says its track, and a fix to a chunk already done is a follow-up

Step 1 of the story proof design (`docs/features/story-proof.md`, issue #272). A pull request's body names its track, such as `Track: chunk CH-12`, so `main`'s history can tell which chunk each pull request built. Step 2 reads it, for a story's every pull request on the board.

### Upgrading

1. Pin `v2.8.0` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf docs sync`: `branches.md` changes. Run `npx wf github sync`: the pull request template's Track: line changes, and with `github.prTemplate` and `github.checkWorkflow` both on, `.github/workflows/track.yml` is written.
3. With the track workflow, print the ruleset with `npx wf github ruleset` and apply it: it requires the `track` job beside `check`.
4. Run `npx wf doctor`. While it warns that a squash merged on GitHub's page drops the description, set the repository's squash default to the pull request's title and description, as it says.
5. With `github.prTemplate` on, an open pull request whose body has no Track: line, or the old template's bare `Track: chunk` or `Track: area`, now fails `wf signoffs` and the track check: add the line with its id, such as `Track: chunk CH-12`.
6. After each kit upgrade from now on, run `npx wf github sync`, so the track workflow installs the new commit; `npx wf doctor` fails while it is behind.

### Added

- **The Track: line.** `Track: chunk CH-12`, several chunks with commas, `(follow-up)` after each chunk already done, `Track: quick`, or `Track: area GM`. `npx wf github track` checks it: one of the forms, an area of the config, chunks the build order or done list has, a follow-up's all done.
  - It reads the body from `--body-file`, from the pull request's event in CI, or from the branch's pull request through `gh`. A bot's pull request, such as Dependabot's, is not asked.
- **The track workflow.** `track.yml` runs the check when a pull request opens, its body is edited, it is pushed to, or it reopens. It installs the kit alone at the commit the lockfile holds, so it takes seconds, and reads the body from the event file, never from a step's text. A bot's pull request skips it. `wf doctor` fails while it installs an older commit than the lockfile's.
- **Follow-ups.** `wf ready chunk <id> --follow-up` and `wf done chunk <id> --follow-up` take a chunk already done, fail one still open, and leave its row in the done list. A chunk already done, without the flag, says so. A flag may now come before or after the chunk.
- **The squash setting.** `wf doctor` warns while a squash merged on GitHub's page would keep the commit list, not the description, and says how to set it. It changes nothing.

### Changed

- The pull-request skill writes the Track: line first in the body, and merges with the title, its `(#N)`, and the body named, so `main` keeps them whatever the repository's squash setting. The `wf signoffs --bypass` lines reach `main` with it.
- `wf signoffs`, with the pull request template on, fails a pull request whose body says no track.
- `wf github ruleset` requires the `track` job while the track workflow is written.

## v2.7.1: the command palette lists one command a line again

The command palette's rows took the look of a popover's only inside a popover, and the palette is a dialog, so its commands ran together on a line as plain buttons, a description against its name.

### Upgrading

1. Pin `v2.7.1` in `package.json` and `.claude/settings.json`, and run the package install. Nothing else changes.

### Fixed

- The command palette (Ctrl+K on an ask page) lists one command a line, its description and its key on the right, as a popover's menu does.
- The row Enter runs is marked with a bar in the accent colour, since the arrow keys move it while focus stays in the input. A long description is cut short before the command's name is.
- A page made before the upgrade keeps its palette as it was until it is asked again.

## v2.7.0: a branch's merge waits only on the questions it raised and its chunk's, and buildOrder.ref is gone

`wf signoffs` held a branch on every chunk's open questions unless it knew the branch's chunk, which it could find only through `buildOrder.ref`, a setting no project used. A kit upgrade's pull request was held on questions about an unrelated chunk. Now a branch waits only on the questions it raised and those of its chunk, and `buildOrder.ref` is removed.

### Upgrading

1. Pin `v2.7.0` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf docs sync`: `branches.md`, `build-order.md`, `ids.md`, `overview.md`, and `writing-docs.md` change.
3. If `.workflow/config.json` sets `buildOrder.ref`, take it out: it is now an unknown key, so every `wf` command that reads the config stops until it goes. A `commits.subject` of `"{ref}: "` goes too; the subject names `{scope}`. A Ref column in the build order stays as a column the kit no longer reads.

### Changed

- `wf signoffs` holds a merge on the `needs` lines in the pull request's body, on the questions the branch raised, open rows it added, moved under another heading, or opened again since it parted from the base branch (`design.base`), as `wf question table` reads them, and on the questions under the chunk named with `--chunk`, which `wf done chunk` passes. Other chunks' questions are listed, a line a chunk, and hold nothing here. With no base branch to compare, or no questions log on it, and no chunk named, every chunk's count, as before, and it says why.
- `wf ready chunk` and `wf done chunk` take a chunk's ID alone, and read no pull request's title.

### Removed

- `buildOrder.ref`, and with it a chunk's Ref column and its checks, `wf id`'s `ref` kind, the `{ref}` lead of `commits.subject`, and `wf init --survey`'s recommendation of either.

## v2.6.0: each person keeps their own settings, and switches off what they do not need

[docs/features/personal-settings.md](docs/features/personal-settings.md), as its Decisions settled it. A person's settings change only what they see and are told, never a page, its questions, or its answers.

### Upgrading

1. Pin `v2.6.0` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf docs sync`: `ai-tools.md` names a person's own config.
3. A project with a team server rebuilds its server's image from this version, which keeps each member's settings. Each member's settings were in their browser until now: the first page they open offers to keep them, and until they say so their look, inbox filters, and notifications start as new. Notifications are off until then.

### Added

- **Show**, in the ⋯ menu of every ask page: each person switches off, for themself, what only changes their view.
  - Page tools: bulk select, the list of questions, the command palette, earlier answers, New and Changed marks, the tab's count, and the agent-waiting pill.
  - Labels: keyboard hints, one-key shortcuts, each question's role, Follows marks, and a later page's Q-ID and state chips; on a team server, the asked-by line, who else is on the page, and who answered each question.
  - A page or project's `off` still wins, and says so; a person can only switch off.
- **Tell me of**, on a team server: asks that wait on someone else, questions left for later, your own ask sent by someone else, and being named, each on or off.
- The inbox's details line and its Left for later line can be switched off.
- On a team server, each member's settings are kept for them, one file each, so the look, what they show, their inbox's filters, and what they are told of follow them to any browser. A page reads them from the server's copy alone, never another person's left in a shared browser. A save is held to the person's write limit, and to 16 KB in all. The account page says where they are.
- A person's own kit config, `~/.config/freeorbit-workflow/config.json` (or `$XDG_CONFIG_HOME`, or `$WF_USER_CONFIG`), sets `ask.notify`, `ask.remind`, and `ask.open` where the project leaves them out. Any other key there fails, and a bad value is said against that file, so a project behaves the same whoever runs it. `wf config` names each setting that came from it.

## v2.5.0: a reworded question is sent again, each question shows where it stands, and Later asks when to ask again

Step 3 of [docs/features/later-questions.md](docs/features/later-questions.md), which closes it. It also brings the questions left for later to a project with no team server: they can be asked again on this machine, each as it was asked.

### Upgrading

1. Pin `v2.5.0` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf docs sync`: `writing-docs.md` names a Revisit day and `wf question ask`.
3. A project with a team server rebuilds its server's image from this version, for each question's state on its page, and the chunks Later's "Ask again" offers.

### Added

- "Ask again" beside Later, on every ask page, here or on a team server: when a chunk the build order still has to do starts, which files the question under that chunk, whose merge it then holds; or, for a question no chunk holds, on a day, its `Revisit when: on <day>`. `wf doc:check` notes an untied question whose day has come. `wf ask record` takes a chunk only when the build order still lists it, and `wf question pull` says to move a row only then, so an answer moves no question off its own chunk to one that is done or not there.
- `wf question ask <Q-ID> ...` asks open questions again on this machine, on a page of their own: each as it was asked, with its options, their reasons, the recommendation, its pictures, and the note left with it, under where it came from. `wf ask record` on that page notes each answer under its row, once, and `wf question resolve` keeps it in the resolved log. A question reworded in the log since is asked in its new words, saying what it asked before.
- On a team server, each question left for later shows its Q-ID, the chunk it holds, and whether the asker's kit has brought its answer in, or resolved it; the inbox counts them. A "Later again" with an Ask again says it, in the log and in what `pull` prints.
- The local inbox labels a page of questions asked again as the team's does.

### Changed

- A question reworded in the open questions log since its page went to the team server is noted by `wf doc:check` and `wf question pull`, and `wf question publish` sends the page again with the new words, each reworded question saying what it asked before. The answers already given to every open question on the page are brought in first. A reworded question starts again: empty, and with no state.

## v2.4.0: questions left for later go as one page, each as it was asked, with where they came from

Step 2 of [docs/features/later-questions.md](docs/features/later-questions.md). The questions one `wf ask record` leaves for later on one ask page go to the team server as one page, not one bare text box each, and come back to their own rows.

### Upgrading

1. Pin `v2.4.0` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf docs sync`: `writing-docs.md` names the "Asked on the ask page" line.
3. A project with a team server rebuilds its server's image from this version, so the inbox labels and groups these pages, and the kit can find them by their Q-IDs.
4. Pages published before stay as they are and are still pulled from the clone that published them. `npx wf question publish <Q-ID>` sends one again in the new shape, and archives the old page.

### Added

- The page of questions left for later holds each question as it was asked: its type, options and their reasons, the recommendation and its reason, its details, pictures, and the note left with it. A follow-up says the question it followed and its answer.
- "Where these came from" on that page: the source page's intro, the questions answered beside them, and a link to the source page, for the team. A client's questions go on a page of their own, which names neither the team's page nor its branch, and shows no answer of the team's, a follow-up's included; so does a page for a client named in Needs, or anyone not of the team's roles.
- A question's pictures are the copies its page made when it was asked, so the page shows what was asked even after the screens are shot again.
- The page names each question's Q-ID, who it needs, and its chunk. The inbox labels it: where it was asked, the Q-IDs, who they are for, and the chunks they block, or "blocks nothing yet". The inbox can group by where an ask was asked. `wf question inbox` names the Q-IDs, and the notification counts the questions.
- `wf question pull` finds the pages on the server by their Q-IDs, so any clone of the branch brings their answers in, each under its own row, once: only from pages the person published, since any member can publish a page that names any Q-ID. A choice is said by its label, a grid or a form by each part, and an answer not finished waits.
- `wf question publish` takes several Q-IDs, and sends those left for later on one page together, as they were asked there, or as the server has them.

### Changed

- `wf ask record` writes `Asked on the ask page <page>, question <id>.` under each row it adds, and a mark beside the source page, so a second record leaves no question for later twice.
- A page's id is `oq-<source page>-<6 hex>`, from the branch, the source page, and its Q-IDs, so two branches that give the same Q-ID never share a page.
- `wf question resolve` archives a page on the team server once none of its questions is open, in place of v2.3.0's removal: out of everyone's inbox, and kept with its answers and threads. Only a page of this branch's, from the kit of whoever first asked it or an admin's, through the server's new `POST /__team/api/<project>/<id>/archive`. A question sent again on a page of its own no longer holds its first page.
- `wf question resolve` keeps the answers brought in from a team server: they move with the row to the resolved log, under it, so who said what stays in the repository. The rest of its detail still goes.
- A questions log's table goes on past blank lines and bullets under its heading, so a row that a union merge of two branches put below the other's answer is still counted, and its ID never given twice.
- An archived page is no question's page: a question reopened after its page was archived is sent again, and a page sent again as it was comes back to the inbox.

## v2.3.0: questions left for later keep their note and answers, and hold only their own chunk's merge

Step 1 of [docs/features/later-questions.md](docs/features/later-questions.md), from a report by a project on a team server: fixes on the way a question left for later goes to the team server and back, and `wf signoffs` held to the rule its docs state. The design's next steps, a page that keeps the question whole and groups the questions deferred together, are not built yet. [docs/features/personal-settings.md](docs/features/personal-settings.md) is the research for each person's own settings on the team server.

### Upgrading

1. Pin `v2.3.0` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf docs sync`: `branches.md` and `writing-docs.md` say which chunk's questions hold a merge.
3. A project with a team server rebuilds its server's image from this version, so the inbox tells a person of a question left for later only when it waits on them.
4. A project with `buildOrder.ref` set needs nothing more. One without it keeps today's sign-offs, where every chunk's questions hold the merge, unless it passes `--chunk <id>`; `wf done chunk <id>` passes it.

### Changed

- `wf signoffs` holds a merge only on the questions under the branch's chunk, as `branches.md` says: the chunk named with `--chunk`, which `wf done chunk` passes, or the one whose Ref the pull request's title or the branch carries. Other chunks' questions are listed, and hold nothing. With no chunk found, every chunk's count, as before, and it says why. A `--chunk` that names no chunk of the build order, or another chunk than the branch carries, is refused, so a typo never lets every question through. A bypass names only the branch's chunk's questions.

### Fixed

- `wf ask record` writes the rows of the questions left for later before it asks for the team server, so a missing token no longer loses them; each says to send it with `npx wf question publish`.
- The page of a question left for later puts the note and who asked before the options it was asked with, so a long list of options no longer cuts the note off, and says the branch and pull request it came from.
- `wf question publish <Q-ID>` brings in an answer already given before it sends the page again, keeps the options and note the page was published with (or the note in the log, when no page was published from here), and leaves a page that has not changed alone, so its answer stays and no one is told of it again. It never publishes over a page another branch's question of the same ID took, and a question passed on to another role waits for its Needs to change. A page gone from the server is sent again.
- `wf question pull` keeps an answer's note beside its text, and a "Later" again keeps the role it names, with what to do next. Answer text from the server is one printable line, in the log and the terminal.
- `wf question resolve` takes the question's page off the team server, saying first an answer there not brought in, so a resolved question no longer waits in an inbox: only the page this clone published, by its hash, never one published there again since.
- The inbox tells a person of a question left for later only when the team server says it waits on them, not the asker's own copy on their machine, and says "A question left for later waits on you." in place of "An agent is waiting on this ask."

## v2.2.1: ai:sync keeps the config's layout when it upgrades a 1.x project

`npx wf ai:sync` makes two changes to a 1.x project's `.workflow/config.json`: it adds a switch for each feature its old plugins had off, and it moves `review.scans`' commands from the kit's old scanner folder, `plugins/review/scripts/`, to `features/review/scripts/`. Each wrote the whole file again, so a short list such as `"dataEngines": ["sqlite"]` was spread over lines. Now the switches go in as the file's first key, on a line of their own, and each moved command's text is changed where it stands, so the file keeps the project's own layout. Where an edit in place would change anything else, such as the same command text under another key, or the config has switches already, the file is written whole, as before. Found by running v2.2.0's upgrade on a copy of a 1.x project.

### Upgrading

1. Pin `v2.2.1` in `package.json` and `.claude/settings.json`, and run the package install.
2. A project still on 1.x upgrades as v2.2.0 says, with this release in its place: `npx wf ai:sync` then adds its switches and moves its scan lines, and leaves the rest of its config as it is.

### Fixed

- `wf ai:sync` keeps `.workflow/config.json`'s layout when it adds the old plugins' switches and moves the scanners' folder.

## v2.2.0: the kit is laid out by feature

Step 6 of [docs/layout/restructure-plan.md](docs/layout/restructure-plan.md), which closes it. Every feature's parts sit in `features/<id>/`, and no feature imports another it does not require: an always-on part, such as doc:check, the tracks, `wf doctor`, or ask pages, calls a feature through its hook file, which the kit loads only while the feature is on. The synced docs move to `sync/`, the kit's development scripts to `dev/`, and the top-level `templates/` into `features/docs/templates/`.

### Upgrading

1. Pin `v2.2.0` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf docs sync`. A few lines of the synced docs name the kit's files where they now are: the data-model and plan templates in `features/docs/templates/`, the kit's notes in `docs/features/` and `docs/platforms/`, the data engines' conventions in `sync/data-engines/`, and `dev/smoke.mjs`. Each synced doc's first line is unchanged.
3. A project that copied a template from `node_modules/freeorbit-workflow/templates/` finds it in `node_modules/freeorbit-workflow/features/docs/templates/`.

### Changed

- With review off, a chunk-end screen review no longer waits for a code review, and its page says review is off; `wf doctor` skips the ledger step.
- With design off, `wf doc:facts` prints no screens line, and the chunk page shows no frame pictures.
- `wf github sync` checks the board's names only while it writes the board-sync workflow, not with board switched off.

## v2.1.8: lib/ is gone

After step 5 of [docs/design/restructure-plan.md](docs/design/restructure-plan.md), the kit's last file in `lib/`, a placeholder for ask pages, is gone, and the package no longer ships `lib/`. With config's move into `features/config/`, every part of the kit's code is in `features/`, `shared/`, or `bin/`.

### Upgrading

1. Pin `v2.1.8` in `package.json` and `.claude/settings.json`, and run the package install.
2. Upgrade every project on one computer to v2.1.0 or later together. A project on a kit before v2.1.0, 2.0.x included, judges the shared ask-pages server of a v2.1.8 kit broken, and the two restart it in turns each time either shows an ask page, which drops the pages open in a browser.

### Changed

- `lib/ask/browser/style/README.md` goes: the placeholder v2.1.0 kept so a kit before it took a v2.1.0 server's kit as whole. No project ran a 2.x kit yet, so it goes before 3.0.

## v2.1.7: docs moves into features/docs/, and plugins/ is gone

Step 5 of [docs/design/restructure-plan.md](docs/design/restructure-plan.md), row 13's first part. The docs code, the questions and decisions logs, the IDs, and the doc-find skill now sit in `features/docs/`; `wf doc:find`, `wf doc:facts`, `wf doc:check`, `wf docs`, `wf id`, `wf decision`, `wf question`, and the skill work as before. With that, every skill and agent is in `features/`, and the kit ships no `plugins/` folder.

### Upgrading

1. Pin `v2.1.7` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf ai:sync`. Until it runs, OpenCode lacks `/doc-find`, since its skills list names `plugins/core/skills` and not `features/docs/skills`, and Codex's stub for it points at a file that is gone. `npx wf ai:check` and `npx wf doctor` report it.
3. A team server's image is built as before; its Dockerfile no longer copies `plugins/`.

### Changed

- The docs code moves into `features/docs/`, and `plugins/` leaves the package.

## v2.1.6: setup moves into features/setup/

Step 5 of [docs/design/restructure-plan.md](docs/design/restructure-plan.md), row 12's last always-on part. `wf init`, `wf doctor`, `wf tools`, `wf ai:sync`, `wf ai:check`, and the workflow-init and workflow-doctor skills now sit in `features/setup/`; each works as before.

### Upgrading

1. Pin `v2.1.6` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf ai:sync`. Until it runs, OpenCode lacks `/workflow-init` and `/workflow-doctor`, since its skills list does not name `features/setup/skills` yet, and Codex's stubs for the two point at files that are gone. `npx wf ai:check` and `npx wf doctor` report it.

### Changed

- Setup's code moves into `features/setup/`, and the kit's own folder is found from `shared/kit.mjs`.
- The doc-find skill's evals are gone: no step or check ran them.

## v2.1.5: one check for a path written in the config

The places that judge a path written as text, with no folder to resolve it against, now ask one function, `relativeInside` in `shared/files.mjs`, beside v2.1.4's `within` and `below`. One config serves every platform, so a path is judged alike on each: it is inside only when it is relative, starts with neither `/` nor `\` nor a drive, any one character and a colon such as `C:`, and has no `..` part, nor a part Windows may open as `..`, such as `...`, `.. `, or `..:s`. Before, each place wrote its own test, and some let a drive or a leading `\` through. Nothing refused before is let in; a name that starts with two dots, such as `..notes.md`, was and stays inside.

### Upgrading

1. Pin `v2.1.5` in `package.json` and `.claude/settings.json`, and run the package install.
2. If `hooks.chain` in `.workflow/config.json` is a folder written with a leading `\`, or with a part such as `...`, write it as a folder from the project root, such as `tools/hooks`. Until then every `wf` command that reads the config stops and names it.
3. If a path under `board.workItems.plans` has a part such as `...` or `.. `, move the plan doc and list its plain path. Until then `doc:check`, `wf board`, and `wf github` stop and name it.

### Security

- A path in the config, or one given to a command, that starts with `\` or a drive, any one character and a colon such as `C:` (on Windows, `C:x` is a path on that drive's own current folder), or has a part Windows may open as `..`, is refused by:
  - every `wf` command, for `hooks.chain`, which before refused `/` and a drive but not a leading `\`;
  - `wf init`, for an area's `docs` folder and every file it would write from the answers, which before let `C:x` through on Windows and `C:\x` on Linux and macOS;
  - `doc:check`, `wf board`, and `wf github`, for the plan docs under `board.workItems.plans`;
  - `wf disk`, for a pattern in `disk.stale.units`, which it skips and names, and which before let `\x`, `C:x`, and `C:\x` through on Linux and macOS, and `C:x` on Windows;
  - `wf screens --sample @<file>`, for a sample file named with a part such as `...`.

## v2.1.4: one check for a path inside the project

Every place the kit resolves a path and decides whether it is inside the project, or inside one of its folders, now asks the same functions in `shared/files.mjs`: `within` and `below` judge the path as written, and `realWithin` where its links lead. They disagreed on a few edges before. Nothing that leads out of the project is let out now, but two kinds of path inside it that some checks refused are let in: a name that only starts with two dots, such as `..notes.md`, and, on Windows, a link inside the project that names a folder in it by another case of its letters, an 8.3 short name, or a subst drive. One check refuses more: `wf app` no longer writes a shot through a `.cache` that is itself a link out of the project.

### Upgrading

1. Pin `v2.1.4` in `package.json` and `.claude/settings.json`, and run the package install.

### Changed

- A file or folder whose name starts with two dots, inside the project, is no longer refused by:
  - `doc:check` and `doc:facts`, for an `extensions` entry such as `..checks.mjs`;
  - `wf ask`, for a page's picture, a code block's file, an erd block's migrations folder, and the decision, open-question, and ledger logs a table block reads, and for the address it prints of a page in such a folder;
  - `wf design`, for the address it prints of a page in such a folder, and for an uncommitted change to such a file in the frames folder, which now stops a frame keeping its old picture, as any other change there does;
  - `wf board`, for a frame picture in the review folder;
  - `wf app`, for a shot saved under its state folder, `.cache/e2e/`, or `.cache/screens/`, and on Windows for a `TEMP` folder inside the user's profile;
  - `wf disk`, for the asks it keeps inside a leftover it cleans;
  - `wf check`, for `check.logs`.
- `wf docs sync`, the project reader most `wf` commands read files through, `wf ai:sync`, `wf screens`' sample files, and the ask pages' server already took such a name as inside. They now follow the project's root, as well as each path, to the name the system gives it, so on Windows a root or a link inside the project that names a folder in it by another case of its letters, a short 8.3 name, or a subst drive is let in, where before it was refused. The two real paths are then compared exactly, as before.
- On Windows, a first part of two dots followed only by dots or spaces, such as `...` or `.. `, or by a stream, such as `..:s`, is still taken for one climbing out, as Windows may open it as `..`.
- The guard keeps its own copy of the check, since it imports nothing but Node's own modules; it still refuses a name that starts with two dots, which only ever refuses more.

### Security

- `wf app` refuses a shot, page, or screenshot whose path passes through a link out of the project at any part, `.cache` itself included, or through a link that leads nowhere. Before, only a link below `.cache/e2e/` or `.cache/screens/` was refused.

## v2.1.3: a project's extensions are held inside it

`doc:check` and `doc:facts` import each module a project lists under `extensions`. They now import one only from inside the project, as the kit's other reads are.

### Upgrading

1. Pin `v2.1.3` in `package.json` and `.claude/settings.json`, and run the package install.
2. If an entry in `extensions` is an absolute path, write it as a path from the project root, such as `tools/checks.mjs`. If one climbs out of the project with `..`, or through a link that leads out, move the module under the project's root. Until then `doc:check` and `doc:facts` stop and name it.

### Security

- An `extensions` entry is imported only from inside the project; one that climbs out, is absolute, or is a link leading out is refused, never run.

## v2.1.2: git moves into features/git/

Step 5 of [docs/design/restructure-plan.md](docs/design/restructure-plan.md), row 12's first always-on part. The git hooks, the GitHub files, the branch and ref names, and the commit, pull-request, handoff, and handoff-resume skills now sit in `features/git/`; `wf hooks`, `wf github`, and the skills are the same.

### Upgrading

1. Pin `v2.1.2` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf ai:sync`. OpenCode's skill paths and Codex's skill stubs name the four skills' old folders under `plugins/core/skills/`; until it runs they point at files that are gone. `npx wf doctor` reports it.

### Changed

- The git hooks' and GitHub files' code moves into `features/git/`.

## v2.1.1: each blind agent's policy is in its feature's guard.json

Step 5 of [docs/design/restructure-plan.md](docs/design/restructure-plan.md), its eleventh move. The guard moves into `features/guard/`, and each blind agent's policy, what it may read, search, run, and fetch, into its feature's `guard.json`. Every agent is held to the same limits as before.

### Upgrading

1. Pin `v2.1.1` in `package.json` and `.claude/settings.json`, run the package install, and update the plugin in Claude Code to the same tag, so its hook runs the guard from its new place.
2. If `.workflow/config.json` still sets `features.ask`, take it out first: it is now an unknown key, so every `wf` command that reads the config stops until it goes.

### Changed

- The guard is `features/guard/guard.mjs`, its hook file `features/guard/hooks.json`.
- A blind agent's policy is in its feature's `guard.json`. A policy the guard cannot find or apply blocks the agent's call, never lets it through.
- `review.webDomains` is a list of non-empty host names; any other value blocks the code reviewer's calls, where a string once fell back to the kit's list.
- `features.ask`, retired in v2.1.0, is an unknown key: a config that sets it is refused.

## v2.1.0: ask pages are always on, in features/ask/

Step 5 of [docs/design/restructure-plan.md](docs/design/restructure-plan.md), its tenth move. Every choice page, the features page, the doctor, `wf init`, design's sheets, and `wf disk` use ask pages, so ask is no longer a feature to switch: it is always on, and its code, the `ask-page` skill, and their tests now sit in `features/ask/`.

### Changed

- **Ask pages are always on.** `wf ask`, `wf view`, `wf choose`, the `ask-page` skill, and the modelMatches gate run in every project. `features.ask` is a retired key: a project that set it is not refused, and the setting does nothing. `npx wf features check ask` says it is always on and exits 0.
- **The docs keep their ask-page lines.** `wf docs sync` no longer writes the chat-only lines a project with ask off had in `AGENTS.md`.
- The ask pages' code moves into `features/ask/`.

### Upgrading

1. Pin `v2.1.0` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf ai:sync`. OpenCode's skill paths and Codex's skill stubs name `ask-page`'s old folder under `plugins/core/skills/`; until it runs they point at files that are gone. `npx wf doctor` reports it.
3. Run `npx wf docs sync`, and take `ask` out of `features` in `.workflow/config.json` if it is there. A project that had ask off with `teamServer.url` set now publishes its ask pages to that team server; set `features.team` to `"off"` to keep them on this machine.
4. A running ask-pages server from before is started again on the kit when a page is next opened, as after any upgrade.

## v2.0.7: review moves into features/review/

Step 5 of [docs/design/restructure-plan.md](docs/design/restructure-plan.md), its ninth move. The code review's code, its Python scanners, the `code-review-ledger` skill, the `code-reviewer` agent, its `wf choose review` page, the threat-model and hot-paths templates, and their tests now sit in `features/review/`; `wf scan`, `wf ledger`, the skill, the agent, and the reviewed gate are the same.

### Upgrading

1. Pin `v2.0.7` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf ai:sync`. It moves each scan in `review.scans` that runs a kit scanner from `$KIT/plugins/review/scripts/` to `$KIT/features/review/scripts/`, and points OpenCode's skill paths and Codex's stubs at the moved skill and agent. Until it runs, `wf scan` still runs a scan from the old folder; `npx wf ai:check` names each one, and `npx wf doctor` counts them among its problems. That reading of the old folder goes at 3.0.
3. Commit `.workflow/config.json` with the moved scans.

### Changed

- The code review's code moves into `features/review/`, with its registry entry in `feature.json`; the scanners are in `features/review/scripts/` and the templates in `features/review/templates/`.
- `wf docs languages`, which lists the languages for `review.languages`, says review is off when it is.

## v2.0.6: app moves into features/app/

Step 5 of [docs/design/restructure-plan.md](docs/design/restructure-plan.md), its eighth move. The app driver's code, `wf try`, `wf disk`, both stacks' skills (`app-testing`, `disk-check`, and `web-app-testing`), and their tests now sit in `features/app/`; the commands, the skills, and which stack's skills are on are the same.

### Upgrading

1. Pin `v2.0.6` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf ai:sync`. OpenCode's skill paths and Codex's skill stubs name the stack skills' old folders under `plugins/stack-tauri-rust/` and `plugins/stack-web/`; until it runs they point at files that are gone. `npx wf doctor` reports it.

### Changed

- The app driver's code moves into `features/app/`, with its registry entry in `feature.json`.

## v2.0.5: screens moves into features/screens/

Step 5 of [docs/design/restructure-plan.md](docs/design/restructure-plan.md), its seventh move. The screen check's code, the `screen-review` skill, the `screen-reader` agent, its `wf choose screens` page, and their tests now sit in `features/screens/`; `wf screens`, the skill, the agent, and the screenGate gate are the same.

### Upgrading

1. Pin `v2.0.5` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf ai:sync`. OpenCode's skill paths and Codex's agent and skill stubs name `screen-review`'s and `screen-reader`'s old folders under `plugins/design/`; until it runs they point at files that are gone. `npx wf doctor` reports it.

### Changed

- The screen check's code moves into `features/screens/`, with its registry entry in `feature.json`.
- The screen list's reader, which design, the board, and the chunk page use too, moves into the always-on docs code.

## v2.0.4: design moves into features/design/

Step 5 of [docs/design/restructure-plan.md](docs/design/restructure-plan.md), its sixth move. The design frames' code, the `design-frames` skill, and their tests now sit in `features/design/`; `wf design`, the skill, and the kinds of mark an annotated picture draws are the same.

### Upgrading

1. Pin `v2.0.4` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf ai:sync`. OpenCode's skill paths and Codex's skill stubs name `design-frames`'s old folder under `plugins/design/`; until it runs they point at a file that is gone. `npx wf doctor` reports it.

### Changed

- The design frames' code moves into `features/design/`, with its registry entry in `feature.json`.
- The kit's kinds of mark, `annotate-kinds.json`, move into `shared/` with the code that reads them, since the ask pages' pins and design's sheets both use them.

## v2.0.3: testdata moves into features/testdata/

Step 5 of [docs/design/restructure-plan.md](docs/design/restructure-plan.md), its fifth move. The test data's code, the `design-test-data` skill, the `test-data-designer` agent, and their tests now sit in `features/testdata/`; `wf testdata`, the skill, the agent, its docs, and the checksProven gate are the same.

### Upgrading

1. Pin `v2.0.3` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf ai:sync`. OpenCode's skill paths and Codex's agent and skill stubs name `design-test-data`'s and `test-data-designer`'s old folders under `plugins/testdata/`; until it runs they point at files that are gone. `npx wf doctor` reports it.

### Changed

- The test data's code moves into `features/testdata/`, with its registry entry in `feature.json`.

## v2.0.2: board moves into features/board/

Step 5 of [docs/design/restructure-plan.md](docs/design/restructure-plan.md), its fourth move. The board's code, the `board-feedback` skill, the `feedback-reader` agent, and their tests now sit in `features/board/`; `wf board`, the skill, the agent, and the board-sync workflow are the same.

### Upgrading

1. Pin `v2.0.2` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf ai:sync`. OpenCode's skill paths and Codex's agent and skill stubs name `board-feedback`'s and `feedback-reader`'s old folders under `plugins/core/`; until it runs they point at files that are gone. `npx wf doctor` reports it.

### Changed

- The board's code moves into `features/board/`, with its registry entry in `feature.json`.

## v2.0.1: release, e2e, and team move into features/

Step 5 of [docs/design/restructure-plan.md](docs/design/restructure-plan.md), its first three moves. Each feature's code, skills, agents, and tests now sit in `features/<id>/`; the commands, skills, and switches are the same.

### Upgrading

1. Pin `v2.0.1` in `package.json` and `.claude/settings.json`, and run the package install.
2. Run `npx wf ai:sync`. OpenCode's skill paths and Codex's agent stubs name the release and e2e skills' and agents' folders, which moved; until it runs they point at folders that are gone.
3. **A team server's image** builds from the moved Dockerfile: `docker build -f node_modules/freeorbit-workflow/features/team/templates/team-server/Dockerfile node_modules/freeorbit-workflow`, in place of `.../templates/team-server/Dockerfile`. A deploy pipeline that names the old path needs the new one; the image it builds is the same.

### Changed

- release's, e2e's, and team's code moves into `features/release/`, `features/e2e/`, and `features/team/`, each with its registry entry in `feature.json`.
- A `wf` command run outside a git repository prints no error of git's beside its own output.

## v2.0.0: one plugin, wf

Step 3 of [docs/design/restructure-plan.md](docs/design/restructure-plan.md). The 8 Claude Code plugins are one, `wf`, at the repository's root. What a project uses is its feature switches, which `npx wf ai:sync` writes from the plugins it had on, so nothing it used goes away.

### Breaking

- **Every skill is `/wf:<skill>`**, such as `/wf:commit` for `/core:commit` and `/wf:release` for `/release:release`. A doc, a habit, or a project skill that names the old prefix needs the new one.
- **`enabledPlugins` names `wf@freeorbit-workflow`**, in place of `core@`, `review@`, `testdata@`, `design@`, `stack-tauri-rust@`, `stack-web@`, `e2e@`, and `release@freeorbit-workflow`. A feature's switch, not its plugin, now says what is on: `auto` is on, but for the board, the team server, and the screen check, which follow their setting.
- **The skill deny rules** that `wf ai:sync` writes for an off feature are `Skill(wf:<skill>)`; it takes out its own `Skill(<plugin>:<skill>)` rules from v1.62.0.
- **Every kit skill is listed in every Claude Code session**, about 2,500 tokens, since Claude Code loads the one plugin whole and a deny rule stops a skill without unlisting it. A project that had only `core` paid about 730. OpenCode is spared: `wf ai:sync` denies an off feature's skills in `opencode.json`'s `permissions` by id, which hides them from the model there.
- **The other stack's skills are off.** With `app.kind` `tauri`, `web-app-testing` is denied; with `web`, `app-testing` and `disk-check`, as each stack plugin was installed alone before.
- **`wf init`'s `plugins` answer** names the parts to keep on, as before, but installs the one plugin and writes a switch, off, for each part not picked.

### Upgrading

1. Pin `v2.0.0` in `package.json` and `.claude/settings.json`, and run the package install.
2. In Claude Code, first, so the new guard loads before the old one goes: `claude plugin marketplace add "freeorbit/freeorbit-workflow#v2.0.0" --scope project`, then `claude plugin install wf@freeorbit-workflow --scope project`.
3. Run `npx wf ai:sync`. It turns off, in `features`, each feature whose old plugin the project did not have on, then replaces the old `enabledPlugins` keys with `wf@freeorbit-workflow`, and writes the deny rules. `npx wf features` shows the result. It waits for a `.workflow/config.json` to keep the switches in, and keeps a `wf@freeorbit-workflow` value the project set. A 1.x key in `.claude/settings.local.json` is named for the person to take out, since a 1.x agent plugin left on there would load without the old guard. Then restart Claude Code, and uninstall the old plugins.
4. Run `npx wf docs sync` and `npx wf doctor`, and commit `.workflow/config.json`, `.claude/settings.json`, `opencode.json`, `.workflow/denied-skills.json`, and the synced docs.

### Changed

- The CLI stays at `bin/wf.mjs`, so every project's `.claude/launch.json` keeps working. With the root as the plugin, Claude Code puts `bin/` on its Bash PATH, which adds only `wf.mjs`, never a second `wf`.
- The issue forms ask which feature an issue is about, in place of which plugin.

## v1.63.0: wf features --ask switches the features on a page

Step 2 of [docs/design/restructure-plan.md](docs/design/restructure-plan.md). Nothing changes until someone uses it.

### Added

- **`wf features --ask`** prints an ask page's spec, for `npx wf ask page -`: one grid, a row per feature saying what it covers and whether it is on now, and a column each for auto, on, and off, each set as it is now. The page stays on this machine, never on a team server, since the switches are the owner's.
- **`wf features --from <id>`** reads the page's answers and lists what they change; `--write` writes the switches into `.workflow/config.json`, leaving out the auto ones, then runs `wf docs sync` and `wf ai:sync`. A pick that leaves a feature on without one it requires writes nothing, and names the conflict; so do answers to an older round of the page. The page asks for a pick on every row: it offers no You decide or Later.
- **An off feature's refusal** names the page too, beside `.workflow/config.json`, and the ask-page skill and overview.md list it.

### Changed

- **A gated command whose project config cannot be read** stops with exit 2, as `wf features check` answers it, not 1.

### Upgrading

Nothing to do. To switch features on a page: `npx wf features --ask | npx wf ask page -`, then `npx wf ask wait features`, then `npx wf features --from features --write`.

## v1.62.0: a feature switched off steps aside everywhere

The last step of the feature switches ([docs/design/restructure-plan.md](docs/design/restructure-plan.md), 1C). A feature off, by its switch in `features` or by its plugin left out, now steps aside in every tool. Nothing changes for a project whose `npx wf features` shows every feature on.

### Changed

- **Commands refuse.** `wf scan`, `ledger`, `testdata`, `design`, `screens`, `app`, `try`, `disk`, `release`, `ask`, `team`, and `board` exit 1 with the reason while their feature is off; so do `wf choose` while ask pages or the feature it chooses for is off, `wf question inbox`, `pull`, and `publish` while the team server is, and `wf view setup` and `notify` while ask pages are. `wf view serve` and `stop` always run, since design's sheets start the server too. Outside a project nothing is refused.
- **Gates and checks skip.** `wf done chunk` skips `reviewed`, `checksProven`, `screenGate`, and `modelMatches` for an off feature, and `wf ready chunk` and `wf done chunk` no longer ask about the test-data refresh or the screen review while those are off. `wf doc:check` skips the frame, threat-model, test-data, and board checks.
- **Skills stop.** Each skill of a switchable feature first runs `npx wf features check <id>`, and stops with its line while the feature is off. A skill that asks on an ask page, such as the code review's choice of pass, asks in the chat instead while ask pages are off.
- **Claude Code denies them.** `wf ai:sync` writes `Skill(<plugin>:<skill>)` into `permissions.deny` in `.claude/settings.json` for each skill of an off feature whose plugin is still on, such as `Skill(core:board-feedback)` while the board is off, and takes it out once the feature is on. It records the rules it added in `.workflow/denied-skills.json` and takes out only those, so a rule of the project's own, even `Skill(release:release)`, is never touched. A config it cannot read stops it, rather than lift a denial.
- **OpenCode and Codex** get no agent, command, or Codex stub of an off feature. OpenCode still reads a plugin's skills folder whole, so a skill there stops at its first step.
- **`wf doctor`** warns of a feature turned off with items open: review with open findings in the ledger, or ask pages with pages unanswered. It skips the ask-pages server check while ask pages are off.

### Upgrading

Run `npx wf ai:sync`, then `npx wf doctor`. A project with a feature off gets the deny rules and loses that feature's generated agents and commands; commit the changed `.claude/settings.json` and the new `.workflow/denied-skills.json`. A check step or a CI job that calls an off feature's command, such as `wf testdata covered` with testdata off, now fails with the reason: remove the step, or turn the feature on.

## v1.61.0: wf docs sync follows the feature switches

The second step of the feature switches ([docs/design/restructure-plan.md](docs/design/restructure-plan.md), 1B). A project whose features are all on gets the same docs, but for eight lines in AGENTS.md, four-steps.md, build-order.md, and ids.md reworded to hold with a feature off: the chunk end's review line is its own bullet, and steps name the step they mean rather than its number. One with a feature off, by its switch or by its plugin left out, now gets docs that leave that feature out.

### Changed

- **`wf docs sync` leaves out an off feature's lines.** The kit's docs mark each feature's lines, such as AGENTS.md's ask-page and picture rules, the chunk end's review, test-data, and screen steps, and the tools only the app driver uses. Sync keeps them while the feature is on and drops them while it is off, and never writes the markers. With ask pages off, AGENTS.md says to ask the rest in the chat.
- **An off feature's own docs are no longer written**: review's standards and language rubrics, testdata's three docs, and releasing.md. A copy already in the project is removed only when it is exactly what the kit writes, with no text of the project's own; any other is kept, with a line saying so. A project with `docs.synced: []` keeps its copies, which are its own. The docs index stops listing it.
- **`wf doctor`** no longer wants review's rubrics while review is off.

### Upgrading

Run `npx wf docs sync`, then `npx wf doc:check`. Nothing changes for a project whose `npx wf features` shows every feature on. Otherwise sync prints each doc it removes or keeps, and why. A kept copy is the project's own from then on: delete it, or fix its links to the docs sync removed. A project's own doc that links to a removed one, such as the threat model's link to code-standards.md, is a broken link for doc:check: turn the feature back on, or edit the link.

## v1.60.0: wf features shows each feature, on or off, and why

The first step of the feature switches ([docs/design/feature-switches.md](docs/design/feature-switches.md)). Every switch is `auto`, which follows the plugins a project already enables, so nothing it runs changes; only `wf doctor` and `wf features` now flag a feature left on without one it needs. Two switches act already, since they stop data leaving: `team` and `board` off send nothing to the team server or the board. The rest turn commands, gates, skills, and docs off in the coming releases.

### Added

- **`features` in `.workflow/config.json`**: a switch for each of ten features, `review`, `testdata`, `design`, `screens`, `app`, `e2e`, `release`, `ask`, `team`, and `board`, each `"auto"`, `"on"`, or `"off"`. `auto` is on when the feature's plugin is enabled in `.claude/settings.json`, or for `screens`, `team`, and `board` when `screens.scope`, `teamServer.url`, or `board.boardId` is set. The guard, the docs system, the tracks, the hooks, and setup have no switch.
- **`wf features`** prints each feature, on or off, and why, and exits 1 when one that is on needs one that is off: `screens` needs `design` and `app`, `e2e` needs `testdata`, `app`, and `review`, and `team` needs `ask`. **`wf features check <id>`** exits 0 when the feature is on, 1 with the reason when it is off, for a skill's first step, and 2 when it cannot say: an unknown feature, or a config or settings file it cannot read.
- **`wf doctor`** fails a feature that is on while one it requires is off, and lists the features that are off.
- **`features.team` or `features.board` set to `"off"`** sends nothing to that host, whatever `teamServer.url` or `board.boardId` says: ask pages and questions stay on the machine, `wf board` refuses, `wf screens --accept` keeps no built screens for the board, and `wf github sync` removes the board-sync workflow. SECURITY.md says so.

### Upgrading

Run `npx wf docs sync` to add `features` to `docs/workflow/config.md` and the schema, then `npx wf features` to see where the project stands. A project with the `e2e` plugin but without `testdata`, an app driver, or `review` now fails the doctor; turn `e2e` off in `features`, or install what it needs.

## v1.59.1: a running wf ask wait follows its page when it is built again

### Fixed

- **A `wf ask wait` already running when its page is built again with `wf ask page --replace` wakes on the new page's answers** ([#224](https://github.com/freeorbit/freeorbit-workflow/issues/224)). It read the page once and counted only answers to that version, so the person's Send on the rebuilt page went unseen: the wait ran out its timeout with exit 3, or waited for ever without one, while a new wait printed the answers at once. Now it notices the rebuild, says once that it waits on the new page, and wakes on its answers. A wait on a team server does the same when the page published there is the one built here; a different page there still stops the wait, as before. A wait stops with exit 1, and says why, when another session built the page again, since those answers are not its own, or when the rebuild sent the page to the team server, where a local wait does not look; run `wf ask wait` again then.

## v1.59.0: wf app presses keys on a web app

### Added

- **A `press <key>` step, and `wf app press`**, for a web app ([#219](https://github.com/freeorbit/freeorbit-workflow/issues/219)). It presses a key on whatever has the focus with Chromium's own keys, as a person's keyboard does: `press Enter` submits a field's form, `press Tab` and `press Shift+Tab` move the focus, and `press Escape` or an arrow reaches the page's own key handlers. A key is Enter, Tab, Escape, Backspace, Delete, Space, an arrow, Home, End, PageUp, PageDown, or one character, in any case, with short names such as `Esc` and `Up`. Control, Shift, Alt, and Meta are held with `+`, and a page's own shortcut sees the key a person's keyboard gives, such as `k` for Control+K. This computer's select all, undo, and redo work as a person's do: Control+A, Control+Z, and Control+Shift+Z, or Meta on macOS. It never copies, cuts, or pastes, since in a browser with a window that is the person's own clipboard, and Shift with a character it would change, such as Shift+1, asks for the character itself. A key it does not know fails the step and names it. On a Tauri app, whose WebKit inspector sends no keys, the step fails and says so.

## v1.58.0: wf app clicks and types on a web app as a person does

### Before you update

- **A `wf app run` that clicked a disabled button, or one under a dialog or overlay, or typed in a field that is hidden, disabled, read-only, or a checkbox, now fails at that step**, saying why. Such a step passed before only because a script pressed what no person could. Fix the steps or the page it found; nothing else in a project changes.

### Fixed

- **On a web app, `click` uses Chromium's own mouse and `type` its keys, one at a time** ([#218](https://github.com/freeorbit/freeorbit-workflow/issues/218)). `click` called the element's `click()` and `type` set the field's value by script, so a disabled or covered button reported ok, a field's `maxlength` was ignored, and the page saw no focus or key. Now the page sees a person's click and keys, a `maxlength` holds, typing replaces the field's text, and `type <label> ""` clears it. A list still takes the choice named. A checkbox hidden behind its label, as a styled one is, is clicked through its label.
- **`click` fails when a person could not click**: on a disabled element, one not shown, or one under something else, which the line names. `type` fails on a field that is disabled, read-only, not shown, or that takes no caret, so its keys never land in the field that had it, and on a checkbox, radio button, or file input, which is clicked. A date, time, range, or colour picker, like a list, takes the value named as a person's choice does. These checks hold for a Tauri app too, whose WebKit inspector has no mouse or keys of its own, so there the element is still pressed and filled by script after them.

## v1.57.0: a frame or screen drawn on another computer keeps its PNG

### Fixed

- **A redraw on another computer no longer rewrites pictures nobody changed** ([#210](https://github.com/freeorbit/freeorbit-workflow/issues/210)). Chromium draws letters a little differently on each machine, in how much of each pixel a letter covers as well as at its edges, so every line of text differed in thousands of pixels and passed the old limits of 800 and 3,000. `wf design render` rewrote most frames on another machine, and `wf screens --accept` most of design.built's pictures. Pictures are now compared in 4x4 blocks, each by its mean colour, where a letter covers about as much on any machine. In one project, 133 frames redrawn on another computer from unchanged sources all kept their PNG, where 40 did before. A moved or added thing still counts, from about 100 blocks up, such as a 60x50 button, and so do a line recoloured across the picture, such as a border or divider, and a card's quiet tint. Not seen by the picture alone, so look after such a change: a letter or two, as before, and now also an icon of about 32x32 or less and a thin band's slight tint, which the old limits caught. Render still draws any frame whose HTML or shared files changed, so only design.built's app pictures rest on the picture alone.

### Added

- **`design.samePicture`** in `.workflow/config.json`: `frames` for `wf design render` and `built` for `wf screens --accept`, each `{ hardMax, softMax }`, the blocks past a mean off by 32 and by 12 that a picture may have and keep its file. Both default to 100 and 1,500. A project whose app pictures change from run to run raises `built`; the config check refuses a value that is not a whole number from 0 to 1,000,000.

## v1.56.0: a chunk's pull request lists its questions and their answers

### Before you update

- **A project with `github.prTemplate` on:** run `npx wf github sync` and commit the template it writes; `npx wf github check` fails until then. The template gains a Questions asked in this chunk part, and its Needs part is now Needs an answer.

### Added

- **`wf question table`** prints the questions this branch logged, as a Question, Answer, and Decision table for a chunk's pull request body ([#214](https://github.com/freeorbit/freeorbit-workflow/issues/214)). A question is the branch's when the branch resolved it, though it was logged before, or when it is open and the branch logged it or moved it under another heading, as a revisited question moves under its chunk; uncommitted rows count, and the base is where the branch parts from `design.base`. A log or decisions file that is a link is not read, since the table goes to GitHub. Each answer is the text of the decisions its row cites, from the decisions log or its closed files; a question still open says whom it waits on. So nothing has to be remembered from chunk start: a question asked only in chat is logged with `wf question add` when it is asked.

### Changed

- **The pull-request skill** puts the table in a chunk's body, under Questions asked in this chunk, and keeps review findings and screen verdicts out of it. Under Needs an answer, it adds a `- [ ] needs <role>:` line for each answer given in a role holder's place while they were away, which they tick to confirm; `wf signoffs` reads those lines as before. A solo project keeps the table and has no such lines.

## v1.55.1: wf app console shows a web page's uncaught errors

### Fixed

- **`wf app console` on a web app lists uncaught errors and unhandled promise rejections**, each with its stack, alongside what the page logged and the requests that failed. A rejection the page handles a moment later is left off, as DevTools leaves it. It read only console calls and the browser's log, so a page that went blank on a throw showed nothing of it, while the web-app-testing skill sends a blank page to `wf app console` first ([#208](https://github.com/freeorbit/freeorbit-workflow/issues/208)).
- **A failed request's line no longer ends in `:undefined`**: an entry without a line number shows only its URL.

## v1.55.0: issue forms, the issue chooser, and labels from wf github sync

`github.issueTemplates` wrote two markdown templates, which anyone could clear, and no `config.yml`, so the new issue page still offered a blank issue and no private route for a security problem. Freeorbit wrote its own forms by hand for that (2026-12-17).

### Before you update

- **A project with `github.issueTemplates` on:** set `github.repo` to the repository, such as `"owner/name"`, when `github.public` or the new `github.discussions` is on, and turn on Private vulnerability reporting (Settings, then Security) for a public one, which the security link opens, then run `npx wf github sync` and commit what it writes. It removes the kit's `story.md` and `bug.md` and writes `story.yml`, `bug.yml`, and `config.yml`; `npx wf github check` fails until then. A `story.md` or `bug.md` you wrote yourself stays, and so does a `config.yml` you wrote: the kit writes its own only where there is none, so delete yours to take the kit's links.
- **Then, for the forms' labels:** run `npx wf github labels --write`, so a new issue gets `bug` or `story`. GitHub drops a form's label the repository does not have.

### Added

- **Issue forms.** With `github.issueTemplates` on, `wf github sync` writes `.github/ISSUE_TEMPLATE/story.yml` and `bug.yml` as GitHub's forms, with required fields. The story form asks for the role, want, and reason, and the acceptance lines. The bug form asks for the story it breaks, the version, the steps, what happened, and what the story says should happen. Each has a dropdown of the project's areas when it has any. A public repository's bug form says an issue is public.
- **The issue chooser's `config.yml`**, unless the project wrote its own. No blank issue unless `github.blankIssues` is on. It links Discussions while `github.discussions` is on, and a private security report while `github.public` is, both at `github.repo`.
- **`wf github labels`** says which labels the repository lacks or holds with another colour or description: the forms' `bug` and `story`, and each of the new `github.labels`, `{ name, color, description? }`. With `--write` it makes or edits them through `gh`, in `github.repo` when it is set. It deletes none, and a label the config does not name is left alone.
- **`github.repo`, `github.blankIssues`, `github.discussions`, and `github.labels`** in `.workflow/config.json`. The config check refuses a `repo` not of the form `owner/name` and a label with a name GitHub would not take, or one `gh` would read as an option.

### Changed

- **The markdown issue templates are gone.** `wf github sync` removes the kit's own `story.md` and `bug.md`, since the chooser would list each story and bug twice.

## v1.54.1: an answered ask page shows its answers when opened again

### Fixed

- **An ask page sent, left, and opened again came back empty.** Send drops the page's draft in the browser, and the page held only the answers sent before the agent built it, so the answers the server saved never reached it.
- **Now the server puts the answers last sent into the page** each time it serves it, after an agent's reply too. The page shows them, says when they were sent, and offers Send again.
- **A change made after a send and not sent again** shows on its own notice, Changed since you sent them, with Back to what you sent.
- **The answers were saved all along,** in `.cache/view/answers/<id>.json`, and `npx wf ask answers` read them; only the page did not show them. An exported page and a team server's page are unchanged.

## v1.54.0: a Terraform rubric for the code review

A project's Terraform had no rubric of its own: a review judged it by the generic rules alone, which say nothing of state, IAM, or what a resource costs. A project moving its platform to AWS with Terraform needs one (2026-12-16).

### Before you update

- **A project with Terraform:** run `npx wf docs languages`, narrow the `terraform` globs it suggests to the folders that hold the project's Terraform, such as `["infra/terraform/**/*.tf", "infra/terraform/**/*.tfvars", "infra/terraform/**/*.tfbackend", "infra/terraform/**/.terraform.lock.hcl"]`, add them to `review.languages`, and run `npx wf docs sync`.
- **Every project:** run `npx wf ai:sync` and commit what it writes, as the secret files' deny rules gain Terraform's state and plan files; `npx wf ai:check` fails until then.

### Added

- **`docs/languages/terraform.md`**, the `TF-` rules, each sharpening a generic one. Structure: formatting and validation, modules, typed variables, names and tags, no account ID or region typed in, `for_each`, `moved`, `import`, and `removed` blocks, and protection for resources that hold data. Security: no secret in files or state, who may read the state, IMDSv2, encrypted and locked remote state, pinned versions with the lock file, IAM least privilege, trust and resource policies, network exposure, public endpoints, TLS, encryption at rest, S3 public access, and audit logs. Performance, for cost as much as speed: sizes and storage types, scaling ceilings, expiry, log ingest and KMS requests, NAT and data transfer, and public IPv4 addresses.
- **`wf docs languages`** suggests `terraform` for a project with a `.tf` or `.tfvars` file, or their JSON forms, with globs for its code, values, backend settings, tests, lock file, and `terragrunt.hcl`, and no other `.hcl` file, such as Packer's. An `.hcl` file alone suggests nothing.
- **A policy scanner, optional.** The rubric's Security section shows Checkov as a `review.scans.every` entry, for a project that installs it and lists it in the project's part of `docs/workflow/tools.md`. The kit requires none.

### Changed

- **Terraform's state and plan files are secret files:** `*.tfstate`, `*.tfstate.*`, and `*.tfplan` join `SECRET_GLOBS`, so the guard and `wf ai:sync`'s deny rules keep agents from reading them. The state holds every value in plain text, `sensitive` ones too, and the rubric sends a review to Terraform.

## v1.53.0: several plans in one area on the board

An area could show one plan on the client's board: `board.workItems.plans` mapped each area to one doc. Rumblings keeps a plan for each piece of work that is not a story, in `docs/areas/<area>/plans/`, and its safe area will have several (2026-12-14).

### Before you update

- **Nothing for a project that lists one plan per area:** its IDs, groups, and `wf board plan` stay as they are.
- **To list several in one area,** give its plans by key, each with a `# <Title>: plan` heading. Its phases' IDs become `W-<prefix>-<KEY>-P<n>`, and `wf board plan` carries each phase item already on the board over to its new ID, with its steps, replies, and lead.

### Changed

- **`board.workItems.plans.<area>`** takes the area's one plan's path, as before, or several plans, each by a key of up to 12 lowercase letters and digits: `{ "aws": "docs/areas/safe/plans/aws-move.md", "obs": "docs/areas/safe/plans/observability.md" }`. A plan is listed once.
- **A phase's ID** in a plan listed by key holds the key, `W-SAFE-AWS-P1`, so each plan's phases start at Phase 1 (the owner's call, 2026-12-14). A step's ID, `W-<prefix>-<nn>`, is unchanged and unique across the app. `wf id`, an open question's Story cell, and feedback take the new shape, only in an area listing its plans by key; an area listed by path keeps the shape it had, so a guest's keyed text there is no key.
- **Each plan has its own group:** `{plan}` in `board.workItems.group` is the plan's title, and a plan listed by key uses `"{area} · {plan}"` while the group names no `{plan}`. A plan's title is the first line of its doc, `# <Title>: plan`, the team's own words, which may name chunks; two plans in one area need two titles. `wf board plan` adds a line of counts for each plan listed by key.
- **A plan taken out of the config** retires its phases and steps. An area that changes form has each phase item carried over to its new ID when it holds, or sits beside, every one of that phase's steps; one whose steps moved to another number or plan is made new.
- **`wf doc:check`** reads every listed plan, needs a title on one listed by key, and checks step IDs as unique across all of them.

## v1.52.0: remove and prune ask pages, and wf disk keeps them

`wf disk` cleared the whole served folder each time it ran, ask pages, their answers, and their kept rounds with the test output, a page an agent still waited on included. Archive only hid a page, and nothing removed one, here or on a team server (2026-12-13).

### Before you update

- **A team server:** update it with the kit, so `wf ask remove` and `wf ask prune` reach it. An older server refuses the removal, the kit says to update it, and the page stays here too until it runs again.

### Changed

- **`wf ask remove <id> [--force]`** removes a page, its answers, and its kept rounds, from the team server it went to first, then here. Never one an agent waits on; one still asked, or a status page still running, only with `--force`.
- **`wf ask prune [--days <n>] [--dry-run]`** removes the pages answered, archived, or finished that nothing touched for `ask.keep` days, 30 by default, as long as the inbox shows an answered page; answers or rounds left with no page go by the same age. What `wf ask record` wrote to the logs stays.
- **`wf disk`** keeps the ask pages, and the open questions published to a team server that `wf question pull` reads, when it clears a leftover that holds them, such as `.cache/view`, however the leftover is spelled, and removes the pages `wf ask prune` would instead. One on a team server is left for `wf ask prune`, which reaches the server; `wf disk` runs offline.
- **The team server** removes a page for the kit of the person who first asked it, or an admin's, and logs each removal as it does an archive. It removes only the page the kit judged, by its hash, so a stale copy on one machine never removes a page published again since; one still asked there only with `--force`; never one an agent waits on. A first prune of many pages waits a minute when it reaches the server's limit of changes a minute, and stops trying the server when it does not answer. A page open in a browser when it is removed says it was removed, not built again.
- **With a team server named and no token,** `wf ask prune` keeps the pages there, says why, and removes the rest; `wf disk` never reads the token.

## v1.51.0: an ask page for a question that needs more than a line of context

A short question whose options need real explaining, such as a recommendation with its reasoning or trade-offs between options, went to the question tool, which gives each option one line and a text preview (Freeorbit, 2026-12-13).

### Before you update

- **Every project:** `npx wf docs sync`, which writes the new rule into `AGENTS.md`.

### Changed

- **The asking rules** send a question to an ask page whenever it needs more than a line per option, such as a recommendation whose reasoning runs past a line, trade-offs, a table, or a preview longer than a few lines, even with four or fewer questions; the rest of its batch goes on the same page. The question tool stays for quick questions whose options explain themselves. With `ask.open` set to `"print"`, the agent gives the person the page's address.
- **The skills that ask** follow the same rules: the code review's verdicts go on one `triage` page past four quick ones, and the end-to-end tester's test-data question goes on a page when its journeys make a table. `workflow-init` asks with the question tool in batches of up to four, since no ask page exists before the kit is installed.

## v1.50.0: the structure scan skips what the project's config leaves out

The review's structure scan skipped `docs/` and `tools/testdata/fixtures/`, two folders written into the script. A project that keeps its fixtures elsewhere, such as `plugins/<id>/testdata/fixtures/`, had them measured as code (Freeorbit, 2026-12-13).

### Before you update

- **A project with Rust or TypeScript fixtures in `tools/testdata/fixtures/`:** add `"tools/testdata/fixtures/**"` to `review.diffExclude`, or the structure scan now measures them.
- **A project with fixtures elsewhere,** such as `plugins/<id>/testdata/fixtures/`: add their glob, such as `"plugins/*/testdata/fixtures/**"`, to `review.diffExclude`.
- **A project that sets its own `review.diffExclude` without `"docs/**"`:** a list set in the config replaces the kit's, so add `"docs/**"` to keep code under `docs/` out of the scans.
- **What a glob there also does:** it leaves those files out of every review pass's scope and diff, security's included, as before. Leave a folder out only when its changes need no review.

### Changed

- **The structure and performance scans** skip what `review.diffExclude` leaves out, as the review's scope does; the structure scan also skips generated `bindings.ts`, and the performance scan still skips tests and folders that do not ship. `wf scan` passes those globs to every scan in `WF_EXCLUDE`, as the kit's own matcher's patterns, so a project's own scan can skip them too. Run by hand with no `WF_EXCLUDE`, neither skips them.

## v1.49.1: ask.open print opens no browser pane

### Fixed

- **`ask.open: "print"`** turns off opening an ask page, but in Claude's desktop app the agent still opened the browser pane: `wf ask open` printed only the address, and the `ask-page` skill opens the page every time. Now it says the page is not opened, and the skill gives the person the address and opens no pane. Set `ask.open` back to `"auto"` to open it again.

## v1.49.0: every feature whole on Windows, from a blind audit

A blind audit of every feature, by five reviewers who each read one part of the kit's code fresh, found where a feature broke on Windows, or anywhere (2026-12-10). This version fixes each finding, and the Windows CI job now runs every test file, not a chosen list: 33 of 94 had never run there.

### Before you update

- **Every project:** `npx wf docs sync`. In `.claude/launch.json`, the ask-pages entry is now `"runtimeExecutable": "node", "runtimeArgs": ["node_modules/freeorbit-workflow/bin/wf.mjs", "view", "serve"]`; `npx wf view setup` writes it, and the old form still runs.
- **A project whose base branch is not `main`:** set `design.base`, `branches.protected`, and `board.branch` to it, as `wf init` now does from the remote.
- **On Windows,** `npx wf view setup` moves an ask-pages entry that runs through `npx` to `node`, and `wf doctor` asks for it there.

### Fixed

- **Sign-offs (every platform):** a pull request body edited on github.com comes back with `\r\n`, which hid every open `needs` line, so `wf signoffs` passed and the pull-request skill proposed the merge. Now each line is read whole.
- **Windows line endings and byte-order marks:** `wf ai:check`, `wf doctor`, and `wf github check` called a generated file checked out with `\r\n` stale; `ai:sync` read a CRLF project skill as having no settings and removed its command; `wf design storyboard` wrote every storyboard empty. Every reader now takes `\r\n` and a byte-order mark as Linux's text, and a config saved with a mark parses.
- **The guard on Windows:** a blind agent could read `.ENV`, `server.pem.`, `credentials.json ` with a trailing space, `.env::$DATA`, or an 8.3 short name, each of which Windows opens as the secret. Names are now matched whatever their case and as Windows opens them, and short names are read long.
- **`wf doctor`** takes `codex` in `ai.tools`, which `wf init` offers.
- **Chained hooks:** husky v9's hook files, which have no `#!` line, ran as programs on Windows and stopped every commit; sh now reads them. A runner in the project's own `node_modules/.bin`, such as lefthook installed with npm, is found. On Windows a runner on no PATH is not installed, and none runs by its bare name.
- **`wf init`** keeps a project's own `prepare` script and runs the kit's hooks install after it, so husky no longer turns the branch rules off. A base branch other than `main` is kept: the hooks protect it, and the checks, the ID clashes, the screen review, and the board compare with it.
- **Parallel screen runs** with the process runner (macOS, Windows, Linux without systemd) left the servers a worker started running: every instance now keeps its pid files in one folder. A fresh start or `reset` waits for a browser's helpers to let go of its profile.
- **Review scans on Windows:** the Python scans read text in UTF-8, not the code page, so a crate or a message with "の" no longer stops them; `perf-clippy` reads Cargo's `\` paths, which hid every lint on a diff run; `cargo` and the scans' Python are found by full path; a missing Python reads as a scan that did not run. `$PYTHON` is the interpreter `py -3` picks.
- **File names git quotes**, with a space or a letter outside ASCII, were left out of `doc:check`, `wf id`, `doc:find`, the review's scope, and test data. `doc:find` also skips a deleted file, and reads its paths from the current folder.
- **`doc:check`** finds a link whose case differs from the file's, which GitHub and Linux would not open.
- **Logs:** `wf question resolve` writes the resolved log before it removes the row, so an old-form resolved log no longer loses the question; `wf decision supersede` writes the closed log first; `wf question pull` works on a clone that has published nothing; `wf roles --write` exits 1 when a file it should write has no markers.
- **The storyboard's "to review in this order"** list was never printed, on any platform: it is.
- **Ask pages on Windows:** a project on a mapped or `subst` drive is served; an answer saved while another program holds the file is retried; the server starts with no window; a picture through a link to another drive is refused. Orca's CLI is found on the PATH.
- **The e2e tester** on Windows reads Git Bash's `/c/...` paths as `C:/`, and the skill gives its folder as `C:/...`.
- **Smaller:** `wf app vite` refuses a web app; a supervisor that exits early says so at once; `design.browser: "msedge.exe"` is found; a `.cmd` on the PATH is not taken for the browser; a project's hooks get an `sh` that runs `pnpm` on Windows, unchanged elsewhere; the web-app-testing skill's `eval` example runs; `wf disk` waits for a busy file and skips a folder it cannot remove, with why, rather than stopping.

### Changed

- **The Windows CI job** runs every test file, the Python suites, and the smoke run; `npm run test:core` is gone.
- **`wf hooks install` on Windows** marks a tracked shim executable in git's index when it is unchanged, so Linux and macOS clones do not see its mode flip. A changed shim is left for the person to add.
- **`wf disk`** leaves the app's state folder while any instance's unit runs under the process runner, since every instance keeps its pid files there now.
- **Usage lines** name `--replace`, `--port` for `wf view stop`, `--group`, `--list-groups`, `--stream`, `--agreed`, and `wf init --survey`.

### Known issues

- **`wf try` in Git Bash's own mintty window** gives Node no terminal, so it lists the scenarios; run it in Windows Terminal or PowerShell, or with `winpty`.
- **The guard hook is started as `node` by Claude Code**, which looks for it in the project's folder first on Windows; how Claude Code starts a hook is its own.

## v1.48.0: the rest of the kit on Windows

Phase 3 of the Windows work, in [windows.md](docs/design/windows.md): `wf app`, `wf screens`, `wf try`, and `wf design` run natively on Windows, with no WSL, for a web app (2026-12-10). A team whose lead works on Windows builds a web app with the `stack-web` plugin, so frames, screen reviews, and running the app had to work there. On Linux and macOS, only the Changed and Fixed entries below apply.

New:

- **The browser on Windows** is `design.browser`, else Chrome, Chromium, or Edge on the PATH, where their installers put them, or in the registry's App Paths. Chrome comes before Edge. A bare name in `design.browser` is found on the PATH by its full path.
- **ImageMagick on Windows** is ImageMagick 7's `magick.exe`, on the PATH or under `%ProgramFiles%\ImageMagick-*`, never `convert`. The sheets' labels use Arial Bold from Windows' own fonts.
- **`wf app` on Windows** runs the process runner: each server and the browser a process tree with no window, started and held by a small supervisor of the kit's, which keeps `app.runtimeMaxSec`, and stopped with `taskkill /T` only once the supervisor is confirmed as the kit's Node and the unit's parent. There is no memory cap, as on macOS. The state folder is `%TEMP%\<name>-agent`, or the profile's own Temp when `TEMP` is outside it.
- **A server's command on Windows runs in Git for Windows' sh**, as a check step does, so `npm run dev` works, its arguments arrive as written, and a missing program is said at once. A tool that is only a `.cmd` is not one sh runs.
- **`wf try` on Windows** stops its servers and the browser the same way when the window closes or on Ctrl-C.
- **`wf screens` on Windows** runs a web app's screens headless, several at once. A run set to `virtual` shows on the screen one app at a time, and says why.
- **Around the edges on Windows:** the ask pages' diagrams from SQLite, opening a page in the default browser, desktop notices as a toast, Claude Desktop's theme, and `wf disk`.

Changed:

- **`screens.scenarios`, `screens.build`, and `app.build`** run in the kit's shell, so `WF_SH` names it for them too, as for `check.steps`.
- **`wf app db`** runs `psql` or `sqlite3` found on the PATH, which on Windows is by its full path.

Security:

- **A new project's commands run `npx --no wf`.** `wf init` writes `tracks.check`, `tracks.fullCheck`, and the docs check step, and `wf view setup` the ask-pages server, with `--no`, so npx runs the project's own wf and never fetches one. With the kit not installed, such as before `npm install` or with no Windows shim, `npx wf` fetched the registry's `wf`, another project's package, and ran it.

Fixed:

- **`wf disk`** no longer removes the app's state folder while the app runs under the process runner, such as on macOS: it asked systemd only.
- **`wf screens`** runs the kit's own Node, never a `node` found by name.

Known issues:

- **A tauri app is not run on Windows.** `wf app`, `screens`, and `try` refuse it and say so; [windows.md](docs/design/windows.md) says what it would take.

What a project does:

- **Every project**, `npx wf docs sync`, for `tools.md` and the `web-app-testing` skill.
- **On Windows,** Chrome or Edge, which Windows has, and ImageMagick 7 for the sheets. `npx wf tools` says what is missing.
- **A project with `app.runner: "systemd"`** sets it to `"auto"` to run on Windows.
- **Every project**, in `.workflow/config.json`, `npx wf` becomes `npx --no wf` in `tracks.check`, `tracks.fullCheck`, `check.steps`, and `github.check.command`, and in `.claude/launch.json`'s ask-pages entry, `"runtimeArgs": ["--no", "wf", "view", "serve"]`. The old form still runs.

## v1.47.1: on Windows, git and gh are never ones in the project's folder

On Windows, Node and Python look for a program named without its path in the project's folder before PATH, so a `git.exe` or `git.com` committed at a project's root ran in git's place for `wf check`, the hooks, `wf id`, the review's scans, and every other command that asks git, and a `gh.exe` in gh's for `wf ready`, `wf done`, `wf signoffs`, `wf doctor`, and the ask pages (2026-12-09). SECURITY.md said git was found on PATH by full path; only the lookup for Git for Windows' `sh` did so.

Security:

- **Every git the kit's Node code runs is found on PATH by its full path on Windows**, from absolute folders only, never the project's, and the guard hook's search of a folder does the same. With no git on PATH, none runs the bare name in its place. Linux and macOS are unchanged.
- **gh is found the same way.** With none on PATH, each command that asks it reads that as gh not being installed, as before.
- **The review's Python scripts run the git `WF_GIT` names**, which `wf scan` sets for its scans and `wf ledger migrate` for its move. On Windows without it, a script stops rather than run a bare git, so a scan run there by hand sets `WF_GIT` to git's full path.

What a project does:

- **Nothing** beyond pinning the tag.

## v1.47.0: a picture drawn again on another computer is not rewritten

Chromium smooths letter edges a little differently on each computer. A frame or a built screen drawn again elsewhere differed in a few hundred edge pixels, so its PNG was rewritten and counted as a change: one project's chunk end rewrote 82 PNGs whose pictures nothing a person sees had changed, 150 to 550 pixels of letter edges in a 1440x900 picture (2026-12-09). Asked for by that project.

Changes:

- **The same picture keeps its file.** A new picture is the same as the PNG already there when it is the same size, no more than 800 pixels have a channel off by more than 64 of 255, and no more than 3,000 by more than 16. The limits are counts, not a share, so a tall frame allows no more than a short one, and the second one catches a quiet recolour, such as a border or a tint, that never passes 64. Identical bytes are the same without decoding.
- **`wf design render`** keeps a frame's PNG redrawn the same, and its line ends `kept: the picture is the same`. It does so only while git says the PNG is as committed, and neither the frame's HTML nor another file under the frames folder, such as a shared stylesheet, font, or shell, changed since. An edit there is always drawn, even one letter, which the limits alone would not see.
- **`wf screens --accept`** does not copy a Default picture to `design.built` when the one there is the same, and leaves it out of the count it gives.
- **The screen run's hashes are unchanged.** Accepted hashes stay on each computer, and app pictures are compared with that computer's own, so smoothing from elsewhere never reached them; a frame's hash is now steady too, since its PNG is kept.

Limits:

- Only 8-bit RGB and RGBA PNGs, not interlaced, as Chromium writes them, are decoded. Any other PNG, or one that does not decode, is written as before.
- A change smaller than smoothing, such as one letter, in a built screen, or in a frame after a change to a stylesheet outside the frames folder, may be kept. The screen run still lists a changed app picture to read.

What a project does:

- **Every project**, `npx wf docs sync`.
- **Commit a frame's HTML and PNG together**, as before: a frame whose HTML was committed after its PNG is drawn again whatever changed.

## v1.46.0: a full check run again runs only what changed since it passed

At chunk end, the full check runs, then `wf done chunk` runs it again as its gate, often after a one-line fix. On a project whose full check takes ten minutes, chunk end paid that two or three times (2026-12-09). Asked for by Atlas NX, whose own wrapper did this; the project can now drop it.

Features:

- **A pass is remembered.** Outside CI, when a step with `paths` passes, `wf check` keeps a hash of its inputs in `check.logs`, as `passed.json`. The next run does not run it again while that hash holds, and says so on its line. `wf done chunk`'s gate gets this with no change.
- **What the hash covers:**
  - the step's command and paths;
  - the kit's version, Node's, and the platform;
  - the path and bytes of each file its paths match, and of each file that sets every step, tracked or not ignored.

  A file git ignores, a database, and the environment are not in it. A step with no `paths` always runs, and so does one whose paths reach a submodule or a link to a folder, which git does not list the files of.
- **A step that changes its own inputs keeps no pass**, such as a generator, since its inputs are hashed again after it passes. A failure forgets the pass the step had.
- **`--fresh`**, or `WF_CHECK_FRESH=1`, runs each step whatever passed before, and still keeps what it shows. CI never reuses or keeps a pass.
- **CI is told by more than `CI`**: also `GITHUB_ACTIONS`, `GITLAB_CI`, `JENKINS_URL`, `TF_BUILD`, `BUILDKITE`, and `CIRCLECI`. Where one is set, `wf check` also shows each step's output as it runs.
- **`wf check --slow`** runs the slow steps, as `--all` does, but a step with `paths` only when the branch changed one. In CI outside a pull request, as a deploy runs it, every step runs. `--all` is unchanged: every step, whatever changed. The check workflow takes `npx wf check --slow` as its command.

Changes:

- **The release runs `npx wf check --all --fresh`**, so a tag is never cut on a remembered pass.

What a project does:

- **Every project**, `npx wf docs sync`.
- **Check each step's `paths`.** `--all`, and so `wf done chunk`'s gate, now reuses a pass too. Before, `--all` ran a step with paths whatever changed, so paths that left out a file the step reads did no harm there. Now they name every file the step reads, or `tracks.fullCheck` is `npx wf check --all --fresh`.
- **For a chunk end that skips what the branch never touched**, set `tracks.fullCheck` to `npx wf check --slow`.
- **Atlas NX** can drop `tools/check/when-changed.mjs`, give each step its command again, and set `tracks.fullCheck` to `npx wf check --slow`.

## v1.45.0: the core runs on Windows

Phase 2 of [existing-repos.md](docs/design/existing-repos.md): a team member on Windows runs the hooks, `wf check`, `wf doc:check`, `wf id`, the ledger, and the ask pages (2026-12-08). `wf app`, `screens`, `try`, and `design render` stay Linux and macOS.

Features:

- **One shell everywhere.** A project's commands, in `check.steps`, `tracks`, the scans, and the release, run in `sh`, and on Windows in Git for Windows' own `sh`, found beside git, never `cmd.exe`. `WF_SH` names another shell.
- **Python 3 on Windows** is the `py` launcher's, and `WF_PYTHON` names another. The ledger's scripts read and write UTF-8 with `\n` line endings whatever the locale.
- **Windows line endings.** The kit reads a project's docs and logs with `\r\n` as `\n`, through one reader, so a doc Git for Windows checked out is still in step with the kit, sync does not rewrite it, and a question or decision lands under its own heading.
- **`$PYTHON` in a scan.** `review.scans` commands get `PYTHON`, the Python 3 the kit runs, and the README's examples use it, so a scan runs on Windows too.
- **`wf ready` and `wf done` run the kit's own `wf`** with Node, not through `npx`, which Windows has only as `npx.cmd`.
- **`doc:check` resolves a doc's links as project paths with `/`**, so on Windows a link in the index still counts as its row.
- **An ask page's project key is the same however its folder is spelled**, such as Windows' short `RUNNER~1` and git's long name, so a page built from either opens at one address.
- **`design.browser` given as a Windows path**, with `\`, is looked for as a file, not on PATH.
- **`wf tools` and `wf doctor` on Windows** find a program by its `.exe` or `.cmd` ending and Python by the `py` launcher, and do not ask for Chromium or ImageMagick, which only the Linux and macOS parts use (Runs on `unix` in `tools.md`).

Security:

- **The guard holds Windows paths.** A tool's path is turned to `/` before the guard's patterns judge it, so on Windows a blind agent cannot read the product plan or a secret file in a subfolder by its `\` path.
- **Programs found on PATH alone on Windows.** `git`, `sh`, the `py` launcher, and a chained hook runner are found by full path, never in the project's folder, and Git for Windows' `sh` only beside a Git for Windows install, never at a drive's root.

Tooling:

- **A `windows` job** in the kit's CI runs the core's tests, `npm run test:core`, and the ledger's, on `windows-latest`.
- **The kit's files check out with `\n`** on every platform (`.gitattributes`), since it copies its docs into projects byte for byte.

What a project does:

- **Every project**, `npx wf docs sync`.
- **A team member on Windows** installs Git for Windows and Python 3.10 or later, with the `py` launcher.

## v1.44.0: an existing repository keeps its own branch names, subjects, hooks, and tracker refs

Phase 1 of [existing-repos.md](docs/design/existing-repos.md): a project that already has a repository, with its own conventions, takes up the kit without renaming its history or breaking the tools that read it (2026-12-08). Every new setting is optional, and with none set nothing changes.

Features:

- **`branches.pattern`.** A branch name as a pattern matched whole, with named groups `scope`, `user`, `ref`, and `slug`, such as `<user>/<ref>-<slug>`. The hooks hold it instead of `<scope>/<slug>`; a `scope` group must still be a scope, and a `slug` group keeps the slug's rules.
- **`commits.subject`.** How a subject starts: `{scope}: `, the default, or `{ref}: `. The `commit` and `pull-request` skills read it with `npx wf config commits.subject`.
- **`buildOrder.ref`.** A tracker's ref, as a pattern. A chunk keeps its `CH-` id and carries the ref in a Ref column of the build order and the done list. `wf ready chunk` and `wf done chunk` take the ref, or with nothing named read it from the pull request's title, then the branch. `wf id` finds a ref, defined by its chunk's row, and `wf doc:check` fails a Ref cell that is not a ref, or one two chunks claim.
- **`hooks.chain`.** A hook runner the project already uses, `"pre-commit"`, `"lefthook"`, or a folder of hook scripts such as `".husky"`, runs after the kit's branch check passes, with git's arguments and input. Before, pointing git at the kit's hooks turned it off.
- **Codex.** `ai.tools` takes `"codex"`. `wf ai:sync` then writes a stub per kit skill in `.agents/skills/`, which names the kit's own file, beside the project's own skills there. A skill only a person starts gets Codex's `allow_implicit_invocation: false`. Codex runs no guard and no blind agent, as SECURITY.md now says.
- **A hand-written `AGENTS.md` or `CLAUDE.md` is kept.** `wf docs sync` copies one the kit never wrote to `docs/archive/agent-rules-<date>/` before the kit's replaces it, and the copy is out of the docs checks. One git ignores, such as a personal `CLAUDE.md`, goes to `.cache/agent-rules-<date>/`, so it is never committed.
- **`wf init --survey`.** Reads what a repository already does: the last 50 branch names and commit subjects, the tracker refs in them, the agent files, and the hook runner, and prints the setting each would give. The `workflow-init` skill runs it and recommends its answers.
- **`wf config <key>`** prints one setting, such as `wf config commits.subject`.

Changes:

- **The hook shims pass git's arguments on**, `"$@"`, which a chained runner needs for pre-push.
- **`wf init` checks the answers' values before it writes anything**, so a branch pattern that does not compile stops it with nothing written.

Security:

- **`wf ai:sync` writes nothing through a link that leads out of the project**, in `.agents/skills/` and `.opencode/`, and says so.
- **SECURITY.md** names the two new network calls, `gh pr view` from `wf ready` and `wf done` with a ref, and the chained hook runner, and what holds for Codex.

What a project does:

- **Every project**, `npx wf hooks install`, which the `prepare` script runs at install, so the shims pass the arguments on; then `npx wf docs sync`.
- **A project with its own `docs.history`, `docs.notHeld`, or `docs.notIndexed`** adds `docs/archive/agent-rules-*/**` to each, if it will ever sync over a hand-written agent file.
- **A repository with its own conventions**: run `npx wf init --survey`, and set what it found that the team keeps.

## v1.43.2: a kit doc's example IDs no longer fail a project's docs check

Freeorbit's move to v1.43.1 failed its docs check: `ids.md`'s new example, `GM-100` following `GM-99`, named stories Freeorbit does not have, and a synced kit doc cannot be changed in the project (2026-12-07).

Fixes:

- **A synced kit doc is checked for story and decision IDs only in its project parts.** The kit's own text names IDs as examples, such as `GM-07` and `D-GM-101`, which a project with that prefix may not have. Which docs are the kit's is sync's own list, `AGENTS.md` and `CLAUDE.md` among them, so a project's own doc in the same folder is checked whole. The `ids.md` example is also written without one.
- **An OpenCode command passes its skill's arguments.** A skill with an `argument-hint` gets the words typed after its command, as `$ARGUMENTS`; v1.42.0's generated command dropped them.

What a project does:

- **Every project**, `npx wf docs sync`; with OpenCode, `npx wf ai:sync`.

## v1.43.1: wf app db reads only its own throwaway data, and the untested commands have tests

Tests written for the commands that had none found two faults (2026-12-07).

Fixes:

- **`wf app db` reads only the throwaway data a start wrote.** It took the data folder from `state.json` in `/tmp/<app.name>-agent` without checking the folder was this user's, so on a shared machine another account could make that folder first and point `db` at any SQLite file. It now refuses a state folder that is a link or another account's, as a start already did, and reads only the throwaway data folder.
- **`wf scan` refuses `--performance` with no value**, which ran the scan as if it were not given.

Tests:

- `wf signoffs --bypass` end to end, with a stand-in `gh`: the line it adds to the pull request's body, and a refusal that leaves the body alone.
- `wf app`'s commands that need no page, with a stand-in runner: `stop`, `status`, `mem`, `logs`, `db`, `reset`, and each page command's usage error.
- The CLI's own argument handling for `scan`, `decision`, `id`, `docs`, `github`, and `config`.

What a project does:

- Nothing.

## v1.43.0: the docs say what the code does

A read of the docs against the code found statements that were wrong, and rules the checks enforce that no doc wrote down (2026-12-07).

Changes:

- **Node 24 or later.** `package.json` asked for 22, while the kit reads migrations with Node 24's SQLite and the docs already said 24.
- **The efficiency check counts from its latest row**, whichever order the rows are in; it took the bottom row.

Docs:

- **The README's commands** list every subcommand and flag the code takes, `wf choose` among them, and the install steps turn on the branch hooks. `wf config` prints the settings as JSON; `config.md` says why.
- **The marketplace** lists each plugin at its own version and description, and a test holds them to each plugin's `plugin.json` and the package. The core and review plugins' descriptions name what they hold.
- **The workflow docs** say: a large doc is about 15 KB, as `growth.largeDoc` is; the merge is `decisions.merge`'s; the hot-paths check is there only with `review.hotPaths` set; a quick change stays outside `tracks.notQuick`; where an efficiency check is recorded; and the four tools `wf app` and the ask pages also call.
- **Rules doc:check enforced but no doc stated**: the decisions log's shape, the Areas, chunk, and done-list tables, a proof table's By values, the links, the index, and story IDs, and an unknown project kind.
- **Settings**: `design.base` is the project's base branch, `review.web` is the reviewer's web sources, and `github.check.timeout`, `app.kind`, and `hooks.blindness` give their reasons. The app skills and the screen review name the settings their commands need.
- **The skills**: a deferred review goes on with chunk end; a defect is a fault in work already built; the e2e prompt uses `DS-` IDs; the review runs its three passes in OpenCode; the screen review lists its targeted and sample runs. The overview names the stack skills and the feedback reader.
- **The design docs** for board sync, ask blocks, and screen runs say what is built.

What a project does:

- **Every project**, `npx wf docs sync`.
- **On Node 22**, move to Node 24.

## v1.42.0: commands, IDs, the screen gate, and the config hold what the docs say

A read of the code against the docs found commands and checks that did less, or other, than the docs said (2026-12-07).

Fixes:

- **A command that deletes or writes refuses a word it does not take.** `wf disk --help`, or a mistyped `--dry`, ran the clean; `wf docs sync` and `wf ai:sync` ignored extra words too. Each now says what it takes and exits 2. `wf app` with no command or an unknown one also exits 2, as every other command's usage error does.
- **IDs count on.** An area's 100th story, `GM-100`, read as a review finding, and `Q-1000` and `D-GM-1000` as nothing the logs took. Stories and acceptance lines take two digits or more, questions and decisions three or more, across the logs, the checks, and the client board, so a sync knows `Q-1000` was posted. `wf id` knows a lane, `CH-01-fe`.
- **The screen gate tells chunk start from chunk end.** `wf ready chunk` failed a frame waiting on the chunk it starts, which is the plan. It now runs `wf screens --gate <chunk> --start`, where such a frame passes; `wf done` still fails it. A frame with no Reach passed both; now it fails both.
- **The e2e tester's app steps may hold JavaScript.** The guard refused the e2e skill's own clock step, since `=>` reads as a redirect. It now reads shell syntax outside quotes only; inside single quotes the shell reads nothing, and a line break is still refused anywhere.
- **`wf tools` and `wf doctor` find the browser the kit runs**: Chrome, Ubuntu's `chromium-browser`, macOS's app, or `design.browser`, not only `chromium` on the PATH.
- **A setting of a few words refuses a word it does not take**: `app.kind`, `app.runner`, `design.source`, `release.notes`, and `testdata.untagged`. A typo such as `"Web"` silently ran as Tauri. The schema lists each one's words.
- **The log lists follow a moved log.** `docs.union`, `docs.history`, and `docs.written`, unless the project sets them, now name the logs where `logs.*` and `buildOrder.*` keep them, so a moved log keeps its merge by union and its checks. A moved log is named itself, so the docs beside it keep their own dates.
- **The synced docs' links follow the config.** A link to a log, the docs index, or `AGENTS.md` is written from the paths the config names, so a project that moves `docs.workflow` or a log gets links that work.
- **A question's Revisit trigger may name a date to come.** doc:check failed `Revisit when: 2027-02-01` as a date after today; the rest of the line's dates are still checked.
- **A Claude-only project is not told of OpenCode files.** `wf ai:sync` printed OpenCode counts where none were written.
- **OpenCode gets `/workflow-doctor`**: a skill whose description says it is run as `/<its name>` gets a command, as one run only by hand did. The board-feedback skill names its agent `feedback-reader`, as OpenCode does.
- **A new project with the release plugin gets the `release` scope**, which the release skill's prepare branch is named with.
- **`wf docs sync` no longer needs `release.changelog`**, which a project with `release.notes: "github"` may leave empty.
- **The editor's schema shows a retired key as retired**, not as an error.

Changes:

- **`board.show.analysisSamples` is retired.** No code read it. A config that sets it still loads, and it does nothing.

Docs:

- `ids.md` says a number counts on past its digits, and a chunk's lane is a chunk ID. `writing-docs.md` says a log's dates may not be after today, but for a Revisit trigger. `screen-runs.md` says a sample run asks for the trace. `ai-tools.md` lists each OpenCode command.

What a project does:

- **Every project**, `npx wf docs sync`, then `npx wf doc:check`.
- **A config with one of the five word settings misspelt** now stops with its name; write one of the words the error lists.

## v1.41.0: the team server and the guard hold what SECURITY.md promises

A read of the code against SECURITY.md and the design docs found the team server and the blind agents' guard doing less than the docs said (2026-12-07).

Fixes:

- **A team server keeps a page's own files to itself.** A client could fetch the files kept beside a page they see, such as `spec.json`, `team.json`, and `origin.json`, and read the team's repository, branch, commit, and session, the pull request, and every role with its people's names.
  - Now a page's file is served only as one of its pictures, `ask/<id>/p/<file>`, to a person who sees the page; the page itself is drawn for each person, as before.
  - A client's page is drawn without the team's roles, as an exported page is, so it has no Later picker. A member's page is unchanged.
- **A browser's write names the team server's Origin.** One with no Origin header passed as the server's own; now it is refused. The kit's own calls carry its token on routes that read no Origin, and the server on this machine is unchanged.
- **A published page is held to the kit's limits.** The team server took up to 60 blocks in each of 60 sections; now at most 60 in a page's sections, counted as the kit counts them, 20 in each list of details, each list and text within the kit's largest, each picture the page's own, and the whole page at most 4 MB, over twenty times the largest a real project has made. A launch page's details are checked as other blocks.
- **A page's spec is read and checked once per publish.** Each answer, status, and reply made the server read and check the whole spec again; now only a spec written since does.
- **Sign-in tries no longer hold up the team's changes.** One table counted both; past 5,000 keys every new one was refused, so about 240 addresses trying names could hold up every member's changes. Tries now have a table of their own, of 100,000 keys, about 4,500 addresses' worth a minute; a flood past that still makes a new sign-in wait a minute, but never a signed-in person's change.
- **`wf team serve` refuses plain HTTP.** Its sign-in cookie is `Secure`, so a `WF_TEAM_ORIGIN` that is not `https://` is refused at the start instead of failing at the first sign-in.
- **The code reviewer never reads the product plan.** Its prompt said so, but the guard let it read everything. Now the guard refuses its Read and Grep of the stories, flows, frames and their pictures, test-data specs, and `docs/research/`, and a Grep of a folder that holds them needs a glob or a type that leaves them out, such as `*.rs`. A Glob, which lists only names, is not limited. The plan's names match in any case, as a macOS volume opens them.
- **A glob that leaves files out is read as one.** A Grep `glob` that starts with `!`, such as `!*.lock`, is ripgrep's "leave these out", but the guard read it as "only these", so a blind agent's folder search with one reached secret files. It now counts every file the glob does not name.
- **The reviewer's web searches keep to its sources.** Only its fetches were held to `review.webDomains`; now a search names them in `allowed_domains` too, and one that names another host, or none, is refused.

Docs:

- SECURITY.md says what a team server receives (who asked a page, its pull request, the team's names), the `gh` calls with a team server, what `wf board` sends, the state folder's other names, and another app instance's run folder. It says the apt cache is saved by any run and kept to the pull request that saved it.
- The overview says the guard runs in Claude Code only, and `ask-blocks.md` says which blocks read files, and that only inside the project.

What a project does:

- **With a team server**, build its image again from this version and deploy it. Until then, a client can still read those files, and the server still serves plain HTTP.
  - A kept page past the new limits is no longer served, and the server's log names it with why: `<project>/<id> is not served: ...`. Build and publish it again from the kit.
- **With the review plugin**, nothing: the reviewer's prompt says how to search the web and the project's code, and the guard says why when it refuses. A Grep over the whole project in a review now names a glob or a type.
- **Every project**, `npx wf docs sync`, for the overview.

## v1.40.0: the list of questions closes, and what a project does to use the targeted and sample runs

Two things. On an ask page, the list of questions beside the page took a fifth of a wide window with no way to put it away. And v1.38.0 and v1.39.0 added two screen runs and left two things to each project: the trace a targeted run needs, and a first real run of each, since the kit's tests shoot no app (2026-12-06).

Features:

- **The list of questions closes.** A button at the left of an ask page's header, or B, hides the list beside the page, and the page takes its column. It opens the same way.
  - The choice is kept with the person's other settings, so every ask page opens as they left it; Reset settings opens it again.
  - The count in the header still opens the same list, closed or not. The button shows only where the list does: a wide window, on a page that has one.

What a project does:

- **To upgrade**, have the project's agent do these, in a chunk of their own or at the next chunk end. Each is done once.
- **1. Write the trace** in the project's `screens.scope` module, so `lists()` also gives `targeted` and `untraced`. `docs/design/screen-runs.md` in the kit has the contract.
  - Trace only when `lists()` is given `trace: true`; a light or deep run and an accept pass false.
  - For each changed file on the deep list that reaches screens in more than one place, find the changed part: in a stylesheet, the custom properties and class selectors in the changed lines; in a script, the exported names the changed lines sit in.
  - `targeted` is a map like `deep`, of the screens that use those parts, each with the files that put it there.
  - A file whose changed lines are in no named thing, such as a reset, an element selector, or a helper every export calls, goes in `untraced`, and its screens stay out of `targeted`. When unsure, untraced: a trace may leave a screen out, and the kit never clears one on its word.
  - Give the module's own tests a case for each: a changed class traced to its screens, and a file that cannot be traced.
- **2. Check the trace** on a real change to a shared file: `npx wf screens scope` prints a `Targeted:` line with fewer screens than `Deep:`, and `npx wf screens scope --names targeted` lists screens that do show the changed part.
- **3. Shoot one targeted run** at the next chunk end whose page offers it, and read its pictures. Then run `npx wf screens --deep` once and compare: a screen the deep run lists as changed that the targeted run left out is a hole in the trace. Mend the module, or put that file in `untraced`.
- **4. Shoot one sample run** the first time the deep list is over twice `screens.sample`: the screen-review skill's step 3 picks it. Check that its closing line matches what the pictures show, and that its accept left the other screens due.
- **5. Record what happened** in the project's efficiency log: how many screens each run took against the deep list, and anything the kit said that was wrong. A wrong word or a wrong list is a kit bug to report.
- **Freeorbit**: its module is `tools/design/screen-scope.mjs`, which reads imports by file and already follows named imports through re-exports; steps 1 to 5 are all to do. A project with no `screens.scope` skips 1 to 3.

## v1.39.0: a sample screen run, a short list the agent picks

Before a deep run of hundreds of screens there was no way to look at a few and see whether the change moved anything. The design is `docs/design/screen-runs.md` (2026-12-06).

Features:

- **`wf screens --sample @<file>`** shoots a short list from the deep list. The file is one screen a line under `#` lines that say why; the agent writes it, and the kit checks it: at most `screens.sample` screens, 24 by default, each on the deep list.
- **`wf choose screens --sample @<file>`** adds a Sample row to the choice page, with the pick and its reasons in a table under the runs. The page never recommends it.
- **The run says what it found**: no sampled screen changed and how many were not shot, or that some changed and which wider run to make before accepting.
- **The screen-review skill** picks a sample before the page when the deep list is over twice the cap.

Decisions:

- **A sample is a look, not the review.** Its accept marks the screens it shot, is not the chunk end's run, and clears no deferral; the screens it left stay due.
- **A sample is its own list.** It takes no `--area`, does not shoot over a light, targeted, or deep run not yet accepted, and keeps no time as a measure. One with a screen that was not shot says nothing about the change.
- **`wf choose <point>`** refuses words a point does not take, where before it dropped them.
- **`wf choose` calls no model.** The pick is the agent's, in a file a person can read.

`screens.sample` is a new setting with a default; no change to a project's files. A first real sample run is still to shoot in each project: v1.40.0 has the steps.

## v1.38.0: a targeted screen run, for a project whose scope module traces a change

Between a light run and a deep one there was nothing: one changed rule in a shared file listed every screen that shows the file. The design is `docs/design/screen-runs.md` (2026-12-06).

Features:

- **`wf screens --targeted`** shoots the light list and the deep screens the changed part of a shared file reaches. It is a chunk-end run like the other two: it waits for the code review, shows as `screens.runs.review` says, and its accept clears a deferral.
- **A project's module says which.** `lists()` in `screens.scope` may also give `targeted`, a map like `deep`, and `untraced`, the changed files it could not narrow. A screen is taken only when the module's own lists have it as due. `lists()` is given `trace`, true when the kit will read the two, so a module traces nothing for a light or deep run or an accept.
- **The choice page** offers Targeted when the list is shorter than the deep one, and recommends it in place of a deep run that shared code alone asks for. With an untraced file it names the file and recommends deep.
- **`wf screens scope`** prints the targeted list's count, what it leaves, and the untraced files; `--names targeted` lists its screens.

Decisions:

- **A run marks what it shot.** The screens a targeted run leaves stay due for a deep run; none is cleared on a trace's word.

To use it, a project's scope module gives the two lists; until it does, nothing changes, and `--targeted` says what is missing. No change to a project's files. v1.40.0 has the steps for writing the trace.

## v1.37.0: the screen review's choice page says what shared code is, and how long a run takes

A project's page offered Light with 0 screens, Deep with 419 at "about 21 min", and Defer: nothing between, one count for all shared code, and a time that was 3 seconds a screen whatever the run (2026-12-06). The design, with two more runs proposed, is `docs/design/screen-runs.md`.

- **A light run with no screens is not offered.** The page says there is none, where before it showed a row that would shoot nothing.
- **Shared code is two counts**, each with its files: "Every screen shows it", such as a shell or the tokens, and "Several places import it", whose screens are a shorter list. `wf screens scope` prints both, and how many screens each file of the second kind reaches, the widest first.
- **Times are measured.** A light or deep run of ten screens or more, taking Default alone and shooting every screen, keeps its seconds a screen in `.cache/screens/times.json`. The page and `scope` reckon from the last one on this computer; until there is one, each time says it is a guess.
- **`wf screens scope`** no longer prints `reached through:`; the two lines above name the same files.
- **Not changed**: which screens are due, what a run shoots, and what an accept marks.
- **Commit messages in sections.** A commit or pull request body that mixes kinds groups its bullets under a fixed list of labels, in a set order, so a reader sees how the change divides: `Breaking:`, `Decisions:`, `Features:`, `Changes:`, `Security:`, `Performance:`, `Fixes:`, `Refactors:`, `Tests:`, `Docs:`, `Tooling:`, and `Other:`.
  - A body of one kind stays a plain list, and a topic that fits two labels goes under the earlier one. The `commit` skill's `message-format.md` has the rule.

No change to a project's files. `.cache` is already ignored. Commits already made keep their form.

## v1.36.2: an ask page built again keeps the replies under its questions

v1.36.1 carried a person's answers to a page built again, but not their reply to the agent's reply under a question: the agent's replies were dropped with the page before, so a reply had nothing left to answer (2026-12-05).

- **The agent's replies stay** under each question the page still asks, by its id; those under a question that is gone go with it. Before, a changed page dropped them all.
- **The person's reply comes along** with their answers, in a draft, in the answers last sent, and in a team server's shared answers.
- **For the same people only**: a page built again for other people than before (another `for`), or with replies turned off, keeps none of the agent's replies, on this machine, in an export, and on a team server. A person's reply is carried only under a question whose replies were kept, so none is sent unseen.
- **Not changed**: the asks for more and the agent's answers to them still go on a changed page, with any option they added; an option to keep is written in the spec.

No change to a project's files.

## v1.36.1: an ask page built again keeps the answers not yet sent

A person who asked for more on an ask page lost every answer they had picked when the agent answered by building the page again: the draft was kept under the page's hash, so the newer page started empty, though its notice said the answers were kept (2026-12-05).

- **A page built again** starts from the draft of the page before it, kept to what it still asks: an answer stays where its question is still there and still takes it, and an option, a row, or a field that is gone drops only itself. The page says so, with Discard. With no draft, as after a Send, it starts from the answers last sent.
  - A question whose id changed is a new question, and starts empty. A reply to the agent's reply is not carried.
  - An exported page carries no draft from another page.
- **On a team server**, a page published again with other questions starts from the shared answers it still asks, each with who gave it, checked as a save is. A page published for other people than before (another `for`) starts empty, so what the team answered among itself does not reach a client.
- **Inside the kit**: the team server's publish step is its own file, `lib/team/publish.mjs`.

No change to a project's files.

## v1.36.0: a Rust build cache, saved on main

A check group's Rust job compiled every dependency on each run: on one Tauri project, 3 min 15 s of a 5 min 39 s job, 78% of it third-party crates (2026-12-03).

- **`cache: ["cargo"]`** on a group in `github.check.groups` keeps that group's Rust build with `Swatinem/rust-cache`, pinned by commit, after the group's packages and setup and before its steps. Each group's job keys its own cache. It is for a Cargo workspace at the project's root.
- **Saved on the base branch**: with a cache in any group, the check workflow also runs on each push to `design.base`, where every group and each quick step in it runs, `paths` or not, and the caches are saved. A pull request only reads them. Each push is its own concurrency group, so none cancels another; a newer push to a pull request still cancels that pull request's run.
- **Cost**: every merge runs the check once more on the base branch, which checks the merged code and costs Actions minutes on a private repository. An `aptCache` is then saved there too, and serves each pull request.
- **Refused**: a cache the kit does not know; with a cache, a `design.base` a push trigger would read as more than one branch; and a cargo cache with no `Cargo.toml` at the project's root.
- **Upgrading**: nothing changes unless a group sets `cache`. To use it, add `"cache": ["cargo"]` to each Rust group in `github.check.groups`, run `npx wf github sync`, and merge; the first push to the base saves the caches, and pull requests after it read them.

## v1.35.0: a change to the check's setup runs its steps

A pull request that changed only the config or the check workflow ran every group's job, as v1.34.0 meant, but `wf check` inside each job matched its steps' `paths` against the files alone and skipped them all, so the run that should prove the groups' setup tested nothing in them and passed (2026-12-03).

- **Every step for the setup**: a change to `.workflow/config.json`, the check workflow, the root `package.json`, or a lockfile runs each step with `paths`, in `wf check` on a branch and in each group's job, from the one list the changes job reads. `wf check` names the file it ran a step for.
- **Node in a job**: `docs/workflow/branches.md` says where a setup line puts another Node: a folder of its own, added to `$GITHUB_PATH`, not over the runner's.
- **Upgrading**: pin the tag. Nothing in a project changes, and `check.yml` does not drift.

## v1.34.0: fast, parallel pull-request checks

The check workflow ran every step in one job, one after another, so a large pull request took ten minutes, and a step that hung showed nothing for twenty more (2026-12-03).

- **Groups**: a step in `check.steps` names its `group`; a step with none runs in `rest`. The check workflow then runs a job for each group, side by side, and a last job named `check`, the one the ruleset requires, passes only when every group did. A project with no groups keeps its one job, unchanged.
- **Untouched groups skip**: a group whose quick steps all have `paths` waits on a first job that lists what the pull request changes, and skips before its setup when none match, so a docs-only pull request runs only the groups with no `paths`. `check` passes such a skip and fails any other.
  - A change to the config, the workflow, `package.json`, or a lockfile runs every group.
- **What changed, read whole**: `wf check` and the changes job list a name git would quote as it is, and a moved file at both its paths, where before a name past ASCII or a move out of a folder could miss its step.
  - On a pull request in CI, `wf check` compares the merge commit with its base, so a group's job reads two commits.
- **A group's own setup**: `github.check.groups.<name>` holds `setup`, `apt` (system packages, with service restarts held off), `aptCache` (keeps their downloads, keyed on the runner's image and the list; off by default, since it saves only the download), and `timeout`.
- **Time limits and pushes**: with groups, each job stops after `github.check.timeout` minutes, 20 by default, and a newer push cancels the run still going.
- **`wf check`**: `--group <name>` runs one group, and `--list-groups` names each with how long its steps took last. In CI, each step's output shows as it runs, after the step's name, so a step that hangs names itself. `--help` prints the usage, and a flag it does not take is refused.
- **`wf doctor`** warns of a hand-written `check.yml` while `github.checkWorkflow` is off, and fails when the kit's has drifted from the config.
- **Refused now**: a config key named `__proto__`, `constructor`, or `prototype`, anywhere, which could slip settings past the kit's checks; a check command or setup line holding a line break, which could add a key to a workflow; and a check group of only slow steps.
- **Not changed**: a project with no groups keeps its one job as it was, with no time limit and no cancelling, so its `check.yml` does not drift. One group, even `rest` alone in `github.check.groups`, gives it both.

### Moving a hand-written check workflow onto groups

A project that wrote its own parallel `check.yml`, with a script that runs one group of its steps, does these in one commit:

1. **Groups.** Give each step in `check.steps` the group its script named, as `"group": "web"`. Leave the steps the script ran in its catch-all group with none: they run in `rest`.
2. **Setup.** Move what only one job installed into `github.check.groups.<name>`: system packages into `apt` (with `aptCache: true` to keep a cache of them, as before), other shell steps into `setup`, and a longer time limit into `timeout`. Shared setup, such as the package install, stays in `github.check.setup`.
3. **The files.** Delete the hand-written `check.yml`, the group script and its test, and an install script's cache handling if only the workflow used it. Turn `github.checkWorkflow` on and run `npx wf github sync`.
4. **Check.** Run `npx wf check --list-groups`, `npx wf github check`, and `npx wf doctor`. The required check is still `check`, so the ruleset does not change. A decision that recorded the hand-written workflow is superseded.

## v1.33.0: standards for each language, and the database's kept current

The code standards were one set for every language, and a database's conventions were copied into a project once, so a kit fix never reached it (2026-12-03).

- **A rubric for each language**: Rust, TypeScript (with JavaScript, on Node or in the browser), React, Python, and Bicep, each with rules that sharpen the generic ones, in a section for each review pass, with a project part of its own.
- **Which languages**: `review.languages` names each with the globs of its files; `npx wf docs languages` suggests them, and `wf docs sync` writes each rubric into `docs/workflow/languages/`.
- **Reviews that cover several languages**: still three passes, by concern, since a value crosses from one language to another. The scan's new `Language rubrics:` line names the rubrics the scope touches, `languages.txt` lists the files each covers, and each pass reads only its own section of those. A finding cites the most specific rule, once.
- **The database's conventions**: `review.dataEngines` names the project's databases, and `wf docs sync` writes their conventions into `data-standards.md` under The database's own, from the kit's `docs/data-engines/`, at every sync. Sync refuses while a project part repeats a rule the kit's text holds, naming it.
- **Safer sync**: `wf docs sync` and `wf doc:check` refuse a doc path that leads out of the project through a link, where before they read and wrote through it.
- **The generic rules** lost their language names: CS-TEST's tools, CS-TYPES's `types.rs`, and CS-FUNC's React note are in the language rubrics now. No rule ID changed.

### Upgrading a project

A project's agent does these in order, in one commit, after pinning `v1.33.0`:

1. **Languages.** Run `npx wf docs languages`. Narrow each language's globs to the folders that hold its code, such as `["crates/**/*.rs", "apps/desktop/src-tauri/**/*.rs"]`, and set them as `review.languages` in `.workflow/config.json`. Leave out a language the project has no code in.
2. **Databases.** Set `review.dataEngines` to the database whose conventions sit in the `wf:local data` part of `docs/workflow/data-standards.md`, such as `["postgres"]` or `["sqlite"]`.
3. **The data part.** In that part, delete each rule the kit now holds, such as `PG-IDENTITY` or `SQLITE-FK`, and the engine's heading and opening line. Keep the project's own: its `**Table names.**` choice, a note on how it reaches the database, and any rule it added.
   - A kit rule the project had changed stays in the part under a new ID of the project's, such as `PG-OURS-KEY`, with why.
4. **Sync.** Run `npx wf docs sync`. It writes `docs/workflow/languages/` and the database's conventions; if it refuses on a repeated rule, step 3 missed that one.
5. **Language rules already written down.** A rule in the project's parts of `code-standards.md` that holds for one language only moves to that language's project part, under its prefix (RS-, TS-, REACT-, PY-, BICEP-), keeping its date.
6. **Check.** Run `npx wf doc:check` and `npx wf doctor`. The next review's scan prints the `Language rubrics:` line.

## v1.32.0: proposed rules on the test-data review page

`wf testdata review` left out every rule still marked `new`, so a first draft's page, where every rule is new, showed none to review (2026-12-03).

- **The review page** holds proposed rules beside the accepted ones, on the owner's page and the team's: the review is where they are accepted. A refresh's new rule is marked New; a first draft's are all new, so none is marked.
- **A proposed edit** (Accepted `edit`) shows in place of the words it would change, as "Change to: … (now: …)", or "Remove (why): …", where before the old words were shown for a Fine.
- **After the send**, the design-test-data skill gives each proposed row answered Fine the day in Accepted, a first draft's included, as `wf testdata drop --from` applies each Drop.
- Nothing to change in a project. A first draft's review built by hand from the rule tables can be built again with `npx wf testdata review <area> | npx wf ask page -`.

## v1.31.0: pictures taken with reduced motion

A screen picture is taken about half a second after the page settles, which can catch a row rising or a shimmer moving, so an app with motion showed *app changed* on every run (2026-12-03).

- **Screen runs**: a web app's Chromium makes its pages read `prefers-reduced-motion: reduce` (`--force-prefers-reduced-motion`) in every kind of run, by `screens.reducedMotion`, on by default.
- **`wf app start`**: a person trying the app keeps its motion; `--reduced-motion` or `--motion` chooses for one start, over `app.web.reducedMotion`, off by default.
- **Design renders**: `wf design render`, its check, and `annotate` picture every frame with reduced motion.
- **What a project does**: honour `prefers-reduced-motion: reduce` in its CSS, turning its moves off under the media query. An app that detects the kit's headless browser to stop its motion can drop that code. A desktop (Tauri) app's pictures follow the desktop's own motion setting.

## v1.30.0: a worktree reads the main checkout's .env

Git gives a new worktree no copy of an ignored `.env`, so a session in a worktree found no `WF_TEAM_TOKEN` and kept its ask page on this machine, where nobody else could answer it (2026-12-02).

- **The token in a worktree**: when the environment has no token and the worktree's own `.env` does not hold it, `wf ask` and `wf board` read the main checkout's `.env`, under the same rules: git must ignore it there and not track it. The main checkout's config must name the same team server and variable (or, for the board, the same variable), so a branch checked out in a worktree cannot send the main checkout's token somewhere else.
- Nothing to change in a project. A page built `--local` for want of a token goes to the team server when built again without `--local`, its answers kept.

## v1.29.0: the data model's queries, lifecycle, and chunk-end check

The data-model page showed tables and links, but not how the app reads them, what a delete takes with it, or whether the migration written at the end is the one approved (2026-12-02, phase 3).

- **How the app reads it**: a model's `queries`, each with the story it serves, what it reads, and its SQL. Read from migrations, SQLite explains each (EXPLAIN QUERY PLAN, which runs nothing, under an authorizer that allows only reading); a query that reads a whole table, by its name or its alias, is a warning, and the page recommends a change for it. "Show its tables" narrows the diagram to what it reads.
- **What a delete takes**: each table's delete, through its links' ON DELETE: the rows it takes with it, cascade after cascade, and the rows that unlink from or refuse any row it reaches; with `personal`, the columns holding personal data, and `kept`, how long each table is kept. Personal data with no word on how long it is kept is said. The template asks whether each table's lifecycle is right.
- **At chunk end**, `npx wf ask model-check <id>`, or `--chunk <chunk>`, runs the migrations as they are now and fails on each difference from the approved model: a table, a column, or a foreign key nobody approved, a shape, a target, or an ON DELETE other than the model's or the person's answer, and a one-or-many other than the answer. `wf done chunk` runs it.
- **Safer still**: the pragmas that move SQLite's temporary storage to a folder are refused, and temporary tables stay in memory. The Markdown export escapes the agent's words and fences its SQL.
- Nothing to change in a project.

## v1.28.0: a data model on an ask page

An agent asking about a data model had boxes and arrows to show, no columns, keys, or what a delete does, so a wrong link or a bad delete rule was easy to miss (2026-12-02).

- **An `erd` block** draws tables as cards of their columns, keys marked, with crow's-foot links: from tables the spec lists, or **from the project's SQLite migrations**, run in memory (`migrations`), with the change shown (`proposed`, or `sql`): each table, column, and index added, changed, or dropped is marked. All tables, only the changes, or one table and its links; a click opens a table whole, with its notes, indexes, and sample rows. Export as SVG, Mermaid, or Markdown.
- **The kit's checks** on the model: no primary key, a foreign key with no index or that can be empty, dropped data, a type change, a likely rename, and a delete a new link refuses. The agent is told when it builds the page, and the page shows them.
- **The `datamodel` template** shows the model and the migration, then asks how each new link relates, what a delete does, each changed table, its own questions, and the model as a whole, each recommending what the model says. **Comment** on a table or a column from the diagram writes in the model question's note, and the card shows a mark.
- **Read safely**: only `.sql` files in folders inside the project, run in memory, once a page, in a process of their own that is stopped after 15 seconds. An authorizer refuses ATTACH, VACUUM INTO, recursion, big blobs, and extensions, so a migration can reach no file. A model from migrations is held to the page's limits, so the team server takes it. A rename shows as one, not as data lost; a foreign key of several columns is drawn from its first; a full-text index's tables are left out.
- Reading migrations needs `node:sqlite` with its authorizer, in Node 24 or later; on another Node, or another database, the spec lists its tables.
- Nothing to change in a project.

## v1.27.0: the disk check cleans each time, and old cargo build units go whole

Cargo 1.100 keeps each build unit's run, out, and fingerprint together in `target/debug/build/<crate>/<hash>/`, and leaves `target/debug/deps` empty, so the stale step removed nothing while 19 GB of old units sat there. And the check cleaned only below 10 GB free, so getting it to clean meant `npx wf disk 10000` (Freeorbit, 2026-12-01).

- **`npx wf disk` cleans each time it runs.** `disk.minimumGb` is 0 by default; a number there, or as the argument, cleans only below that much free, as before.
- **Old build output goes before incremental data, and incremental data only when space is short**, since the next build is slower without it: below the minimum, or with none, below `disk.incrementalBelowGb` (10 GB). Old build output is now step 2, and incremental data step 3.
- **The `disk-check` skill no longer runs at chunk start or before each Rust build**, only before a large download, when a build runs out of space, or when asked.
- **Step 2 removes whole build units** matching `disk.stale.units`, once a unit's newest file is older than `disk.stale.days`, so no unit keeps a fingerprint without its outputs. The default matches `target/debug/build/*/<16-character hash>` and its release twin. Loose files go from `disk.stale.files` as before (`target/debug/deps` and `target/release/deps`); `disk.stale.dirs`, its old name, still counts. It now skips a folder git does not ignore, as the other steps do.
- **Untouched means not read or written** for `disk.stale.days`: cargo reads a unit it reuses without writing it, and with relatime, the usual Linux mount, a read moves a file's access time once a day, so a dependency still linked stays.
- **A unit pattern stays inside the project**: one that is absolute, has a `.` or `..` part, or starts with a wildcard is refused, and its base folder must be one git ignores. A build that starts during the check keeps its units.
- A running build now gives exit code 1 even with room to spare, since the check no longer stops before it.
- Nothing to change in a project. One that set `disk.minimumGb` keeps its minimum; to clean each time, take it out or set 0. One that set `disk.stale.dirs` to `[]` to turn the old-build step off sets `disk.stale.units` and `disk.stale.files` to `[]` too.

## v1.26.0: archive every answered ask at once

The inbox archived one ask at a time, so clearing a week of answered asks meant a click each (2026-12-01).

- **Archive answered (N)**, beside the inbox's filters, archives every answered ask in the project, session, and Asked by filters chosen, in one request, whether Show answered is on or not. One Undo brings them all back.
- An ask asked again since the inbox showed it, or one an agent now waits on, stays; the bar says how many stayed and why. On a team server, as with one ask, only the team archives; each ask counts toward the person's 120 changes a minute, and each archive and restore is in the team's log, which until now had none.
- Undo takes back only the archive it made, not one a teammate made since of the page asked again.
- Nothing to change in a project.

## v1.25.0: the logs keep only what is read back

Freeorbit's logs held a great deal nobody read again: each area's History, Map, and Why this order, a chunks-done Detail that retold the build, and 854 verified and superseded review findings. The owner chose to cut them, and the rules that write them, in the kit (2026-11-26).

- **An area's build-order file holds only its chunk notes**, `### <chunk>` under `## Chunk notes`. History, Map, and Why this order are gone from `AGENTS.md`, `build-order.md`, `wf init`'s starter file, the docs index row, and the chunk panel, which no longer shows the area log's lines. The release skill no longer adds a history line, and the test-data skill replaces the Build cell instead.
- **An Areas Build cell is one line**: its step word and date, then what is in progress and what is next. It is replaced, not added to.
- **At chunk end**, a row moved to chunks-done gets a Detail of only its date and pull request, such as `Built 2026-11-26, #297`, and its chunk note shrinks to one line.
- **The review ledger drops a finding set to verified or superseded**, row and details; git history has it. The closed file's intro keeps `Highest IDs used, so none is used again: ARCH-014, ..., E2E-051, ...`, so `add` never gives an ID twice. **`npx wf ledger prune`** does the same for a ledger that kept them.
- **A finding prefix with a digit**, such as `E2E-`, is seen by `wf ledger check` and `set`. Before, `check` passed over every E2E row, so it may now report one with no details.
- **To upgrade**, after `npx wf docs sync`, have the project's agent trim its own repo, as Freeorbit did in its PR 297:
  - Delete the History, Map, and Why this order sections from each file in `docs/log/build-order/`, keeping the Chunk notes; shrink a done chunk's note to one line.
  - Run `npx wf ledger prune`, take verified and superseded out of the closed file's Statuses line, and fix any row `npx wf ledger check` reports, such as an `E2E-` row with no details. `prune` keeps a row it cannot read, and details whose row says another status, and names each.
  - Shorten each chunks-done Detail to the date built and its pull request.
  - Shorten each Areas Build cell to one line: what is in progress and what is next.
  - Freeorbit has done all four and needs only the kit bump, though `check` now reports its `E2E-002` row, which has no details. Atlas NX does all four.

## v1.24.1: a shared ask-pages server whose kit was removed is started again

The shared ask-pages server on port 8765 kept running after the worktree it was started from was removed, with its `node_modules`. It still answered as the same kit version, so every later `wf ask page` reused it, and every page and the inbox failed with ENOENT on the kit's `lib/ask/browser/style` until `wf view stop` and `wf view serve` (Freeorbit, from an Atlas NX worktree, 2026-11-25).

- **The server says its kit's folder** in its `/__hub` record. A start that finds one whose folder is gone stops it with the kept token, as it does one from an older kit, and starts one on its own kit, with the same token, so pages already open can still send.
- **A server from v1.24.0 or before**, at the same version, is judged by its front page, which reads the kit's styles: when that fails, it is started again the same way.
- Nothing to change in a project.

## v1.24.0: where an ask came from

On a team server, a page said its repository, branch, and an agent session's id, but not whose work raised it, so a teammate could not tell gimyong's ask from andox's (2026-11-25).

- **Asked by**, on each page and inbox line: the member whose kit published it, stamped by the server from their token. The inbox filters by it, Me among them, and groups by who asked, by branch, or by session.
- **The work it came from**, linked from the page's header: the branch, the commit it was built at, and the branch's pull request with its state, which the kit reads with `gh` when it publishes, when `wf ask wait` starts, and on `npx wf question inbox`. When the pull request merges or closes, the page says so and the inbox line is struck through.
- **Whose agent waits**: "gimyong's agent waiting · 25 min", and on the team server the agents that have waited longest come first.
- **Other open asks from the same branch** are named on the page, to answer as one batch.
- **The asker's card**, from their name: their role, their other open asks, and Message them, which starts a line to them under the question.
- **The asker is told** when someone else sends their ask, on the page and, with notifications on, from the inbox.
- **A client** sees who asked a page, not the team's repository, branch, commit, pull request, or whose agent waits; a page from `wf ask export` leaves them out too. A page on this machine alone keeps its "Asked from" line.
- Nothing to change in a project. Pages built before this say who asked once they are published again; `gh`, signed in, gives the pull request, and without it a page has none.

## v1.23.0: working together on a team server's ask page

Two people answering one page on the team server each saw only their own answers, and neither saw the other's until they reloaded (2026-11-25).

- **One shared answer per question**, saved for everyone as it is made and shown on every open page at once; the last one wins, and the question says who gave it and when. Reloading keeps it: the answers are the server's, not the browser's. Saving never wakes the agent's wait; **any member's Send** does, and says who sent it, in `wf ask answers` (`sent by`, and who gave each answer) and in the inbox.
- **Who is on the page**: a round per person in the header, with where they are and whether they type; their initials on that question. Click one to follow them.
- **Changed under you**: when someone changes an answer you are writing, your words stay and the question says so, with Use theirs and Keep mine.
- **Under each question**: Assign to a person (the team's; their inbox marks it, and whoever assigned it is told when someone else answers it), Discuss, with `@name` to tell that person, and Link, a link to the question.
- **Mark my part done**, with who is done and who is still to go, and **What happened** in the ⋯ menu.
- Off a team server, nothing changes. Nothing to change in a project; a page answered on v1.22 or before starts from the answers last sent.

## v1.22.1: Show password on the team server's pages

A password typed on the join page reached the field two characters short, likely through a keyboard's dead key (on many Linux layouts, `^` then `9` makes one character, `⁹`), and nothing on the page showed it (2026-11-24).

- **Show password**, on the join page, the sign-in page, and the account page's new-token form, shows every password field as text, so a person sees what it holds before pressing Join or Sign in.
- Nothing to change in a project.

## v1.22.0: team sign-in by password, from any browser

The team server's invite link signed in the one browser it was opened in, so a person could not open an ask page from another browser, or this one after its cookie was cleared, without a new link.

- **The invite link sets a password.** The person chooses one, at least 12 characters, and presses Join. A member is shown their kit's token, once.
- **Sign in from any browser** with your name and password. A page asked for while signed out shows the sign-in in its place, and goes on to the page. Each browser has a session of its own, for 30 days, at most 10 a person.
- **The account page**, `/__team/account`, signs this browser out, or every browser of yours, or makes a new kit token with your password, which stops the one before and signs your other browsers out.
- **A forgotten password** is a new invite link for the same name, which signs every browser of theirs out.
- **Kept safely**: passwords as scrypt with a salt of their own, sessions as SHA-256; sign-in tries are limited for each address and each name, failed ones are logged, and a sign-in in flight when a new password is set does not outlast it. `SECURITY.md` says so.
- **To upgrade:** send each person invited on v1.20 or v1.21 a new invite link to set a password. Their kit token keeps working until they use it; the link then shows a new one, which replaces it. Their browser's old cookie no longer signs in, and the server clears it.

## v1.21.0: one page can stay off the team server

With `teamServer` set, every page was published, so a page meant only for this machine, such as one built to export for the client, meant setting the config aside while building it (Atlas NX, 2026-11-24).

- **`wf ask page <spec> --local`** builds and serves the page on this machine alone, as with no team server, and needs no token. The spec's `"local": true` does the same each time the page is built.
- **The page remembers it**: `wait`, `more`, `reply`, `live`, `open`, and `record` stay on this machine for it, and `record` says how to send its open questions with `wf question publish`. Built again without `--local` or `local`, it goes to the team server as the same page: where a page lives is not part of its hash, so its answers and replies stay. A copy already on the team server stays there, and the build says so.
- **The team token is read from `.env` too**, as the board's is: the environment first, then a `.env` at the project's root that git ignores and does not track. Before, only the environment was read, so a token in `.env` was not found.
- Nothing to change in a project.

## v1.20.1: the team server's health probe answers at any Host

The team server answered only its public address as Host, its health probe too, so a host's probe, which reaches the replica by its own address, got 403 and the server never became ready. Atlas NX worked around it with a Host header on each probe (2026-11-24).

- **`GET /__team/health` (or `HEAD`) answers at any Host**, and says only `{ "ok": true }`. Every other request still keeps to `WF_TEAM_ORIGIN`.
- **A probe needs no Host header** now; one set as a workaround can stay or go.

## v1.20.0: a team server for ask pages

A team working apart saw a teammate's open questions only once their PR merged, and answered in another PR; the client was sent the page by email. A team server shares the ask pages: the team and the client answer them in one place, from anywhere. It is optional: a project without it works alone, as before. The design, and the steps to deploy it, are in `docs/design/team-server.md`.

- **`wf team serve`** is the ask-pages server behind a sign-in, run on a host as a container (`templates/team-server/Dockerfile`), with its state on a volume. People sign in by a link that works once: `wf team invite <name> --role <role>`, or `--client` for a client's link that ends after 30 days. `wf team revoke` takes access away. `SECURITY.md` says what it promises.
- **`teamServer` in `.workflow/config.json`** turns it on for a project: `url`, `project`, and `tokenEnv` (`WF_TEAM_TOKEN`), the variable that holds your token from your link. Then `wf ask page` publishes there, in place of the local server, `wait` waits on it and keeps a copy of the answers here, and `more`, `reply`, `live`, and `open` use it.
- **A page's `for`** names who it is for: roles, `client`, or people. A client sees only the pages for them. Several people's answers to one page are kept each as their own, with who gave them.
- **Questions left for later** go to the server too, from `wf ask record`, for their role to answer before the branch merges. `wf question pull` notes the answers under their rows, `wf question publish <Q-ID>` sends one that could not be, and `wf question inbox` lists what waits on you.
- **To use it:** deploy the server (the design's Deploying steps), invite the team, then set `teamServer` in the project's config. Nothing changes until then.

## v1.19.0: the page draws Markdown whole

The agent's replies on an ask page, and a `text` block, showed much of their Markdown as written: a word like `ask_more_test` came out in italics, and tables, links, quotes, `####` headings, nested lists, and code under a list item did not show as such.

- **The page parses the Markdown as it draws it**, with a parser of the kit's own that it shares with the kit's checks (`lib/ask/browser/markdown.js`). It reads headings to `######`, nested lists holding paragraphs and code, `>` quotes, `---` rules, tables, `~~struck~~`, `~~~` fences, and links. A link goes only to an `https:` or `mailto:` address, opens in a new tab, and shows where it goes; any other link, and a picture, shows as its words. A `_` inside a word stays a `_`. The page still builds every part as an element, never from HTML.
- **A text block is kept as Markdown** in the spec, no longer as parsed nodes, so a page built before shows the new drawing once opened again, and replies kept from v1.18.0 do too.
- **`wf ask more` refuses Markdown that came through the shell as one line**, its line breaks as `\n`, and says to pass it with `--md -` and a heredoc, or `--md <file>`. It warns of a code fence left open.
- **This change log** moved out of the README into `CHANGELOG.md`, which the package ships.
- **Building a page again** after the upgrade gives it a new hash, as its text blocks are kept another way: answers to it start again, as with any changed page.

## v1.18.0: a note can be the answer, and the person can ask for more

Two changes to ask pages. Nothing in a project's files changes; agents follow the `ask-page` skill's new step.

- **A note alone answers a question.** A question with a note and nothing picked is counted as answered, so Send no longer asks what it goes as, and the receipt shows the note as the answer. The agent reads `the note is the answer; no option was picked`, and the answers JSON lists such questions in `inNote`. A note opens no follow-up, and `wf ask record` writes no decision for it. A grid, a sort, edits, or a form with something placed stays open, as before.
- **Ask for more.** Each question has Ask for more (key A), and the header Explain this page: the person picks a suggestion or writes what would help, or proposes an option, and goes on answering. `wf ask wait` wakes the agent once for each ask; the agent answers in place with `npx wf ask more <id> <question | --page>` and `--md` (Markdown, code in fences), `--blocks`, or `--option`, then waits again. An option it adds can be picked, and is checked as the spec's own. `off: ["more"]` turns asking off; details written at build still show.
- **Details at build.** A question, a template's item, and the spec take `more`: blocks the page folds under the question as Details, or shows under Explain this page.
- **A `code` block** shows lines of a project file (`file`, `lines`, `mark`), read when the page is built, or code inline. It never reads `.git`, env files, keys, or a link out of the project. A text block's fenced code may name its language and first line, ```` ```ts:42 ````, and code shows with line numbers and Copy.
- **The shared server takes the asks**, so it must be this kit's: `wf ask page` replaces one an older kit started, as on any upgrade. An older server left running answers Ask for more with an error, which the page shows.

## v1.17.0: a live holder keeps its lock

A lock the app starts share was taken over after two minutes whatever its holder was doing, so two scenario builds could share one data path, and a server that took a request and never answered held a start for minutes.

- **A holder still working keeps its lock**, however long that takes: a thread of its own refreshes the lock every 5 seconds, also while a hook's synchronous build runs, and a lock that cannot be refreshed is not given. A killed holder's lock is still taken over once two minutes old, also when a build it started runs on, so stop that build too. One whose process is there but quiet, as just after the computer slept, gets 15 seconds first.
- **Waits are for each holder, and not for time asleep**: up to 30 minutes for `lockSeenData()` and two and a half for a shared server, where they were 2 and 1 in all. A wait over 10 seconds says so, though `wf screens` shows that only when the start fails. A holder that hangs keeps the lock: the message names its pid, to stop.
- **A server has a time to answer.** One that listens and is slow is waited for, about 90 seconds in all, and never stopped or started beside; one not there has 30 seconds to come up, as before. A first compile over 90 seconds now fails the start.
- **A debug port that takes a connection and does not answer** is refused, as one that answers is.
- **`wf disk` leaves `/tmp/<app>-agent`** while a start builds its data there.
- **An older kit in another worktree** sees a beating lock as held, but its own lock does not beat, so it is still taken over after two minutes. Upgrade every worktree.

## v1.16.0: the app starts' lock holds one at a time

The locks parallel app starts share had the race v1.15.0 fixed in the screen record's: the shared servers' and the shared data path's, which hooks take with `lockSeenData()`.

- **Waiters on a stale lock take it over one at a time.** Before, two could both take it and start or build at once.
- **A release frees only its own lock**, however often it is called. Before, a holder that was taken over removed the next one's.
- **The waits and ages are as they were**: a lock over two minutes old is taken over, also from a holder still working, so a scenario that builds for longer, or a server that takes the request and never answers, can still overlap with the next.
- **What is in a lock's place is handled more carefully.** A lock folder that holds other files is no longer deleted; the message names it, to remove by hand. A link goes by its own age and is removed as itself, also one that points nowhere.
- **The folders the locks are in are refused** when they are a link or another account's, as the run's folder is: `/tmp/<app>-agent-locks` and `/tmp/<app>-agent`.
- **The screen record's lock shares the same code.** A stray file in its place is now cleared once a minute old.
- **Upgrade every worktree**: one on an older kit still removes whatever lock is there.

## v1.15.0: a left-out screen stays due across branches, and the record's lock holds

Two bugs in the screen review's shared record, found by v1.14.0's security review, and one in its snapshots, found by CI.

- **A screen left out of an accept stays due** until an accept takes its Default. It is no longer cleared by a branch that does not list it or cannot reach it, by an accept that leaves it out again, or by one of only its Narrow or Stress pictures. An accept that takes its Default still clears it, on any branch. A deleted screen's name stays in the record and is due nowhere.
- **An accept keeps what landed while it worked**: another worktree's accept or held screen, a deferral, or a newer run, which it refuses to delete.
- **The record's lock is taken over only once a minute old**, by one waiter at a time. Before, any waiter took it after about 10 seconds, so two worktrees could write at once and lose an accept.
- **A snapshot holds an edit made in the second the index was written.** A run shot with uncommitted changes missed such an edit when it kept the file's size, and was marked as if at a clean HEAD.
- **A wait can be longer.** After a `wf screens --accept` or `--defer` was killed while writing, the next one waits up to a minute, and says so. If it gives up, after 70 seconds, it has written nothing: run it again.
- **Upgrade every worktree**: one on an older kit still drops another branch's left-out screens, and takes an empty lock after about 10 seconds. It cannot take this kit's lock, so behind one left by a killed run it keeps retrying until a run on this kit takes that over, or the folder is removed.

## v1.14.0: a screen never accepted stays due

Freeorbit's chunk 39c deferred its screen review with 344 screens due; after the squash merge 322 were, since a screen with no mark counted from `origin/main`, which then held it. The next accept of any run would also have marked the 22 as if they were accepted.

- **A screen never accepted stays on the deep list** until an accept takes it, and so does one whose mark was lost, such as to a deleted worktree's commit. `wf screens scope` names them, and the choice page counts them.
- **An accept never settles a screen no accept took.** A screen an older kit marked that way has no accepted picture, so it is due again. A lost mark an older kit already moved forward cannot be told from a good one; `npx wf screens --all` reads those.
- **A mark's commit is kept** by a local ref under `refs/wf/marks/` from the next accept or defer, so a squash-merged branch's marks are not lost when git cleans up. A plain push does not send them.
- **Upgrade every worktree before its next accept or defer.** They share one record, and an older kit drops a lost mark.
- **A screen's name** with a slash, a backslash, or a control character is refused, since it becomes a picture's path and is printed.
- **Expect the deep count to jump once**, by the screens that were lost this way. On a new computer or a fresh clone, which has no marks, it is every screen until one deep run is accepted.

## v1.13.0: IDs checked across open branches, and a lost designer return refused

From Freeorbit's efficiency check: branches made side by side took the same next free IDs twice, and one renumbering touched about 30 files; and a designer's return saved empty passed `wf testdata delta` as "within its caps".

- **`npx wf id --clashes`** lists each ID this branch adds, such as a decision, a finding, a question, a chunk, or a rule, that main or another open branch adds too for something else, naming the branch. It reads committed, uncommitted, and new files, fetches first, and leaves out a branch this one is built on and work already merged, even with a status changed since. `wf done` runs it for every track and fails on a clash, and the `pull-request` skill runs it before it proposes.
- **`wf testdata delta`** fails a file left empty, a delta with no `Need: none | spec | rules | both` line, and one cut off after its `Need:` line, so a return not saved whole is never applied as nothing to do.

## v1.12.0: a screen run on an old build stops before it shoots

Freeorbit shot two full deep runs, about 35 minutes, on an app built before a schema change: every screen failed with only systemd's "Consumed … CPU" line, and a run by name then replaced the good run before it was accepted.

- **`app.build`:** a shell command that builds the app, such as `cargo build -p app`, which `wf screens` runs before it shoots. Without it, **`app.sources`**, globs of what the binary is built from, makes a run refuse a binary older than one of them, unless `--stale-app`.
- **Why a start failed:** a failed start, in `wf app start` and each screen of a run, now names the app's own cause first, such as a panic's message and place, read from enough of its log to get past a backtrace. Once starts on two different scenarios in a row fail the same way, an app's other screens are not tried.
- **A review run is kept:** a run by name, `--chunk`, `--all`, or `--area` refuses while a light or deep run is not yet accepted, since it would replace it as the run to accept. Accept what was read first, with `--accept --except <screen>` to keep some back, then shoot them; `--replace` drops the run.
- **Upgrading:** a Tauri project sets `app.build` in `.workflow/config.json`, such as `"build": "cargo build -p <app>"` under `app`, or `app.sources`.

## v1.11.0: data standards, and data models that read at a glance

Freeorbit and Atlas NX each made their schemas with no shared conventions, such as tables named singular and plural side by side, and dates and flags as unchecked text and numbers.

- **`docs/workflow/data-standards.md`:** the `DATA-` rules for any database: names, keys, types, integrity, lifecycle, and migrations, from the Postgres, SQLite, MySQL, and MongoDB docs and well-known style guides. The structure pass of the code review reads it, through `review.dataRubric`.
- **A project's own database:** `templates/data-engines/` holds the conventions of Postgres, SQLite, MySQL, and MongoDB. When Step 3 picks a store, its file is copied into the doc's project part, where the project also picks singular or plural table names.
- **Data models that read at a glance:** `templates/data-model.md` now starts with At a glance, splits the tables into parts with a small diagram each, and keeps one-row tables in one table per part. `doc:check` warns when a model has no At a glance section or a diagram of more than 12 tables.
- **Upgrading:** run `npx wf docs sync`, then copy the conventions of the project's database into `data-standards.md`'s project part, and pick table names. A project that lists `docs.synced` adds `data-standards` to it; `wf doctor` says when a rubric file is missing. An existing data model is only warned about; reshape it when it is next changed.

## v1.10.0: archive an ask

- **An ask can be archived from the inbox,** such as one asked for a test or no longer relevant: its Archive button, or A on the current row, with Undo for a moment. It leaves the inbox and the asks menu until it is asked again.
- **Show archived** lists the archived asks, each with Restore. Nothing is deleted: the page, its answers, and its history stay.
- **An ask an agent is blocked on stays,** with no Archive button, since hiding it would hide what the agent waits for; an archived ask an agent starts waiting on shows again.
- The inbox no longer redraws every row each few seconds, only when something changed or once a minute, and the row or button with the focus keeps it.

## v1.9.1: a pinned comment with code in it is no longer edited on every sync

A story whose text held a backtick, such as Atlas NX's INF-01, was planned as `comment … edit acceptance` on every `wf board plan` and sync, forever. monday drops `<code>` from a comment and keeps its words, so what sync sent never matched what monday kept, and monday ignored each edit as a no-op.

- **Code goes as its words.** A story's `` `x` `` reaches the pinned comment as plain `x`, which is what the client saw anyway.
- **Angle brackets compare equal.** `<type>` inside backticks, which monday gives back literally, matches what sync sends escaped. A phase lead with `<` gets the same fix.
- **What sync writes is checked.** Once every change is written, sync reads back each comment it posted or edited. One monday did not keep as sent fails the sync with a `board` line naming it and whether its words or layout differ, instead of reporting success.
- Nothing to do: the next sync leaves those comments as they are.

## v1.9.0: accepted screens stay accepted after the commit, and Step 3 designs the data

- **Screens shot with uncommitted changes.** A chunk end reviews its screens before its commit, so an accept marked the commit before the chunk's work, and the same screens showed due again once it was committed. Now such a run is shot at a snapshot of the working tree, a local commit under `refs/wf/screens/`, and the accept marks it. Commit as usual; nothing to do first.
  - A plain push sends branches only, so the snapshots stay on this computer; a mirror push, or a refspec of `refs/*`, would send them. An untracked file whose name may hold a secret, or one over 5 MB, is left out of a snapshot. An accept drops a snapshot no mark names after 14 days.
  - A project's `screens.scope` module must count the working tree and untracked files in what changed since a mark, as `git diff --name-only <mark>` plus `git ls-files --others --exclude-standard` does. Atlas NX's and Freeorbit's already do.
- **A data model in Step 3.** Each area designs its data before any chunk builds it, in its own `data-model.md` from `templates/data-model.md`: where it lives, entities and relations, tables, the indexes each hot path needs, sensitive fields, keeping and deleting, and migrations. An area that stores nothing says so in one line.
  - `npx wf doc:check` fails while an area past Step 3 has none, or still the template. An area whose Architecture step is dated before 2026-11-21, or not dated, is only warned: write its data model when you next touch its data, or one line if it stores nothing.
  - The code review checks a schema against it, by the new CS-DATA rule in code-standards.md.

After upgrading, run `npx wf docs sync`.

## v1.8.0: work items on the client's board

An area's preparation work, such as research, rounds of questions with a domain expert, or a trial, can now show on the board beside its stories, from a plan doc in the area's folder. Off until a project lists a plan; a project that lists none sees no change.

- **A story or a work item, never both.** A story is a promise someone can check by using the product. A work item leaves behind knowledge, a decision, or a tool, and comes from the plan doc. The plan holds only work that is not a story, and ends where the build order takes over.
- **The plan doc.** `## Phase N. Title` sections, each with a one-sentence lead and a table of steps: `ID`, `Step`, `Who`, `Status`, and optional `Leaves behind` and `Unblocks`. Status starts Done, Now, Next, Later, or `Waiting on <name>`. Start one from `templates/plan.md`; the shape is in writing-docs.md, Plan docs, and `npx wf doc:check` checks it.
- **Its own IDs.** A step's is `W-<prefix>-<nn>`, kept when it is renumbered; a phase's is `W-<prefix>-P<n>`. `npx wf id` finds both.
- **On the board.** One group per plan. On a multi-level board each phase is an item with its steps as subitems; on a flat one each phase gets a group. A work item has its own Work ID and Work status columns, so Build and the story sync never touch it. The phase's lead is a pinned comment sync writes, and `Leaves behind` never shows.
- **Owner.** With `board.workItems.people`, a step waiting on a named person puts them in Owner, so monday tells them, and takes them out when it stops waiting.
- **Replies.** `wf board feedback` reads a comment on a work item as it reads one on a story, and an open question's Story cell takes a Work ID.

To turn it on, as in the kit's docs/design/board-sync.md, Turn it on:

1. Bring the area's plan doc to the shape, give each step an ID, and list it in `board.workItems.plans`, such as `{ "document-analysis": "docs/areas/document-analysis/playbook.md" }`.
2. Run `npx wf docs sync`, then `npx wf doc:check` until it passes.
3. Run `npx --no wf board setup --create`, which adds the Work ID, Work status, Who, Status note, and Unblocks columns, then `npx --no wf board plan`.

## v1.7.0: frames render as full pages

`wf design render` shot each frame as one window, so a key screen drawn as a full page, such as a 1440×1720 one, lost everything below the window.

- **A frame's picture is a full page** at `design.size`'s width, as tall as its content and never shorter than `design.size`'s height. Fonts load before it is measured.
- **The window stays `design.size`,** so what sizes itself by the window (100vh, min-height: 100%) lays out as on that screen: a sign-in page is not stretched. A fixed bar, such as a footer at `bottom: 0`, sits at that window's bottom, partway down a taller picture.
- **A page area that scrolls on its own** (`design.check.page`), or sits in a box that does, is the exception: the window grows by what it hides, so the whole page shows. One of a fixed height that does not follow the window is shot as it shows, and render says how much it hides.
- **A frame taller than 20,000px** fails on its own, and the frames after it still render.
- **Render runs in Node** through Chromium's debugging protocol, as `wf design check` does; `plugins/design/scripts/render.py` is gone.
- **With `design.source` png,** `wf design check` takes a picture at `design.size`'s width and any height at or above its height.
- **The screen review** pairs the app's window shot with the frame's top, as tall as that shot, and hashes that top, so a full-page frame is not read as different from a window.
- Nothing to change in a project: run `npx wf design render` to redraw the frames at their full height. The next screen review reads each framed screen once more, since its frame is drawn anew.

## v1.6.0: each screen keeps its own mark

The screen review kept one mark for the whole app. A light run never took a screen off the deep list, and a run of one area, a chunk, or some screens moved nothing, so only a deep run cleared the backlog.

- **A mark per picture.** Each screen's pictures keep the commit they were last accepted at, and a screen is due when a change that reaches it landed after its own mark. An accept marks what it took, at the commit the run was shot at, whatever the run: light, deep, one area, a chunk, or some screens.
- **A light run takes its screens off the deep list.** The deep list is every screen due; what only shared code reaches stays on it until a run takes it. The "light runs waiting" count is gone, and the choice page recommends deep when shared code alone reaches as many screens as the light list.
- **A partial accept leaves the rest due.** A changed screen left out, or one that failed to shoot, keeps its mark and stays due until accepted. Pictures nothing has reached since their marks move forward with an accept, so the marks stay a few commits. `scope --names open` is gone; `scope` says how many commits the marks span.
- **Nothing to do in a project.** Its `screens.scope` module is unchanged: the kit asks it once for each commit the marks name. The first accept turns the old record into marks. A screen on the old deep list keeps the deep mark, any other the last one, and a screen left open stays due until accepted.

## v1.5.0: ask-page settings that stay, and Later for someone

Nothing in a project's own files changes.

- **Settings stay across sessions.** The ask pages kept their look (theme, accent, light or dark, density, size, motion, folding, zoom, compare), notifications, and the inbox's filters in the browser, which a new session's pane or Orca's browser may not have. The ask-pages server now keeps them for this user, in `ask-settings.json` in its state folder, and puts them in every page it serves, so a page opens with them. A browser's own settings from before go up the first time a page opens; an exported page still uses its browser alone.
- **Later, for someone.** Picking Later on a question shows a For list: each role with the names of the people who hold it, and the client. It starts on the question's own role. `npx wf ask record <id>` logs the open question for whoever is picked, with the answer's note under it.
- The server restarts on the new kit by itself, the next time a page is built.

## v1.4.1: a teammate's board comment can be logged

- The board-feedback skill logs a teammate's comment as a question from `team (monday)`, but `wf question add` and `doc:check` took only a role or `client (<channel>)`, so it was refused. A question's From may now be `team (<channel>)` too. Nothing in a project changes.

## v1.4.0: performance standards for databases, services, and screens

The performance pass had 8 rules, mostly about loops and blocking. It now has 18, from the database, service, and web guidance the rules cite, each one general and checkable in code.

- **Their own doc:** the `PERF-` rules move to `docs/workflow/performance-standards.md`, which only the performance pass reads, so the security and structure passes read 2 KB less. `code-standards.md` keeps the severity table and points there.
- **New rules:**
  - Databases: PERF-INDEX, PERF-HOLD (short transactions and locks), PERF-CONN (pooled connections, SQLite's write-ahead log), and PERF-MIGRATE (online schema changes).
  - Services: PERF-RETRY (capped backoff with jitter, safe to repeat) and PERF-FLOW (a limit on fan-out, and backpressure).
  - Screens: PERF-LAYOUT, PERF-INPUT, PERF-MEDIA (a guideline), and PERF-LIFECYCLE (tear down what you set up, pause while hidden).
- **Additions to the existing rules:**
  - Keyset paging, expiring caches, and a cancel that reaches the work below it.
  - No `SELECT *` on a hot path, and no regex that can backtrack forever on outside text.
  - Code-split routes, and stable props for memoized children.
- **The perf scan** also lists fan-out with no limit, layout read in a loop, listeners and observers with no take-down in the file, `SELECT *`, and paging by offset.
- **Upgrading:** run `npx wf docs sync`. A project's own rules in code-standards' performance part move to the new doc on that sync. A project that names `docs.synced` adds `performance-standards` to it.

## v1.3.0: the review ledger in its own folder

The closed findings' file held every closed finding's details, and kept growing (430 KB in Freeorbit). The ledger now has its own folder, and the closed details are split by the week they closed in.

- **New layout:**
  - `docs/log/review/findings.md` is the open and fixed ledger, as before.
  - `docs/log/review/closed.md` holds only the closed summary, each row linking to its details.
  - `docs/log/review/closed/2026-W46.md` and so on hold the details, one file per ISO week. Only the newest file grows.
- **Closing a finding** stamps a Closed row with the date, which picks its file. A finding that comes back loses the stamp.
- **Settings:** `logs.ledgerClosedDetails` names the folder, and `logs.ledgerClosedPeriod` is `week` or `month`. A project that closes few findings can set `month`.
- **To upgrade:**
  1. Run `npx wf ledger migrate` once. It moves both files, files each closed finding by its close date or, before this version, its found date, and rewrites the links to them in the project's Markdown.
  2. Run `npx wf docs sync`, then commit.
  3. The migrate lists any other file that names an old path, such as a script; change those by hand.
- Until then, `wf ledger` and `wf doctor` say to migrate. A project that set `logs.ledger` and `logs.ledgerClosed` itself keeps its paths; the migrate moves only the details out of its closed file.

## v1.2.0: choice pages read faster and say more

Nothing in a project's own files changes.

- **The details panel follows the pointer at once** and holds a steady height, scrolling inside, so the page never moves under the pointer. A chip says whether it shows the run you point at, the one you picked, or the recommended one. On a window 1000 px or narrower, the panel sits under the run it shows.
- **The why sits in the recommended run's card.** A launch page has no outline rail and no select-all row, and its button says "Take the recommendation".
- **Chunk start** shows the build order's log lines that name the chunk. It offers only well-formed chunk ids and lists the rest under "Not offered here". A chunk with nothing linked says so in one line.
- **Every choice page** puts the choice first and the facts after it. A release page with both kinds prepared the same way says so once.
- **Safer reads:** the release, end-to-end, and chunk pages read the project through its own reader, so a link that leads out of the project is never read.
- **`ask.open` set to orca** prints the address outside Orca unless `ORCA_CLI_COMMAND` names the command, so GNOME's screen reader never starts.
- An exported page now carries the pictures in a pictures block and in a run's details.

## v1.1.1: a launch page's details panel stays still

- Pointing at a run with little to show, such as a chunk with no stories, shrank the panel. That moved the page under the pointer onto another run and back, and the panel jittered. The panel now keeps the tallest height it has had. It also follows the pointer only after a moment, so passing over a run on the way to another does not redraw it.

## v1.1.0: chunk start shows what each chunk builds

Picking the next chunk showed an ID and a command. Now the page says what each chunk is before you pick it.

- **A details panel beside the runs.** Point at a chunk, or pick it, and the panel shows what it delivers (the build order's For the client, Who, and what it waits on), its numbers (stories, acceptance lines and the high-risk ones, frames and how many no scenario reaches, open questions), its frames as pictures, a table of its stories with each one's "As a…" line, and the questions still open on it.
- **An overview above:** chunks by area (done, in progress, not started) and the next chunks in the build order.
- **The recommendation passes over a chunk waiting on open questions** when one after it can start with none, and says so.
- **For any launch page:** a run may carry `details`, blocks the page shows beside the runs, and a new `pictures` block shows up to 12 pictures side by side, each opening full size.

## v1.0.0: the first stable version

The kit's first major version: the same code as v0.100.0, released as stable. From here a major version marks a change that asks something of a project, such as a setting renamed or a step it must run; a minor one adds what a project may use; a patch fixes. Each still says here what to do.

- **Nothing to change** coming from v0.100.0. Pin `v1.0.0` in `package.json` and `.claude/settings.json`, as for any version.
- Coming from an older version, follow each entry below since the one the project pins.

## v0.100.0: choice pages for chunk start, a release, and an end-to-end test

The launch pages `wf choose review` and `wf choose screens` began, for three more points where a choice needs the project's state in front of it.

- **`npx wf choose chunk`**: each chunk that can start, from the build order (nothing it waits on left undone), any in progress, and a quick fix, each with its `npx wf ready` command and its stories, owner, and open questions. Chunk start in `four-steps.md` asks on it when the person has not named the chunk.
- **`npx wf choose release`**: each version `wf release next` lists, with the newest tag, the commits since, the open lines, and whether the Unreleased notes are written; the answer is `npx wf release check <version>`. The release skill's first step asks on it.
- **`npx wf choose e2e`**: each area with its journeys counted from its test-data spec; the answer is `npx wf testdata journeys <area>`, where the e2e-test skill starts. It recommends none: the area is the person's to name.
- **One way is no choice.** A point with a single run, such as e2e in a one-area project, prints `Nothing to choose: …` with its command on stderr and exits 3, so a pipe into `wf ask page` stops before it asks.

## v0.99.0: the kit in Orca, and wherever Claude Code runs

A developer runs Claude Code inside Orca, an agent IDE with its own terminals, worktrees, and a browser per worktree, and no desktop browser pane.

- **`npx wf ask open <id>`** opens an ask page where the person looks: a tab of Orca's browser in Orca, the browser pane in Claude's desktop app, the system's browser in a terminal. `ask.open` (`auto`, `pane`, `orca`, `system`, `print`) forces one. The ask-page skill opens every page with it, and `wf ask page` names it as the next step.
- **In Orca, an agent waiting on a page** also puts the unread dot on its workspace, beside the desktop notification.
- **A harness's own branch name**, such as Orca's or `claude/…`, is refused at push with the command that renames it: `git branch -m <scope>/<slug>`.
- Orca is known by the `ORCA_*` variables in its terminals; outside them a bare `orca` never runs, since on Linux it is often GNOME's screen reader.

## v0.98.0: test data, the review gate, the board, and the guard, each in its place

The last structure findings from the 2026-11-17 review. Nothing to change in a project; nothing a command does changes, except that `wf testdata trace --chunk` with no chunk now says it needs one.

- **Test data is a folder**, `lib/testdata/`: `index.mjs` (the project's steps and how a spec reads), `checks.mjs` (doc:check's test-data checks), `cli.mjs`, and the steps, each a file. `wf testdata` chooses its step in one place, `runTestdataCommand`; `bin/wf.mjs` no longer holds the merge, fold, rename, and trace steps.
- **Whether the code review covers HEAD** is one function in `lib/review.mjs`, `reviewCoversHead`, which the screen review, the track gates, and the choice page share. The retired `screens.*` keys' translation sits with the config's other retired keys.
- **The board's code** is three files: `setup.mjs` (columns, labels, views), `wanted.mjs` (what the board should hold), and `index.mjs` (plan, writes, and the command).
- **The guard's `decide`** chooses a function per tool, and Read, Grep, and Glob share one path check.

## v0.97.0: the ask pages' code, each part where it belongs

From the 2026-11-17 review's structure findings. Nothing to change in a project; nothing a page or a command does changes.

- **An ask page's files on disk** (its id, folder, answers path, and spec reader) live in `lib/ask/store.mjs`, not in the HTTP server, which imports them. Writing a file whole is `lib/files.mjs`, shared with the screen review's record.
- **`wf view`** is `lib/view/command.mjs`, not part of `wf ask`. Its `notify` and the server's notifier walk the notifiers in one place, `notifyNow` in `desktop.mjs`.
- **The server's routes** share one page lookup and one capped JSON body read.
- **`lib/ask/spec.mjs`**, 811 lines, is five files by job: `spec.mjs` (normalize and the hash), `templates.mjs`, `questions.mjs`, `fieldnames.mjs`, and `advice.mjs`.

## v0.96.0: structure fixes from the kit's first full review, the small ones

The smaller structure findings the owner accepted from the 2026-11-17 review. Nothing to change in a project.

- **One `git()` and one `flagValue()`** in `lib/process.mjs`. git's output is read with a 64 MiB cap everywhere, so a large project's file list no longer fails with ENOBUFS, and a flag given with no value says so, as `wf screens --gate` with no chunk now does.
- **A JSON file that is not JSON is named**, with what to do: `.workflow/config.json`, an answers file, `wf init`'s answers, and the guard's read of the config.
- **A board sync that monday cuts short** says the changes before it are written and to run sync again, which finishes it.
- **`wf screens` returns its own exit code** from each step, not through `process.exitCode`.
- **A tauri start that fails stops its app**, as a web start does, and takes the same memory and time caps.
- **The headless browser says when a page never loaded**, after 9 seconds, in place of measuring a half-loaded page.
- **The board's column titles come from `board.titles` alone**; the code no longer keeps its own, which disagreed.
- **The test-data drop log dates by the local day**, as every other log.
- **The review scanners share `scanlib.py`**: one rule for what a test file is, the tracked files, and Rust's lines above its tests.
- **Smaller:** the page-settle wait has tests; usage lines name `--answered` and `setup --create`; three header comments are fixed.

## v0.95.1: the ask pages tested in a real browser

The kit's own tests now drive the ask pages in headless Chromium, so `npm test` in the kit needs Chromium or Chrome, as its design checks do. Nothing to change in a project.

## v0.95.0: performance fixes from the kit's first full review

The accepted performance findings from the 2026-11-17 review. Nothing to change in a project.

- **The ask-pages server reads a page again only when its files change.** Each inbox line is kept with the time, inode, and size of the page's spec, answers, and live status, and the registry is kept by its own; a poll stats files and parses none that did not change. A page answered more than 30 days ago leaves the inbox; its answers stay in `wf ask history`.
- **An open page asks for a short list** (`/__hub/inbox?limit=30`: every waiting ask, then the newest others), and **a tab out of view polls every 30 s**, not every 4 or 5. Coming back into view polls at once, and a hidden tab's title still shows an agent waiting.
- **`wf` loads a command's modules only when it runs.** A git hook's `wf` start drops from about 80 ms to about 25 ms, and a `wf screens` run of a few hundred screens starts its many `wf app` calls that much faster.
- **`wf screens` walks the frames once a run**, not once a screen, and **`wf doc:check` and board plan look frames and pictures up by name**, not by a scan of every tracked file for each row.
- monday calls end after 60 s (v0.93.0).
## v0.94.0: a blind agent reads the board's comments

`/board-feedback` had the main session read monday guests' comments, in a session that holds Bash and edits (review finding SB-3, SEC-MODEL). Now it never sees them.

- **`wf board feedback --brief`** writes the comments to `.cache/board/feedback.json`, with the config's role names and the board's story IDs, and prints only IDs, stories, and who wrote each.
- **The core plugin's `feedback-reader` agent** reads that one file and returns one draft a comment as JSON: a question with its role and story, a note, an answer to the Q-ID its comment replies to, or what changed in an edited one. The guard refuses it every other file and every other tool.
- **`wf board drafts <file>`** checks the drafts before anything is logged or posted: the keys of each kind, roles from `roles` in the config, story IDs on the board, the right Q-ID, and each text one line within its words, with no `"`, `$`, backtick, `|`, or backslash. The skill shows the person the checked lines and still waits for a yes before any post.
- In a project that uses OpenCode, run `npx wf ai:sync` to add the agent. `.cache/` is already gitignored by `wf init`. Nothing else to change.

## v0.93.0: security fixes from the kit's first full review

A blind review of the whole kit (security, structure, and performance, verified on another model) found 54 findings on 2026-11-17. This release holds the security ones the owner accepted.

- **SECURITY.md says what the kit really does.** It names each network call (`wf board` to monday.com, `gh`), each place outside the project it reads or writes, where an agent's limits hold, and two accepted risks: the ask-pages server does not tell one local account from another, and setup installs by tag.
- **`wf app`'s `/tmp/<app>-agent` run folder** is made for this user alone (0700), and refused when another account owns it or it is a link. Its pid files and logs sit in it.
- **More secret names.** `SECRET_GLOBS` adds keystores (`*.jks`, `*.keystore`), `.npmrc`, `.netrc`, `.git-credentials`, `.pgpass`, and `credentials.json`. Run `npx wf ai:sync` to write the new deny rules; `npx wf ai:check` fails until then.
- **A blind agent's Grep over a folder** that holds such a file needs a glob or a type that leaves it out.
- **Board commands run as `npx --no wf`** in the generated board-sync workflow and the docs, so with the token set they never fetch the unrelated npm package `wf`. Run `npx wf github sync` to rewrite the workflow.
- **CI checkouts keep no token** (`persist-credentials: false`), in the kit's own workflow and the generated ones.
- **monday calls refuse a redirect** and end after 60 s (180 s for a picture) with a plain error.
- **A link that leads out of the project** is not listed or read by the kit's checks, so board sync never sends outside text.
- **Smaller:** a pin's kind must be one of the kinds, not an inherited name; notification text is escaped for notify-send's markup; the ask tests' made-up key is allowed in `.gitleaks.toml`; the project's file list is read with a 64 MiB cap, not 1 MiB.

## v0.92.0: choice pages for the code review and the screen review

The light, deep, or defer question went through the question tool, four short options at most, so the backlog, the light runs waiting, the hot paths touched, and the kit's other options stayed out of sight.

- **A `launch` ask template.** One question, Which run?, each run with what it covers, its time or cost, and its command; then options that add to the run: a toggle, a choice, or typed words, each shown only for the runs it fits. A row above Send shows the command the answers make, and the answers start with `Command:`, so what runs is what was shown.
- **`npx wf choose review`** and **`npx wf choose screens`** write a launch spec from the project's state, for `npx wf ask page -`. Review: light, deep, full, or defer, with the backlog, the light runs, the deferrals, and the hot paths touched, and the performance and verify passes as options. Screens: light, deep, or defer, with both lists and their times, the screens left open, and whether the code review covers HEAD, and where the apps show, the areas, the narrow and stress pictures, and `--force` as options.
- **The `code-review-ledger` and `screen-review` skills** ask on these pages at chunk end, and run the command they return.
- **`wf scan`** takes `--performance on|off` and `--verify` or `--no-verify` for one run, and says `Verify pass: on|off`.
- **Take all recommendations** also answers the follow-ups that its answers bring into view.
- More choice points can follow as modules in `lib/choose/`.
- **Smaller fixes on every page:** a group whose questions are all hidden follow-ups hides too; a page placed in several sections no longer gets the "no groups" advice; a triage item's answer line gives its ID once.

## v0.91.0: you can tell when an agent is waiting on an ask page

With the browser on another screen, or the pane tucked in the sidebar, nothing showed that the chat was waiting on a page until the whole reply was read. A page's own notifications had to be turned on, and worked only while a page was open.

- **`wf ask wait` marks the page while it runs.** The page's header shows "Agent waiting" with how long, its tab title starts with ●, and its tab icon carries a dot. The inbox marks the row, and its title starts with ● too. The marks go when the page is sent or `wait` stops.
- **A desktop notification when `wait` starts**, and one reminder after `ask.remind` minutes, 10 by default, through the ask-pages server. It is on by default where the machine has a notifier; `ask.notify: false` turns it off. A page's own notice of the same ask is shown once, not twice.
- **The skill** brings the browser pane into view where the harness can, and starts its line in the chat with **Waiting on the ask page:**.
- `off: ["waiting"]` takes the marks off one page.

## v0.90.0: scans for the performance pass

The review module has three scans for `review.scans.perf`; the review section above gives the entries to copy.

- **`perf-scan.py`** lists loops that wait or do I/O each turn, blocking work in async code and in sync Tauri commands, whole-file reads, and polling, in Rust and TypeScript.
- **`perf-clippy.py`** runs Clippy's performance lints only, whatever the project's own lint settings.
- **`bundle-size.py`** measures what a web build ships and what changed since the last measure.
- Add the ones that fit the stack. Nothing runs until they are listed.

## v0.89.0: the code review checks performance

The review had a security pass and a structure pass; only CS-LIST and a line of CS-STATE said anything about cost. Now a third pass walks the paths where the product spends its time.

- **The rubric's new Performance section** holds the `PERF-` rules: no I/O or call per item in a loop, a limit on every read and queue, nothing blocking the UI thread or an async runtime, IPC sized to what is shown, renders, startup, allocation on hot paths, and a new dependency's size. Run `npx wf docs sync` to get it.
- **A hot-paths doc**, `review.hotPaths`, plays the threat model's part: the budgets, how large the data gets, and each hot path with its files as globs. Draft one from the kit's `templates/hot-paths.md`, beside the threat model, and set `review.hotPaths` to it. `wf init` writes it for a new project. Without one, the pass walks the `PERF-` rules on the changes alone.
- **`review.performance`** says when the pass runs: `deep`, the default, on every deep run and on a light run whose changes touch a hot path's files; `always`; or `off`. `wf scan` says on its `Performance pass:` line whether it runs and which paths it walks.
- **`review.scans.perf`** holds scans that measure cost, such as performance lints or bundle sizes, run only when the pass runs. Empty by default.
- **A finding names its scale**: the data size or the budget it breaks. A `PERF-` finding can be closed as `accepted-cost`, and the doc lists it under Known costs.

## v0.88.0: board feedback takes the team's answers and relayed comments

`wf board feedback` read only a guest's comments. When the owner answered one of Orbit's questions in its thread, the answer was dropped without a word (Atlas NX, 2026-11-16).

- **A team member's reply in a thread where Orbit asked a question** is now listed as its answer, the same as a guest's.
- **A team member's comment that starts with Orbit's name and a colon**, in any case, such as `Orbit: the client said on the call…`, is listed too, with the name cut. Not `@Orbit`, which opens monday's mentions. Any other team comment stays out, as before.
- **Each entry says `from`**: `guest` or `team`. The skill logs a team comment's question with the source `team (monday)`, and notes when a teammate answered for the client.
- **Orbit's reply to a teammate is short**, with no thanks for raising it: "logged as Q-012", "noted", or "noted as the team's answer to Q-011". A guest's reply is unchanged.
- Tell your team: start a comment with `Orbit:` to have it picked up.

## v0.87.1: a virtual display leaves your KWin scripts alone

A `virtual` screen run started each KWin virtual display with the person's own KWin config and D-Bus session. So it ran their KWin scripts, and a tiling script such as Krohnkite registered its shortcuts from inside it, and they stopped working on the person's desktop.

- Each virtual display now starts with an empty config folder, so it runs no KWin script, and with its own D-Bus session (`dbus-run-session`), so nothing it registers reaches the person's desktop.
- The app's window is no longer tiled by a script inside the virtual display either.
- Nothing to change in a project. If your shortcuts already stopped working, turn the script off and on in System Settings, or log out and in.

## v0.87.0: each kind of screen run says where it shows and how many at once

`screens.headless` only switched a web app's browser, and on Linux with `kwin_wayland` a run went to virtual displays whatever it said, so `false` did not put a run on the person's screen. Three settings and `--jobs 1` answered one question.

- **`screens.runs`** replaces `screens.headless`, `screens.jobsMax`, and `screens.display`. Each kind of run, `review` (a chunk-end `--light` or `--deep`) and `build` (named screens, `--chunk`, `--all`), has its own `show` and `jobs`:
  - `show` is `screen` (one app on the person's screen), `virtual` (each app on its own KWin virtual display), `headless` (a web app's browser, no window), or `auto`, the default: headless for a web app, virtual for any other.
  - `jobs` is the most apps at once with `virtual` or `headless`, held to the number of cores, 8 by default. `screen` is always one app.
- **`--show`** overrides where one run shows; `--jobs` how many. `--jobs` above one with `screen` is an error that says to add `--show virtual`.
- **Every run says on its first line** where it shows and how many apps. A `virtual` run without `kwin_wayland` shows on the person's screen, one at a time, and says so.
- **A value the kit cannot use stops every command**, such as `headless` for a Tauri app, or `jobs` above one with `screen`.
- **The old keys still load and do nothing.** `wf screens` and `wf doctor` print the `screens.runs` to write in their place, worked out from them: a `false` becomes `screen`, `true` becomes `headless` for a web app or `virtual` for any other, and `jobsMax` becomes each `jobs`. Copy it into `.workflow/config.json` and remove the old keys.
- **`docs/workflow/config.md` is JSON with comments.** It starts with a contents list, and each section is its defaults as the JSON a project writes, with what each setting does, the words it takes, and why, as comments above it. A developer copies the part they change. The editor's hover and the schema list a setting's words too. Run `npx wf docs sync` to take it.

## v0.86.0: the launch.json server is `ask-pages`

The server that shows ask pages was still called `question-pictures`, from when it only served pictures. And `npx wf view setup` looked for it by that name only, so in a project where the entry had been renamed it added a second one on the same port.

- **The entry in `.claude/launch.json` is now `ask-pages`.** Run `npx wf view setup` once: it renames your entry in place and keeps its options, such as `--port`. The skills and `wf doctor` say `ask-pages`.
- **`wf view setup`** finds the entry by what it runs, `wf view serve`, whatever its name, and removes a second one.
- **`wf doctor`** still passes an entry under the old name in this version, with a note to run setup. It fails when the server is under any other name, or there more than once.
- A preview server already started as `question-pictures` keeps running; the name only matters the next time it is started from `launch.json`.

## v0.85.1: a picture beside its answer stays above the footer

Found on a real page: with a two-line question above it, the bottom of a picture beside its answer ran under the footer.

- The picture leaves more room for what is above it, and on a wide window the question's own line runs the page's width, so a long one stays on one line.
- Nothing to change in a project.

## v0.85.0: ask pages use a wide window

On a wide window an ask page kept a 780 px column, so a picture sat in a small box that scrolled both ways.

- **A page with a picture or a block takes the window's width**, up to 2080 px. Its questions, options, and text keep the 780 px reading width; tables, charts, and pictures get the room. A page of plain questions is as it was.
- **On a window 1500 px or wider, a question's picture sits beside its answer**: the picture on the left, the options on the right. Fit then takes the window's height in place of a third of it, so a 1280×800 picture shows whole with nothing to scroll.
- **Paged reviews** (`compare`, `frame-review`, `storyboard`) go up to 2080 px in place of 1240, and **table pages** up to 1600.
- Narrower windows are unchanged. Nothing to change in a project or a spec.

## v0.84.0: a screen review can accept part of a run

A run where some screens wait on a fix no longer holds back the ones that are fine.

- **`wf screens --accept <screen> ...`** takes only those of the last run's screens, and **`--accept --except <screen> ...`** all but those. Either takes `@<file>`, one name a line. A name the run did not shoot is an error, and accepts nothing.
- **Left open.** After a light or deep run the marks move as for a whole accept, and the changed screens left out are kept in the state as `open`. They stay listed to read and on the deep list until an accept takes them, so `scope` counts only what is still owed.
- **`wf screens scope --names open`** lists them, so a fix can run just those: `npx wf screens $(npx wf screens scope --names open)`.
- **The `screen-review` skill's** accept step says when a partial accept is right, and what each screen left out needs.
- A project's `screens.scope` module needs no change: the kit adds the open screens to the deep list itself. The state gains an `open` key; an older state file reads as none open.

## v0.83.0: a screen-reader reads up to 24 pictures

- **`wf screens --brief`** fills each brief by pictures, up to 24, in place of eight screens. Eight was set when a screen had up to four pictures; a Default-only run has one, so a 244-screen review starts 11 readers in place of 31. A run with narrow and stress pictures splits about as before.
- Still one `screen-reader` a brief. Nothing to change in a project.

## v0.82.2: test-data instructions say each thing once

- **The `design-test-data` skill** keeps its every-run commands at the top; the one-off ones (`prune`, `merge`, `fold`, `rename-ids`) moved to a Maintenance table at the end, and the section on specs from before v0.69.0 is left to the test-data doc.
- **`test-data-process.md`** points to the skill for the budget commands instead of repeating them.

## v0.82.1: instructions that had drifted from the kit

The audit's stale and contradicting lines, each checked against the code:

- **The e2e tester** checks the narrow window only when `screens.narrow` is set, saves pictures only under `.cache/e2e/`, and no longer lists `lines` as a command. The e2e skill finds `### DS-<prefix>-<n>.` journeys, and a deferred journey becomes an open question.
- **Test data:** a gap is numbered from the Budget block, the example rule ID is `R-GM-112`, `delta` names what is over and cuts nothing, and the check on rows no code names yet, gone since v0.76.0, is out of the skill.
- **App testing:** the web skill's `fits` follows a `size` step, and both skills name `npx wf check`.
- **Workflow docs:** `ai-tools.md` no longer names a command the kit never had or says the kit is still moving; `overview.md` lists `ask-page`; `branches.md` gives a branch example the hooks accept; `tools.md` drops a Chromium rule the kit outgrew.
- **Skills:** `workflow-init` shows the answers file's shape, which it could not read before the kit is installed, and three manual-only skills no longer claim to start on a request.

Run `npx wf docs sync` to take the docs.

## v0.82.0: chunk start and chunk end as ordered steps

The audit found the order of a chunk's end spread over six paragraphs, and `wf ready` and `wf done` named once, outside both sections.

- **`four-steps.md`** ends chunk start with `npx wf ready chunk`, adds the test-data `stale` run to it, and opens chunk end with its eight steps in order, from the screen gate to `npx wf done chunk` and the pull request.
- **The `screen-review` skill** starts its chunk-end steps with the rebuild, and gives the built pictures their own step.
- **The `code-review-ledger` skill** says how a new finding is added, copies outside files after the scan empties its folder, and passes the rubric, threat model, and logs to the `code-reviewer` agent, which has no shell and could not read the kit's defaults.

Run `npx wf docs sync` to take the new `four-steps.md`.

## v0.81.0: the ask page's steps carry the pictures, and the open

An audit of Freeorbit's sessions found agents loading the `ask-page` skill and still building a frame-against-app page from pictures cropped by hand, with no boxes, and annotating a picture without opening it. The rule was stated, but outside the steps an agent follows.

- **The `ask-page` skill's steps** now hold the pictures (`wf design annotate --ask`), reading the advice `wf ask page` prints, opening the page every time, and waiting again after a rebuild. What the person sees on the page, such as keys and themes, moved to a reference file.
- **`wf ask page` advises** on a compare pair with no box.
- **`AGENTS.md`** splits the picture rule into with a pane and without, and says to open a picture that is only shown. It now says `<scope>/<slug>` for a branch, lists what counts as installing a package, and gives Status its own bullet. The test for what stays in `AGENTS.md` moved to `writing-docs.md`.
- **`asking.md`** points to the skill instead of repeating it, and the `design-frames` skill keeps only how to make a picture.

Run `npx wf docs sync` to take the new `AGENTS.md` and docs.

## v0.80.0: narrow and stress pictures are a project's own

- **`screens.narrow` is empty by default**, where it was `"800x560"`, and **`screens.stress` stays empty**. While either is empty, the project has no such picture: `--narrow` or `--stress` stops and names the setting, and the skill never offers it. A project without a narrow layout or a stress look, such as a web app with neither, sees only Default.
- **A project that takes narrow pictures sets the size** in `.workflow/config.json`:

  ```json
  { "screens": { "narrow": "800x560" } }
  ```
- **From the review of v0.78.0:** a project in a folder of its repository keeps its record in that folder of the main checkout, as before, and not at the repository's top; two worktrees accepting at once no longer lose one's screens; and a light run after the state fell back to `origin/main` names its range in full.

## v0.79.0: a screen review by area

- **`--area <id>`** narrows any `wf screens` run to that area's screens: `--deep --area uplink`, `--chunk 38 --area app`, or `--area uplink` alone for every uplink screen. Several areas are joined by commas.
- **`wf screens scope --area <id>`** shows that area's part of the light and deep lists, and how long each takes.
- **A light or deep run narrowed to an area** is accepted like any other, but does not move the state: the other areas' screens stay listed until a whole run.

## v0.78.0: worktrees share one screen-review record

- **An accept in a worktree counts everywhere.** The accepted pictures and the review's state, light and deep, were kept in each checkout's own `.cache/screens`, so a review accepted in a worktree was lost with it, and a new worktree saw every screen as new. Both now live in the main checkout's `.cache/screens`, which every worktree reads and writes. Each run's pictures stay in its own checkout.
- **A run recorded at a commit since removed**, such as a deleted worktree's branch, counts from `origin/main` instead of failing.

Nothing to move: the main checkout's record is the one already there. A worktree's own old record is no longer read.

## v0.77.0: a screen review takes Default only

- **Light, deep, and named screens take Default only**, the app's window as a new install shows it. Deep took four pictures a screen, Narrow and the stress look of both too; named screens took Default and the narrow picture in the stress look.
- **The skill asks one question**, light, deep, or defer, and no longer asks which pictures. When the designer wants another picture, name every viewport to take: `--wide --narrow` for both, with `--stress` for the stress look too.

A screen's narrow and stress pictures stay accepted, and are not taken again unless asked for.

## v0.76.2: a narrow whole-page picture shows each thing once

The tauri kind's narrow pictures are shot a window at a time and joined. Freeorbit's screen readers flagged about 12 screens for three things the joining drew and the app does not:

- **Fixed elements were drawn again in every window.** A fixed button at the top showed again lower down, and a dialog or a drawer two or three times. Now, after the first window, fixed elements are hidden and a modal's backdrop too, and a sticky header stays where it stands in the page.
- **Beside the later windows was black.** It is now the colour that stood there, such as the sidebar's.
- **A tab with its own scroller came out narrower than the window**, 767 instead of 800, so its buttons at the right looked cut off. The picture is now as wide as the window.

Every narrow picture of a page longer than one window changes, so `wf screens` reports it as changed: accept the new ones with `wf screens --accept` once you have looked. The screen reader's brief says what the joining now looks like.

## v0.76.1: an ask page no longer shows the word null

- **The receipt** of a page with eight or fewer agreements ended in a stray "null", from v0.72.0.
- **A form** with no required field showed "null" under its fields.

Nothing to do; ask pages pick it up when they are next built.

## v0.76.0: the chunk end holds only high-risk lines to a proof

Freeorbit's open chunks had 363 acceptance lines proven by nothing, 272 of them low-risk, and closing one chunk's 8 took 7 new tests. Gating every line made the risk tags buy nothing.

- **`testdata.chunkScope`**, `"high"` by default: `wf done chunk` waits on the lines tagged `Risk: high`, every line of a story tagged high as a whole, and the product and safety rules, as before. `"all"` holds every line, as v0.69.0 to v0.75.0 did.
- **What is lost:** a low-risk line is no longer guaranteed a test. `npx wf testdata trace --chunk <id>` prints their count, `--all` lists them, and `wf done chunk` carries the count.
- **A proof row is honoured for any line.** A low-risk line whose row says `walk` still goes on the sign-off page, and a row that proves nothing still fails. The low-risk lines with no test and no row get one line of text on the sign-off page, with no check each.
- **What changes in a project.** Run `npx wf docs sync`. Nothing to set for the new gate; set `testdata.chunkScope` to `"all"` to keep the old one. A project that eased in with `testdata.chunkChecks: "warn"` can go back to `"fail"` once its high-risk lines are proven.

## v0.75.0: the ask server restarts itself after an upgrade, and a test for new parts

- **No more `npx wf view stop` after an upgrade.** `wf ask page`, `wait`, and `wf view serve` now stop a question-pictures server older than the kit and start it again on the kit. A newer server is left alone, so two projects on different kit versions never take turns.
- **Open pages still send.** A server that starts again takes the token it ran with before, from the state folder, so a page open in the browser keeps its own token. Before, any restart made an open page's Send fail until it was reloaded.
- **A test for new parts.** `test/ask-parts.test.mjs` fails when a block, a question type, or a template lacks its drawing, its `fields` line, its reference row, or its example. `docs/design/ask-blocks.md` lists the places under Adding a part.
- **What changes in a project.** Nothing. The first `wf ask page` after this upgrade restarts the server by itself.

## v0.74.0: ask page examples build as printed, with `fields` and `--check`

- **Every example builds as it is.** In a project, `npx wf ask example <template>` writes a stand-in picture for each screen the example names, under `.cache/view/example-pictures/`, and prints the spec with those paths. Before, 5 of the 12 examples failed on pictures a project does not have.
- **`npx wf ask fields <part>`** prints one template's, question type's, or block's fields and limits, from the lists the spec check uses. With no part it lists them all. An agent reads a few lines in place of the skill and its references.
- **`npx wf ask page <spec> --check`** checks a spec, finds its pictures, and prints the advice, and builds nothing: the page that is open stays, and nobody is told.
- **What changes in a project.** Nothing. `.cache/view` is already out of the repository.

## v0.73.0: a review's verdicts stay in view, and pictures have one row of controls

- **A paged review takes the window's width**, up to 1240 px, with no rail beside it: the strip already lists the frames. This covers `compare`, `frame-review`, and `storyboard`.
- **The verdicts stay in view** above the footer while the picture scrolls under them. Before, they sat below the window. On a window narrower than 700 px they stay under the picture, so they never cover it.
- **One row of controls.** One picture's label, name, and size sit in its bar with Fit, Comment, Full size, and Expand, in place of a bar and a caption. A compare's two sizes moved from the bar to the line above the pictures, and its comment button is always "Comment".
- **What changes in a project.** Rebuild open ask pages, or reload them after `npx wf view stop`.

## v0.72.0: long ask pages show how far you are

- **Each table counts its rows**, such as 18 of 20, beside its heading.
- **A filter on a table page** shows All, Open, or Not as recommended. It is applied when you pick it, so a row does not leave as you answer it; a table with no row to show leaves with its heading.
- **The receipt leads with what differs.** Past eight answers that are plainly the recommendation, the receipt counts them, lists the other answers first, and folds the agreements under one line. A table's row is named by its first cell as well as its ID.
- **One rule.** What counts as a plain agreement is the same for the receipt and the agent's brief answers: the recommended choice with no note, text, owner, pin, or reply.
- **What changes in a project.** Rebuild open ask pages, or reload them after `npx wf view stop`.

## v0.71.2: small ask page changes from the review

- **The fold bar shows from four questions up.** Select all, Expand all, Fold answered, and Collapse all no longer sit above a page of one to three questions. Their keys still work.
- **The first Tab goes to the current question's answer.** Before, it went to the header's All asks link, with the first question many Tabs away.
- **Suggested edits read more easily.** Added words keep the text's own colour on a stronger green, with more space after a removed word.
- **Form fields take the theme.** Number, date, and select fields looked like the browser's own, white in a dark page.
- **Small things take a click on more room.** The previous and next ask arrows are at least 28 px wide, and a select box takes a click on 30 px while looking the same.
- **What changes in a project.** Rebuild open ask pages, or reload them after `npx wf view stop`.

## v0.71.1: ask page fixes from the review

- **The wheel scrolls the page** over a picture, or over a table that fits its box. Before, a box with nothing more to show still kept the wheel, so the page stood still under the mouse.
- **The keys work in Expand.** A verdict's key, the arrows, C, Z, and F did nothing while the pictures filled the window. Now they work, the next frame opens expanded too, and the bar says which frame it is, such as 2 of 3.
- **R takes a table row's recommendation.** It said the row had none.
- **The agent's answers carry local time**, as the page shows it. They carried UTC with no mark, so an evening send read as the day before.
- **Wording.** "1 question", "Send it as", and "Leave it open" where there is one. After a status page with no questions is built, the next step printed is `wf ask live`, not `wait`.
- **What changes in a project.** Rebuild open ask pages, or reload them after `npx wf view stop`.

## v0.71.0: ask pages answer in brief, and name a field they do not know

- **Brief answers.** `wf ask wait`, `answers`, and `import` now start with a count: how many were answered, how many as recommended with nothing added, and how many are open. Past eight plain agreements, only the other answers are listed. A 117-row review comes back in about 10 lines in place of 145.
- **`npx wf ask answers <id> --all`** lists every answer, as before. The JSON file, the export, and the history do not change.
- **An unknown field stops the build.** A field the kit does not know, on the spec, an item, an option, or a picture, is a problem that names the nearest field, such as "no field typ; did you mean type?". Before, a misspelt field was dropped and the page built without it.
- **What changes in a project.** A spec that carried an extra field now fails once and says which; take the field out. A project's own template names its items' fields itself, so its items are not checked.

## v0.70.0: ask pages leave room for the answer

From a review of the ask pages on every template and a 117-row test-data page.

- **Short options sit in one row.** Options with no description, such as a plan's Approve and Change or a sign-off's Done and Object, are one row in place of a stack. A four-step plan fits one screen in place of two.
- **Shared options are described once.** Three or more questions with the same described options, such as a triage's verdicts, say what each means once above the questions, then show one row each. The left and right arrow keys move along a row.
- **A picture leaves room for its answer.** Beside a question's answer, Fit is about a third of the window, so the options are on the same screen. Expand (F) and the paged reviews keep their room.
- **A table page takes the window's width**, up to 1240 px, with no rail of row ids beside it. A test-data review shows seven rules a screen in place of four.
- **What changes in a project.** Rebuild open ask pages, or reload them after `npx wf view stop`.

## v0.69.2: acceptance lines are plain for the client

- **No date or decision ID in an acceptance line.** The lines go to the client's board, so a note such as "(added 2026-11-14, D-GM-047)" moves to the area's `story-changes.md`, `| Line | Change | Date | Decision |`. doc:check warns for a line that holds one.
- **The board leaves out a line marked Removed.** It keeps its place in the story so no ID moves, and the client is shown only what is promised.
- **A proof row may name a rule**, such as `| GM-07.8 | R-GM-27 |`: one test of that rule covers the line in every state, so each story's "the step finishes with AI off" needs no test or walk of its own.
- **Chunk ids like `38h2`** are accepted by `wf ready`, `wf done`, lanes, and the screen list; before, a digit after the letters was refused.
- **What changes in a project.** Run `npx wf docs sync`, then move each line's note to `story-changes.md` as doc:check lists them. The next board sync rewrites the pinned comments without Removed lines.

## v0.69.1: the last of Levels and tags is gone

- **Gone from the kit:** a check's Level and Setup columns and everything that read them, `npx wf testdata tag`, `npx wf testdata ids`, the "moved by the tags" table on a review page, and `prune --owner`. A check row is `| ID | Check | Stories | Rules | By |`, and is only read so a test that cites it still names it.
- **`prune` takes every check row nothing cites**, for built stories. It no longer keeps a row for being tagged core or `+harm`.
- **Fixed:** `test-data-formats.md` repeated its sections from Rules to Edge-case fixtures in v0.69.0. `npx wf testdata` with no step now prints its usage; it had thrown since v0.68.0.
- **What changes in a project.** Run `npx wf docs sync`. Take the `Setup` and `Level` columns out of any check table that still has them; nothing reads them.

## v0.69.0: acceptance lines are the checks, and the designer designs data within a budget

Freeorbit's spec had grown to 560 checks and 308 rules for 105 stories. Half were cited by no code, one story's 7 acceptance lines were named in 61 spec rows, and every limit was a warning.

- **Acceptance lines are the checks.** Each has an ID by its place in its story, such as `GM-07.3`, and a test or a scenario cites the line it proves. `npx wf id GM-07.3` finds it.
  - A new line goes last, and a line taken out stays as `- Removed (<date>).`, so no other line's ID moves.
  - A line no test can prove has a row in the area's proof table, `| Line | By |`, with `walk`, `walked <chunk>`, or a later chunk.
- **The chunk gate** is on the acceptance lines of the chunk's stories, and their product and safety rules. `wf done chunk` no longer reads check rows.
- **The designer designs data**: datasets, journey states, input classes, and edge-case fixtures. It writes no checks, no Levels, and no product rules, and its tag mode is gone.
  - What it thinks a story forgot it proposes as an acceptance line, at most two a story, for the story's owner.
- **Budgets are held by the tool.**
  - `npx wf testdata budget <area> [ids]` prints each story's fixtures against its cap, as the `Budget:` block the skill pastes into the designer's prompt.
  - `npx wf testdata delta <area> <file>` fails a return with more than 5 questions, more than 2 proposed lines a story, or any check row. What is over is cut, and the designer is not run again.
  - `refresh-close` refuses when a refresh took a story over its fixture cap; an overage from before it only warns, in doc:check. `testdata.limits.allow` names the owner's exceptions.
- **Risk goes on the line.** An acceptance line ends `Risk: high (<why>)`; a story's own Risk line still marks every line.
  - Fixtures: five for a story tagged whole, two for each high-risk line, none for a low-risk story.
  - doc:check warns when more than a third of an area's acceptance lines are high (`testdata.limits.highShare`).
- **Solo review is one page.** With `team: "solo"`, `npx wf testdata review <area>` puts the craft rules on the owner's page as one row. Review pages hold rules only.
- **A rule's Type comes from its category** where it can: Stand-ins and Data markers are craft, Never sent or stored is safety. Only the rest warn as untyped.
- **Check rows stay readable.** A test that cites `C-GM-41` still names it. Nothing gates, budgets, or reviews them. `npx wf testdata prune <area> [--write]` takes out those no code cites, for built stories.
- **Gone:** `testdata.limits.checks`, the check budgets and their warnings, and the "no ID" and "rare check" warnings. `npx wf testdata tag` and `ids` remain for a spec that still uses them.
- **What changes in a project.**
  1. Run `npx wf docs sync`. A config that still sets `testdata.limits.checks` keeps working; the key does nothing, so take it out when convenient.
  2. Set `testdata.chunkChecks` to `"warn"` for chunks in flight, whose tests cite check IDs. From the next chunk, tests cite acceptance lines.
  3. Run `npx wf testdata prune <area>` for each area, read the list, then `--write`.
  4. As stories come up, move `Risk: high` from the story to the lines that are.

## v0.68.0: the owner can drop a check or rule at any review

- **Drop**, beside Fine, A gap, and Wrong on a test-data review page, is for a row not worth testing at all. The note says why. Before, a row could be turned down only while it was proposed.
- **`npx wf testdata drop <area> --from <ask id> [--write]`** applies a page's Drops. `drop <area> <ID>... --why "<why>"` drops rows by ID. It is a dry run without `--write`.
  - Each row leaves the spec, its proposed edits too, with no designer round trip, since the owner decides it.
  - It joins a `## Dropped` table in the area's README, `| ID | What | Why | Dropped |`.
  - It names the code that cites each row, for the citation to come out, or the test when proving that row was all it did.
- **Dropped stays dropped.** The designer reads the Dropped table and never proposes those rows again. A dropped ID is never reused; `wf testdata ids` numbers past it. doc:check fails a row that brings one back, and says "was dropped" for a cited one.
- A review page's option may carry its own `glyph`, where its kind's would mislead: Drop shows ✕.
- **What changes in a project.** Run `npx wf docs sync`. After a review page is sent, run `npx wf testdata drop <area> --from <its id> --write`.

## v0.67.3: long tables scroll in their own box

- **A long or wide table** on an ask page (a test-data review, a grid question, a table block) now scrolls inside a box at most 70% of the window tall, both ways, with its header kept in view. Before, its sideways scroll bar sat at the table's foot, a page or more below.
- **Every text column wraps.** Only the select box, the verdict, and the note keep to one line, so a review row with two text columns no longer runs off to the right.
- **The review page's moved table** shows "Reworded as" only when the tags reworded the row, in place of repeating it.
- **What changes in a project.** Rebuild open ask pages, or reload them after `npx wf view stop`.

## v0.67.2: a Glob may name its folder in the pattern

- A blind agent's Glob that names its folder in the pattern, such as `docs/app/test-data/**/*.md` with no path, was judged as a search of the whole project and refused. The guard now reads the folder from the pattern's start, or the one file when it has no wildcard, and checks that. A pattern naming a folder off the agent's list is still refused.
- **What changes in a project.** Move the pin to `v0.67.2`, then restart Claude Code so the hook reloads.

## v0.67.1: a blind agent may search a file it may read

- The blind agents' guard refused the test-data designer's search of `user-stories.md` for Risk lines in tag mode, since searches were allowed only in the test-data folders. A blind agent may now search any one file it may read, which shows nothing reading it would not. A folder is still searched only from its own list.
- **What changes in a project.** Move the pin to `v0.67.1`, then restart Claude Code so the hook reloads.

## v0.67.0: the owner reviews only what is theirs, in plain words

- **Who a row is for.** Each check gets a Level, and each rule a Type:
  - Levels are `core` (the story's promise), `likely` (what users often hit), `rare` (unusual input or timing), and `polish` (help text and labels). Any Level takes `+harm` where breaking it would leak or lose data, send something wrongly, or give legally wrong advice.
  - Types are `product` (how the app behaves), `safety` (a privacy or safety promise), and `craft` (how test data and stand-ins are built).
  - A sample of Freeorbit's spec read 28% core, 39% likely, 12% rare, and 21% polish; its rules read 10% product, 25% safety, and 65% craft.
- **The owner's rows** are core and `+harm` checks, product rules, and safety rules (one yes/no list), with the area's new `glossary.md` of domain words in plain terms. **The team's** are the rest; when the owner is also the developer, they accept those in bulk.
- **Plain words.** A checks table gains a `Setup` column for scenario, fixture, and token names, so the Check cell reads as a person would say it. doc:check fails code names in a core or `+harm` check, and warns in a product rule.
- **`npx wf testdata review <area> [--chunk <id>] [--team]`** prints the ask page of the owner's rows, by story and plain, or the team's. Pipe it to `npx wf ask page -`. Every row is recommended Fine, so Take all recommendations accepts a table, and only a doubted row needs a mark. A `testdata` page's rows may now carry `recommended` and `why`.
- **Budgets by Level.** `testdata.limits.checks` gains `core: 3` and `likely: 5` a story. Rare checks go only on a story with `Risk: high`, and doc:check warns otherwise. An untagged check counts against the old `story: 8`.
- **The chunk gate by Level.** `wf done chunk` fails on the owner's rows proven by nothing. A likely check warns. Rare checks and craft rules are the team's and not gated: a craft rule is proven by one sweep test in the generator, a rare check by its input class's test (CS-TEST). A polish check is walked at sign-off.
- **Tagging a spec written before Levels.**
  - The designer's new tag mode returns each row's Level or Type, a plain Check and its Setup where needed, and the area's `glossary.md`, changing no row's meaning.
  - `npx wf testdata tag <area> <tags.md> [--write]` applies that table, adding the columns.
  - Each row a tag moves off the owner's side (a likely, rare, or polish check, or a craft rule) is listed in `.cache/testdata/moved-<area>.md`. The owner's review pages show those rows once, to confirm in bulk or take back, so no model judgment removes a row from them unseen.
  - `testdata.untagged` is `warn` for this release: an untagged row is the owner's and gated, as before. The next release makes it `fail`.
- **Supersedes:**
  - the per-story check budget of eight (v0.62.0), now per Level;
  - the review of rules "a category at a time" (v0.48.0), now product and safety rules for the owner and craft rules for the team;
  - "every check is gated" (v0.66.0), now the owner's rows only.
- **What changes in a project.**
  1. Run `npx wf docs sync`.
  2. For each area, run the designer in tag mode, then `npx wf testdata tag <area> <tags.md> --write`, and save its glossary.
  3. Review the owner's page once with `npx wf testdata review <area> | npx wf ask page -`. That first use is also the check that the tags are right.
  4. A generator that fingerprints the spec leaves out `## Rules` and `## Gaps`.

## v0.66.1: cite first, then write

- **CS-TEST, "Cite first, then write."** To prove a check or rule, cite it in the test that already shows it; one test, or one table's rows, may cite several. A new test is only for what no test shows, never one written only to carry a citation.
- `wf testdata trace --chunk` and the chunk-end step say the same. The code reviewer flags a test that adds nothing but an ID.
- **What changes in a project.** Run `npx wf docs sync`.

## v0.66.0: every check and rule is proven, walked, left to a named chunk, or disputed

- **A chunk's checks.** `npx wf testdata trace --chunk <id>` sorts the checks of the chunk's stories, read from its build-order row (a range such as `DR-01 to DR-20` counts each story):
  - proven: a test or a scenario cites its ID (a test's body or the comments above it, or a file under tests, e2e, or scenarios; a mention in app code, or in a fixture the generator writes, proves nothing), or By says `walked <a done chunk>`;
  - walk: for the owner's sign-off page;
  - later: By names another open chunk, a lane such as `CH-01-fe` included; a By naming no open chunk is unproven, and says so;
  - disputed: a `dispute` row in its gaps table;
  - proven by nothing.
- **Chunk end** (`wf done chunk`) fails while any is proven by nothing, and fails whenever the trace cannot run, in warn mode too. `testdata.chunkChecks` is `fail` by default, or `warn` or `off` for a project whose tests do not cite check IDs yet. On Freeorbit, chunk 38f has 191 checks: 13 to walk, and 178 that no test cites yet.
- **Walk checks reach the sign-off page**, one row each by ID. Once signed off, By becomes `walked <chunk>`, so a later chunk sharing the story never asks again. Proof is a citation, never a rerun, so a check proven once stays proven.
- **The e2e tester** reads the Checks table for a journey's stories, cites a check's ID in a finding, and finds datasets by `### DS-<prefix>-<n>.` as well as the old `### D<n>.`. It looked only for the old heading, which v0.64.0's rename removed.
- **A disputed check.** When a test shows a check is wrong, the main agent adds a `dispute` row to the area's gaps table, naming the check, and never edits the check by hand. The next refresh answers it.
- **Rules too.**
  - The chunk view and its gate include the accepted rules of the chunk's stories. On Freeorbit, chunk 38f has 105 rules beside its 191 checks, and 23 of the 296 are proven by a test today.
  - A rules table may have a `By` column: a later chunk's id parks a rule until then, in place of "Parked until" in the Accepted cell.
  - An accepted rule is never edited in place. A change is proposed under Proposed rules with its own ID and Accepted `edit`, and accepting it sets a new date, so the date always covers the words. A dispute row may name a rule.
- **doc:check fails** a table whose rows a blank line cuts from its header, since no tool reads them. It also fails a rule or check that a check, fixture, input class, or dispute cites but no spec defines. On Freeorbit it finds one cut table, in `downlink/test-data/prepare/README.md`, which hides R-DR-64, 86, and 88.
- **doc:check warns** for proposed rules waiting on the reviewer, and for a rule two flow areas cite that is not in `core.md`, the 10 on Freeorbit.
- **What changes in a project.** Run `npx wf docs sync`. Remove the blank line doc:check names. Set `testdata.chunkChecks` to `warn` until tests cite check and rule IDs, if that is far off. Move "Parked until" out of an Accepted cell into `By`.

## v0.65.3: pictures expand to the window, and nothing scrolls the page sideways

- **The page no longer scrolls sideways.** A question's column took its content's width, so a picture at 100%, or a wide table or diff, made the whole page wider with its own scroll bar. Now each scrolls in its own box.
- **Expand (F)** shows a question's pictures in the whole window, over the header and footer, where Fit is as big as the screen allows. The compare views, zoom, comments, and the verdicts work there; Esc or Close puts it back.
- **Swipe past Fit.** The line and where the pictures are cut now agree at any zoom: the overlay was the box's width while the cut was the picture's.
- **Drag to move** around a picture past Fit, with a grab cursor. On Swipe, where a drag moves the line, the scroll bars or the wheel move it.
- **What changes in a project.** Rebuild open ask pages, or reload them after `npx wf view stop`.

## v0.65.2: macOS notifications fall back to osascript

- **terminal-notifier that macOS has not allowed** exits with "Notifications are not allowed for this application", as CI's macOS runner showed. The server now tries `osascript` next, and uses it from then on; `wf view notify` tries them in the same order.
- **The macOS test** runs `osascript` itself, which every Mac has.
- **What changes in a project.** `npx wf view stop`, so the server restarts on the new kit.

## v0.65.1: ask pages leave no choice in the chat, and notify in the built-in browser

- **No lingering choice.** The `ask-page` skill and `AGENTS.md` now say to end the turn after `wf ask wait`, with no question, buttons, or "Sent it" choice in the chat. `wait` wakes the agent when the page is sent; a choice in the chat stayed open after the answers went.
- **Notifications in Claude's built-in browser.** The pane shows no web notification, so the question-pictures server now shows them on the desktop, with `notify-send` on Linux or `osascript` on macOS. The browser's own notifications are the fallback.
  - The server only takes a notification from its own pages, each with its token; the inbox has one too.
  - It shows at most one a second, and the same one once a minute, as short plain text.
- **On macOS**, `terminal-notifier` is used when it is installed (`brew install terminal-notifier`), else `osascript`. macOS lists osascript's notifications as Script Editor's, so Script Editor must be allowed in System Settings, Notifications. CI's macOS job runs the real command.
- **`npx wf view notify`** sends one notification now, through the same command, and says what to check when none appears. A failed notification is logged by the server.
- **Told while you are away.** A reply, or a live page finishing, is told when the page lacks focus: another tab, or the chat beside the pane. Before, a visible pane never told.
- **What changes in a project.** Run `npx wf docs sync`, and `npx wf view stop` so the server restarts on the new kit. Then turn on "Tell me when an agent asks" in a page's ⋯ menu, or Notify me on the inbox.

## v0.65.0: `wf testdata merge` and `fold`, from Freeorbit's scripts

- **`npx wf testdata merge <folder> [--write]`** makes a flow area's folder one file, `<folder>.md`.
  - Each table goes to the section its header names, in the formats doc's order, and tables with the same header in one section become one.
  - A datasets file, or a file named for one part (`rules.md`, `data.md`, `states.md`, `gaps.md`, `checks.md`), goes whole, so a dataset keeps its own table.
  - A topic file's lead stays, under an italic label of its topic. The README's file table goes.
- **`npx wf testdata fold <file> <sibling> [--write]`** puts a small file into a sibling in its folder. The folder README's row for it joins the sibling's.
- **Links.** A link inside the moved text is rewritten for its new place. A link to a sibling points at the section its text went to, labelled with that file's topic when the label was only its name. Every other doc's link to a file now gone points at the new one, and the docs index keeps one row for it.
- **Safe by default.**
  - Both are a dry run without `--write`. Nothing is written unless the data rows before and after are the same, and a merge never overwrites a file, ignored ones included.
  - They work only on an area's test-data flow areas, and refuse a symbolic link. Links inside code are left as written.
  - In the docs index, only a row the move made repeat another is dropped.
- **doc:check** names the command. "Make it one file" comes only when the merge itself fits `testdata.limits.lines`. A fold names a sibling with room, a topic file before a named one.
- **Measured on Freeorbit**, from before its own merges: 14 merges and 31 folds took the spec from 230 files to 128 (App 66 to 15, Uplink 90 to 69, Downlink 74 to 44), with every row kept and doc:check passing. Its own scripts reached 141.
- **What changes in a project.** Run `npx wf docs sync`. Then run each command doc:check names, a dry run first, and commit per area.

## v0.64.1: rename-ids fixed from Freeorbit's first run, and a deep review

- **rename-ids.**
  - In an area's docs folder, an old ID is that area's, defined now or retired. Before, `D10` in Uplink's history became the App's `DS-APP-10`, and a retired `D16` was left as it was.
  - In code only comments and string literals change, so `const D23` and `D27::Tiny` still compile. A JS template's `${…}` counts as code.
  - Left alone: product data files (JSON, TOML, YAML outside tests and fixtures), symbolic links, and the kit's own docs.
  - Where the path names no area, a story or decision ID on the same line can name it. An ID the path's area does not know, which another area defines, is listed for a person.
- **doc:check.**
  - `C-GM-49` no longer reads as story `GM-49`.
  - A deleted file that is not yet staged no longer crashes it.
  - "Make it one file" comes only when that file, without its README, fits `testdata.limits.lines`.
- **The blind agents' guard** takes a chunk worktree as its root, so the test-data designer can read there. Only the project, or a git worktree of the same repository, can be the root: a parent folder's config, or a fixture's, never sets the policy.
- **One pattern source.** doc:check, the story checks, `wf id`, and `rename-ids` build their ID patterns from `lib/ids.mjs`. A story is two digits everywhere. A project with no area prefixes has no area kinds. `wf id` shows a line's terminal escapes as `�`.
- **What changes in a project.** Run `npx wf docs sync`, then follow v0.64.0's steps. On Freeorbit the dry run renames 4,626 mentions in 363 files, and lists 212 for a person. Its generator must read `### DS-<prefix>-NN.` headings, since tests holding sample spec text are renamed too.

## v0.64.0: every ID is unique across the app, and `wf id` finds one

- **Area-qualified IDs.** A rule, check, gap, or dataset ID now carries its area's prefix: `R-GM-119`, `C-GM-41`, `G-GM-03`, and `### DS-GM-27.`. The letter says the kind (Rule, Check, Gap, DataSet); the prefix says the area.
  - Before, two areas could both have an `R-76`: on Freeorbit, 87 rule IDs were in both plugins, datasets D23 to D34 in both, and `C-01` in every area.
  - Fixture, state, and input names are unique across the app too.
- **`docs/workflow/ids.md`** lists every kind of ID, its pattern, an example, and where it is defined. The patterns live in one table in the kit (`lib/ids.mjs`) that every command reads, and a kit test keeps the doc in step with it. `AGENTS.md` points at it.
- **`npx wf id <ID> [--all]`** says what an ID is, where it is defined, and each line that cites it, as spec, docs, logs, tests, and code. It matches whole IDs only, and finds a name written with underscores too. Use it before searching by hand.
- **`npx wf testdata rename-ids [area] [--write] [--all]`** qualifies the old IDs, in the spec and wherever they are cited.
  - An ID one area defines is that area's anywhere.
  - One several define is told apart by its place: the area's docs folder, a path with the area's id as a folder or file name, or its `code` paths.
  - Anything else is listed for a person, never guessed. It is a dry run without `--write`.
- **doc:check.** It fails an ID defined twice in the app, or with another area's prefix. It warns for old IDs, and for a name defined in two areas.
- **Bigger files, fewer of them.** `testdata.limits.lines` goes from 40 to 100, about a page. At 40, Freeorbit had 230 spec files averaging 19 lines; at 100 its move area went from 12 files to 4 with every row kept.
  - New `testdata.limits.folder` (150): doc:check advises making a flow area's folder one file when it is all under that.
  - New `testdata.limits.small` (15): it advises folding a file under that into a sibling.
  - The designer writes to the new sizes.
- **What changes in a project.**
  1. Run `npx wf docs sync`.
  2. Run `npx wf testdata rename-ids` and read the dry run. On Freeorbit it renames 935 IDs across 430 files, and lists 147 mentions for a person, 69 of them in one research file.
  3. Run it again with `--write`, settle the listed ones by hand, and commit that alone.
  4. Then merge the folders doc:check names, one flow area at a time, as their refresh comes.

## v0.63.0: every check has an ID

- **Check IDs.** A checks table is now `| ID | Check | Stories | Rules | By |`.
  - Each check has `C-NN`, the area's next free number, never reused or renumbered, as rules have `R-NN`.
  - A test cites the check it proves, such as `// C-41`, so `npx wf testdata trace` lists the checks nothing proves.
  - `By: walk` marks a check only the walk through the app by hand can prove; the trace leaves it out.
- **`npx wf testdata ids <area>`** gives every check without an ID its own, in file order, and adds the ID column where a table has none. A second run changes nothing.
- **doc:check.** It fails a check ID used twice in an area. It warns, once per area, for checks with no ID.
- **The designer and deltas** name checks by ID.
- **What else is indexed.** Every other thing a test or a delta points at already has an ID: stories, rules, datasets, decisions, gaps, open questions, and named fixtures, states, and inputs.
  - Acceptance lines and input classes keep none. A check is the testable form of an acceptance, and a test reads an input's classes as data.
- **What changes in a project.** Run `npx wf docs sync`, then `npx wf testdata ids <area>` for each area. On Freeorbit that numbers 527 checks in 61 files. Until tests cite them, the trace lists every check as unproven; that list is the gap to close as tests are touched.

## v0.62.0: checks say what rules do not, the spec comes just in time, and a trace

- **Checks.** A check now says what a flow shows that no rule already says.
  - A rule that holds everywhere (nothing in a log, AI off, a restart) lives once in `core.md`, with one test across every state.
  - `testdata.limits.checks` allows about 8 checks a story and 30 a flow area.
  - doc:check warns past those, and when one check is written in 3 or more files.
- **Just in time.** A first draft covers the stories of this chunk and the next. A later chunk's flow areas are written when it starts, so no spec is refreshed for code not yet begun.
- **`npx wf testdata trace [area] [--all]`** lists the spec rows no code names (rules, fixtures, inputs, states, datasets), and the tests that name no row and no story. It reports facts, and nothing fails.
- **CS-TEST** adds three lines:
  - a test reads the spec's values, never retypes them, and cites what it proves;
  - a skip for a missing tool is a failure in the full check;
  - the tests a change touches run first, and changed-line coverage may report what a change left untested.
- **On Freeorbit.** doc:check now warns for 7 flow areas over 30 checks, and for "all of the above with AI off and no model" in 14 files. The trace finds 78 spec ids no code names (the Guides tab is not built yet), and tests that still cite retired ids, such as `asst-page-injection`.
- Run `npx wf docs sync`.

## v0.61.0: every template has its moment

- **One table.** The `ask-page` skill's "Which part for which question" now covers every template, question type, and block. Each template's items moved to the skill's `reference/templates.md`. For example:
  - `batch` for several roles;
  - `triage` for the open questions, or review findings with their verdicts;
  - `rank` for an order, `plan` to approve, and `signoff` to close a chunk;
  - `naming` for words, and `testdata` for rule rows;
  - `compare`, `frame-review`, or `storyboard` for screens, and `status` while a step runs.
- **Each moment names its template:**
  - chunk start: a `batch` page by role, the order a `rank` question, open questions on `triage`, and a plan on `plan`;
  - what the owner checks by hand at chunk end: `signoff`;
  - the build order: `rank`;
  - a story check: `batch`;
  - test-data rules: a `testdata` page;
  - code review and E2E verdicts: `triage` with their verdicts;
  - screen-review differences: a `compare` page from `annotate --ask`.

  The e2e skill no longer asks in fixed batches of five; it follows the asking rules.
- **Template advice.** `wf ask page` now prints it:
  - a decision page asking several roles (batch);
  - open questions (triage), or the same accept or reject on many items (triage with verdicts);
  - pictures each given a verdict (frame-review or compare);
  - a question that judges several rules at once (testdata).

  On Freeorbit it names `38f-rules`, where each category's rules are accepted together.
- Run `npx wf docs sync` for the workflow docs.

## v0.60.0: ask pages use their parts for pictures

- **`wf design annotate <spec> --ask`.** For an ask page, it draws no joined sheet.
  - It writes each picture on its own, plus `<out>.ask.json`: the spec's pictures with their boxes as data.
  - A frame followed by its app picture is one compare pair, or the pairs `pairs` names.
  - The page then draws the numbered boxes, zooms, compares by swipe, onion skin, or difference, and takes pins.
- **The rules.** `AGENTS.md` and the design skill now say never to put the joined sheet on an ask page; the sheet is for the chat. The `ask-page` skill gains "Which part for which question":
  - a frame against the app is a compare pair;
  - several frames are a frame review;
  - where to look is boxes as data;
  - numbers are tiles or charts, logs are tables, text changes are diffs, and context is a text block;
  - the choice is its own question after the evidence.
- **Pictures advice.** `wf ask page` now prints it, beside the grouping advice:
  - a picture that looks like several frames joined in one sheet;
  - a question that names a box its pictures do not have, or that shows no picture;
  - a frame against the app with no compare pair.

  On Freeorbit's `38f2-review` page it names all three.
- **Settings are kept.** Questions now start expanded (Expand all).
  - How they fold, the zoom, and the compare view join the look in this browser's saved settings. Before, they were kept for one tab, and folding for one page.
  - Every choice is kept until **Reset settings** in the ⋯ menu or the command list. Reset puts back the look, folding, zoom, compare view, inbox filters, and notifications, with an Undo.
- Run `npx wf docs sync` for the new `AGENTS.md` lines.

## v0.59.0: fewer, plainer unit tests

- **CS-TEST** in `code-standards.md` now says:
  - a rule is tested where it lives, and a caller gets one test that it uses the rule;
  - tests that differ only in their values are one table (rstest or test-case in Rust, a loop or `test.each` in JavaScript), each row saying what it shows;
  - a rule that holds for every input gets a property test (proptest, fast-check);
  - a project that runs a mutation tool in `review.scans.full`, such as cargo-mutants or Stryker, prunes the tests that kill no mutant another test leaves alive.
- **The structure scan** (`structure-scan.py`) adds two facts for the structure review:
  - the tests in one file that differ only in their values, which one table could hold;
  - the files with the most tests.

  On Freeorbit it finds two such groups, in `dates.rs` and `takeout/archive.rs`. Its other tests vary in what they set up and check.
- Run `npx wf docs sync` for the new CS-TEST lines.

## v0.58.0: test data lists an input's classes once

- **Input classes.** A new table in the test-data formats: `| Input | Class | Values | Expect | Stories | Rules |`, one row a class of one input, such as a pasted address or an imported file. The unhappy paths (empty, at and past a limit, malformed, duplicated, encodings, dates) are listed once, for the input, in `formats.md` or the one flow that has it, and tested once where the rule lives, with no fixture file and no journey state.
- **Fixtures are for the flow.** An edge-case fixture now shows only what a flow alone can: a state, an order, an interruption, a restart. A case that varies one input's value is a class.
- **A budget.** About five fixtures a story, fifteen a flow area, and four on one rule, in `testdata.limits.fixtures`. The designer merges rows, or asks the reviewer about a row kept past it.
- **doc:check warns.** It now warns for:
  - an input class listed twice;
  - a fixture that reaches `unit`;
  - fixtures past a budget.

  They are warnings, never failures.
- **What changes in a project.** Nothing breaks: existing fixture tables still parse. A spec written before this warns where it is over budget, which is the list to prune. Freeorbit's spec gives 69 such warnings today. Run `npx wf docs sync` for the new formats doc.

## v0.57.0: ask pages group their questions

- **The rule.** `AGENTS.md` now asks the agent to group what it asks: one page for what blocks the same piece of work, related questions together under what they decide, and questions of the same shape as one. The `ask-page` skill has a Grouping section on how.
- **The advice.** `wf ask page` prints Grouping advice, and still builds the page:
  - more than eight questions with no groups or sections;
  - three or more written-out questions with the same options, which could be one grid;
  - more than about fifteen answers, which could go step by step or on a second page.
- **The skill.** A project's own templates and many sessions moved to the skill's `reference/`.
- Run `npx wf docs sync` to bring the new `AGENTS.md` line in.

## v0.56.0: ask pages move smoothly

- **What glides.** Rank items, bucket cards, sorted or filtered table rows, and inbox rows glide to their new place instead of jumping.
- **What opens and closes.** Follow-ups open and close in place, steps slide in from the side, and popovers fade as they close.
- **What draws in.** Charts draw themselves in the first time they come into view: bars grow, lines run, and a diagram's boxes come in before its arrows. A live page's bar eases, its numbers count up, new log lines slide in, and a block already there no longer flashes on an update.
- **What else.** A new theme, accent, or light or dark cross-fades, and buttons give a little under a press.
- **The Motion setting.** Motion in the ⋯ menu is System by default, which follows the computer's setting for less motion. Full, Subtle (fades only), or Off is the person's own choice and wins over the computer. `off: ["motion"]` or `ask.off` turns it off for a page or a project.
- **How it moves.** One motion part, `lib/ask/browser/motion.js`, holds the timings (140, 220, and 320 ms) and the moves. Only position, size, and opacity move, and nothing waits on a move.
- Nothing to change in a project. Rebuild any open ask page with `npx wf ask page`.

## v0.55.0: live ask pages

- **A live page.** A `status` page, or one with `"live": true`, shows where a step stands while it runs: its state, step, progress, log, and blocks. It redraws in place as the agent runs `npx wf ask live <id> --step … --progress 3/12 --log … --blocks …`.
- **Replies.** `npx wf ask reply <id> <question> <text>` puts the agent's reply under a question. The page asks again, and the person's reply comes back with the answers.
- **History.** Every send keeps a round. `npx wf ask history [<id>]` lists them, the page's ⋯ menu shows Earlier answers, and `wf ask export` adds them as Markdown.
- **Changes.** A page asked again marks its New and Changed questions and lists what was removed.
- **Steps.** `"steps": true` shows one section at a time, each a step. A `questions` block with a `group` or `ids` places those questions, so each step asks its own.
- **Waiting.** A served page's tab shows how many asks wait. The person can turn on a browser notification for a new ask, a reply, or a live page finishing.
- **Off.** Each of these turns off with `off` or `ask.off`: `live`, `replies`, `history`, `changes`, `notify`, and `tabcount`.
- **The skill.** The `ask-page` skill keeps its steps and spec in `SKILL.md`, now under 10 KB. Blocks, answer types, and live pages moved to `reference/`, which it reads when a page needs them.
- Nothing to change in a project. Rebuild any open ask page with `npx wf ask page`, and restart the server with `npx wf view stop` so it serves the new routes.

## v0.54.1: fixes from the code review of blocks and richer answers

- **Exports.** A CSV export no longer carries spreadsheet formulas. A cell starting with `=`, `+`, `-`, `@`, a tab, or a return opens as text, unless it is a plain number.
- **Ledger tables.** A `ledger` table shows only open findings: proposed, accepted, or deferred, as the ledger's own script counts them. Fixed findings are left out.
- **Scale numbers.** A scale's number box takes only a number on its step, by the same rule the server checks, so a send is never refused for 2.5 on a whole-number scale.
- **Limits.** Limits are checked before the work they guard: more than 60 blocks, 30 edits, or a diagram over 40 boxes or 80 links is refused before anything is worked out, and a long chain of boxes cannot overflow the stack. A word diff's limit counts what it compares.
- **Log paths.** A table's named source reads its log only inside the project, through no link that leads out.
- **Inside the kit.**
  - Each block kind is one record, in the spec checks (`BLOCK_DATA`) and on the page (`BLOCKS`).
  - The page's styles are parts under `lib/ask/browser/style/`.
  - The page and the record share one count of how far a grid, a sort, or edits has got.
- Nothing to change in a project. Rebuild any open ask page with `npx wf ask page`.

## v0.54.0: the review's verify pass is optional, and off by default

- `review.verify` in `.workflow/config.json` turns on the third review pass, which tries to disprove each draft finding on another model before the reviewer sees them. It is `false` by default: the security and structure passes' drafts go to the reviewer as written, and the run's summary says no verify pass ran.
- A project that wants the verify pass back sets `"review": { "verify": true }`. `review.models` still names the verify model for when it is on.

## v0.53.0: ask pages draw charts and diagrams

- New blocks: `chart` (bar, stacked bar, or line, one axis, with a tooltip, the arrow keys, and a table view), `diagram` (boxes and arrows the kit lays out), `timeline` (done, now, and next), and `board` (cards in columns, read only). A stats tile's `trend` draws a sparkline.
- A chart saves as SVG or CSV and copies as Markdown; a diagram saves as SVG or copies as Mermaid; a timeline and a board copy as Markdown.
- Each turns off with `off` or `ask.off`, like the other blocks.
- Nothing to change in a project. Rebuild any open ask page with `npx wf ask page`.

## v0.52.0: ask pages take richer answers

- A question can ask for a rating, a slider, or a number (`scale`), a choice for each row (`grid`), a sort into buckets (`buckets`), accepting or rejecting suggested edits (`edits`), or a small form whose fields are checked as they are filled (`form`). Each recommends in the advised templates, and R takes it.
- `showIf` makes a follow-up that shows only when an earlier answer fits; one not shown is not asked. `owners` lets the person assign a question. In comment mode a drag draws a box on a picture.
- `off` and `ask.off` take the new types, and `followups`, `owners`, and `regions`.
- Nothing to change in a project. Rebuild any open ask page with `npx wf ask page`.

## v0.51.0: ask pages show blocks

- A page can be made of `sections` of blocks around its questions: text, number tiles, tables, and before-and-after diffs. A table can read the open questions, the decisions, or the review ledger by name. A part kept in `.workflow/ask-parts/` is reused across pages. Each block exports its data as CSV, Markdown, or a diff.
- `off` on a page, or `ask.off` in `.workflow/config.json`, leaves out a block kind or a page feature: bulk answers, the outline, the command palette, pins, or the compare views.
- Each section is now one panel by default, its questions split by hairlines; Cards is still in the settings.
- Nothing to change in a project. The design and the phases still to come are in `docs/design/ask-blocks.md`.

## v0.50.1: fixes from the first code review of ask pages

- The kit's blind code reviewer read v0.48.2..v0.50.0, and every finding it kept was fixed. The question-pictures server now gives each ask page its own write token and serves every other file sandboxed, so no file under `.cache/view` can answer a page. Answers and its state files are written for the user alone. One broken `spec.json` no longer stops the server for every session.
- A failed send's retry can no longer send again later. Bulk answers make the same change as each question's own controls. New comment kinds are read without a restart. `wf doctor` and `wf view setup` now agree on the server entry.
- The server's code moved to `lib/view/`, and the page's script into parts under `lib/ask/browser/`.
- Nothing to change in a project. Rebuild any open ask page with `npx wf ask page`, and stop the old server with `npx wf view stop` so the new one starts.

## v0.50.0: ask pages, polished

- One layout for every ask page: a sticky header with who asked, the draft, the other waiting asks, and progress; an outline of the questions; answered ones folded to a line; and a footer with Send. A receipt after sending shows exactly what was sent.
- Keyboard first: J/K, 1–9, R, D, L, N, Enter to the next open question, Ctrl+K commands, Ctrl+Z undo, [ and ] between asks. Reviews add verdict keys that move to the next frame, comment mode for pins, and a filmstrip of verdict colours.
- The page's colours are Claude Desktop's tokens: it follows the installed Claude Desktop theme and offers every palette the app bundles, or one of six kit themes, each light and dark and checked for WCAG contrast. Nine accents or a colour of your own, four text sizes, and two densities.
- Each question is a card, with Sections, Lines, and Bands as other ways to set them apart. Expand all, Collapse all, Fold answered, and Select all above the questions. Folding, menus, dialogs, the send panel, the receipt, and moving between frames are animated, and still for reduced motion.
- `wf ask page` refuses over-long wording; `explain: true` on a question gives its reasons room.
- Nothing to change in a project. Rebuild any open ask page with `npx wf ask page`.

## v0.49.1: many sessions ask at once

- The `question-pictures` server is now one per machine, started on its own by `wf ask page` or `wf design annotate` and kept running apart from any session. Each project or worktree is served at `http://127.0.0.1:8765/<key>/`, so two sessions, projects, or worktrees no longer clash on the port or open each other's pages.
- `http://127.0.0.1:8765/` is an inbox of every ask, waiting first, with the repository, branch or worktree, and session that asked. A page another session still waits on is not replaced without `--replace`.
- Nothing to change in a project. Rebuild any open ask page with `npx wf ask page`, since its address now has the project's key. `npx wf view stop` stops the server.

## v0.49.0: ask pages

- `wf ask` builds a page of questions from a JSON spec and one of eleven templates: decision, batch, compare, frame review, storyboard, triage, rank, naming, test data, plan, and sign-off. It has no four-question limit; every option says what it means, choices carry a recommendation, and a bulk bar answers many at once. Pictures have boxes, pins, paging, and swipe, onion-skin, and difference compares. A project may add templates of its own, as data, in `.workflow/ask-templates/`. The answers come back to the agent through `wf ask wait`.
- The `question-pictures` server is now `npx wf view serve`, which takes the answers. Run `npx wf view setup` to replace the old python entry in `.claude/launch.json`, then restart that server in the browser pane. `wf doctor` checks it.
- Run `npx wf docs sync`: AGENTS.md's asking rules send more than four questions, or any visual question, to an ask page, and `asking.md` gains an Ask pages section.

## v0.48.2: a page shot that takes more than one window is joined again

- On the tauri kind, a `page <file>` step that needed more than one window, such as `wf screens`' narrow picture with the stress look, failed with `sh is not a function`: the part files were written, but the step that joins them with ImageMagick was handed a driver with no `sh`. The join now uses the kit's own.
- Nothing to change in a project. A screen run that skipped its narrow-stress pictures can shoot them again; leftover `*.part<N>.png` files under `.cache/screens/` can be deleted.

## v0.48.1: the review gate passes with the ledger edit committed

- `wf done chunk` and a chunk-end screen review passed only when the ledger's `Last reviewed` or `Deferred` line named HEAD itself, so committing the ledger edit with the chunk, as the `code-review-ledger` skill says, always failed the gate. They now also pass when the named commit is on HEAD's history and every commit after it changes only `logs.ledger` or `logs.ledgerClosed`. A change to any other file after it still needs another run or a deferral.
- Nothing to change in a project. Commit the ledger edit with the chunk, as the skill says; a ledger edit left uncommitted to get past the gate can now be committed.

## v0.48.0: test data in one-screen tables, a story check, and project kinds

- The `test-data-designer` has a `check` mode that returns only gaps and contradictions, as questions for the story's owner. Its rules, gaps, checks, and fixtures come back as tables with rule IDs and a category, and a flow area too long for one screen becomes a folder of one-screen files. Edge-case fixtures go only to stories with a `Risk: high (<why>)` line.
- The formats are in a new synced doc, `test-data-formats.md`, which the designer may read, with the kit's eight rule categories. A project adds its own in `testdata.categories`, each `{ name, use }`.
- `kind` names what the project is, `app` by default, and an area can set its own. `project-kinds.md` describes each kind, and Step 0 source analysis, outside registers, and packs for a domain product. Nothing else reads the kind yet but the designer.
- `wf doc:check` takes one index row for a folder's README that links its files, and fails a story's `Risk:` line that says neither high nor low. It warns for a test-data file past `testdata.limits.lines` (40), a flow area past `testdata.limits.areaKB` (40), a rules table's category on no list, an input class listed twice, a fixture that reaches `unit`, and fixtures past `testdata.limits.fixtures`. List files not yet split in `testdata.limits.loose`.
- `wf decision supersede` keeps the closed file newest on top, and takes several IDs before the one that replaces them, moving none when one is wrong. `wf question add` keeps every story ID given.
- After upgrading, run `npx wf docs sync`, then `npx wf doc:check`. Add each category its warnings name to `testdata.categories`, or rename it to the kit's, and list long test-data files in `testdata.limits.loose` until they are split. A folder's own index rows can then go. The project's `wf testdata` tool should read rules as the table in `test-data-formats.md`, finding columns by header.

## v0.47.0: the doctor checks the installed Claude Code plugins

- `wf doctor` reads Claude Code's own `plugins/installed_plugins.json` and `known_marketplaces.json`, under `CLAUDE_CONFIG_DIR` or `~/.claude`, not only `.claude/settings.json`. It fails for each kit plugin turned on in the settings but not installed for this project, or installed at a version other than the pin, and prints the `claude plugin` command that fixes each one. It also notes a known marketplace at another ref than the pin.
- Without those files, as in CI or with OpenCode only, the check is a SKIP. After upgrading, run `npx wf doctor` and the commands it prints, then `npx wf docs sync`.

## v0.46.0: notes on the GitHub Release, and check steps by path

- `release.notes`, `"changelog"` by default, says where the release notes go. `"github"` puts every release's notes on its tag's GitHub Release, with `gh release create --notes-file --verify-tag` (`--prerelease` for a pre-release) on the releaser's yes, and leaves the changelog alone. A kind `release.prepare` turns off now gets drafted notes on its GitHub Release in either mode, where v0.45.0 dropped them.
- With `"github"`, or for an unprepared kind, the project's `release.commands.check` and `verify` must pass without notes in the changelog, at most a WARN.
- A `check.steps` entry can take `paths`, globs such as `["infra/**"]`: `wf check` runs it only when the branch changes a matching file since its merge-base with `design.base`, committed or not, and prints SKIP otherwise. `--all` runs it, and so does a clone where the base cannot be found. Keep `slow` for steps that take long.
- The generated `check.yml` checks out the whole history, `fetch-depth: 0`, so path steps see the base on a pull request. Run `npx wf github sync` to write it, then `npx wf docs sync`.

## v0.45.0: a prepare pull request only for the kinds that want one

- `release.prepare`, `{ "preRelease": true, "stable": true }` by default, says which kinds of release go through the prepare pull request. Nothing changes for a project that leaves it out.
- A kind set to `false` is verified on an up-to-date `main` with `npx wf release verify <tag>` and tagged from it: `set` does not run, no notes are drafted, and the version in the project's files stays as it is. A project that deploys each pre-release for testing can set `"release": { "prepare": { "preRelease": false } }`.
- Before turning a kind off, make the project's `release.commands.check` and `verify` accept it: missing notes are a WARN, not a FAIL, and the files' version need not match the tag. Then run `npx wf docs sync`.

## v0.44.0: releases for projects without installers

- The `release` skill is run by whoever holds `decisions.release`, `owner` by default, and asks that person's yes before each step; `npx wf roles` says who it is. A project where any developer cuts a release sets `"decisions": { "release": "developer" }`.
- An empty `release.workflows.build`, `sign`, or `publish` skips its step, and the skill says so instead of running `gh workflow run` with no workflow. The runbook, `release.doc`, can name what comes after the tag, such as a deploy workflow, and the skill offers it with its own yes.
- `npx wf release next` works without `release.commands.next`: the kit reads the tags by `release.tagPrefix` and `release.preRelease` and lists the next pre-release and stable version of each open line, then a new patch, minor, and major line. A project's own `next` still wins.
- After upgrading, run `npx wf docs sync`. A project whose `next` command only did this tag arithmetic can drop it.

## v0.43.0: the kit's code grouped by job, and failures that say so

- Internal files moved. `lib/` keeps nine files at the top and groups the rest in `config/`, `logs/`, `setup/`, and `docs/`; `wf app` is split into `lib/app/appsettings.mjs`, `inspector.mjs`, `start.mjs`, `steps.mjs`, and `stitch.mjs`; one DevTools client and the browser helpers are in `lib/browser/`. `lib/screens/list.mjs` and `lib/design/frames.mjs` stay where they were. A project that imports any other kit file by path points it at the new place.
- `wf design check` and `annotate` time out on a hung frame instead of hanging, and a frame script that throws fails the check, naming its frame.
- The review's `ledger.py` writes nothing when a change would put the ledger out of step, and `direct-outdated.py` lists a failed `cargo search` apart instead of calling every dep behind.
- `wf try`'s repeat command quotes a `~` in a flag's value. Nothing to do after upgrading beyond the usual `npx wf docs sync`.

## v0.42.0: a tighter blind-agent guard, pinned workflows, fenced client comments

- The e2e tester's Bash guard reads a command as the shell does, refuses anything the shell would expand (`$`, `~`, `*`, `?`, braces), allows only flags that read no other file, and checks every path, through links, against its folders and the secret names. Quoting no longer hides `--real`, `db`, `logs`, or `reset`. Read, Grep, and Glob check where a path leads, and a Glob pattern or Grep glob may not leave its folder or pick out secret files.
- `wf app` saves a `shot`, `page`, or `screenshot` only as a `.png` under the run's state folder, `.cache/e2e/`, or `.cache/screens/`, never through a link.
- The generated check and board-sync workflows pin `actions/checkout` and `actions/setup-node` by commit, and install the pnpm that `package.json`'s `packageManager` names. `wf github check` flags any workflow `uses:` not pinned to a full commit SHA.
- `wf board feedback` cuts each client comment at 2000 characters and prints it fenced as data; `wf design annotate` takes only labels of one to three capital letters or digits, and escapes text for ImageMagick.
- After upgrading, run `npx wf github sync`, then `npx wf github check`, and pin any `uses:` it lists. A pnpm project with a board needs `packageManager` in `package.json`.

## v0.41.0: an overview of how the pieces fit

- `docs/workflow/overview.md` shows, in four diagrams, how the plugins, the `wf` command, the docs, GitHub, the app, and the client board fit together, an area's four steps, a chunk from start to the client board, and the board's feedback loop.
- After upgrading, run `npx wf docs sync`, which writes it and lists it in the docs index.

## v0.40.0: the monday token from a gitignored .env

- `npx wf board` reads `board.tokenEnv` (`MONDAY_API_TOKEN`) from the environment, else from a `.env` at the repo root, so local board commands need no prefix.
- It reads the `.env` only when git ignores it and does not track it; otherwise it stops and says why. Nothing is written to the environment, and CI still uses the `board` environment's secret.
- After upgrading, add `.env` to `.gitignore`, then put `MONDAY_API_TOKEN=...` in `.env`, readable only by you.

## v0.39.0: revisit triggers for untied questions

- A question under "Not tied to a chunk yet" can say when to ask it again: a `Revisit when: ...` line in its `- **Q-NNN.**` detail, or `npx wf question add none ... --revisit "<when>"`. No table changes, so existing logs still pass.
- `npx wf doc:facts status` lists each trigger as `Revisit Q-NNN (<role>) when: ...`, and names the untied questions with none. Chunk start and the code review read them, and move a question whose trigger holds under the chunk.
- After upgrading, run `npx wf docs sync`, then give each untied question its trigger.

## v0.38.0: built screens on story items

- Once a story's Build is Built, its item shows the built app's picture of each screen-list row naming it, in a Built screens file column that sync owns, while `board.show.screenshots` is on, as it is by default.
- `npx wf board setup --create` makes the column; until then, sync stops with it reported missing.
- `npx wf screens --accept` now copies each screen's Default picture to `docs/design/built/<area>/<screen>.png` (`design.built`). Commit them, so CI's sync can upload them.
- `board.screenshots.rows` `"framed"` drops the Screen rows. `board.show.screenshots` `false` turns it all off.

## v0.37.0: frames on story items

- Each story's item shows the frame pictures whose screen-list row names it, in a Frames file column that sync owns, while `board.show.frames` is on, as it is by default.
- With it on, `npx wf board setup` reports the Frames column missing, and sync stops until `npx wf board setup --create` makes it. The first sync then uploads each story's frames.
- A board the client should not see frames on yet sets `board.show.frames` to `false`: no column, no check, and no uploads.

## v0.36.1: Orbit speaks quietly

- Orbit's replies and delivery notes now sit in a quote block, which monday shows grey and italic. Its questions to the client stay plain.
- The first `npx wf board sync` after the upgrade edits each delivery note posted plain into the quote, in place, with its words kept. `npx wf board plan` lists each as `restyle delivered`.
- Replies posted plain before stay as they are, and are still told apart as Orbit's.

## v0.36.0: delivery notes and client questions

- `chunks-done.md` takes a "For the client" column after Detail, and `npx wf doc:check` fails a done table without it. Add the column; leave old rows empty, or fill one for each done chunk the client should hear about.
- Each filled cell is posted once, on its stories' items, when they are built. The first sync after the upgrade posts those for chunks already done.
- `client` is now a Needs value for an open question the client answers. Sync asks it on its story's item, and it never holds a merge.

## v0.35.0: Build and Client review

The board's status splits in two, so the client can review a story before anything is called done.

- The kit's status column is now titled Build, and its last label is Built, not Done. A new Client review column is the client's and the team's, and sync never touches it.
- For a board set up before, run `npx wf board setup`. It reports the old title and the Done label, and plan and sync stop until they are fixed.
- Then run `npx wf board setup --create` once. It renames the column to Build, and its Done label to Built in place, keeping the label's id, so every item set to it stays set and reads Built.
  - It makes Client review with its starter labels, and two views, Build and Client review, each a table grouped by its column.
  - monday's API makes no Kanban, so add one of each by hand if cards suit better.
- A project that set `board.statuses.done` or `board.titles.status` keeps its own.

## v0.34.2: boards made from monday's project template

A board made from monday's project template is multi-level, and its status columns roll up child items.

- monday leaves a rolled-up status out of every item, and accepts a write to it and drops it. That is what v0.34.1 took for a portfolio's column.
- `npx wf board setup` now names the rollup, and `npx wf board setup --create` turns it off, as it does for a status column it makes on such a board.
- So the template's own Status can be the kit's: set `board.columns.status` to `"project_status"`, with no title of its own, and run `npx wf board setup --create`.

## v0.34.1: the board sync finishes what a cut-short run left

For a project with `board.boardId` set:

- Run `npx wf github sync` once. The board-sync workflow now installs with the project's lockfile, pnpm, yarn, or npm, instead of always `npm ci`.
- The next `npx wf board sync` finishes an item a failed run left half made. `npx wf board plan` shows it, as `Status: (empty) → …` and `pin acceptance`.
- A board whose own status column lacks the kit's labels gets them from `npx wf board setup --create`, with its own labels kept.
- A board made from monday's project template has a status that a linked portfolio keeps, not its items, so sync can neither set nor read it. `wf board setup` now says so, and plan and sync refuse to run on it.
  - Point `board.columns.status` at a column of the project's own, such as `"wf_status"`, and set `board.titles.status` to a title the board has not got, such as `"Story status"`.
  - Then run `npx wf board setup --create`, which makes it with the kit's labels.

## v0.34.0: the board's bot signs as Orbit

For a project with `board.boardId` set:

- The pinned acceptance comment now opens with the bot's 🤖 line in a quote block, then a plain bold "Acceptance criteria". The first `npx wf board sync` after the upgrade edits every pinned comment once, and `npx wf board plan` lists each as `edit acceptance`.
  - Sync still finds a comment with the old "🤖 Acceptance criteria" heading, so it edits that one in place and posts no second one.
- `wf board`, `wf github sync`, and doc:check now fail a `board.tokenEnv` that is not an environment variable name, such as `MONDAY_API_TOKEN`.

## v0.31.0: open questions in tables

`npx wf doc:check` now fails a bullet question in `docs/log/open-questions.md` and an entry outside the table in `questions-resolved.md`. Move them by hand once, on the upgrade's branch:

1. Under each chunk heading and "Not tied to a chunk yet", put one table, `| ID | Question | Needs | From | Story | Raised |`, with the IDs `Q-001` upwards. A bullet's detail goes in a `- **Q-001.**` bullet under the table.
2. A ticked `- [x] needs ...` item is answered: put its answer in the decisions log, and its row in the resolved table.
3. `questions-resolved.md` takes one table, `| ID | Question | Needs | From | Story | Raised | Resolved | Decision |`, oldest first. Decision cites the D-IDs, or says `none: <why>`.
4. To upgrade first and move later, list the two files in `logs.looseQuestions`; only a ticked item fails until they come off it.

# A story's proof and pull requests on the board

How a story's item on the board shows how the story was proven, and every pull request that built it. Design, 2026-12-20, from issue #272 and a research pass on how a story's close is proven. Every step is built: step 1 in v2.8.0, step 2 in v2.9.0, step 3 in v2.10.0, step 4 in v2.11.0, step 5 in v2.39.0, step 6 in v2.40.0, and step 7 in v2.44.0.

The owner's calls on 2026-12-20:

- the pull request list is off by default;
- the proof is a committed file per chunk;
- every pull request's `Track:` line is held by a check. The owner named `wf github check`, which reads only the synced files, so the check is a workflow job instead (step 1);
- `wf doctor` warns about a squash setting that drops the pull request's description, and `wf github ruleset` leaves the setting alone;
- a walk on the board shows who walked it and their role.

## What happens today

When a chunk's done row reaches `main`, `wf board sync` marks Built each story whose every chunk row is done. It posts a delivery note once per chunk, with the chunk's "For the client" sentence and a request to set Client review.

The item also gets the pull request link, the built screens, and the pinned comment with the acceptance lines.

Nothing on the board says how anyone knows the story works.

- **The proof exists at chunk end, and is dropped.** `wf testdata trace --chunk` sorts each acceptance line as proven, walk, later, disputed, unproven, low, or ungated (`chunkChecks`, now in `features/proof/lib/trace.mjs`). `wf done chunk` runs its gates (`features/tracks/lib/tracks.mjs`). Both only print.
- **A walk leaves one word.** Its By cell becomes `walked <chunk>`, set by hand. The sign-off page's answers stay under `.cache/view/ask/`, which `wf disk` may clear, and a local page records no answerer.
- **One pull request per story.** `chunkPrs` (`features/git/lib/prs.mjs`) takes the commit that first added the chunk's done row and reads `(#N)` from its subject. `storyPr` keeps the one of the lane finished last.

### What issue #272 found

A chunk usually lands over several pull requests: the build, the review's fixes, a deploy's follow-ups, and the one that closes it. A fix merged after the close is missed too. The board's PR column is a monday Link column, which holds one URL, so a list has to go elsewhere.

Searching commit messages for a chunk's ID does not find them reliably.

- **Too many.** A pull request of a chunk running beside it names the chunk in passing, and a docs change that moves plan docs mentions every chunk in them.
- **Too few.** A chunk's own pull request that never names it is missed.

v2.7.0 removed `buildOrder.ref`, which found a chunk from an outside tracker's ref in a branch or title. The `Track:` line is the kit's own word for a pull request's chunk, written by the kit's skill and held by its check.

### How a project proved a story before the kit

A consumer project's earlier process, for its own team, recorded the proof in one update on the item when it closed:

- each acceptance criterion quoted, with its evidence: a `path:line`, or a command and its result;
- a count, such as "AC: 7/7 met";
- the merge commit, and the deploy where it ships;
- a criterion left for later, moved word for word to a linked item.

Done was a person's call, made after the proof was recorded. The kit keeps that order: Built is the repo's word, and Client review is the client's.

## The design

### 1. Every pull request says its track

The pull request template's `Track:` line takes one of three forms:

- `Track: quick`;
- `Track: area GM`;
- `Track: chunk CH-12`, or several, `Track: chunk CH-12, CH-15`, each a chunk in the build order or the done list, with `(follow-up)` after a chunk already done.

**`main` keeps the body.** GitHub's squash default keeps the list of commits, not the description, so the line would be lost.

- The pull-request skill merges with `gh pr merge --squash --subject <title> --body-file <the body>`, so a merge it makes keeps the line whatever the setting.
- `wf doctor` reads the repository's squash setting with `gh api`, and warns while a merge made on GitHub's page would drop the description, saying how to set it to the pull request's title and description. `wf github ruleset` does not change it: the setting is the repository owner's.
- The same holds the `wf signoffs --bypass` lines on `main`, which `branches.md` promises today.

**A check holds the line.** A workflow of its own, `track.yml`, runs on a pull request when it is opened, edited, pushed to, or reopened, so a fixed body is checked again without rerunning the whole check.

- It reads the body from the event file GitHub gives the job (`$GITHUB_EVENT_PATH`), never through `${{ }}` in a `run:` line, since the body is anyone's text. It needs no token, and a fork's pull request has its body too.
- It fails a missing or malformed line, and a chunk the build order and done list do not have. It does not judge by the branch's name.
- `wf github ruleset` requires it beside `check`, and `wf signoffs` says the same before a merge.

**A follow-up has a track.** `wf ready chunk CH-12 --follow-up` and `wf done chunk CH-12 --follow-up` take a chunk already done: no row to move, the same gates otherwise. The skill writes `Track: chunk CH-12 (follow-up)`.

**A bot is not asked.** A pull request by a bot, such as Dependabot's, has no template to follow, so the check passes it.

**One pass over history.** `wf board sync` reads every squash commit's body on `main` in one `git log`, with no token and no new permission, and groups the pull request numbers by chunk. It is built with the list it feeds, in step 2.

### 2. Older pull requests

A pull request merged before the `Track:` rule has no line to read.

- **Its branch's name**, where the board sync may read GitHub. A branch named `<scope>/chunk-<id>-<words>` names its chunk: `chunk-` and the chunk's ID in lowercase, then `-` or the end, so `chunk-21` is CH-21 and never CH-2. Under `branches.pattern` it reads nothing.
- **Bounded.** It asks for the merged pull requests once, by a search for those merged before the rule's first `Track:` commit, not every pull request on every sync.
- **Its permission.** The board sync workflow gets `pull-requests: read` only while `board.show.pullRequests` is on.
- **With neither**, as in `wf board plan` with no token, a chunk keeps today's one pull request, and the list says the rest could not be read.

### 3. The proof, written when the chunk closes

`wf done chunk` writes `docs/log/proof/<chunk>.md` (`logs.proof`), one file per chunk, and one per lane, so lanes built in parallel never write the same file. It is committed in the chunk's pull request, so the team reviews it before the merge.

- **Only on a pass.** It writes the file on a run where every gate passes, from the trace and gates the chunk end already runs.
- **The same each time.** A rerun writes the same file, so it leaves the tree clean.
- **Never left out unseen**, since v2.22.0. A chunk closed by hand, its row moved with no `wf done chunk`, has no table, and every check passed it. `wf doc:check` now fails a chunk the branch adds to the done list whose file has no row for one of its stories' acceptance lines (`features/testdata/lib/proofcheck.mjs`).
  - **Only what the branch adds.** The done list is compared with the one at the branch's base, so a chunk from before v2.10.0 needs no file. On a pull request the base is the first parent of GitHub's merge commit (`GITHUB_SHA`), so a check group's job that runs `wf doc:check` checks out two commits.
  - **No base, a warning.** In a clone of one commit it says it cannot tell, and does not fail.
  - **Not inside `wf done chunk`.** It runs `wf doc:check` before it writes the file, and the row may have moved already, so it sets `WF_CLOSING` for every check it runs, and the proof is not asked for there. Two chunks closed on one branch would each wait on the other otherwise. The next `wf doc:check`, in a hook or in CI, holds both.
  - **A cell that is no ID is said.** A row moved by hand may read `**CH-12**`, for which no file can be found.
  - **It follows `testdata.chunkChecks`:** a failure, a warning, or nothing. With no test-data spec it follows `tracks.proof`, as in [part 8](#8-with-no-test-data-spec).

- **A bypass is on record**, since v2.23.0. A full check with tests only CI can run never passes on a laptop, so the chunk was closed by hand and its proof never written. `wf done chunk <id> --bypass-full-check "<reason>"` lets the full check, and no other gate, fail (`features/tracks/lib/bypass.mjs`).
  - **Who.** The signed-in `gh` user, one of `people` and an admin of the repository now, as for `wf signoffs --bypass`; in a solo project, the one person. It is settled before any check runs.
  - **Where.** A `## Bypassed` part of the file, with who, when, and why, so the pull request's review sees it. The tracks write it, so it is kept with testdata off too. It is written only once every other gate passed.
  - **Only when needed.** The full check still runs. When it passes, no bypass is kept, and an earlier one is taken out. A rerun with the same reason keeps the first date, so the file stays the same.
  - **A follow-up keeps it.** The chunk was merged past the check, so a later fix leaves that on record, and a bypass of its own goes in a row below.
  - **Never called a pass.** The file's opening says the full check was bypassed, and the board says "Covered by an automated test.", with no sentence, for that chunk's lines.
  - **Not read from CI.** Accepting a green run there would mean showing it ran the same code, with the same command; the reason names the run, and the admin answers for it.

Per story, each acceptance line, by its ID:

| Line | How it was proven | By |
| --- | --- | --- |
| `GM-07.1` | test | `the sign-in form refuses a wrong password` (`app/test/sign-in.test.ts`) |
| `GM-07.2` | walked | Sam, owner, 2026-12-20: "tried with a work and a personal address" |
| `GM-07.3` | later | CH-15 |
| `GM-07.4` | not checked | low risk, below `testdata.chunkScope` |
| `GM-07.5` | disputed | the test and the line disagree, as the trace says |

Above the tables, the line that every gate passed. The E2E run that covered the story waits for a log that names stories: `logs.e2eRuns` names journeys. The merge commit is not in the file, which is written before it exists; the board reads it from history.

- **A test by its name.** `testsIn` names a JavaScript `.test.*` test, one run over a list of cases (`it.each`) too, a Rust `#[test]`, and a Python `def test_*`, a Rust or Python test's snake_case read as words. A whole file under `tests/`, `e2e/`, or `scenarios/` that cites the line reads as "the test file" with its path.
- **A walk keeps its note and who walked.** A sign-off page that names its `chunk`, with each check named by the acceptance line's ID, has `wf ask record` write each walk's verdict, note, and answerer into the proof file before `.cache` can be cleared, dated the day it was recorded.
  - The answerer is the team server's, or on a local page git's user, each as the person in `people` with that name or handle, with their first role; a team page with no answerer says "unknown".
  - A page's `chunk` must be a chunk's id, so it can name no path outside the folder.
- **The order.** `walked CH-12` counts as proven for the chunk being closed, so the file can be written before its done row moves.
- **A line proven later** goes in its own chunk's file, and the board picks it up there.

### 4. The pinned comment carries both

The board sync already owns the pinned story comment and edits it when it differs, so a pull request merged later, or a line proven in a later chunk, shows up there. The delivery note is posted once per chunk, so it cannot.

Below the acceptance lines, and how each was checked, in a part of its own since v2.43.0 ([board-sync.md](board-sync.md#how-each-line-was-checked)):

- **`board.show.pullRequests`**, off by default: a "Pull requests" part, one line per chunk, each number a link, the closing one marked.
- **`board.proof`**, `"off"` by default, a key of its own since `board.show` holds switches:
  - `"summary"` marks each line as checked by a test, walked, coming in a later chunk, not checked, with no separate check by choice, or disputed, with a count such as "5 of 7".
  - `"steps"` adds how each was checked, in plain words: a sentence on what its tests tried, as in [part 6](#6-a-sentence-for-the-client), or the walk's note.
- **`board.proofLayout`** and **`board.proofMarks`**, since v2.43.0: where in the comment that goes, and the marks by each line.

The delivery note says where to read it in `"summary"` and `"steps"`. Its words, as every bot word, are in `features/board/lib/voice.mjs`, and those for how a line was checked, which the evidence page says too, in `features/proof/lib/said.mjs`.

```
How it was checked: 5 of 7
✓ You can sign in with your work email.
    Automated test: We signed in with a listed email and the code sent to it. It opened the home page.
✓ A wrong password says so.
    Sam, the owner, checked this by hand on 20 Dec.
… The account page lists your brands.
    Not checked yet: planned for a later part of the work.
– The sign-in page remembers your email.
    No separate check for this one. We focus our checks on the points with the most risk.

Pull requests
CH-12: #101, #104, #107 (closed it)
CH-15: #112
```

**Edits notify.** With the list on, each follow-up's merge edits the pinned comment, which may notify the people following the item; [board-sync.md](board-sync.md) accepted that while edits were rare. Step 2 tries the links and the edits on a test board first, as `checkKept` does for the markup monday changes.

### 5. What stays off the board

- **Off by default.** Both parts stay off until the owner turns them on.
- **Each line checked.** A sentence and a walk's note pass the same check as a work item's text, no ID, link, or path, so a spec ID, a SEC rule, or a fixture's name never reaches the client.
  - A line that fails reads "Checked by an automated test" or "Checked by hand".
- **Who walked it.** A walk shows the person's name from `people` and their role, such as "Sam, the owner". A name not in `people`, or one that fails the line check, shows the role alone.
- **The "Never" list** in [board-sync.md](board-sync.md#what-never-goes-on-the-board) stays as it is.
- **SECURITY.md** adds both parts to what `wf board` sends to monday, and, with the list on, the board sync's call to `api.github.com` with `pull-requests: read` in the job that holds the monday token.

### 6. A sentence for the client

From v2.11.0, `"steps"` gave the client a test's name. On a consumer project's first sign-in chunk, 8 of 12 checked lines read only "Checked by a test.", since `testsIn` read no Python, and the other 4 gave a developer's words. The owner's call on 2026-12-31: each says in plain words what was tried and what happened.

- **Written, not worked out.** No command can say what a test shows, so the agent closing the chunk writes the sentence from the test's code, and whoever reviews the pull request reads it beside the test's name.
- **In the proof file,** a part of its own, `## Client sentences`, as the walks are: `| Line | Sentence | Stamp |`. `wf proof sentences --chunk <id>`, `wf testdata sentences` before v2.45.0 and still, keeps the rows. A rewrite keeps every part, one this version does not know too.
- **The stamp** is two hashes: the line's words, and the text of the tests that prove it, without white space and lines that are all comment. Once it no longer fits, the command marks the sentence `REREAD:`, and the board leaves it out.
  - The board checks the first itself, so a reworded line never stands over a sentence written for its old words. It cannot see the tests, so doc:check warns of those.
  - It cannot see a change in a helper or a fixture the test uses.
  - A rename changes it too. In 490 commits of one project, 53 would have asked for a second reading, about two in three of them for nothing that matters. That is why the mark comes off by hand, with no other step.
- **Held at the chunk end** by the chunk's trace, so by `checksProven`, as `testdata.chunkChecks` says, while the board is on and `board.proof` is `"steps"`. Everywhere else by `tracks.sentences`, as in [part 9](#9-sentences-in-every-project). A follow-up to a chunk closed with none is told, not held.
- **`wf doc:check` only warns:** of a chunk the branch closes with one missing, of a done chunk's whose tests or words the branch changed or whose mark it left on, and of a line another chunk's file left to one the branch closes. With no sentence, the board still says something true.
- **Copied within a story.** A later chunk of the same story lists every line again, so its rows start from the last chunk's sentences. The board shows the last done chunk's, and the command says when that is another.
- **Never a test's name on the board,** and "Automated test:" before each sentence, since a walk's note, a person's own words, may say "We" too.
- **A stand-in is said** in the sentence. No check can tell, so the command and [four-steps.md](../../sync/workflow/four-steps.md) ask for it.

### 7. A live check

The first sign-in chunk's tests ran on stand-ins, while its runbook recorded a real emailed code signing someone in. The client read only of the stand-ins. The owner's call on 2026-12-31: what a runbook, plan, or log records of someone trying the real thing goes to the client too, beside the test.

- **In the proof file,** a part of its own, `## Live checks`: `| Line | What happened | Where | Date | Source | Stamp |`. Not a walk, which is a person's sign-off and one a line, nor a column of the sentences, which only a tested line has.
- **Found by the command.** `wf proof sentences` lists the docs with a dated line that names the chunk or its stories, or that opens with its day in a doc that does, by heading and line number. One named after the chunk comes first. Of the 38 docs that named one chunk or its story, it lists 8, the run's own first.
  - It leaves out the kit's own logs, by their settings, and never by `docs.notHeld`, where a project may list its runbooks.
- **Typed by the agent,** since only reading says whether a run shows a line. The command prints the row's shape and writes no blank ones: most lines have none.
- **Held to its source once.** The doc must be the project's, have the heading named, and name the day under it. The stamp then says so, and holds the line's words and the row's own. A doc that moves later fails `wf doc:check` as any link does, never a follow-up's `wf done chunk`.
  - A row whose words, place, or day are edited after is held to its source again. A changed Source is not, since docs move: `wf doc:check` holds its link, and the reviewer reads it.
  - A line reworded after, its sub-points too, keeps its old stamp until a person clears it, and the board leaves it out.
  - A row that is not right stays word for word as it was typed, so no run of the command loses it.
- **It says where it ran.** The promised words were "Tried live", but the first run was on a test site with real services, which a client would read as their own system.
- **It marks nothing.** A run often tries part of a line: a reload that keeps someone signed in says nothing of 24 hours. So it is no tick and no count, and it is not shown in `"summary"`, which has no words to say how much was tried.
- **Never waited on.** With none, nothing is held. A row that is there is held to be right, by the chunk's end, and by a doc:check warning in a chunk already done.
- **What no check sees:** that the record is true, or tells of a run and not a plan, and a customer's or a tester's name. The pull request's review holds these.

### 8. With no test-data spec

Until v2.44.0 only testdata wrote the proof, and only while an area had a test-data spec. With testdata off, or on with no spec, `wf done chunk` passed over lines nothing showed, and how the rest were checked was written nowhere. The owner's calls on 2027-01-01: every such line is named, whatever its risk, and it is a warning by default; a project with a spec sees no change.

- **One rule,** `plainProof` in `features/proof/lib/rule.mjs`: the plain rules hold unless testdata is on and an area has a spec. The gates, `wf testdata`, `wf doc:check`, the evidence page, and the board all ask it.
- **A part of its own,** `features/proof/`, always on. It sorts the lines and writes the file for both. Testdata passes in what its spec says, so an always-on part never imports a feature.
- **Two gates, never both:** `checksProven`, by `testdata.chunkChecks`, with a spec, and `linesProven`, by `tracks.proof`, with none. `chunkChecks` starts at `"fail"`, so reading it here would have failed chunks on the upgrade.
- **One reading of a row.** `rowKind` and `standsAs` in `features/proof/lib/files.mjs` say what a row means, alone and with the line's latest sign-off, for the gate, doc:check, the page, and the board. A row is taken at its word, `walked` as `test` is: review holds what is typed by hand.
- **Every line counts the same.** The step that asks for `Risk: high` tags is testdata's, so a project without it may have none.
- **A test in any language counts,** by its folder or its name, less docs, images, fixtures, and files over 1 MB or that hold a NUL anywhere. An ID is read whole: a range is left unread, as "GM-01.2 to 4 seconds" is none, and the message says so. By its name alone only a program counts, so an `openapi-spec.yaml` shows nothing.
- **The sign-offs are read themselves,** from the proof files of every chunk and lane of the story, the latest counting, and from the file of a whole chunk only its lanes have rows for. Of two on one day in two files an objection stands, since their order is not kept. There is no area table to mark `walked <chunk>` in, and a line signed off once is not asked for again. A row that cannot be read, by its verdict or its date, may be an objection, so the line is open until it is put right.
- **What no test shows is typed in the chunk's own file,** under `## Lines no test shows`: `| Line | By |`, with `walk` or an open chunk. Once an area has a spec these are not read, so an open chunk's rows are moved to the area's table by hand.
- **A line left to a chunk is that chunk's to answer,** whichever story it builds (`leftTo` in `features/proof/lib/files.mjs`), or two chunks could both close with nobody asked. Its file and its sign-offs then speak for the line too.
- **A follow-up keeps the record.** A chunk closed by a spec has rows the plain rules cannot work out again. What a person showed stands, and a rule's test while it still cites the rule, and its table of rules is kept. A chunk end that is no follow-up does not go by them, or a row typed by hand would pass it.
- **A follow-up is held only for what it broke.** The lines that were open when the chunk closed are a warning at `"fail"` too, since an OK would say that they are shown.
- **Chunks done before are left alone.** `wf doc:check` looks only at what the branch closes (`features/proof/lib/gaps.mjs`, whose finding `proofcheck.mjs` uses too). There a row that shows nothing is a gap as well, so a chunk closed at `"warn"` does not pass once the project says `"fail"`.
- **What it does not see.** The name of a test file is only a guess at what it is. A sign-off keeps no stamp of the line's words, so one reworded after still reads as checked. A file under `tests/` counts as a whole, so a comment there that names a line shows it.

### 9. Sentences in every project

The sentences were asked for only with a board at `"steps"` and a test-data spec, and written by a command that refused with testdata off. So a project with neither had a blank column for what its checks showed, and nothing said why. The owner's call on 2027-01-01: they are worth having for a person working alone too, so neither the board nor test data decides whether they are written. The board decides only whether a client is sent them.

- **One command, always on:** `wf proof sentences --chunk <id>`. `wf testdata sentences` runs the same code. An always-on part may not import testdata, so the spec comes through a hook, `features/testdata/spec.mjs`.
- **One gate each.** `sentencesWritten`, by `tracks.sentences`, in every project but one whose spec decides and whose client reads them, where `checksProven` holds them by `testdata.chunkChecks` as before. `specHolds` in `features/proof/lib/rule.mjs` is the one rule.
- **A warning by default,** as `tracks.proof` is: a project that never had any starts with every line to write. `"fail"` holds the chunk end, and doc:check for a chunk the branch closes. A sentence gone stale in a chunk done before only warns, as with a board.
- **One set of words.** What the board said of each line moved to `features/proof/lib/said.mjs`, and the board's are the page's word for word in a done chunk's "What the client reads". What the board is sent did not change.
- **A test that is there is not a test that passed.** With no client reading the page, it says "Covered by an automated test" and what the test tries, until a chunk end has passed with it: while the chunk is open, where the full check was bypassed, and where the file was written later. A test taken out since is said too.
- **An objection is settled first.** It leaves the line's sentence as it is, neither asked for nor marked to be read again.
- **A chunk closed with no file** is written by `wf proof --chunk <id>`, from the code and the sign-offs of that day. The file says so, under `## Written later`, since its opening words would else claim that every gate had passed. Rows the command changes in a file a chunk end wrote have the note too, with the day of the last change. A chunk end that passes, a follow-up's too, takes it out. An open chunk is refused: its file is its chunk end's to write.
- **Each chunk's own page.** With no client, doc:check names every done chunk whose sentence a change left out of date, since each page shows its own. Where the client reads them it names the last alone, as the board shows that one's.
- **What it does not do.** It does not say how a chunk's lines stood when it closed, which nobody wrote down. A test in a shell script, or with another name than the kit knows, is its whole file, so a change anywhere in it asks for its sentences again. The page still shows each, and says so, until the command marks it.

## Steps

1. **The `Track:` line**, built in v2.8.0. The template's forms, `wf github track`, the skill's merge with `--body-file`, `wf doctor`'s squash setting, `track.yml` and the ruleset, `wf signoffs`' line, and `--follow-up`.
2. **The pull request list**, built in v2.9.0. `prs.mjs` reading every chunk's pull requests from history in one pass, keeping `chunkPrs` as the fallback; `board.show.pullRequests`, the pinned comment's part, and the bounded branch-name lookup with its permission. The try on a test board is the owner's, with the switch on.
3. **The proof file**, built in v2.10.0. `logs.proof`, written by `wf done chunk` on a passing run through testdata's `afterDone`; the trace names its tests; `wf ask record` keeps each walk of a chunk's sign-off page, by the line's ID, in the file's Walks part. The E2E run that covered a story waits: `logs.e2eRuns` names journeys, not stories.
4. **The proof on the board**, built in v2.11.0. `board.proof`, the pinned comment's part with each line checked, read from the committed proof files, and a count in the delivery note, until v2.43.0. Like step 2's list, the part's try on a test board is the owner's.
5. **A sentence for the client**, built in v2.39.0. `wf testdata sentences`, the chunk end that waits on them, doc:check's warnings, each result under its line in the pinned comment, and Python and `it.each` tests by name.
6. **A live check**, built in v2.40.0. The `## Live checks` part, the docs `wf testdata sentences` lists, the source held to its day, and the point under the line in the pinned comment.
7. **The proof with no test-data spec**, built in v2.44.0. `features/proof/`, `tracks.proof`, the `linesProven` gate, doc:check's look at the chunks a branch closes, and the evidence page and the board reading sign-offs across a story's chunks.
8. **Sentences in every project**, built in v2.45.0. `wf proof`, `tracks.sentences`, the `sentencesWritten` gate, the proof of a chunk closed without one, and plain words for every line on the evidence page.

Each step is a release of its own. Step 1 helps from the day it ships, and step 2 needs it for exact lists.

# A story's proof and pull requests on the board

How a story's item on the board shows how the story was proven, and every pull request that built it. Design, 2026-12-20, from issue #272 and a research pass on how a story's close is proven. The owner's calls on 2026-12-20: the pull request list is off by default, the proof is a committed file per chunk, and every pull request names its chunk on its `Track:` line, held by a check.

## What happens today

When a chunk's done row reaches `main`, `wf board sync` marks each of its stories Built and posts the delivery note once. The note holds the chunk's "For the client" sentence and asks the client to set Client review. The item also gets the pull request link, the built screens, and the pinned comment with the acceptance lines.

Nothing on the board says how anyone knows the story works.

- **The proof exists at chunk end, and is dropped.** `wf testdata trace --chunk` sorts each acceptance line as proven, walk, later, or disputed (`chunkChecks`, `features/testdata/lib/trace.mjs`). `wf done chunk` runs its gates (`features/tracks/lib/tracks.mjs`). Both only print.
- **A walk's lasting record is one word.** A line walked on the sign-off page has `walked <chunk>` in its proof table's By cell; the note the owner left with it is not kept beside it.
- **One pull request per story.** `chunkPrs` (`features/board/lib/prs.mjs`) takes the commit that first added the chunk's done row and reads `(#N)` from its subject. `storyPr` keeps the one of the lane finished last.

### What issue #272 found

A chunk usually lands over several pull requests: the build, the review's fixes, a deploy's follow-ups, and the one that closes it. A fix merged after the close is missed too. The board's PR column is a monday Link column, which holds one URL, so a list has to go elsewhere.

Searching commit messages for a chunk's ID does not find them reliably.

- **Too many.** A pull request of a chunk running beside it names the chunk in passing, and a docs change that moves plan docs mentions every chunk in them.
- **Too few.** A chunk's own pull request that never names it is missed.

### How a project proved a story before the kit

A consumer project's earlier process, for its own team, recorded the proof in one update on the item when it closed:

- each acceptance criterion quoted, with its evidence: a `path:line`, or a command and its result;
- a count, such as "AC: 7/7 met";
- the merge commit, and the deploy where it ships;
- a criterion left for later, moved word for word to a linked item.

Done was a person's call, made after the proof was recorded. The kit keeps that order: Built is the repo's word, and Client review is the client's.

## The design

### 1. Every pull request names its chunk

The pull request template's `Track:` line names the chunk: `Track: chunk CH-12`, or `Track: quick`, or `Track: area GM`. A follow-up after the close says `Track: chunk CH-12 (follow-up)`, and a change for two chunks names both, `Track: chunk CH-12, CH-15`.

- **Git history keeps it.** A squash merge keeps the pull request's body as the commit's body, so `wf board sync` reads each chunk's pull requests from `git log` on `main`, with no GitHub token and no new permission.
- **The pull-request skill writes it**, from the chunk `wf ready chunk` started.
- **A check holds it.** The check workflow, on a pull request, reads the body from the event GitHub gives the job, and fails a chunk branch's pull request whose `Track:` line names no chunk. `wf signoffs` says the same before a merge. `wf github check` cannot: it checks the synced files, not a pull request.

### 2. Older pull requests

A pull request merged before the `Track:` rule has no line to read.

- **Its branch name**, where the board sync may read GitHub: a chunk's branch already starts with the chunk, such as `app/chunk-21-scan`. Sync lists the merged pull requests and matches the chunk in `headRefName`. This needs `pull-requests: read` in the board sync workflow, which `wf github sync` adds only when `board.show.pullRequests` is on.
- **With neither**, as in `wf board plan` with no token, a chunk keeps today's one pull request, and the list says the rest could not be read.

### 3. The proof, written when the chunk closes

`wf done chunk` writes `docs/log/proof/<chunk>.md` (`logs.proof`), committed in the chunk's pull request, so the team reviews it before the merge. It is written from the same trace and gates the chunk end already runs.

Per story, each acceptance line, by its ID:

| Line | How it was proven | By |
| --- | --- | --- |
| `GM-07.1` | test | `the sign-in form refuses a wrong password` (`app/test/sign-in.test.ts`) |
| `GM-07.2` | walked | Sam, 2026-12-20: "tried with a work and a personal address" |
| `GM-07.3` | later | CH-15 |

Under the table: the gates that passed, the commit, and the E2E run that covered the story, if one did.

- **Tests are named by their own names**, from `testsIn` and `citingFiles` in the trace, which today keep only that some file cites the line.
- **A walk keeps its note.** `wf ask record` on the sign-off page writes the note into the proof file, beside `walked <chunk>` in the By cell.
- **A line proven later** is added to its own chunk's file, and the board picks it up there.

### 4. The pinned comment carries both

The board sync already owns the pinned story comment and edits it when it differs, so a pull request merged later, or a line proven in a later chunk, shows up there. The delivery note is posted once, so it cannot.

Below the acceptance lines, behind two switches:

- **`board.show.pullRequests`**, off by default: a "Pull requests" part, one line per chunk, each number a link, the closing one marked.
- **`board.show.proof`**, `"off"` by default:
  - `"summary"` marks each acceptance line as checked by a test, walked, or coming in a later chunk, with a count such as "7 of 7 checked".
  - `"steps"` adds how each was checked, in plain words: a test's name, or the walk's note.

The delivery note gains the count in `"summary"` and `"steps"`. Its words, as every bot word, are in `features/board/lib/voice.mjs`.

```
Pull requests
CH-12: #101, #104, #107 (closed it)
CH-15: #112

How it was checked: 7 of 7
✓ You can sign in with your work email. Checked by a test.
✓ A wrong password says so. Walked by Sam on 20 Dec.
… The account page lists your brands. Coming in CH-15.
```

### 5. What stays off the board

- **Both switches are off by default**, so a client sees neither until the owner turns it on.
- **No paths, review findings, or test data.** A test's file path stays in the proof file; the board gets its name. The "Never" list in [board-sync.md](board-sync.md#what-never-goes-on-the-board) stays as it is.
- **SECURITY.md** adds both parts to what `wf board` sends to monday.

## Steps

1. **The `Track:` line.** The template, the pull-request skill, the check workflow's step, and `wf signoffs`' line. `prs.mjs` reads every pull request of a chunk from history, and keeps `chunkPrs` as the fallback.
2. **The pull request list.** `board.show.pullRequests`, the pinned comment's part, and the branch-name lookup with its permission.
3. **The proof file.** `logs.proof`, written by `wf done chunk`; the trace names its tests; `wf ask record` keeps a walk's note.
4. **The proof on the board.** `board.show.proof`, the pinned comment's part, and the count in the delivery note.

Each step is a release of its own. Step 1 helps from the day it ships, and step 2 needs it for exact lists.

## Open questions

- **A squash that drops the body.** A repository whose squash setting writes the commit list instead of the pull request's description loses the `Track:` line. `wf github check` could read the repository's setting and warn.
- **Where the walk's note is now.** The sign-off page's answers are recorded by `wf ask record`; whether the note reaches a file today is to be checked before step 3.
- **The E2E run.** `logs.e2eRuns` is per area, not per story, so step 3 names a run only when its row names the story's journeys.

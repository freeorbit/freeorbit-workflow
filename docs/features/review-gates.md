# Review gates, kept findings, and the review comment

How a project keeps its fixed review findings, holds a review before each commit and at each pull request, and shows a pull request what its review found and what was done. Design, 2026-12-21. Every step is built: step 1 in v2.12.0, step 2 in v2.13.0, step 3 in v2.14.0, and step 4 in v2.15.0. v2.15.2 fixed the pull request gate after a squash merge or a rebase.

The owner's calls on 2026-12-21:

- a fixed finding can be archived, as a rejected one is, with an age cap as an option; dropping it stays the default;
- the commit gate is the commit skill's step, and the pull request gate is a CI check of the exact head;
- the review comment is one comment on the pull request, edited in place;
- a project with a review process of its own before the kit uses the kit's way, with no tiers, per-criterion review, or blocking severity brought back.

## What happens today

- **Findings.** They live in committed files: `logs.ledger` (`docs/log/review/findings.md`), `logs.ledgerClosed` (`closed.md`), and a details file per week or month under `logs.ledgerClosedDetails`. Only the `code-review-ledger` skill writes them, through `wf ledger` (`features/review/scripts/ledger.py`).
  - A finding gone from the code becomes `fixed`; the next run that still finds it gone makes it `verified`.
  - `verified` and `superseded` are dropped, row and details (`DROPPED` in `ledger.py`). Only the ID stays, on the closed file's "Highest IDs used" line. v1.25.0 brought this in after one project held 854 closed findings.
  - `rejected`, `accepted-risk`, and `accepted-cost` are kept, filed by the period they closed in.
  - Nothing records the commit that fixed a finding, beyond the Note's words.
- **The gate.** `reviewed` is in the chunk track's done list only (`features/tracks/lib/tracks.mjs`). It passes when the ledger's `Last reviewed` or `Deferred` names HEAD, or every commit after it changes only the ledger (`reviewCovers`, `features/review/lib/review.mjs`). A quick or area change has no review.
- **Depth.** The choice page offers light (the diff since `Last reviewed`, on `review.models.light`), deep (whole files since `Deep reviewed`), full, and defer (`features/review/choose.mjs`). The ledger keeps a Light runs table, which a deep run clears.
- **Hooks.** The pre-commit and pre-push hooks check branches only, within 25 ms of Node's start ([hot-paths.md](../performance/hot-paths.md)). A model review cannot run in one.
- **Pull requests.** The kit writes nothing on one but `wf signoffs --bypass`, which edits the body. The pull-request skill keeps findings out of the body, which becomes `main`'s squash commit message.

## The design

### 1. Fixed findings, kept

- **`logs.ledgerKeep`**, `"drop"` by default, as today, or `"archive"`.
  - `"archive"` files a `verified` or `superseded` finding as a rejected one is filed: its row in the closed file, its details in the period file it closed in. The live ledger stays as short as it is today.
  - `wf ledger prune` drops nothing while it is `"archive"`, unless `logs.ledgerKeepFor` says to.
- **`logs.ledgerKeepFor`**, `""` by default, for no limit, or an age such as `"90d"` or `"12w"`. `wf ledger prune` drops an archived `verified` or `superseded` finding that closed longer ago, row and details, and keeps its ID on the Highest IDs line. A rejected or accepted finding is never pruned: it is a decision, not a fix.
- **The fix's commit.** A finding that becomes `fixed` gains a `Fixed in` field: the commit the run reviewed, where it was gone. With `"drop"` it goes when the finding does; with `"archive"` it stays, so the review comment can say what fixed it.

### 2. The gates

```json
"review": { "gates": { "chunk": "choose", "commit": "off", "pr": "off" } }
```

Each gate is `"off"`, `"light"`, or `"deep"`, and `chunk` also `"choose"`, today's choice page, its default. `"light"` or `"deep"` is the least run that passes there: a deep run passes a light gate, and a deferral passes neither.

- **Chunk end.** `"choose"` keeps today's gate. `"light"` or `"deep"` has the choice page offer that run and deeper ones only, with no defer.
- **Before each commit**, the commit skill's step, held by the agent, not a hook.
  - With `commit` on, the skill first runs `wf review check --depth <it>`, and says in its proposal when commits before were not reviewed; the run after the commit covers them too. Then it commits, reviews the new commit at that depth with no choice page, and commits the ledger alone after it, so the gate's ledger-only rule covers it. A fix the reviewer accepts is the next commit, reviewed the same way.
  - Built in v2.15.0 this way, not as first designed, where the skill reviewed the staged change and moved `Last reviewed` to the commit once its tree matched: step 2's gate already asks for the code committed before the run, and a commit then a review needs no tree kept in the ledger.
  - A commit that only changes the ledger, its closed files, or what `review.diffExclude` leaves out, such as docs, asks no review.
  - The skill can only be told: nothing stops a commit made by hand. The pull request gate is the hard one.
- **At each pull request**, a check in CI.
  - With `pr` on, `wf github sync` writes `review.yml`, with a `review` job, on opened, synchronize, and reopened. It checks out the pull request's head, not GitHub's merge commit, with its whole history, installs the kit at the lockfile's commit as `track.yml` does, and runs `wf review check --base <the base's commit>`, which reads the gate's settings from the base's config.
  - It passes when a run of the gate's depth covers the head: `Last reviewed` for light, `Deep reviewed` for deep, by `runCovers`, which counts no deferral. After the run's commit, a commit may change only the ledger and what `review.diffExclude` leaves out; the base's commits merged in are not counted, and a clean merge adds nothing. A push after the review fails it until the next run.
  - **A squash merge or a rebase**, fixed in v2.15.2. Either leaves the ledger naming a commit `main`'s history, or the rebased branch's, does not hold, so every later pull request failed until a run at `main`.
    - A branch that changes no code passes, whatever the ledger says: every file in its net change, `git diff <base>...HEAD`, is the ledger or what `review.diffExclude` leaves out (`onlyIgnoredSince`). Its net change, not each commit's by `--cc`: a merge that keeps the branch's side over the base's newer code lists no file under `--cc`, yet puts the older code back.
    - A reviewed commit off HEAD's history covers HEAD when git holds it and `git diff --name-only <it> HEAD` lists only such files (`reviewedAt`, `onlyIgnoredAfter`): the code at HEAD is then the code reviewed, whatever history led there. A base that moved on with code fails it, since the other pull requests' code shows in that difference; that errs on the side of a new run.
    - A commit git does not hold, as in CI's clone once the merged branch is deleted, fails, and the check says it is not on this history. The ledger keeps no tree to compare without the commit: a hash of the tree less what the review leaves out would have to be written by `ledger.py` and the skill at each run and kept in step with `review.diffExclude`, for a case the first rule already covers for a branch with no code, and one with code needs a run of its own anyway.
    - The commit gate's `wf review check --depth`, and the chunk's `reviewed` gate, by `ledgerOnlyAfter` for the ledger alone, take an off-history commit the same way.
    - A base whose config git cannot read fails the check, rather than reading the pull request's own; a base with no config has the defaults.
    - Left open, as before this fix: after the run's commit, a merge of the base that keeps the branch's side, such as `git merge -s ours`, can put back the base's older code with no new run, on HEAD's history or off it. The pull request's diff shows it.
  - No model runs in CI; it reads the committed ledger. `wf github ruleset` requires the `review` context while the gate is on.
  - A bot's pull request is skipped, as the track check skips it.

### 3. The review comment

- **`review.prComment`**, `false` by default. On, the review workflow's `comment` job posts one comment on the pull request and edits it on each push, found again by a marker line, as the board finds its pinned comment. The job then needs `pull-requests: write`; a pull request from a fork gets a read-only token, so it gets no comment, and the check still runs.
- **It is the ledger's word, as committed at the head.** No model writes it.
- **Its parts:**
  - the run: the ledger's `Last run`, `Last reviewed`, `Deep reviewed`, and `Deferred` lines, and the light runs waiting; whether a run covers the head is the `review` job's to say;
  - **Fixed in this pull request**, a table: ID, severity, title, `Fixed in` commit, the Note: a finding `fixed` or `verified` at the head that was neither at the base. With `"drop"` a verified one is gone, so it is named by ID only, as a superseded one is;
  - **Open**, a table: ID, severity, status, title, the Decision with its reason, for each `proposed`, `accepted`, and `deferred` finding;
  - **Closed by a decision in this pull request**, a table: ID, severity, status (`rejected`, `accepted-risk`, `accepted-cost`), the Decision;
  - counts, and a line saying the light runs a deep run has yet to cover.
- **The run's record.** The ledger gains what the comment needs and does not hold now: each run's passes and models, beside its Light runs row and the `Last reviewed` and `Deep reviewed` lines.
- **Not in the body.** The body stays as the pull-request skill writes it, so `main`'s history holds no tables.

### 4. A project's own review process

A project that reviewed its own way before the kit uses the kit's: its gates and comment come from these settings. The kit adds no risk tiers, no per-criterion review in CI, and no blocking severity. A setting a project needs that is none of these comes to the owner, case by case.

## What it changes for a project

- **Nothing by default.** Each setting starts at today's behaviour: `"drop"`, `"choose"`, `"off"`, `false`.
- **SECURITY.md** adds the `review` job: what it reads, the token's permissions, and, with the comment on, that the findings' titles and decisions go on the pull request, where anyone who can read the repository reads them.
- **Hot paths.** No hook changes. The commit skill's step is a model run per commit, the cost a project chooses by turning it on.

## Steps

1. **Kept findings**, built in v2.12.0. `logs.ledgerKeep`, `logs.ledgerKeepFor`, the `Fixed in` field, and `wf ledger prune` by age.
2. **The pull request gate**, built in v2.13.0. `review.gates.pr`, `wf review check`, the `review` job and its ruleset context, and the run's passes and models in the ledger. The job reads the gate's settings from the base's config, so a pull request's own config change does not turn its check off.
3. **The review comment**, built in v2.14.0. `review.prComment`, built from the ledger at the head against the base's and posted by the review workflow's own `comment` job, which is never required, so a failed post fails no check. Step 1's archive gives its Fixed part each finding's details; with `"drop"` it lists the dropped ones by ID.
4. **The commit gate and the chunk's depth**, built in v2.15.0. `review.gates.commit` in the commit skill, which reviews each code commit after it is made, and `review.gates.chunk`, held by the choice page and the `reviewed` gate.

Each step is a release of its own.

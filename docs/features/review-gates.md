# Review gates, kept findings, and the review comment

How a project keeps its fixed review findings, holds a review before each commit and at each pull request, and shows a pull request what its review found and what was done. Design, 2026-12-21. Since v2.36.0 each pull request has a ledger file of its own, and any run it names passes the gate: [review-ledger.md](review-ledger.md) says why; what this doc says of one shared ledger is how it was before. Every step is built: step 1 in v2.12.0, step 2 in v2.13.0, step 3 in v2.14.0, and step 4 in v2.15.0. v2.15.2 fixed the pull request gate after a squash merge or a rebase, v2.15.3 after a merge that is not git's own, v2.16.1 checks against the base branch's tip, and again when the base changes, v2.16.2 counts a lockfile, which `review.diffExclude` left out, as code, and v2.16.3 shows the run it asks for the lockfile's change.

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
- **The gate.** `reviewed` is in the chunk track's done list only (`features/tracks/lib/tracks.mjs`). It passes when the ledger's `Last reviewed` or `Deferred` names HEAD, or nothing after it needs a review by the pull request gate's rule below (`reviewCovers` and `reviewedAfter`, `features/review/lib/gate.mjs`); before v2.18.0 only ledger edits could follow it there. A quick or area change has no review.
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
  - **What the gates ignore**, called *such files* below: the ledger, its closed files, and what `review.diffExclude` leaves out, such as docs, but no other file `review.depFiles` names, matched by its name wherever it is (`reviewIgnored`, `features/review/lib/gate.mjs`, which every gate uses). A lockfile decides what an install runs, so it is code to the gates, though `review.diffExclude` leaves the lockfiles out of the review's diff; the run it asks for reads its change in `deps.diff`, which `wf scan diff` writes for the security pass since v2.16.3, with each source moved to a new host and each hash changed at the same version listed first (`features/review/lib/depsdiff.mjs`), and the scans `review.scans.deps` lists read it whole. In v2.16.2 only those scans read it, none by default, so a run on a swapped `resolved` address or `integrity` hash reported no new findings and passed the gate. A dependency file committed as a symbolic link fails both gates (`linkedDeps`), at the head and, with `--base`, in git's merge of the base and the head, so a link the base already holds counts while a branch that makes it a file again does not: the gate counts it by its name, so its target, under `docs/**`, could carry its edits past them. A submodule's files, and a lockfile a package manager's config renames, are outside the gate, which sees the superproject's names only. v2.16.2 fixed this; before it, a lockfile-only change passed both gates.
  - A commit that only changes such files asks no review.
  - The skill can only be told: nothing stops a commit made by hand. The pull request gate is the hard one.
- **At each pull request**, a check in CI.
  - With `pr` on, `wf github sync` writes `review.yml`, with a `review` job, on opened, edited, synchronize, and reopened. It checks out the pull request's head, not GitHub's merge commit, with its whole history and, since v2.15.3, every file's content, which the check's merges read, installs the kit at the lockfile's commit as `track.yml` does, and runs `wf review check --base <the base branch's tip>`, which reads the gate's settings from the base's config.
  - It passes when a run of the gate's depth covers the head: `Last reviewed` for light, `Deep reviewed` for deep, by `runCovers`, which counts no deferral. After the run's commit, a commit may change only such files; the base's commits merged in are not counted, and a merge counts for what it does beyond git's own merge of its parents, so a clean merge adds nothing. A push after the review fails it until the next run.
  - **A squash merge or a rebase**, fixed in v2.15.2. Either leaves the ledger naming a commit `main`'s history, or the rebased branch's, does not hold, so every later pull request failed until a run at `main`.
    - A branch that changes no code passes, whatever the ledger says: git's own merge of the base and HEAD, as the pull request's merge or squash makes it, has no conflict outside such files, and differs from the base only there (`onlyIgnoredSince`). By the merge, not each commit's change by `--cc`: a merge that keeps the branch's side over the base's newer code lists no file under `--cc`, yet puts the older code back. Nor by `git diff <base>...HEAD`, as v2.15.2 had it, fixed in v2.15.3: that diffs from one merge base, and a head that holds the base by two, after a criss-cross merge, could show no code there yet take back the base's code once merged.
    - A reviewed commit off HEAD's history covers HEAD when git holds it and `git diff --name-only <it> HEAD` lists only such files (`reviewedAt`, `onlyIgnoredAfter`): the code at HEAD is then the code reviewed, whatever history led there. A base that moved on with code fails it, since the other pull requests' code shows in that difference; that errs on the side of a new run. With `--base`, HEAD must also be git's own merge of it with the base HEAD holds, as the next point says.
    - A commit git does not hold, as in CI's clone once the merged branch is deleted, fails, and the check says it is not on this history. The ledger keeps no tree to compare without the commit: a hash of the tree less what the review leaves out would have to be written by `ledger.py` and the skill at each run and kept in step with `review.diffExclude`, for a case the first rule already covers for a branch with no code, and one with code needs a run of its own anyway.
    - The commit gate's `wf review check --depth`, the chunk's `reviewed` gate, and the screen review's wait take an off-history commit the same way, with no base: the check by `coverage`, the other two by `reviewedAfter`, which runs it. Until v2.18.0 the chunk's gate and the screens allowed only the ledger after the run, so a docs commit after it passed `wf review check` and failed them.
    - A base whose config git cannot read fails the check, rather than reading the pull request's own; a base with no config has the defaults. Which of the two it is comes from the base's list of files (`baseSettings`): from v2.15.2 to v2.21.0, a config git listed and could not fetch, as in a checkout with `filter: blob:none`, counted as none, and the check passed as off. A `.workflow` that is a link or a submodule counts as one it cannot read.
  - **A merge after the run**, fixed in v2.15.3. A merge of the base that keeps the branch's side, such as `git merge -s ours`, or a conflict resolved toward the branch, puts the base's older code back, and `git log --cc` lists no file for it, since its tree is one parent's. v2.15.2 left that open, on HEAD's history or off it.
    - On HEAD's history, `coverage` with `remerge` lists each commit after the run but a merge by its own change, and holds each merge to `git merge-tree --write-tree --name-only` of its parents (`mergesOwn`, `mergesTo`): it covers when that merge has no conflict outside such files, and the merge commit's tree differs from it only there. A clean merge of the base is git's own, so it adds nothing; a merge that keeps one side differs from it in the base's files; a conflict resolved by hand is a conflict.
    - The conflict list counts, not only the tree's difference: a conflict whose file has no markers, as a file the base deletes and the branch changes, leaves the branch's version in git's own merge, so a merge that keeps it differs in nothing. `git log --remerge-diff --name-only`, one command for all the merges, lists no file for that case, so it is not used.
    - A merge of more than two parents, which `merge-tree` cannot make, must differ from each parent only in such files: whichever parent's code it keeps, the others hold the same. A first-parent rule alone let an octopus `git merge -s ours main other` pass. In practice an octopus merge after the run needs a run at or after it.
    - Off HEAD's history, with `--base`, HEAD's tree must also differ only in such files from git's own merge of the reviewed commit with each of `git merge-base --all HEAD <base>`, the base HEAD holds. A head made from the reviewed tree on a newer base, which leaves the base's new code out, fails that; a rebase onto a base that moved only in docs passes it. Without `--base`, at a commit or a chunk end, there is no base to leave out, and the head's code being the code reviewed is enough.
    - Why this check: it is what `git merge` itself does, so it is sound for any merge whose result a person did not choose, and it costs one merge in memory and one tree diff for the branch into the base, and one more of each for each merge after the run. Checking that each file the base changed ends as the base has it would fail a clean merge of a file both sides changed. `merge-tree` writes the merge's objects, as `git merge` does, and needs git 2.38; an older git fails the check.
    - The chunk end's gate holds merges the same way since v2.18.0; before it, it listed each merge's files from each parent (`-m`), so any merge of the base after the run failed it, even git's own.
  - **The base it is given**, fixed in v2.16.1. The check is sound only against that base, and until then it was the event's `base.sha`, on opened, synchronize, and reopened.
    - `base.sha` lags the base branch: GitHub does not move it each time the base branch moves, even on a push to the head. On this repository, a pull request's head pushed six minutes after `main` moved kept the older `main` as its `base.sha`.
    - Against an older base B1, a head that merged the newer B2 with `git merge -s ours` before the run, or that holds the reviewed tree on top of B2, passed: B1 holds none of B2's code to leave out. Squashing it into B2 took B2's code back.
    - Changing a pull request's base is an `edited` event, which ran nothing, so a green check made with the old base's config, perhaps one with the gate off, stayed when the pull request moved to a base that requires it.
    - Now a step of its own asks GitHub which branch the pull request targets when the job runs, with the job's read-only token, and takes that branch's tip, `refs/remotes/origin/<branch>`, which `fetch-depth: 0` fetched with every branch. Not the event's `base_ref`: a run queued behind a later change of base would carry the old one. The comment job compares with the same tip.
    - A head can hold only base commits pushed before it, and the job starts after the push, so the tip it fetches holds them all. That rests on the default branch's ruleset, squash merges alone and no force push, so each commit there is made at its merge; on a base without it, a head can hold a commit before the base does.
    - The workflow runs on `edited` too, so a new base is checked with its own config. No job is skipped for an edit that leaves the base alone: a skipped required check counts as passed, and its run cancels the one before it.
    - Left open, and accepted in SECURITY.md: GitHub runs no `pull_request` workflow while a pull request has a merge conflict. One moved to a base it conflicts with keeps the check made against its old base until a push or an edit; if the new base's own change clears the conflict, it can merge unchecked against it. A person merges it, and the change of base shows on the pull request.
    - The ruleset still does not require a branch to be up to date (`strict_required_status_checks_policy: false`).
      - A base that moves after the check, with no push to the head, is merged into by git's own merge, as the merges after the run are, and the head holds none of its commits to take back.
      - Requiring each pull request to merge the base first would cost every project a run per merge, for no case the tip leaves open.
    - `wf review check` is unchanged: given an older `--base` by hand, it checks against that one.
  - No model runs in CI; it reads the committed ledger. `wf github ruleset` requires the `review` context while the gate is on.
  - A bot's pull request is skipped, as the track check skips it.

### 3. The review comment

- **`review.prComment`**, `false` by default. On, the review workflow's `comment` job posts one comment on the pull request and edits it on each push, found again by a marker line, as the board finds its pinned comment. The job then needs `pull-requests: write`; a pull request from a fork gets a read-only token, so it gets no comment, and the check still runs.
- **It is the ledger's word, as committed at the head.** No model writes it.
- **Its parts**, as of v2.16.0, this pull request's own first:
  - **the verdict**: the review gate's result, as `wf review check --base` gives it, or that the gate is off; then this pull request's counts, the open ones by severity; then the base and head commits compared;
  - **Open, from this pull request**: findings this pull request raised, absent from the base's ledger, whose Where names a file it changes (`git diff <base>...HEAD`), read by its first word, so `Makefile:3` and `src/a.js:12, 40` count, or that name no file, such as an advisory; then, folded, their Evidence, Why it matters, and Suggestion. With the changed files unknown, every finding it raised is here;
  - **Raised and fixed in this pull request**, and **Older findings fixed in this pull request**, apart: a finding `fixed` or `verified` at the head that was neither at the base, with the commit that fixed it and the Note. With `"drop"` a verified one is gone, so it is named by ID only, as a superseded one is;
  - **Closed by a decision in this pull request**: `rejected`, `accepted-risk`, `accepted-cost`, with the Decision;
  - **Open, raised during this pull request outside the files it changes**, and **Already open, in files this pull request changes**;
  - **Already open elsewhere**, folded;
  - **the review's state**: the ledger's `Last run`, `Last reviewed`, `Deep reviewed`, and `Deferred` lines, and the light runs since the last deep one, then the whole ledger's counts.
- **Each table** shows the worst first, then by ID, with a Where column: the finding's file and lines, linked to that file at the head when the head holds it. The kit builds the link from a Where that is only a path's characters, never from the ledger's text. A part with nothing in it is left out, but for this pull request's own. Each part goes in whole, in this order, while the comment stays within GitHub's size; one that would not fit is named instead, so no table or fold is cut open. The details take at most 20,000 characters of it. Finding IDs are made plain too, so none reads as an issue reference.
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

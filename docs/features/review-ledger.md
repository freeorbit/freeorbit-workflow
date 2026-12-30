# The review ledger's files

Why the review ledger is one file per pull request, and how its files are read as one. Built in v2.36.0, v2.37.0, and v2.38.0. The format is in [ledger-format.md](../../features/review/skills/code-review-ledger/ledger-format.md), and the gate's rules in [review-gates.md](review-gates.md).

## The problem

Every review run rewrote one shared file: its state lines, the top of its light runs, the top of each table. In a project of five, the last 60 merged pull requests held 92 merges of `main` into a branch, and 78 conflicted in the ledger, 64 there and nowhere else. GitHub runs no `pull_request` workflow while a pull request conflicts, so each one stopped CI too. Settling one to `main`'s side lost the branch's `Last reviewed` line, and with it the proof that its code was reviewed.

## Three jobs, one of them shared

| Job | Who writes it | Where it is |
| --- | --- | --- |
| Proof that a run covered this code | One branch | That branch's own file |
| What a run found, and the verdicts | One branch, later others | The file of the branch that raised it |
| The overview | Nobody: it is worked out from the rest | A page built from the files, never merged |

## What others do

- **One file per change, compiled later.** [GitLab](https://about.gitlab.com/blog/solving-gitlabs-changelog-conflict-crisis/) had this conflict in its changelog, and [towncrier](https://towncrier.readthedocs.io/en/stable/) is built on this answer. GitLab later moved to [commit trailers](https://gitlab.com/gitlab-com/gl-infra/delivery/-/issues/1564), mostly because authors wrote the same thing twice; here a tool writes the file.
- **Approvals that outlive a clean merge.** [Gerrit's](https://gerrit-review.googlesource.com/Documentation/config-labels.html) built-in review label keeps a vote over a rebase that needed no conflict resolved, the line the kit's gate draws.
- **GitHub merges with git's own `merge-ort`,** by [its engineering blog](https://github.blog/engineering/infrastructure/scaling-merge-ort-across-github/), so `git merge-tree` shows what it will do. On GitHub itself, on 2026-12-30, two pull requests that each ran a review and closed neighbouring findings were squash-merged one after the other; the same two in the old layout conflicted once the first had landed.

## How it works

- **A finding is a section, with no table beside it.** The first build kept a summary table in each file, and two branches that closed two findings in neighbouring rows conflicted: git takes changed lines next to each other as one change. Status is only in the finding's own section, and the tables are in the built page.
- **Nothing moves or goes in a pull request with other work.** Closing a finding used to take it out of one file and put it at the top of two others. Now only `wf ledger prune` moves findings, in a pull request of its own.
- **The closed files are written by the prune alone.** Their rows and sections are neighbours, so a finding that comes back is copied to the branch's own file, and the copy is the one read.
- **A run deletes no file; only the prune does.** Git pairs a deleted file with a similar new one as a rename, and in the replay two deep runs that each cleared old run records conflicted that way. A deep run names the light runs it covers instead.
- **The gate asks every file,** the branch's own first, by the rule it had. So whichever side's text a merge keeps, the branch's proof is there.
- **A branch built on another** can still conflict: it may change a finding in the file of the branch below it, which then lands by a squash, so git sees two new files. `wf ledger own` settles it in the merge, and names each word the two sides have differently.
- **One ID on two findings** no longer conflicts in git. The shared counter ([shared-ids.md](shared-ids.md)) keeps it from happening, and the gate and `wf ledger check` fail it.
- **The page on GitHub** is the `README.md` of a branch of its own, replaced by one commit each time. An issue holds too little: one project's open findings alone took 41 KB. The page stops at 480 KB, the open findings first, since GitHub [cuts a README](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-readmes) past 500. A committed page would conflict again.

## Weighed, and not taken

| Option | Why not |
| --- | --- |
| The run record in a commit status | Leaves the findings in conflict. Anyone who can push can set a status, and no diff shows it |
| Write the shared ledger after merge | Something must push to `main`, or open a pull request for each merge |
| `merge=union` or a driver | GitHub's merge ignores both |
| The whole ledger on a branch of its own | The strongest rival: no conflicts, no commit for a record. But a finding would read as fixed before its fix merged, a verdict would leave the pull request's diff, CI would not run again when a review is recorded, and each verdict would need the network |
| One file per finding | 512 files where 46 pull requests hold them |
| Run records alone in files | 49 of the 78 conflicts stay |

## Where a run starts

Built in v2.37.0, step 2. Until then a light run started from the newest `Last reviewed` line, another pull request's commit on a new branch, so it read what others had landed and had reviewed.

- **The start is the branch's last run, merged by git with the base the head holds** (`runStart`, `features/review/lib/start.mjs`), or, with no run yet, where the branch parts from the base. What the head differs from that in is what no run has read. It is the merge the gate itself makes for a run off the head's history.
- **It never reads less than the gate asks for.** The gate refuses a merge with a conflict even where its result reads as git's own, as a file the base deleted and the branch kept, so a file a merge conflicted in is in scope whatever its diff shows.
- **Of several runs, the one that leaves the fewest files, then lines.** Any of them is sound, since each comparison is with the head itself.
- **It reads more, never less, when git cannot tell.** Where git cannot make the merge, the branch's whole change is read. After a criss-cross merge, the base is git's merge of every merge base, since one would hide what a merge took back of another. A merge driver only this clone has counts as a conflict. A run made while the config left out other files is no start. With no published copy of the base, the scan stops.
- **A run is from a list of commits, and reads all that differs from any of them.** A light run has one. A deep run on a branch has the last deep run and what a light one starts from, as code a merge took back can read as it did at the last deep run. The scope, the lockfiles' changes, and the files gone are each worked out from every one.
- **A lockfile in conflict is compared with each side of the merge,** since git's conflict marks would stop it parsing.
- **It leaves out only what the base's config does too,** since the gate goes by the base's.
- **It rests on the base's code having been read in its own pull request,** so it holds only while `review.gates.pr` is on. What came in without a run, as a bot's or an admin's merge can, is named by the scan (`features/review/lib/unread.mjs`), and read by the next deep run. A commit counts as read when it recorded a run and holds only what that run read, or when a light run's range has it; a deferral or a verdict is no run. With no deep run recorded, only a full run reads everything.

Replayed over the 86 past review runs of the project of five: a branch's 38 later runs would have read 9,623 changed lines, not 20,862, and its 48 first runs 21,969, not 22,763. A few read more than they had: the old start had passed over a conflict's resolution.

**Known limits,** found with random histories, about 7,300 in two rounds. Each needs an uncommon step, and most need a landing that is not the squash the kit's ruleset asks for.

- **A stacked branch that undoes the lower one.** Branch B is built on A and undoes part of A's change. A lands by a fast-forward, or by a merge commit once B has its run, and B merges the base in cleanly. The gate then passes B, though no run was shown the undoing, since B's run was compared with a base that did not hold A yet. A run made after that reads it when A landed by a merge commit. It cannot happen where pull requests are squashed, as the kit lands them: git then conflicts, or shows it.
- **An edit not committed at the run that undoes a committed line.** The run reads the work tree and is recorded at the commit, so the line goes unread if the edit is then dropped. It was so before. The skill says to commit first.
- **A file moved into code.** A branch edits a file `review.diffExclude` leaves out, and the base moves it where it does not. Git's merge carries the edit there, and neither the gate nor a light run shows it; a deep run does.
- **The list of unread commits rests on squash landings.** Landing by rebase gives reviewed commits new hashes, so they are named though they were read. A branch rebased between two runs and landed by a merge commit or a fast-forward can leave a bot's commit off. So can a run made before a glob left `review.diffExclude`. A deep run reads all of these.

## Fewer files

Built in v2.38.0, step 3. One pull request, one file is about 50 files in a busy week of the project of five. `wf ledger prune` folds those of one week into that week's file. `features/review/lib/ledgerfold.mjs` says which, and `ledger_fold.py` writes them.

- **By the week of a file's last run or deferral,** over 7 days ago, so few open branches are still at work on what it holds. A file the base does not hold is a branch's still, and stays.
- **Nothing a gate or a scan reads is lost.** Each finding goes over word for word, with every light run. `Earlier reviewed` and `Earlier deep reviewed` name the commit each folded file's last run was at, since a fresh clone may hold only an older one, and a deep run on the base must still count as having read what it read. `Folded here` names the files. A file with text the kit does not know is left, and named.
- **A week's file is no branch's own,** though the branch that prunes adds it: else its old runs would read as that pull request's.
- **A verdict on a finding in a folded file conflicts,** as one side deletes what the other changed. Leaving files with open findings alone would avoid it, but most files have one, so the folder would not get short: of 44 past changes there that raised a finding, 37 still had one open. It happens once for each file: a finding does not move again while it is open. Of 77 past changes to that project's ledger, 9 would have met one if each pull request had been open for 3 days around a weekly prune, and none for 1 day. Half are open for under 20 minutes, 5 of 60 for over a day.
- **`wf ledger own` settles it,** by putting the verdict where the finding stands now. For a branch built on one that landed, git merges with no conflict and brings the lower one's file back: `own` knows such a file by its name on a `Folded here` line, and takes it out. Never by a commit both name: two branches can share one with neither landed. Without `own`, the gate fails on each finding that is then there twice.
- **Git can take a folded file for one renamed to the closed details,** where its closed findings went, and carry an open branch's verdict there with no conflict, so the summary's row and the details disagree. The gate fails on that, and `own` puts the verdict in the branch's own file.
- **A known limit.** Such an old copy whose every finding the base has dropped is there only once, so the gate says nothing. Unless `own` is run, those findings come back as they were, until a run sees them gone.

Checked with about 350 random histories of stacked branches, verdicts, landings, and prunes, each run with folding and without: in the last 80, once what the rest had found was fixed, findings, verdicts, and counts agreed, and so did the gate, but for one branch it told to run `own`.

# The review ledger's files

Why the review ledger is one file per pull request, and how its files are read as one. Built in v2.36.0, as step 1 of three. The format is in [ledger-format.md](../../features/review/skills/code-review-ledger/ledger-format.md), and the gate's rules in [review-gates.md](review-gates.md).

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
- **A run deletes no file.** Git pairs a deleted file with a similar new one as a rename, and in the replay two deep runs that each cleared old run records conflicted that way. A deep run names the light runs it covers instead.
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

## Next

1. **Where a run starts:** a branch's first run at its merge base with the base branch, and a later one at its last run merged by git with the base it now holds, so it reads only what no run has. In the replay, 38 repeat runs would have read 4,722 lines, not 16,107.
2. **Fewer files:** `wf ledger prune` folds pull request files over a week old into one a week.

---
name: code-review-ledger
description: >-
  Runs the read-only code review: scans, the code-reviewer agent in security,
  structure, and performance modes, an optional verify pass on another model, then asks the reviewer
  for a verdict on each finding and keeps the findings ledger. Use at chunk end
  before the commit proposal, and for any review, security, CVE, dependency,
  structure, or performance check.
---

# Code review ledger

**First, check the switch:** run `npx wf features check review`. If it exits 1, this project has review off: stop, and give the person the line it printed. If it exits 2, show that line and stop, since the config cannot be read.

The rubric, the ledger, and the scans are in the `review` and `logs` settings of `.workflow/config.json`; `npx wf config` prints them. The agent is `code-reviewer`, which is read-only. Only this skill writes the ledger, and only through `npx wf ledger`. Verdicts go to the reviewer in **Who decides** in `AGENTS.md`.

The ledger is several files read as one, so two pull requests do not conflict over it:

- **The branch's own file**, in `logs.ledgerReviews`: `wf ledger` makes it, and puts the branch's runs, deferrals, and new findings there. Commit it with the rest.
- **`logs.ledger`**, the findings from before v2.36.0, and the files of pull requests already merged. A finding there is changed where it stands.
- **`.cache/review-summary.md`**, every finding in one page, which each `wf ledger` change and scan builds again. Read this one; nothing commits it.

`npx wf ledger summary` prints where the reviews stand. Each file's head keeps three lines of state, a fourth once a run says what it was, and a `Light runs` table:

```text
Last reviewed: <short commit> on <date>, <diff | full>[, plus uncommitted changes].
Deep reviewed: <short commit> on <date>.
Deferred: none. | Deferred: <n> times, last at <short HEAD> on <date>.
Last run: <light | deep | full> at <short HEAD> on <date>: <each pass, on its model>; verify <on its model | off>.
```

`Last reviewed` moves on any run, never on a deferral, so the backlog is always `Last reviewed..HEAD` plus uncommitted changes. `Deep reviewed` moves only on a deep or full run. The summary gives the branch's own lines once it has run a review, and until then the newest of any file.

## 0. Trigger

- **For a pull request**, while `review.gates.pr` is on: review once, when the branch is ready and before anyone is asked to approve it, not after each push. Commit the ledger, then ask. A run recorded later is one more push, which can dismiss an approval; after changes the approver asks for, run once more before asking again.
- **Asked for a review.** No defer prompt. Ask once whether to run deep or light, unless they named one.
- **Chunk end**, before the commit proposal. Ask the reviewer once, on the choice page: `npx wf choose review | npx wf ask page -`, then the `ask-page` skill's steps.
  - **The page shows** what each run would read, the light runs waiting, the deferrals, and the hot paths touched. Each run, light, deep, full, or defer, shows what it covers and its command; the performance and verify passes are options. It recommends light, or deep when two or more light runs are waiting, and full when nothing was reviewed yet.
  - **Its answer is a command.** Run it as step 1 says; `Command:` heads the answers. Recommend deep yourself in a note when the change is mostly in a repo the scope list does not reach.
  - **Before a deep run**, check how much of the usage limit is left, and call any cost or time you give an estimate.
  - **Defer:** the command is `npx wf ledger defer --at <short HEAD>`; run it, then go on with chunk end's next steps in `four-steps.md`, such as the screen review and `wf done chunk`, before the commit proposal. The ledger edit is committed with the chunk, as step 6 says.
  - With no browser pane, ask in the chat with the same runs and options.
- **After a code commit**, while `review.gates.commit` is `light` or `deep`: the commit skill runs this skill on the commit it made, at that depth, with no choice page.

## 1. Scan

```bash
npx wf scan diff --light   # light: scope list, scans, and the diff the agent starts from
npx wf scan diff           # deep: scope list and scans; the agent reads whole files
npx wf scan full           # when asked, or when the scan says so
```

**The scan finds its own start,** and its first lines give it: `Start:`, what that is, and `Range:`, which step 6 records. With `review.gates.pr` on, a light run reads what the branch adds and no run of its own has read:

- **The first run** starts where the branch parts from the base.
- **A later one** starts from the branch's last run, with the base as the branch holds it now merged in by git. So it reads none of what the base brought. After a conflict resolved by hand it reads the files that conflicted, which `changes.diff` names at its top.
- **`Not read by any run:`** names commits on the base with code no recorded review read, such as a bot's pull request, or code pushed after a pull request's last run. Only a deep run reads them: say so to the reviewer in the summary, and recommend a deep run when they matter.

A deep run starts from the last deep one, over everything landed since, and on a branch reads what a light run would as well. With the gate off, or on the base branch, a light run starts from the last run of any branch. When git here cannot tell, the scan stops and says what to fetch or run. To start elsewhere, name the commit: `npx wf scan diff <since> --light`; the scan prints that range too.

It empties `.cache/review-scan`, writes `scope.txt`, runs the `every` scans, the `deps` scans when a dependency file changed or in full mode, the `full` scans in full mode, then the `structure` scans. A diff run whose change reaches a `review.depFiles` file that `review.diffExclude` leaves out of the diff, such as a lockfile, also writes `deps.diff`, since a swapped source or hash at the same version is what the deps scans miss. It holds the change committed since the start and the one not committed yet, apart, under a **Look at these first** list of what its checks found, parsing each side of npm's, Bun's, Yarn's, and pnpm's lockfiles by entry: a host the lockfile did not use, a source other than a registry, a registry tarball named for another package, a source or hash changed at the same version, and an address, key, or field that could make the parse differ from the package manager's. Below it, the change leaves out only a dependency's range lines, and stops at 256 KiB, saying so. Its `Scope:` line says when it wrote one.

`--performance on` or `off` overrides `review.performance` for the run, and `--verify` or `--no-verify` overrides `review.verify`; the choice page adds them.

Its `Performance pass:` line says whether the performance pass runs, from `review.performance`. Its `Verify pass:` line says whether step 3 verifies. With `deep`, the default, it runs on every deep or full run, and on a light run whose changes touch a hot path's Files in the `review.hotPaths` doc. When it runs, the scan writes `hot-paths.txt`, the paths the pass walks, and runs the `perf` scans. A non-zero exit means "found something" as often as "failed": read the output before treating it as a failure.

Its `Language rubrics:` line names the rubric of each language in `review.languages` that the scope touches, and the scan writes `languages.txt`, the files each covers. Every pass reads them.

- **Nothing in scope**, no dependency file changed, and no change in `changes.diff`, which a deep run writes only when it has something: say "No new findings", close the run as in step 6, and stop. After a merge or a revert this is common.
- **Nothing in scope** but `changes.diff` has a change, or names a file at its top, as when a merge left out a file the base added: run the passes on the diff. The scan's `Gone:` line says when files the change takes out are only there, on a deep run too: give the agent the `Diff` line then.
- **Nothing in scope** but the scan wrote `deps.diff`, as for a lockfile-only change: run the security pass alone in step 2.
- **Nothing in scope**, a dependency file changed, and no `deps.diff`, as for a deleted `package.json`: run the security pass alone when a deps scan wrote output, else say "No new findings" and close the run as in step 6.
- **Code in a repo the scope list does not reach:** copy those files into `.cache/review-scan` now, after the scan has emptied it, so the agent can read them.
- **A scanner missing:** name it, give the install command from the project's tools doc, and stop. Do not install it.

## 2. Review

Models come from `review.models`. In Claude Code, pass them to each subagent. In OpenCode, run each review pass, security, structure, and performance, on the session model; with `review.verify` on, verify on an available fully qualified `provider/model` different from it, and if there is none, ask rather than verifying with the same model, and record the run as light.

Run the `code-reviewer` agent once for each pass, in parallel: security, structure, and performance when the scan's line says it runs. The prompt holds only these lines, naming each scanner file, because search tools can skip a gitignored folder. Add nothing of your own about the code:

```text
Mode: security | structure | performance
Scope: full | <the lines of scope.txt>
Diff: .cache/review-scan/changes.diff
Dependency diff: .cache/review-scan/deps.diff; security mode only
Scanner output: .cache/review-scan, files: <file names; languages.txt when written; structure mode: the structure scan files; performance mode: hot-paths.txt and the perf scan files>
Ledger: .cache/review-summary.md
Decisions: <logs.decisions>
Rubric: <review.rubric>
Performance rubric: <review.performanceRubric; performance mode only>
Data rubric: <review.dataRubric; structure mode only>
Language rubrics: <the scan's Language rubrics line's docs>
Threat model: <review.threatModel>
Hot paths: <review.hotPaths>
Reads: <review.reads>, and each `<area docs>/data-model.md` that exists, for CS-DATA
Web: <review.web>
```

Take those settings from `npx wf config`, which prints the kit's defaults too; the agent has no shell, and the project's config file holds only what the project changed. Leave out the `Diff` line when no diff was written, the `Dependency diff` line when the scan wrote no `deps.diff`, and a setting's line when it is empty.

## 3. Verify

Merge the New and Changed sections of every delta into one list of drafts. With the scan's `Verify pass:` line off, the default from `review.verify`, the drafts go on to step 4 as the passes wrote them; say in the summary that no verify pass ran.

With it on, run `code-reviewer` once more, on the verify model:

```text
Mode: verify
Rubric: <review.rubric>
Dependency diff: <.cache/review-scan/deps.diff, when a draft cites it>
Performance rubric: <review.performanceRubric, when a draft is a PERF- finding>
Data rubric: <review.dataRubric, when a draft is a DATA- finding>
Language rubrics: <the language rubric of each draft that cites one of its rules>
Drafts:
<the merged drafts, as the agent wrote them>
```

Drop what it drops and apply its downgrades. Keep each dropped draft's ID and reason for the summary, but not in the ledger.

## 4. Apply

Change the ledger only with `npx wf ledger`; it keeps every row in step and refuses a change that would break the ledger. Never read a ledger file in full: find an ID in the summary, and read its section. The commands and the ledger's shape are in [ledger-format.md](ledger-format.md).

- New findings: write them to `.cache/review-scan/findings.json`, a list with the fields [ledger-format.md](ledger-format.md) names, then `npx wf ledger add .cache/review-scan/findings.json`. It gives each the next ID, `proposed`, and Found, in the branch's own file.
- "Changed": `set <ID>` with `--severity` when it changed, and the new evidence in a dated `--note`.
- "Now fixed": a `fixed` finding becomes `verified`. It stays where it is, as every closed one does, until step 7. A `proposed` or `accepted` one that is gone becomes `fixed`, with the evidence in its Note and `--fixed-in "<short HEAD>[ plus uncommitted changes]"`, what this run reviewed, and is shown to the reviewer.
- A `fixed` finding still there, or an archived `verified` one that is back, goes back to `accepted`, with a dated Note; its `Fixed in` goes.

## 5. Ask the reviewer

Ask once, as the asking rules say: the question tool for four or fewer quick ones, else all on one `triage` ask page with these options as its `verdicts` (the `ask-page` skill), one question per new or changed finding: its ID, severity, title, and evidence in a line. Options are Accept, Defer, and Reject, plus Accept risk for a `SEC-` or `DEP-` finding, and Accept cost for a `PERF-` finding: the cost stays, and the hot-paths doc lists it under Known costs. Recommend one and say why. On the ask page, give each finding its code in `more`, a `code` block of the file's lines with the finding's lines in `mark`, so Details shows it; when the reviewer asks for more, answer with `npx wf ask more`.

In the same batch, read the `Revisit` lines of `npx wf doc:facts status` against this run's findings. Where a trigger now holds, such as a kind of finding it names coming up again, ask that question's role whether it moves under the chunk.

Write each answer as its Status and a Decision of `<note>, <date>`. An accepted `STD-` finding adds its rule to the rubric, with the date, and becomes `verified`. A finding another one replaces becomes `superseded`. Accepted findings are work: fix the small ones in this chunk with the reviewer's yes, and propose a larger one as a session of its own.

## 6. Close

`npx wf ledger state --last "<short HEAD> on <date>, <diff | full>[, plus uncommitted changes]."`. It also sets `Deferred: none.`, since the run covered the backlog.

- **Light run:** also `--light "| <the scan's Range, in its code span>[ and uncommitted] | <date> | diff |"`.
- **Deep or full run:** also `--deep "<short HEAD> on <date>."`, which names every light run it covers, in any file.
- **Every run:** also `--run "<light | deep | full> at <short HEAD> on <date>: <each pass that ran, on its model>; verify <on its model | off>."`, such as `--run "light at abc1234 on 2026-12-21: security and structure on sonnet; verify off."`, for the pull request's review comment.

The ledger is committed with the chunk, in a commit after the one `Last reviewed` names. `wf done chunk` and a chunk-end screen review pass when every commit after it changes only the ledger's files; a code change after it needs another run or a deferral.

With `review.gates.chunk` `"light"` or `"deep"`, the choice page offers that run and deeper ones, and no deferral, and `wf done chunk` passes no deferral.

With `review.gates.pr` on, every pull request's head needs a run, a deep or full one when it says `"deep"`, and a deferral does not pass: CI's review job runs `npx wf review check`, which takes a run any of the ledger's files names, so one stays good when the base is merged in without a conflict in code. So commit the code before the run, and the fixes before another, so `Last reviewed` names a commit and not uncommitted changes; after it, a commit may change only the ledger and what `review.diffExclude` leaves out, such as the done list, the proof file, and the build order, but no file `review.depFiles` names, such as a lockfile.

## 7. File what is closed, and fold what is old

A closed finding stays in its file, marked closed, so no pull request moves another's. `npx wf ledger prune` files each one closed over 7 days ago in the closed files, and drops the `verified` and `superseded` ones, or, with `logs.ledgerKeep` `"archive"`, those past `logs.ledgerKeepFor`.

It then folds the pull request files with no run or deferral for over 7 days into one a week, each finding and run kept. An open branch that changed a finding in one of them meets a conflict, which `npx wf ledger own` settles in the merge.

It moves many findings at once, so never run it on a branch with other work. When `npx wf ledger summary` says findings or files wait for it, say so at the end of the review, and on a yes run it on a branch of its own from the base, and propose that as a pull request.

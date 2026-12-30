# Ledger format

The commands that change the review ledger, and the shape they keep. Read this when `wf ledger` refuses a change, or before reading the ledger by hand.

## Commands

`npx wf ledger` runs `ledger.py` on the config's `logs.ledger`, the files in `logs.ledgerReviews`, `logs.ledgerClosed`, and the `logs.ledgerClosedDetails` folder. It files closed findings by `logs.ledgerClosedPeriod`, and keeps verified and superseded ones by `logs.ledgerKeep` and `logs.ledgerKeepFor`.

```bash
npx wf ledger add .cache/review-scan/findings.json      # prints each new ID
npx wf ledger set MOD-031 --status fixed --fixed-in abc1234 --note "The check now refuses it."
npx wf ledger set SEC-020 --status accepted --decision "Accept, fix now, 2026-11-02."
npx wf ledger state --last "abc on 2026-11-02, diff." --deep "abc on 2026-11-02."
npx wf ledger state --last "abc on 2026-11-02, diff." --light "| \`a..b\` | 2026-11-02 | diff |"
npx wf ledger state --last "abc on 2026-11-02, diff." --run "light at abc on 2026-11-02: security and structure on sonnet; verify off."
npx wf ledger defer --at abc1234
npx wf ledger summary
npx wf ledger check
npx wf ledger uncopy SEC-012   # takes a finding out of this branch's own file, when another file has it too: when the review gate, `check`, or `prune` says so
npx wf ledger prune      # on a branch of its own: files what closed over 7 days ago, and drops verified and superseded findings, or archived ones past logs.ledgerKeepFor; then folds pull request files as old into one a week
npx wf ledger migrate    # once, from an older layout: before v2.36.0, or before v1.3.0
npx wf ledger own        # in a merge of the base, or right after it: settles the ledger's conflicts, and moves what a branch from before v2.36.0 wrote into its own file
```

`add` reads a JSON list of objects with `prefix`, `title`, `severity`, `confidence`, `rule`, `where`, `evidence`, `why`, `suggestion`, and optionally `note` and `found`.

## Shape

- **Files.** `logs.ledger` holds the findings from before v2.36.0. Each pull request has one file in `logs.ledgerReviews`, such as `2026-12-30-app--sign-in.md`, whose Branch line says whose it is; work on the base branch itself shares one a week, `2026-W53.md`, and `wf ledger prune` folds the older pull requests' files into it, whose Branch line then says `several, folded by week`. `wf ledger` picks the file. They are read as one ledger.
- **Head.** The state lines, `Recorded`, the time of the last run, `Earlier reviewed` and `Earlier deep reviewed`, only in a week's folded file, the commits of the runs before its last, `Folded here`, the files a week's has taken in, `Light runs covered`, the light runs a deep run covers in any file, `Used and dropped`, IDs a branch from before v2.36.0 used and no file has now, and the `Light runs` table.
- **Findings.** Under `## Findings`, each is `### <ID>`, its title in bold, and a `| Field | Value |` table with the rows Status, Severity, Confidence, Rule, Where, Note (only when there is one), Found, Fixed in (once fixed: what the run that saw it gone reviewed), Closed (only while closed), Evidence, Why it matters, Suggestion, Decision. Where is the main file and line, or the advisory ID, as a short code span. A `|` in a cell is `\|`.
- **No table of them, and nothing moves.** Git takes two changed lines next to each other as one change, so two branches that closed two findings in neighbouring rows would conflict, as two that each moved one to the top of a file would. A finding changes in its own section alone, whatever its status. The tables are in `.cache/review-summary.md`, and with `review.summaryPage` on GitHub.
- **IDs** are a prefix and a number, such as `SEC-012`. A prefix may hold a digit after its first letter, such as `E2E-051`.
- **The last section**, About this file, keeps the last finding off the file's end, where git takes two changes as one.
- **Statuses.** Open: proposed, accepted, deferred. Waiting for the next run: fixed. Closed: rejected, accepted-risk, accepted-cost, verified, superseded.
- **The closed file** has one row for each finding `wf ledger prune` filed, under `## Summary`, newest first, linking its details, such as `closed/2026-W46.md#sec-001`. Only `wf ledger prune` writes it and the closed details. A filed finding that comes back, or whose words change, is copied to the branch's own file, with a Copied from row, and that copy is the one read, until the next prune takes the filed one out. A copy whose filed finding has changed since fails `check`, the review gate, and `prune`, since it would hide that change.
- **The closed details** are in the details folder, one file per ISO week a finding closed in (`2026-W46.md`), or per month (`2026-11.md`), each with its details under `## Details`. The Closed date picks the file.

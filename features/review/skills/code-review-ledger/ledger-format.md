# Ledger format

The commands that change the review ledger, and the shape they keep. Read this when `wf ledger` refuses a change, or before reading the ledger by hand.

## Commands

`npx wf ledger` runs `ledger.py` on the config's `logs.ledger` and `logs.ledgerClosed` files and its `logs.ledgerClosedDetails` folder, filing by `logs.ledgerClosedPeriod`, and keeping verified and superseded findings by `logs.ledgerKeep` and `logs.ledgerKeepFor`.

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
npx wf ledger prune                                      # drops the verified and superseded findings a ledger kept, or archived ones past logs.ledgerKeepFor
npx wf ledger migrate                                    # once, from the layout before v1.3.0
```

`add` reads a JSON list of objects with `prefix`, `title`, `severity`, `confidence`, `rule`, `where`, `evidence`, `why`, `suggestion`, and optionally `note` and `found`.

## Shape

- **Three groups**, by what is left to do. **Open**: proposed, accepted, deferred. **Fixed, waiting for review**: fixed. **Closed**: rejected, accepted-risk, accepted-cost. An empty group says "None." and is kept.
- **Verified and superseded findings are not kept**, by default. Setting either status drops the finding, row and details; git history has it. The closed file's intro keeps one line, `Highest IDs used, so none is used again: ARCH-014, E2E-051, SEC-111.`, the highest number of each prefix used, so `add` never gives an ID twice. `prune` does the same for a ledger that kept them.
- **Or archived.** With `logs.ledgerKeep` `"archive"`, either status files the finding in the closed files, as a rejected one is filed, and the closed file's intro says so. With `logs.ledgerKeepFor`, such as `"90d"` or `"12w"`, `prune` drops those that closed longer ago, keeping their IDs in the Highest IDs line; with none, it drops nothing. A rejected or accepted finding is never pruned.
- **Summary.** One table per group, one row per finding: `| [ID](#id) | Severity | Status | Title | Where |`. Where is the main file and line, or the advisory ID, as a short code span.
- **IDs** are a prefix and a number, such as `SEC-012`. A prefix may hold a digit after its first letter, such as `E2E-051`.
- **Details.** Each finding is `### <ID>`, its title in bold, and a `| Field | Value |` table with the rows Status, Severity, Confidence, Rule, Note (only when there is one), Found, Fixed in (once fixed: what the run that saw it gone reviewed), Closed (only while closed), Evidence, Why it matters, Suggestion, Decision. A `|` in a cell is `\|`.
- **The closed file** holds only the Closed summary under `## Summary`, newest first, so the ledger stays the size of what is left to do. A finding moves there when it closes, and back under Open when it returns.
- **The closed details** are in the details folder, one file per ISO week a finding closed in (`2026-W46.md`), or per month (`2026-11.md`), each with its details under `## Details`, newest first. Closing stamps the Closed row with the date, which picks the file; the finding stays in that file while it stays closed. Only the newest file grows.
- **Links.** A ledger row links `#id` in the ledger; a closed row links its details file, such as `closed/2026-W46.md#sec-001`.

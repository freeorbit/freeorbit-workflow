import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { scratchProject } from "../../../test/fixtures/kit.mjs";

import { ledgerState } from "../choose.mjs";
import { allDetails, deferral, lightRunCount, openFindings, stateCommit, stateLine, summaryRows } from "../lib/ledger.mjs";

const LEDGER = `# Review findings

Last reviewed: 3a25687 on 2026-12-20, diff.
Deep reviewed: none.
Deferred: 2 times, last at f9399b9c on 2026-12-21.
Last run: light, security and structure.

## Light runs

| Range | Date | Mode |
| --- | --- | --- |
| \`1111111..3a25687\` | 2026-12-20 | diff |
| 0000000..1111111 and uncommitted | 2026-12-19 | diff |

## Summary

### Open

| ID | Severity | Status | Title | Where |
| --- | --- | --- | --- | --- |
| [SEC-002](#sec-002) | High | proposed | A \\| pipe | \`a.js:3\` |
| [MOD-001](#mod-001) | Low | fixed | Done | \`b.js:1\` |

## Open

### SEC-002

**A | pipe**

| Field | Value |
| --- | --- |
| Status | proposed |
| Evidence | Here \\| there. |
`;

test("the ledger's state lines, read once for every gate and page: a commit only as a whole hash, and the deferral's count and commit", () => {
  assert.equal(stateCommit(LEDGER, "Last reviewed"), "3a25687");
  assert.equal(stateCommit(LEDGER, "Deep reviewed"), null);
  assert.equal(stateCommit("Last reviewed: 3a2568x on 2026-12-20.", "Last reviewed"), null, "not a hash's start");
  assert.equal(stateCommit("Last reviewed: 3a256 on 2026-12-20.", "Last reviewed"), null, "too short");
  assert.deepEqual(deferral(LEDGER), { count: 2, at: "f9399b9c" });
  assert.deepEqual(deferral("Deferred: none."), { count: 0, at: null });
  assert.equal(stateLine(LEDGER, "Last run"), "light, security and structure.");
  assert.equal(stateLine(undefined, "Last run"), "");
});

test("every row of the Light runs table counts, with a backtick or without, and its head does not", () => {
  assert.equal(lightRunCount(LEDGER), 2);
  assert.equal(lightRunCount(LEDGER.replace(/\| `1111111.*\n/, "").replace(/\| 0000000.*\n/, "None.\n")), 0);
  assert.equal(ledgerState(LEDGER).lightRuns, 2, "the choice page reads the rows the comment does");
  assert.deepEqual(ledgerState(LEDGER), { last: "3a25687", deep: null, deferred: 2, lightRuns: 2 });
});

test("the summary rows, the open ones, and the details, an escaped pipe kept in its cell", () => {
  const rows = summaryRows(LEDGER);
  assert.deepEqual([...rows.keys()], ["SEC-002", "MOD-001"]);
  assert.deepEqual(rows.get("SEC-002"), { severity: "High", status: "proposed", title: "A \\| pipe", where: "`a.js:3`", link: "#sec-002" });
  assert.deepEqual(openFindings(LEDGER).map((each) => each.id), ["SEC-002"]);
  assert.deepEqual(allDetails(LEDGER).get("SEC-002"), { Status: "proposed", Evidence: "Here \\| there." });
});

test("a finding is open while proposed, accepted, or deferred, as ledger.py counts it, and only a summary row is a finding", () => {
  const statuses = ["proposed", "accepted", "deferred", "fixed", "verified", "accepted-risk", "superseded"];
  const text = [
    "| ID | Severity | Status | Title | Where |",
    "| --- | --- | --- | --- | --- |",
    ...statuses.map((status, i) => `| [A-${i + 1}](#a-${i + 1}) | Low | ${status} | t \\| ${i + 1} | x |`),
    "",
    "## Open",
    "",
    "| ID | Field |",
    "| --- | --- |",
    "| SEC-9 | proposed |",
  ].join("\n");
  assert.deepEqual(openFindings(text).map((each) => [each.id, each.status]), [["A-1", "proposed"], ["A-2", "accepted"], ["A-3", "deferred"]]);
  assert.equal(openFindings(text)[0].title, "t \\| 1", "an escaped pipe stays escaped in its cell; ask's table unescapes it");
  assert.deepEqual(openFindings(""), []);
  assert.deepEqual(openFindings(undefined), []);
});

test("wf ledger add gives each finding a reserved ID, past what another branch took", () => {
  const { root, wf } = scratchProject();
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root, encoding: "utf8" });
  const hub = `${root}-origin.git`;
  git("init", "-q", "--bare", hub);
  git("remote", "add", "origin", hub);
  mkdirSync(join(root, "docs/log/review"), { recursive: true });
  writeFileSync(join(root, "docs/log/review/findings.md"), `${LEDGER.replace("## Open\n\n### SEC-002", "### Fixed, waiting for review\n\nNone.\n\n## Open\n\n### SEC-002").replace("| [MOD-001](#mod-001) | Low | fixed | Done | `b.js:1` |\n", "")}`);
  writeFileSync(join(root, "docs/log/review/closed.md"), "# Closed findings\n\n## Summary\n\n| ID | Severity | Status | Title | Where |\n| --- | --- | --- | --- | --- |\n");
  assert.equal(wf("id", "next", "finding", "SEC").stdout, "SEC-003\n", "taken by another branch, say");
  const finding = (prefix) => ({ prefix, title: "New", severity: "Low", confidence: "High", rule: "CS-MOD", where: "`a.js:1`", evidence: "E.", why: "W.", suggestion: "S." });
  writeFileSync(join(root, "new.json"), JSON.stringify([finding("SEC"), finding("MOD"), finding("SEC")]));
  const added = wf("ledger", "add", "new.json");
  assert.deepEqual([added.status, added.stdout.trim().split(/\s+/)], [0, ["SEC-004", "MOD-001", "SEC-005"]], added.stderr);
  assert.match(readFileSync(join(root, "docs/log/review/findings.md"), "utf8"), /### SEC-005/);
});

#!/usr/bin/env python3
"""Tests for ledger.py, on small copies of the ledger's shape.

    python3 -I features/review/scripts/ledger_test.py
"""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ledger_old

# On Windows the scripts run only the git WF_GIT names, as the kit sets it.
if os.name == "nt":
    os.environ.setdefault("WF_GIT", shutil.which("git") or "")

TOOL = Path(__file__).with_name("ledger.py")
MIGRATE = Path(__file__).with_name("ledger_migrate.py")
# The section each file of the ledger ends in.
ABOUT = f"\n{ledger_old.ABOUT}"

# findings.md as a kit before v2.36.0 wrote it, with its summary tables.
OLD_LEDGER = """# Review findings

Last reviewed: abc on 2026-01-01, diff.
Deep reviewed: abc on 2026-01-01.
Deferred: 1 times, last at abc on 2026-01-01.

## Light runs

| Range | Date | Mode |
| --- | --- | --- |
| `a..b` | 2026-01-01 | diff |

## Summary

### Open

| ID | Severity | Status | Title | Where |
| --- | --- | --- | --- | --- |
| [MOD-001](#mod-001) | Low | proposed | One | `a.rs:1` |

### Fixed, waiting for review

None.

## Open

### MOD-001

**One**

| Field | Value |
| --- | --- |
| Status | proposed |
| Severity | Low |
| Confidence | High |
| Rule | CS-MOD |
| Found | 2026-01-01 at abc |
| Evidence | It is there. |
| Why it matters | It matters. |
| Suggestion | Change it. |
| Decision |  |

## Fixed, waiting for review

None.
"""

LEDGER = """# Review findings

Last reviewed: abc on 2026-01-01, diff.
Deep reviewed: abc on 2026-01-01.
Deferred: 1 times, last at abc on 2026-01-01.

## Light runs

| Range | Date | Mode |
| --- | --- | --- |
| `a..b` | 2026-01-01 | diff |

## Findings

### MOD-001

**One**

| Field | Value |
| --- | --- |
| Status | proposed |
| Severity | Low |
| Confidence | High |
| Rule | CS-MOD |
| Where | `a.rs:1` |
| Found | 2026-01-01 at abc |
| Evidence | It is there. |
| Why it matters | It matters. |
| Suggestion | Change it. |
| Decision |  |
"""

CLOSED = """# Closed review findings

Intro.

## Summary

| ID | Severity | Status | Title | Where |
| --- | --- | --- | --- | --- |
| [SEC-001](closed/2026-01.md#sec-001) | High | rejected | Old | `b.rs:2` |
"""

JANUARY = """# Closed review findings, 2026-01

Intro.

## Details

### SEC-001

**Old**

| Field | Value |
| --- | --- |
| Status | rejected |
| Severity | High |
| Confidence | High |
| Rule | SEC-NET |
| Found | 2026-01-01 at abc |
| Closed | 2026-01-02 |
| Evidence | Gone. |
| Why it matters | It did. |
| Suggestion | Done. |
| Decision |  |
"""


class Ledger(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.ledger = Path(self.folder.name, "ledger.md")
        self.closed = Path(self.folder.name, "closed.md")
        self.details = Path(self.folder.name, "closed")
        self.january = self.details / "2026-01.md"
        self.reviews = Path(self.folder.name, "reviews")
        self.own = self.reviews / "2026-02-02-feature.md"
        self.ledger.write_text(LEDGER)
        self.closed.write_text(CLOSED)
        self.details.mkdir()
        self.january.write_text(JANUARY)

    def tearDown(self):
        self.folder.cleanup()

    def run_tool(self, *args):
        command = [sys.executable, str(TOOL), "--ledger", str(self.ledger), "--closed", str(self.closed), "--details", str(self.details),
                   "--reviews", str(self.reviews), "--own", str(self.own), "--branch", "app/feature", *args]
        return subprocess.run(command, capture_output=True, text=True, check=False)

    def items(self, *prefixes):
        """A findings file for `add`, one finding for each prefix."""
        path = Path(self.folder.name, "new.json")
        path.write_text(json.dumps([dict(prefix=prefix, title="New", severity="Low", confidence="High", rule="CS-MOD",
                                         where="`a.rs:1`", evidence="E.", why="W.", suggestion="S.") for prefix in prefixes]))
        return str(path)

    def assert_in_step(self):
        result = self.run_tool("check")
        self.assertEqual(result.returncode, 0, result.stdout)

    def test_a_clean_ledger_is_in_step(self):
        self.assert_in_step()

    def test_add_takes_the_next_number(self):
        item = dict(prefix="SEC", title="New | one", severity="High", confidence="High", rule="SEC-NET",
                    where="`c.rs:3`", evidence="Here | there.", why="Bad.", suggestion="Fix.")
        path = Path(self.folder.name, "new.json")
        path.write_text(json.dumps([item]))
        result = self.run_tool("--date", "2026-02-02", "add", str(path))
        self.assertEqual(result.stdout.strip(), "SEC-002")
        self.assertIn("Here \\| there.", self.own.read_text())
        self.assertEqual(self.ledger.read_text(), LEDGER, "the shared file is not touched")
        self.assert_in_step()

    def test_add_starts_at_the_reserved_id_when_it_is_past_the_ledgers_own(self):
        path = self.items("SEC", "E2E", "SEC")
        result = self.run_tool("--date", "2026-02-02", "add", path, "--first", "SEC-040", "--first", "E2E-001")
        self.assertEqual(result.stdout.split(), ["SEC-040", "E2E-001", "SEC-041"])
        self.assertEqual(self.run_tool("add", path, "--first", "SEC-002").stdout.split()[0], "SEC-042", "never below what the ledger holds")
        self.assert_in_step()
    def test_add_numbers_many_findings_from_one_read_and_files_them_as_one_at_a_time_does(self):
        def item(prefix, title):
            return dict(prefix=prefix, title=title, severity="Low", confidence="High", rule="CS-MOD",
                        where="`a.rs:1`", evidence="E.", why="W.", suggestion="S.")
        items = [item("SEC", "One"), item("MOD", "Two"), item("SEC", "Three")]
        for at, each in enumerate(items):
            Path(self.folder.name, f"one{at}.json").write_text(json.dumps([each]))
            self.run_tool("--date", "2026-02-02", "add", str(Path(self.folder.name, f"one{at}.json")))
        one_at_a_time = self.own.read_text()
        self.own.unlink()
        path = Path(self.folder.name, "many.json")
        path.write_text(json.dumps(items))
        result = self.run_tool("--date", "2026-02-02", "add", str(path))
        self.assertEqual(result.stdout.split(), ["SEC-002", "MOD-002", "SEC-003"])
        self.assertEqual(self.own.read_text(), one_at_a_time)
        self.assert_in_step()

    def test_fixed_changes_the_finding_where_it_stands(self):
        self.assertEqual(self.run_tool("set", "MOD-001", "--status", "fixed", "--note", "Done in abc.").returncode, 0)
        text = self.ledger.read_text()
        self.assertIn("| Note | Done in abc. |", text)
        self.assertLess(text.index("| Note |"), text.index("| Found |"))
        self.assertIn("| Status | fixed |", text)
        self.assertFalse(self.own.exists(), "an older finding's change makes no file")
        self.assert_in_step()

    def test_closing_changes_nothing_but_the_finding(self):
        self.assertEqual(self.run_tool("--date", "2026-02-05", "set", "MOD-001", "--status", "rejected").returncode, 0)
        text = self.ledger.read_text()
        self.assertEqual(text, LEDGER.replace("| Status | proposed |", "| Status | rejected |").replace("| Found | 2026-01-01 at abc |\n", "| Found | 2026-01-01 at abc |\n| Closed | 2026-02-05 |\n"))
        self.assertEqual((self.closed.read_text(), self.january.read_text()), (CLOSED, JANUARY), "so two branches that close two findings merge")
        self.assert_in_step()

    def test_prune_files_a_finding_a_week_after_it_closed(self):
        self.run_tool("--date", "2026-02-05", "set", "MOD-001", "--status", "rejected")
        self.assertIn("Filed 0 findings", self.run_tool("--date", "2026-02-11", "prune").stdout)
        self.assertIn("### MOD-001", self.ledger.read_text())
        self.assertIn("Filed 1 finding closed over 7 days ago", self.run_tool("--date", "2026-02-12", "prune").stdout)
        self.assertIn("## Findings\n\nNone.", self.ledger.read_text())
        self.assertNotIn("MOD-001", self.ledger.read_text())
        self.assertIn("| [MOD-001](closed/2026-W06.md#mod-001) | Low | rejected | One | `a.rs:1` |", self.closed.read_text())
        week = (self.details / "2026-W06.md").read_text()
        self.assertIn("### MOD-001", week)
        self.assertIn("| Closed | 2026-02-05 |", week)
        self.assertIn("[the closed summary](../closed.md)", week)
        self.assertNotIn("None.", week)
        self.assertEqual(self.january.read_text(), JANUARY, "an older file is not touched")
        self.assert_in_step()

    def test_prune_files_from_a_branchs_own_file_and_leaves_an_open_finding(self):
        self.run_tool("--date", "2026-02-02", "add", self.items("SEC", "SEC"))
        self.run_tool("--date", "2026-02-03", "set", "SEC-002", "--status", "accepted-risk")
        self.run_tool("--date", "2026-03-01", "prune")
        self.assertNotIn("### SEC-002", self.own.read_text())
        self.assertIn("### SEC-003", self.own.read_text())
        self.assertIn("[SEC-002](closed/2026-W06.md#sec-002) | Low | accepted-risk", self.closed.read_text())
        self.assert_in_step()
    def test_a_project_may_file_by_month(self):
        self.run_tool("--period", "month", "--date", "2026-02-05", "set", "MOD-001", "--status", "rejected")
        self.run_tool("--period", "month", "--date", "2026-03-05", "prune")
        self.assertIn("### MOD-001", (self.details / "2026-02.md").read_text())
        self.assertIn("[MOD-001](closed/2026-02.md#mod-001)", self.closed.read_text())
        self.assert_in_step()

    def test_a_week_starts_the_year_it_falls_in(self):
        self.run_tool("--date", "2027-01-01", "set", "MOD-001", "--status", "rejected")
        self.run_tool("--date", "2027-02-01", "prune")
        self.assertTrue((self.details / "2026-W53.md").exists(), "1 January 2027 is in ISO week 53 of 2026")

    def test_a_closed_file_still_holding_details_asks_for_the_migration(self):
        self.closed.write_text(CLOSED + "\n## Details\n\nNone.\n")
        result = self.run_tool("check")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("npx wf ledger migrate", result.stderr)

    def test_check_finds_details_filed_under_another_month(self):
        moved = self.details / "2026-03.md"
        moved.write_text(JANUARY.replace("2026-01\n", "2026-03\n"))
        self.january.unlink()
        self.closed.write_text(CLOSED.replace("2026-01.md", "2026-03.md"))
        self.assertIn("SEC-001: closed in 2026-01, filed under 2026-03", self.run_tool("check").stdout)

    def test_check_finds_a_closed_row_linking_the_wrong_month(self):
        self.closed.write_text(CLOSED.replace("2026-01.md", "2026-02.md"))
        self.assertIn("SEC-001: link points at the wrong place", self.run_tool("check").stdout)

    def test_an_accepted_cost_is_closed(self):
        self.run_tool("set", "MOD-001", "--status", "accepted-cost", "--decision", "Accept cost, 2026-11-17.")
        self.assertIn("| Status | accepted-cost |", self.ledger.read_text())
        self.assertRegex(self.ledger.read_text(), r"\| Closed \| \d{4}-\d\d-\d\d \|")
        self.assert_in_step()

    def test_a_filed_finding_that_comes_back_is_copied_and_the_copy_is_the_one_read_until_a_prune(self):
        self.run_tool("set", "SEC-001", "--status", "accepted", "--severity", "Low", "--note", "Back.")
        text = self.own.read_text()
        self.assertIn("| Status | accepted |\n| Severity | Low |", text)
        self.assertIn("| Where | `b.rs:2` |", text, "which only its closed row said")
        self.assertNotIn("| Closed |", text, "a finding that comes back loses its close date")
        self.assertEqual((self.closed.read_text(), self.january.read_text()), (CLOSED, JANUARY), "so two branches that bring back two merge")
        self.assert_in_step()
        self.run_tool("set", "SEC-001", "--decision", "Fix it.")
        self.assertEqual(self.own.read_text().count("### SEC-001"), 1, "the copy is what changes next")
        self.run_tool("prune")
        self.assertNotIn("SEC-001]", self.closed.read_text())
        self.assertIn("## Details\n\nNone.", self.january.read_text())
        self.assertIn("### SEC-001", self.own.read_text())
        self.assert_in_step()
    def test_a_filed_finding_can_change_its_closed_status(self):
        self.run_tool("--date", "2026-04-04", "set", "SEC-001", "--status", "accepted-risk")
        self.assertIn("| Status | accepted-risk |", self.own.read_text())
        self.assertIn("| Closed | 2026-01-02 |", self.own.read_text(), "it stays closed since the day it first was")
        self.run_tool("--date", "2026-04-04", "prune")
        self.assertIn("[SEC-001](closed/2026-W01.md#sec-001) | High | accepted-risk", self.closed.read_text())
        self.assertNotIn("SEC-001", self.own.read_text())
        self.assert_in_step()
    def test_a_decision_is_written(self):
        self.run_tool("set", "MOD-001", "--status", "accepted", "--decision", "Accept, 2026-02-02.")
        self.assertIn("| Decision | Accept, 2026-02-02. |", self.ledger.read_text())

    def test_a_wrong_status_changes_nothing(self):
        result = self.run_tool("set", "MOD-001", "--status", "maybe")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.ledger.read_text(), LEDGER)

    def test_a_line_break_or_a_pipe_in_a_value_stays_in_its_cell(self):
        self.assertEqual(self.run_tool("set", "MOD-001", "--where", "`a.rs:1` |\n### MOD-009").returncode, 0)
        self.assertIn("| Where | `a.rs:1` \\| ### MOD-009 |", self.ledger.read_text())
        self.run_tool("set", "MOD-001", "--note", "a | b")
        self.run_tool("set", "MOD-001", "--note", "c")
        self.assertIn("| Note | a \\| b c |", self.ledger.read_text(), "escaped once, however often it is added to")
        self.assert_in_step()
    def test_a_finding_with_no_status_row_says_so(self):
        self.ledger.write_text(LEDGER.replace("| Status | proposed |\n", "", 1))
        result = self.run_tool("set", "MOD-001", "--decision", "Kept.")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("MOD-001's details have no Status row", result.stderr)
        self.assertNotIn("Traceback", result.stderr)

    def test_a_ledger_with_no_findings_heading_says_so(self):
        self.ledger.write_text(LEDGER.replace("\n## Findings\n", "\n## Found\n", 1))
        result = self.run_tool("check")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("No heading ## Findings", result.stderr)
        self.assertNotIn("Traceback", result.stderr)
    def test_a_closed_finding_with_no_row_says_so(self):
        self.closed.write_text(CLOSED.replace("| [SEC-001](closed/2026-01.md#sec-001) | High | rejected | Old | `b.rs:2` |\n", ""))
        result = self.run_tool("set", "SEC-001", "--status", "accepted")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("SEC-001 has details but no row", result.stderr)
        self.assertNotIn("Traceback", result.stderr)
    def test_a_deep_run_names_the_light_runs_it_covers_and_clears_its_own(self):
        self.run_tool("state", "--last", "bcd on 2026-02-01, diff.", "--light", "| `b..c` | 2026-02-01 | diff |")
        self.run_tool("state", "--last", "def on 2026-02-02, diff.", "--deep", "def on 2026-02-02.")
        text = self.own.read_text()
        self.assertIn("Deep reviewed: def on 2026-02-02.", text)
        self.assertIn("Light runs covered: `a..b`, `b..c`\n", text, "the shared file's run too")
        self.assertIn("## Light runs\n\nNone.\n", text)
        self.assertEqual(self.ledger.read_text(), LEDGER, "whose table is not touched")
        self.run_tool("state", "--last", "eee on 2026-02-03, diff.", "--light", "| `d..e` | 2026-02-03 | diff |")
        self.run_tool("state", "--last", "fff on 2026-02-04, diff.", "--deep", "fff on 2026-02-04.")
        self.assertIn("Light runs covered: `a..b`, `b..c`, `d..e`\n", self.own.read_text())
    def test_a_light_run_adds_its_row_to_the_branchs_own_file(self):
        self.run_tool("state", "--last", "def on 2026-02-02, diff.", "--light", "| `b..c` | 2026-02-02 | diff |")
        self.run_tool("--date", "2026-02-03", "state", "--last", "fed on 2026-02-03, diff.", "--light", "| `c..d` | 2026-02-03 | diff |")
        text = self.own.read_text()
        self.assertTrue(text.startswith("# Review findings of app/feature\n\nBranch: app/feature\nLast reviewed: fed on 2026-02-03, diff.\n"), text)
        self.assertIn("| --- | --- | --- |\n| `c..d` | 2026-02-03 | diff |\n| `b..c` | 2026-02-02 | diff |\n\n## Findings", text)
        self.assertIn("Recorded: 2026-02-03T00:00:00Z\n", text)
        self.assertEqual(self.ledger.read_text(), LEDGER)
        self.assert_in_step()
    def test_a_run_says_its_depth_passes_and_models_on_one_line(self):
        run = "deep at abc1234 on 2026-12-21: security and structure on opus,\n performance on opus; verify off."
        self.assertEqual(self.run_tool("state", "--last", "abc1234 on 2026-12-21, full.", "--deep", "abc1234 on 2026-12-21.", "--run", run).returncode, 0)
        text = self.own.read_text()
        self.assertIn("Deferred: none.\nLast run: deep at abc1234 on 2026-12-21: security and structure on opus, performance on opus; verify off.\n", text)
        self.run_tool("state", "--last", "def5678 on 2026-12-22, diff.", "--run", "light at def5678 on 2026-12-22: security and structure on sonnet.")
        text = self.own.read_text()
        self.assertEqual(text.count("Last run:"), 1)
        self.assertIn("Last run: light at def5678", text)
        self.assert_in_step()

    def test_a_deferral_adds_one_and_keeps_last_reviewed(self):
        self.run_tool("--date", "2026-02-03", "defer", "--at", "fed")
        text = self.own.read_text()
        self.assertIn("Last reviewed: none.\nDeep reviewed: none.\nDeferred: 1 times, last at fed on 2026-02-03.\n", text)
        self.run_tool("--date", "2026-02-04", "defer", "--at", "fee")
        self.assertIn("Deferred: 2 times, last at fee on 2026-02-04.", self.own.read_text())
        self.run_tool("state", "--last", "fee on 2026-02-05, diff.")
        self.assertIn("Deferred: none.", self.own.read_text(), "a run covers the backlog")

    def test_check_finds_a_finding_above_the_findings_heading(self):
        self.ledger.write_text(LEDGER.replace("## Light runs\n", "### MOD-009\n\n## Light runs\n", 1))
        self.assertIn("MOD-009: not under ## Findings in ledger.md, so nothing reads it", self.run_tool("check").stdout)
        self.ledger.write_text(LEDGER + "\n## Later\n\n### MOD-009\n")
        self.assertIn("MOD-009: not under ## Findings", self.run_tool("check").stdout, "nor one below them")
    def test_check_finds_a_closed_row_that_disagrees_and_a_status_that_is_none(self):
        self.closed.write_text(CLOSED.replace("| rejected |", "| accepted-risk |"))
        self.assertIn("SEC-001: row says accepted-risk, details say rejected", self.run_tool("check").stdout)
        self.ledger.write_text(LEDGER.replace("| Status | proposed |", "| Status | maybe |"))
        self.assertIn("MOD-001: no status 'maybe'", self.run_tool("check").stdout)
    def test_a_verified_finding_stays_until_a_prune_drops_it_and_its_id_is_kept(self):
        self.assertEqual(self.run_tool("--date", "2026-02-05", "set", "MOD-001", "--status", "verified").returncode, 0)
        self.assertIn("| Status | verified |", self.ledger.read_text(), "a section taken out would conflict with a change to the next")
        self.run_tool("--date", "2026-02-20", "prune")
        self.assertNotIn("MOD-001", self.ledger.read_text())
        closed = self.closed.read_text()
        self.assertNotIn("[MOD-001]", closed)
        self.assertIn("Highest IDs used, so none is used again: MOD-001, SEC-001.", closed, "every ID used, kept or not")
        self.assertLess(closed.index("Highest IDs"), closed.index("## Summary"))
        self.assertNotIn("MOD-001", (self.details / "2026-W06.md").read_text())
        self.assert_in_step()
        self.assertEqual(self.run_tool("add", self.items("MOD")).stdout.strip(), "MOD-002", "a dropped ID is not used again")
    def test_a_closed_finding_superseded_goes_with_the_next_prune(self):
        self.run_tool("--date", "2026-02-02", "set", "SEC-001", "--status", "superseded")
        self.assertIn("| Status | superseded |", self.own.read_text())
        self.run_tool("--date", "2026-02-20", "prune")
        closed = self.closed.read_text()
        self.assertNotIn("[SEC-001]", closed)
        self.assertIn("## Summary\n\nNone.", closed)
        self.assertIn("Highest IDs used, so none is used again: MOD-001, SEC-001.", closed)
        self.assert_in_step()
    def test_the_highest_ids_line_only_goes_up(self):
        self.closed.write_text(CLOSED.replace("Intro.\n", "Intro.\n\nVerified and superseded findings are not kept here; git history has them. Highest IDs used, so none is used again: E2E-051, SEC-009.\n"))
        self.run_tool("prune")
        self.assertIn("Highest IDs used, so none is used again: E2E-051, MOD-001, SEC-009.", self.closed.read_text())
        self.assertEqual(self.closed.read_text().count("Highest IDs"), 1)

    def test_prune_drops_verified_and_superseded_findings(self):
        rows = (
            "| [E2E-012](closed/2026-01.md#e2e-012) | Low | verified | Seen | `e2e/a.ts:1` |\n"
            "| [SEC-001](closed/2026-01.md#sec-001) | High | rejected | Old | `b.rs:2` |\n"
            "| [SEC-002](closed/2026-01.md#sec-002) | High | superseded | Older | `b.rs:3` |\n"
        )
        self.closed.write_text(CLOSED.replace("| [SEC-001](closed/2026-01.md#sec-001) | High | rejected | Old | `b.rs:2` |\n", rows))
        block = JANUARY[JANUARY.index("### SEC-001"):]
        orphan = block.replace("SEC-001", "STD-004").replace("| rejected |", "| verified |")
        self.january.write_text(JANUARY + "\n" + block.replace("SEC-001", "SEC-002").replace("| rejected |", "| superseded |")
                                + "\n" + block.replace("SEC-001", "E2E-012").replace("| rejected |", "| verified |").replace("| High |", "| Low |", 1) + "\n" + orphan)
        self.assertEqual(self.run_tool("check").stdout.strip(), "STD-004: details with no row")
        result = self.run_tool("prune")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Dropped 3", result.stdout)
        closed, january = self.closed.read_text(), self.january.read_text()
        self.assertIn("[SEC-001]", closed)
        self.assertIn("### SEC-001", january)
        for gone in ["E2E-012", "SEC-002", "STD-004"]:
            self.assertNotIn(f"[{gone}]", closed)
            self.assertNotIn(f"### {gone}", january)
        self.assertIn("Highest IDs used, so none is used again: E2E-012, MOD-001, SEC-002, STD-004.", closed)
        self.assert_in_step()
        self.assertIn("Dropped 0", self.run_tool("prune").stdout)

    def test_fixed_in_names_the_commit_in_its_place(self):
        self.assertEqual(self.run_tool("set", "MOD-001", "--status", "fixed", "--fixed-in", "def5678").returncode, 0)
        text = self.ledger.read_text()
        self.assertIn("| Fixed in | def5678 |", text)
        self.assertLess(text.index("| Found |"), text.index("| Fixed in |"))
        self.assertLess(text.index("| Fixed in |"), text.index("| Evidence |"))
        self.assert_in_step()

    def test_archive_keeps_a_verified_finding_as_a_rejected_one_is_kept(self):
        self.closed.write_text(CLOSED.replace("Intro.\n", "Intro.\n\nVerified and superseded findings are not kept here; git history has them. Highest IDs used, so none is used again: SEC-001.\n"))
        self.run_tool("set", "MOD-001", "--status", "fixed", "--fixed-in", "def5678")
        result = self.run_tool("--keep", "archive", "--date", "2026-02-05", "set", "MOD-001", "--status", "verified")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("| Fixed in | def5678 |\n| Closed | 2026-02-05 |", self.ledger.read_text())
        self.run_tool("--keep", "archive", "--date", "2026-02-20", "prune")
        self.assertNotIn("MOD-001", self.ledger.read_text())
        closed = self.closed.read_text()
        self.assertIn("[MOD-001](closed/2026-W06.md#mod-001) | Low | verified", closed)
        self.assertIn("Verified and superseded findings are kept here, by the period they closed in. Highest IDs used, so none is used again: SEC-001.", closed)
        self.assertIn("| Fixed in | def5678 |", (self.details / "2026-W06.md").read_text())
        self.assert_in_step()
    def test_archive_prunes_only_past_keep_for_and_never_a_decision(self):
        self.run_tool("--keep", "archive", "--date", "2026-01-10", "set", "MOD-001", "--status", "verified")
        self.run_tool("add", self.items("MOD"))
        self.run_tool("--keep", "archive", "--date", "2026-03-01", "set", "MOD-002", "--status", "superseded")
        self.assertIn("Dropped none", self.run_tool("--keep", "archive", "--date", "2026-03-02", "prune").stdout, "no limit, no prune")
        result = self.run_tool("--keep", "archive", "--keep-for", "30d", "--date", "2026-03-05", "prune")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Dropped 1 verified and superseded findings closed more than 30d ago.", result.stdout)
        closed = self.closed.read_text()
        self.assertNotIn("[MOD-001]", closed)
        self.assertIn("### MOD-002", self.own.read_text(), "closed under a week ago")
        self.assertIn("[SEC-001]", closed, "a rejected finding is a decision, never pruned")
        self.assertIn("kept here for 30d after they close; `wf ledger prune` drops older ones, and git history has them. Highest IDs used, so none is used again: MOD-002, SEC-001.", closed)
        self.assertNotIn("### MOD-001", "".join(path.read_text() for path in self.details.glob("*.md")))
        self.assert_in_step()
        result = self.run_tool("--keep", "archive", "--keep-for", "2w", "--date", "2026-03-20", "prune")
        self.assertIn("Dropped 1", result.stdout)
        self.assertIn("Highest IDs used, so none is used again: MOD-002, SEC-001.", self.closed.read_text())

    def test_an_old_decision_superseded_today_is_kept_from_today(self):
        result = self.run_tool("--keep", "archive", "--date", "2026-12-21", "set", "SEC-001", "--status", "superseded")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("| Closed | 2026-12-21 |", self.own.read_text(), "closed the day it was superseded")
        self.assertIn("Dropped 0", self.run_tool("--keep", "archive", "--keep-for", "90d", "--date", "2026-12-22", "prune").stdout)
        self.run_tool("--keep", "archive", "--keep-for", "90d", "--date", "2026-12-30", "prune")
        self.assertIn("[SEC-001](closed/2026-W52.md#sec-001) | High | superseded", self.closed.read_text(), "and filed under that week")
        self.assert_in_step()

    def test_a_finding_open_again_loses_its_fixed_in(self):
        self.run_tool("set", "MOD-001", "--status", "fixed", "--fixed-in", "def5678")
        self.run_tool("set", "MOD-001", "--status", "accepted", "--note", "Still there.")
        self.assertNotIn("| Fixed in |", self.ledger.read_text())
        self.run_tool("set", "MOD-001", "--status", "fixed", "--fixed-in", "def5678")
        self.run_tool("--keep", "archive", "--date", "2026-02-05", "set", "MOD-001", "--status", "verified")
        self.assertEqual(self.run_tool("--keep", "archive", "set", "MOD-001", "--status", "accepted").returncode, 0)
        self.assertIn("### MOD-001", self.ledger.read_text())
        self.assertNotIn("| Closed |", self.ledger.read_text())
        self.assertNotIn("| Fixed in |", self.ledger.read_text(), "an archived verified finding that is back")
        self.assert_in_step()

    def test_archive_says_so_in_a_new_closed_file_and_drop_waits_for_the_prune(self):
        self.run_tool("--keep", "archive", "--date", "2026-02-05", "set", "MOD-001", "--status", "verified")
        self.run_tool("--keep", "archive", "--date", "2026-02-20", "prune")
        closed = self.closed.read_text()
        self.assertIn("Intro.\n\nVerified and superseded findings are kept here, by the period they closed in.\n\n## Summary", closed)
        self.run_tool("state", "--last", "abc on 2026-02-06, diff.")
        self.assertIn("are kept here", self.closed.read_text(), "drop leaves the words while a verified row is left")
        self.run_tool("prune")
        closed = self.closed.read_text()
        self.assertNotIn("[MOD-001]", closed)
        self.assertIn("Verified and superseded findings are not kept here; git history has them. Highest IDs used, so none is used again: MOD-001, SEC-001.", closed)
        self.assert_in_step()

    def test_fixed_in_is_a_commit(self):
        for bad in ["x\\", "abc", "abc1234 | Status | verified"]:
            result = self.run_tool("set", "MOD-001", "--status", "fixed", "--fixed-in", bad)
            self.assertNotEqual(result.returncode, 0, bad)
            self.assertIn("is a commit", result.stderr)
        self.assertEqual(self.run_tool("set", "MOD-001", "--status", "fixed", "--fixed-in", "abc1234 plus uncommitted changes").returncode, 0)

    def test_a_keep_for_that_is_no_age_changes_nothing(self):
        for bad in ["3 months", "0d"]:
            result = self.run_tool("--keep", "archive", "--keep-for", bad, "prune")
            self.assertNotEqual(result.returncode, 0, bad)
            self.assertIn("a number of days or weeks", result.stderr)
        self.assertEqual(self.closed.read_text(), CLOSED)

    def test_prune_keeps_a_row_it_cannot_read(self):
        odd = "| [SEC-003](closed/2026-01.md#sec-003) | Very high | verified | Odd | `b.rs:4` |\n"
        self.closed.write_text(CLOSED + odd)
        result = self.run_tool("prune")
        self.assertNotIn("Traceback", result.stderr)
        self.assertIn("Kept a row it could not read: | [SEC-003]", result.stderr)
        self.assertIn(odd, self.closed.read_text())

    def test_prune_keeps_details_whose_row_disagrees(self):
        self.january.write_text(JANUARY.replace("| Status | rejected |", "| Status | verified |"))
        result = self.run_tool("prune")
        self.assertNotIn("Traceback", result.stderr)
        self.assertIn("Kept SEC-001: its details say verified, its row does not.", result.stderr)
        self.assertIn("### SEC-001", self.january.read_text())
        self.assertIn("[SEC-001]", self.closed.read_text())

    def test_a_highest_ids_line_written_by_hand_is_updated_in_place(self):
        for intro in ["Highest IDs used, so none is used again: MOD-000, ..., SEC-009, ....",
                      "Verified and superseded findings are not kept here; git history has them."]:
            self.closed.write_text(CLOSED.replace("Intro.\n", f"Intro.\n\n{intro}\n"))
            self.ledger.write_text(LEDGER)
            self.run_tool("prune")
            text = self.closed.read_text()
            self.assertEqual(text.count("Highest IDs"), 1, intro)
            self.assertEqual(text.count("not kept here"), 1 if "not kept" in intro else 0, intro)
            self.assertIn("so none is used again: MOD-001, SEC-", text)

    def test_next_number_skips_the_prefix_inside_another_id(self):
        self.ledger.write_text(LEDGER.replace("| Evidence | It is there. |", "| Evidence | See D-MOD-1450. |"))
        item = dict(prefix="MOD", title="Next", severity="Low", confidence="High", rule="CS-MOD",
                    where="`a.rs:2`", evidence="E.", why="W.", suggestion="S.")
        path = Path(self.folder.name, "new.json")
        path.write_text(json.dumps([item]))
        self.assertEqual(self.run_tool("add", str(path)).stdout.strip(), "MOD-002")

    def test_check_sees_a_prefix_with_a_digit(self):
        self.closed.write_text(CLOSED + "| [E2E-005](closed/2026-01.md#e2e-005) | Low | rejected | Run | `e2e/a.ts:1` |\n")
        self.assertIn("E2E-005: no details", self.run_tool("check").stdout)

    def test_check_reads_every_file_as_one_ledger(self):
        self.run_tool("--date", "2026-02-02", "add", self.items("SEC"))
        self.assert_in_step()
        other = self.reviews / "2026-02-03-other.md"
        other.write_text(self.own.read_text().replace("app/feature", "app/other"))
        result = self.run_tool("check")
        self.assertIn("SEC-002: two findings have this ID, in 2026-02-02-feature.md and 2026-02-03-other.md", result.stdout, "one ID for two findings, which git merges with no conflict")

    def test_a_file_with_conflict_marks_is_neither_passed_nor_written(self):
        marked = LEDGER.replace("| Status | proposed |\n", "<<<<<<< HEAD\n| Status | proposed |\n=======\n| Status | accepted |\n>>>>>>> main\n")
        self.ledger.write_text(marked)
        for command in [("check",), ("set", "MOD-001", "--status", "fixed"), ("add", self.items("SEC"))]:
            result = self.run_tool(*command)
            self.assertEqual(result.returncode, 1, command[0])
            self.assertIn("ledger.md has git's conflict marks. In a merge, run npx wf ledger own, or settle each by hand.", result.stderr)
        self.assertEqual(self.ledger.read_text(), marked)
        self.assertFalse(self.own.exists())

    def test_a_link_in_the_reviews_folder_is_no_ledger_file(self):
        self.reviews.mkdir()
        outside = Path(self.folder.name, "outside.md")
        outside.write_text("| [SEC-900](#sec-900) | Low | proposed | x | y |\n")
        try:
            (self.reviews / "link.md").symlink_to(outside)
        except OSError:
            self.skipTest("no symbolic links here")
        self.assertEqual(self.run_tool("add", self.items("SEC")).stdout.strip(), "SEC-002")
        self.assertIn("SEC-900", outside.read_text())

    def another(self, *args):
        """Run as another branch, with a file of its own."""
        mine, self.own = self.own, self.reviews / "2026-02-03-other.md"
        try:
            return self.run_tool(*args)
        finally:
            self.own = mine

    def test_a_copy_of_words_that_changed_since_is_named_and_hides_nothing(self):
        self.run_tool("set", "SEC-001", "--note", "Seen again.")
        stale = self.own.read_text()
        self.assertRegex(stale, r"\| Copied from \| [0-9a-f]{8} \|")
        self.own.unlink()
        self.another("--date", "2026-02-03", "set", "SEC-001", "--status", "accepted-risk", "--decision", "Accept risk.")
        self.another("--date", "2026-03-01", "prune")
        self.assertNotIn("Copied from", (self.details / "2026-W01.md").read_text())
        self.own.write_text(stale)
        said = "SEC-001: changed in the closed files since 2026-02-02-feature.md copied it. On the branch of that file, run npx wf ledger uncopy SEC-001"
        self.assertIn(said, self.run_tool("check").stdout)
        refused = self.run_tool("prune")
        self.assertEqual(refused.returncode, 1)
        self.assertIn(said, refused.stderr)
        self.assertIn("Accept risk.", (self.details / "2026-W01.md").read_text())
        out = self.run_tool("uncopy", "SEC-001").stdout
        self.assertIn("It said: Status: rejected; Severity: High; Where: `b.rs:2`; Note: Seen again.. Say again", out)
        self.assert_in_step()

    def test_prune_loses_neither_of_two_findings_with_one_id_nor_trips_over_two_copies(self):
        self.run_tool("set", "SEC-001", "--status", "accepted")
        copy = self.own.read_text()
        self.own.write_text(copy.replace("**Old**", "**Another**"))
        refused = self.run_tool("prune")
        self.assertIn("SEC-001: two findings have this ID, in 2026-02-02-feature.md and the closed files", refused.stderr)
        self.assertEqual((self.closed.read_text(), self.january.read_text()), (CLOSED, JANUARY))
        self.own.write_text(copy)
        (self.reviews / "2026-02-03-other.md").write_text(copy)
        refused = self.run_tool("prune")
        self.assertIn("SEC-001: two findings have this ID, in 2026-02-02-feature.md and 2026-02-03-other.md", refused.stderr)
        self.assertNotIn("Traceback", refused.stderr)

    def test_uncopy_takes_out_no_finding_that_is_nowhere_else(self):
        self.run_tool("add", self.items("SEC"))
        for finding, said in [("SEC-002", "no other file has SEC-002"), ("MOD-001", "MOD-001 is not in this branch's own file")]:
            result = self.run_tool("uncopy", finding)
            self.assertEqual(result.returncode, 1)
            self.assertIn(said, result.stderr)
        self.assertIn("### SEC-002", self.own.read_text())

    def test_add_refuses_a_prefix_no_reader_would_find(self):
        for prefix in ["CS-MOD", "sec", ""]:
            result = self.run_tool("add", self.items("SEC", prefix))
            self.assertEqual(result.returncode, 1, prefix)
            self.assertIn("is no ID's prefix", result.stderr)
        self.assertFalse(self.own.exists())

    def test_a_carriage_return_stays_in_its_cell(self):
        self.run_tool("set", "MOD-001", "--note", "a\r\nb")
        self.run_tool("set", "MOD-001", "--note", "c")
        self.assertIn("| Note | a b c |", self.ledger.read_text())

    def test_a_light_run_with_a_range_a_deep_run_covered_waits_anew(self):
        row = "| `abc..abc` and uncommitted | 2026-02-02 | diff |"
        self.run_tool("state", "--last", "abc on 2026-02-02, diff.", "--light", row)
        self.run_tool("state", "--last", "abc on 2026-02-02, diff.", "--deep", "abc on 2026-02-02.")
        self.assertIn("`abc..abc and uncommitted`", self.own.read_text())
        self.run_tool("state", "--last", "abc on 2026-02-03, diff.", "--light", row)
        self.assertIn("Light runs covered: `a..b`\n", self.own.read_text())

    def test_a_later_branch_edits_a_finding_in_the_file_that_raised_it(self):
        self.run_tool("--date", "2026-02-02", "add", self.items("SEC"))
        first, self.own = self.own, self.reviews / "2026-03-01-later.md"
        self.run_tool("set", "SEC-002", "--status", "accepted", "--decision", "Accept | now.")
        self.assertIn("| Decision | Accept \\| now. |", first.read_text())
        self.assertFalse(self.own.exists())
        self.assert_in_step()


class Own(unittest.TestCase):
    """What a branch wrote in the shared ledger before this layout, moved into its own file."""

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.root = Path(self.folder.name)
        (self.root / "closed").mkdir()
        self.was = {"ledger": OLD_LEDGER, "closed": CLOSED, "files": {"2026-01": JANUARY}, "reviews": {}}
        self.held = []
        self.now({**self.was, "ledger": LEDGER})

    def tearDown(self):
        self.folder.cleanup()

    def now(self, texts):
        """The shared ledger on disk, as the merge's other side has it."""
        self.theirs = texts
        (self.root / "ledger.md").write_text(texts["ledger"])
        (self.root / "closed.md").write_text(texts["closed"])
        for name, text in texts["files"].items():
            (self.root / "closed" / f"{name}.md").write_text(text)

    def carry(self, ours):
        command = [sys.executable, str(TOOL), "--ledger", "ledger.md", "--closed", "closed.md", "--details", "closed", "--reviews", "reviews",
                   "--own", "reviews/own.md", "--branch", "app/x", "--keep", "archive", "--date", "2026-02-09", "own"]
        return subprocess.run(command, cwd=self.root, encoding="utf-8", input=json.dumps({"ours": ours, "was": self.was, "theirs": self.theirs, "held": self.held}, ensure_ascii=False), capture_output=True, text=True, check=False)

    def read(self, name):
        return (self.root / name).read_text()

    ROW = "| [MOD-001](#mod-001) | Low | proposed | One | `a.rs:1` |\n"
    BLOCK = OLD_LEDGER[OLD_LEDGER.index("### MOD-001"):OLD_LEDGER.index("## Fixed, waiting for review\n\nNone.\n", OLD_LEDGER.index("### MOD-001"))]

    def ours(self, status="proposed", severity="Low"):
        """The branch's ledger, as an older kit wrote it: a run, a new finding at the top, and MOD-001 as given."""
        row = self.ROW.replace("| Low | proposed |", f"| {severity} | {status} |")
        block = self.BLOCK.replace("| Status | proposed |", f"| Status | {status} |").replace("| Severity | Low |", f"| Severity | {severity} |")
        new = self.BLOCK.replace("MOD-001", "SEC-002").replace("**One**", "**Two**").replace("| Status | proposed |", "| Status | accepted |").replace("| Severity | Low |", "| Severity | High |")
        text = OLD_LEDGER.replace("Last reviewed: abc on 2026-01-01, diff.", "Last reviewed: abc1234 on 2026-02-01, diff.").replace("| `a..b` |", "| `b..c` | 2026-02-01 | diff |\n| `a..b` |")
        return {**self.was, "ledger": text.replace(self.ROW, f"| [SEC-002](#sec-002) | High | accepted | Two | `c.rs:1` |\n{row}").replace(self.BLOCK, new + block)}

    def test_its_run_and_findings_move_and_the_shared_file_is_the_bases_but_for_its_changes(self):
        result = self.carry(self.ours(status="fixed"))
        self.assertEqual(result.returncode, 0, result.stderr)
        own = self.read("reviews/own.md")
        self.assertIn("Last reviewed: abc1234 on 2026-02-01, diff.", own)
        self.assertIn("| --- | --- | --- |\n| `b..c` | 2026-02-01 | diff |\n\n", own, "only the branch's own run")
        self.assertIn("### SEC-002\n\n**Two**\n\n| Field | Value |\n| --- | --- |\n| Status | accepted |\n| Severity | High |\n| Confidence | High |\n| Rule | CS-MOD |\n| Where | `c.rs:1` |\n", own)
        self.assertEqual(self.read("ledger.md"), LEDGER.replace("| Status | proposed |", "| Status | fixed |"))
        again = self.carry(self.ours(status="fixed"))
        self.assertEqual((again.returncode, self.read("reviews/own.md")), (0, own), "twice changes nothing more")

    def test_a_change_to_a_finding_the_base_closed_since_follows_it_there(self):
        block = self.BLOCK.replace("| Status | proposed |", "| Status | rejected |").replace("| Evidence |", "| Closed | 2026-02-03 |\n| Evidence |")
        gone = LEDGER[: LEDGER.index("### MOD-001")] + "None.\n"
        filed = {"2026-01": JANUARY}
        self.now({"ledger": gone, "closed": CLOSED.replace("| [SEC-001]", "| [MOD-001](closed/2026-W06.md#mod-001) | Low | rejected | One | `a.rs:1` |\n| [SEC-001]"),
                  "reviews": {}, "files": {**filed, "2026-W06": "# Closed review findings, 2026-W06\n\n## Details\n\n" + block}})
        result = self.carry(self.ours(severity="Medium"))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("| Severity | Medium |", self.read("reviews/own.md"), "a copy, whose words are the ones read")
        self.assertIn("| Severity | Low |", self.read("closed/2026-W06.md"))

    def test_what_both_sides_changed_is_kept_as_the_base_has_it_and_named(self):
        self.now({**self.was, "ledger": LEDGER.replace("| Status | proposed |", "| Status | deferred |")})
        result = self.carry(self.ours(status="accepted"))
        self.assertEqual(result.returncode, 3)
        self.assertIn('MOD-001: Status is "deferred" on the base and "accepted" here; the base\'s is kept. Settle it with npx wf ledger set MOD-001.', result.stderr)
        self.assertIn("| Status | deferred |", self.read("ledger.md"))
        self.assertIn("### SEC-002", self.read("reviews/own.md"), "the rest is written")

    def test_an_id_the_base_gave_another_finding_is_refused_before_anything_is_written(self):
        taken = LEDGER.replace("MOD-001", "SEC-002").replace("**One**", "**Another**")
        self.now({**self.was, "ledger": taken})
        result = self.carry(self.ours())
        self.assertEqual(result.returncode, 1)
        self.assertIn("SEC-002 is another finding on the base now. Undo the merge (git merge --abort), run npx wf id renumber --write", result.stderr)
        self.assertEqual(self.read("ledger.md"), taken)
        self.assertFalse((self.root / "reviews").exists())

    def test_a_finding_that_landed_with_a_branch_this_one_was_built_on_is_the_bases_and_what_differs_is_named(self):
        landed = LEDGER.replace("MOD-001", "SEC-002").replace("**One**", "**Two**").replace("| Low |", "| High |").replace("`a.rs:1`", "`c.rs:1`")
        self.now({**self.was, "ledger": landed.replace("| proposed |", "| accepted |")})
        self.assertEqual(self.carry(self.ours()).returncode, 0, "the same words on both sides")
        self.assertNotIn("SEC-002", self.read("reviews/own.md"))
        self.now({**self.was, "ledger": landed})
        result = self.carry(self.ours())
        self.assertEqual(result.returncode, 3)
        self.assertIn('SEC-002: Status is "proposed" on the base and "accepted" here; the base\'s is kept.', result.stderr, "a verdict is never lost without a word")

    def test_a_problem_the_base_had_already_does_not_undo_the_move(self):
        self.now({**self.was, "ledger": LEDGER, "closed": CLOSED.replace("| rejected |", "| accepted-risk |")})
        result = self.carry(self.ours())
        self.assertEqual(result.returncode, 3, "written, and named")
        self.assertIn("SEC-001: row says accepted-risk, details say rejected", result.stderr)
        self.assertIn("### SEC-002", self.read("reviews/own.md"))

    def test_runs_in_a_branchs_file_the_merge_conflicts_in_are_carried(self):
        """A branch whose first work landed by a squash, and that went on in the same file."""
        landed = "# x\n\nBranch: app/x\nLast reviewed: 1111111 on 2026-02-01, diff.\nDeep reviewed: none.\nDeferred: none.\nRecorded: 2026-02-01T08:00:00Z\n\n## Light runs\n\n| Range | Date | Mode |\n| --- | --- | --- |\n| `a..1111111` | 2026-02-01 | diff |\n\n## Findings\n\nNone.\n"
        ours = landed.replace("1111111 on 2026-02-01", "2222222 on 2026-02-02").replace("2026-02-01T", "2026-02-02T").replace("| `a..1111111`", "| `1111111..2222222` | 2026-02-02 | diff |\n| `a..1111111`")
        self.now({**self.was, "ledger": LEDGER, "reviews": {"2026-02-01-x": landed}})
        (self.root / "reviews").mkdir()
        (self.root / "reviews" / "2026-02-01-x.md").write_text(landed)
        result = self.carry({**self.was, "reviews": {"2026-02-01-x": ours}})
        self.assertEqual(result.returncode, 0, result.stderr)
        own = self.read("reviews/own.md")
        self.assertIn("Last reviewed: 2222222 on 2026-02-02, diff.", own)
        self.assertIn("Recorded: 2026-02-02T08:00:00Z", own)
        self.assertIn("| --- | --- | --- |\n| `1111111..2222222` | 2026-02-02 | diff |\n\n", own, "not the one the base has")

    def test_a_finding_that_two_upgraded_branches_both_moved_is_left_to_the_one_that_landed(self):
        self.carry(self.ours())
        mine = self.read("reviews/own.md")
        (self.root / "reviews/2026-02-01-below.md").write_text(mine.replace("app/x", "app/below").replace("| Status | accepted |", "| Status | proposed |"))
        result = self.carry(self.was)
        self.assertEqual(result.returncode, 3)
        self.assertIn('SEC-002: Status is "proposed" on the base and "accepted" here', result.stderr)
        self.assertNotIn("### SEC-002", self.read("reviews/own.md"))

    def test_a_finding_the_branch_saw_fixed_and_dropped_is_named_when_the_base_has_it_open(self):
        self.now({**self.was, "ledger": LEDGER + LEDGER[LEDGER.index("### MOD-001"):].replace("MOD-001", "SEC-002")})
        self.held = ["SEC-002", "ERR-900"]
        result = self.carry(self.was)
        self.assertEqual(result.returncode, 3)
        self.assertEqual(result.stderr.strip(), "SEC-002: proposed on the base, and seen fixed and dropped on this branch. If it is gone, run npx wf ledger set SEC-002 --status verified.")
        self.assertFalse((self.root / "reviews").exists(), "a branch with nothing of its own gets no file")

    def test_a_note_and_a_deferral_are_carried_once(self):
        noted = {**self.was, "closed": CLOSED, "files": {"2026-01": JANUARY.replace("| Found |", "| Note | Ours. |\n| Found |")},
                 "ledger": OLD_LEDGER.replace("Deferred: 1 times, last at abc on 2026-01-01.", "Deferred: 3 times, last at def on 2026-01-05.")}
        self.now({**self.was, "ledger": LEDGER, "files": {"2026-01": JANUARY.replace("| Found |", "| Note | Theirs. |\n| Found |")}})
        for _ in range(2):
            self.assertEqual(self.carry(noted).returncode, 0)
            self.assertIn("| Note | Theirs. Ours. |", self.read("reviews/own.md"))
            self.assertIn("Deferred: 2 times, last at def on 2026-01-05.", self.read("reviews/own.md"), "the base's file counts its own one")

    def test_a_filed_finding_and_its_copy_are_no_two_findings(self):
        copy = LEDGER.replace("# Review findings\n", "# x\n\nBranch: below\n").replace("MOD-001", "SEC-001").replace("**One**", "**Old**")
        self.now({**self.was, "ledger": LEDGER, "reviews": {"below": copy}})
        (self.root / "reviews").mkdir()
        (self.root / "reviews/below.md").write_text(copy)
        result = self.carry({**self.was, "reviews": {"below": copy.replace("| Status | proposed |", "| Status | accepted |")}})
        self.assertNotIn("two findings", result.stderr)
        self.assertIn('SEC-001: Status is "proposed" on the base and "accepted" here', result.stderr, "the copy's words, not the filed one's")

    def test_letters_outside_ascii_come_through_a_pipe_in_any_code_page(self):
        ours = self.ours()
        ours["ledger"] = ours["ledger"].replace("Two", "Two \u2014 caf\u00e9 \u00c1")
        run = "import io, sys, runpy; sys.stdin = io.TextIOWrapper(sys.stdin.buffer, encoding='cp1252'); sys.argv = sys.argv[1:]; runpy.run_path(sys.argv[0], run_name='__main__')"
        command = [sys.executable, "-c", run, str(TOOL), "--ledger", "ledger.md", "--closed", "closed.md", "--details", "closed", "--reviews", "reviews", "--own", "reviews/own.md", "--branch", "x", "own"]
        given = json.dumps({"ours": ours, "was": self.was, "theirs": self.theirs, "held": self.held}, ensure_ascii=False).encode("utf-8")
        result = subprocess.run(command, cwd=self.root, input=given, capture_output=True, check=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("**Two \u2014 caf\u00e9 \u00c1**", (self.root / "reviews/own.md").read_text(encoding="utf-8"))

    def test_a_branch_with_one_id_on_two_findings_loses_neither(self):
        ours = self.ours()
        ours["ledger"] += self.BLOCK.replace("MOD-001", "SEC-002")
        result = self.carry(ours)
        self.assertEqual(result.returncode, 1)
        self.assertIn("Nothing written: this branch has two findings for SEC-002", result.stderr)

    def test_a_finding_dropped_on_the_branch_is_verified_and_an_id_only_it_used_is_kept(self):
        gone = OLD_LEDGER.replace(self.ROW, "").replace(self.BLOCK, "None.\n\n")
        result = self.carry({**self.was, "ledger": gone, "closed": CLOSED.replace("Intro.\n", "Highest IDs used, so none is used again: MOD-001, SEC-004.\n")})
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("| Status | verified |", self.read("ledger.md"), "for the next prune to drop")
        self.assertIn("| Closed | 2026-02-09 |", self.read("ledger.md"))
        self.assertIn("Used and dropped, so none is used again: MOD-001, SEC-004.", self.read("reviews/own.md"))



class Flat(unittest.TestCase):
    """findings.md from before v2.36.0, its summary tables taken out."""

    def migrate(self, text):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder, "findings.md")
            path.write_text(text)
            result = subprocess.run([sys.executable, str(TOOL), "--ledger", str(path), "migrate"], capture_output=True, text=True, check=False)
            return result, path.read_text()

    def test_each_finding_keeps_its_section_which_says_where_it_is(self):
        result, text = self.migrate(OLD_LEDGER)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(text, LEDGER + ABOUT)
        self.assertIn("Nothing to move", self.migrate(text)[0].stdout)

    def test_a_fixed_finding_comes_too_and_an_empty_ledger_says_none(self):
        block = OLD_LEDGER[OLD_LEDGER.index("### MOD-001"):OLD_LEDGER.index("## Fixed, waiting for review\n\nNone.\n", OLD_LEDGER.index("### MOD-001"))]
        fixed = OLD_LEDGER.replace("### Fixed, waiting for review\n\nNone.", "### Fixed, waiting for review\n\n| [ERR-002](#err-002) | Low | fixed | A \\| b | `b.rs:2` |", 1)
        fixed = fixed[: fixed.rindex("None.")] + block.replace("MOD-001", "ERR-002").replace("| proposed |", "| fixed |")
        result, text = self.migrate(fixed)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(re.findall(r"^### (.*)$", text, re.M), ["MOD-001", "ERR-002"])
        self.assertIn("| Where | `b.rs:2` |", text)
        empty = OLD_LEDGER.replace("| [MOD-001](#mod-001) | Low | proposed | One | `a.rs:1` |\n", "").replace(block, "None.\n\n")
        self.assertTrue(self.migrate(empty)[1].endswith("## Findings\n\nNone.\n" + ABOUT))

    def test_a_row_and_a_section_that_disagree_stop_it(self):
        for change, said in [(("| Low | proposed | One", "| Low | accepted | One"), "MOD-001: row says accepted, details say proposed"),
                             (("| [MOD-001](#mod-001)", "| [MOD-007](#mod-007)"), "MOD-001: details with no row\nMOD-007: no details")]:
            result, text = self.migrate(OLD_LEDGER.replace(*change))
            self.assertEqual(result.returncode, 1)
            self.assertIn(said, result.stderr)
            self.assertEqual(text, OLD_LEDGER.replace(*change), "nothing is written")

    def test_an_id_two_findings_have_and_text_in_none_stop_it_and_another_heading_is_kept(self):
        block = OLD_LEDGER[OLD_LEDGER.index("### MOD-001"):OLD_LEDGER.index("## Fixed, waiting for review\n\nNone.\n", OLD_LEDGER.index("### MOD-001"))]
        row = "| [MOD-001](#mod-001) | Low | proposed | One | `a.rs:1` |\n"
        twice = OLD_LEDGER.replace(row, row + row.replace("| One | `a.rs:1`", "| Two | `b.rs:2`")).replace(block, block + block.replace("**One**", "**Two**"))
        result, text = self.migrate(twice)
        self.assertIn("MOD-001: two findings have this ID", result.stderr)
        self.assertEqual(text, twice)
        loose = OLD_LEDGER.replace("\n## Open\n\n", "\n## Open\n\nA line someone wrote.\n\n")
        self.assertIn('"A line someone wrote." is in no finding', self.migrate(loose)[0].stderr)
        self.assertTrue(self.migrate(OLD_LEDGER + "\n## Notes\n\nKept.\n")[1].endswith("| Decision |  |\n\n## Notes\n\nKept.\n" + ABOUT))
        lost = [("\n### Open\n", "\nA note.\n\n### Open\n", '"A note." under ## Summary'), ("\n### Fixed, waiting", "| MOD-009 | High | proposed | By hand | `z` |\n\n### Fixed, waiting", '"| MOD-009 | High'),
                ("\n## Open\n", "\n## Parked\n\n### MOD-007\n\nx\n\n## Open\n", "MOD-007: under ## Parked"), ("\n## Fixed, waiting", "\n### Notes on MOD-001\n\nx\n\n## Fixed, waiting", '"### Notes on MOD-001" is no finding'),
                ("| Evidence | It is there. |", "| Evidence | It is there. |\n# a comment", 'MOD-001: a line that starts with "# "')]
        for at, instead, said in lost:
            text = OLD_LEDGER.replace(at, instead, 1)
            result, after = self.migrate(text)
            self.assertIn(said, result.stderr)
            self.assertEqual((result.returncode, after), (1, text), said)
        kept = self.migrate(OLD_LEDGER.replace("\n## Open\n", "\n## Accepted risks\n\nOne.\n\n## Open\n"))[1]
        self.assertIn("\n## Accepted risks\n\nOne.\n", kept)

OLD_CLOSED = """# Closed review findings

Rows with the same columns as [the ledger](review-findings.md). Rubric: [standards](../workflow/code-standards.md).

## Summary

| ID | Severity | Status | Title | Where |
| --- | --- | --- | --- | --- |
| [SEC-002](#sec-002) | Low | verified | Newer | `c.rs:3` |
| [SEC-001](#sec-001) | High | verified | Old | `b.rs:2` |

## Details

### SEC-002

**Newer**

| Field | Value |
| --- | --- |
| Status | verified |
| Found | 2026-11-17 at abc |
| Evidence | Same as [SEC-001](#sec-001). |

### SEC-001

**Old**

| Field | Value |
| --- | --- |
| Status | verified |
| Found | 2026-11-02 at abc |
| Evidence | Gone. |
"""


class Migrate(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.root = Path(self.folder.name)
        log = self.root / "docs/log"
        log.mkdir(parents=True)
        (self.root / "docs/workflow").mkdir()
        (log / "review-findings.md").write_text(OLD_LEDGER.replace("# Review findings\n", "# Review findings\n\nClosed ones: [closed](review-findings-closed.md).\n"))
        (log / "review-findings-closed.md").write_text(OLD_CLOSED)
        (self.root / "docs/workflow/notes.md").write_text("See [SEC-001](../log/review-findings-closed.md#sec-001) and [the ledger](../log/review-findings.md).\n")
        (self.root / "tool.mjs").write_text('const ledger = "docs/log/review-findings.md";\n')
        subprocess.run(["git", "init", "-q"], cwd=self.root, check=True)
        subprocess.run(["git", "add", "."], cwd=self.root, check=True)

    def tearDown(self):
        self.folder.cleanup()

    def migrate(self, *extra):
        places = ["--from-ledger", "docs/log/review-findings.md", "--from-closed", "docs/log/review-findings-closed.md",
                  "--ledger", "docs/log/review/findings.md", "--closed", "docs/log/review/closed.md", "--details", "docs/log/review/closed"]
        return subprocess.run([sys.executable, "-I", str(MIGRATE), *places, *extra], cwd=self.root, capture_output=True, text=True, check=False)

    def test_the_ledger_moves_and_the_details_are_filed_by_week(self):
        result = self.migrate()
        self.assertEqual(result.returncode, 0, result.stderr)
        review = self.root / "docs/log/review"
        self.assertFalse((self.root / "docs/log/review-findings-closed.md").exists())
        summary = (review / "closed.md").read_text()
        self.assertNotIn("## Details", summary)
        self.assertIn("[SEC-002](closed/2026-W47.md#sec-002)", summary)
        self.assertIn("[SEC-001](closed/2026-W45.md#sec-001)", summary)
        self.assertIn("[the ledger](findings.md)", summary)
        self.assertIn("[standards](../../workflow/code-standards.md)", summary)
        self.assertIn("[closed](closed.md)", (review / "findings.md").read_text())
        week = (review / "closed/2026-W47.md").read_text()
        self.assertIn("Same as [SEC-001](2026-W45.md#sec-001).", week, "a link to a finding filed in another week follows it")
        self.assertIn("[the closed summary](../closed.md)", week)
        notes = (self.root / "docs/workflow/notes.md").read_text()
        self.assertIn("[SEC-001](../log/review/closed/2026-W45.md#sec-001)", notes)
        self.assertIn("[the ledger](../log/review/findings.md)", notes)
        self.assertIn("still name an old path; change them by hand: tool.mjs", result.stdout)
        tool = [sys.executable, "-I", str(TOOL), "--ledger", str(review / "findings.md"), "--closed", str(review / "closed.md"), "--details", str(review / "closed")]
        self.assertEqual(subprocess.run([*tool, "migrate"], capture_output=True, check=False).returncode, 0, "then its tables go, as wf ledger migrate does next")
        check = subprocess.run([*tool, "check"], capture_output=True, text=True, check=False)
        self.assertEqual(check.returncode, 0, check.stdout)

    def test_a_project_may_file_by_month(self):
        self.assertEqual(self.migrate("--period", "month").returncode, 0)
        self.assertIn("### SEC-001", (self.root / "docs/log/review/closed/2026-11.md").read_text())

    def test_a_linked_markdown_file_is_not_written_through(self):
        outside = Path(self.folder.name, "..", Path(self.folder.name).name + "-outside.md").resolve()
        outside.write_text("[x](docs/log/review-findings.md)\n")
        try:
            (self.root / "linked.md").symlink_to(outside)
            subprocess.run(["git", "add", "linked.md"], cwd=self.root, check=True)
            self.assertEqual(self.migrate().returncode, 0)
            self.assertEqual(outside.read_text(), "[x](docs/log/review-findings.md)\n")
        finally:
            outside.unlink()

    def test_one_id_on_two_closed_findings_moves_nothing(self):
        old = self.root / "docs/log/review-findings-closed.md"
        twice = OLD_CLOSED + "\n" + OLD_CLOSED[OLD_CLOSED.index("### SEC-001"):].replace("**Old**", "**Another**")
        old.write_text(twice)
        result = self.migrate()
        self.assertEqual(result.returncode, 1)
        self.assertIn("SEC-001: details twice", result.stderr)
        self.assertEqual(old.read_text(), twice)

    def test_a_second_run_moves_nothing(self):
        self.migrate()
        result = self.migrate()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("No docs/log/review-findings.md to move", result.stderr)


if __name__ == "__main__":
    unittest.main()

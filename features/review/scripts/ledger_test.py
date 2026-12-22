#!/usr/bin/env python3
"""Tests for ledger.py, on small copies of the ledger's shape.

    python3 -I features/review/scripts/ledger_test.py
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

# On Windows the scripts run only the git WF_GIT names, as the kit sets it.
if os.name == "nt":
    os.environ.setdefault("WF_GIT", shutil.which("git") or "")

TOOL = Path(__file__).with_name("ledger.py")
MIGRATE = Path(__file__).with_name("ledger_migrate.py")

LEDGER = """# Review findings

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
        self.ledger.write_text(LEDGER)
        self.closed.write_text(CLOSED)
        self.details.mkdir()
        self.january.write_text(JANUARY)

    def tearDown(self):
        self.folder.cleanup()

    def run_tool(self, *args):
        command = [sys.executable, str(TOOL), "--ledger", str(self.ledger), "--closed", str(self.closed), "--details", str(self.details), *args]
        return subprocess.run(command, capture_output=True, text=True, check=False)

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
        self.assertIn("Here \\| there.", self.ledger.read_text())
        self.assert_in_step()

    def test_add_starts_at_the_reserved_id_when_it_is_past_the_ledgers_own(self):
        def item(prefix):
            return dict(prefix=prefix, title="New", severity="Low", confidence="High", rule="CS-MOD",
                        where="`a.rs:1`", evidence="E.", why="W.", suggestion="S.")
        path = Path(self.folder.name, "new.json")
        path.write_text(json.dumps([item("SEC"), item("E2E"), item("SEC")]))
        result = self.run_tool("--date", "2026-02-02", "add", str(path), "--first", "SEC-040", "--first", "E2E-001")
        self.assertEqual(result.stdout.split(), ["SEC-040", "E2E-001", "SEC-041"])
        self.assertEqual(self.run_tool("add", str(path), "--first", "SEC-002").stdout.split()[0], "SEC-042", "never below what the ledger holds")
        self.assert_in_step()

    def test_add_numbers_many_findings_from_one_read_and_files_them_as_one_at_a_time_does(self):
        def item(prefix, title):
            return dict(prefix=prefix, title=title, severity="Low", confidence="High", rule="CS-MOD",
                        where="`a.rs:1`", evidence="E.", why="W.", suggestion="S.")
        items = [item("SEC", "One"), item("MOD", "Two"), item("SEC", "Three")]
        start = self.ledger.read_text()
        for at, each in enumerate(items):
            Path(self.folder.name, f"one{at}.json").write_text(json.dumps([each]))
            self.run_tool("--date", "2026-02-02", "add", str(Path(self.folder.name, f"one{at}.json")))
        one_at_a_time = self.ledger.read_text()
        self.ledger.write_text(start)
        path = Path(self.folder.name, "many.json")
        path.write_text(json.dumps(items))
        result = self.run_tool("--date", "2026-02-02", "add", str(path))
        self.assertEqual(result.stdout.split(), ["SEC-002", "MOD-002", "SEC-003"])
        self.assertEqual(self.ledger.read_text(), one_at_a_time)
        self.assert_in_step()

    def test_fixed_moves_to_its_group_and_leaves_none_behind(self):
        self.assertEqual(self.run_tool("set", "MOD-001", "--status", "fixed", "--note", "Done in abc.").returncode, 0)
        text = self.ledger.read_text()
        self.assertIn("| Note | Done in abc. |", text)
        self.assertLess(text.index("| Note |"), text.index("| Found |"))
        self.assert_in_step()

    def test_closing_files_the_details_under_the_week_it_closed(self):
        self.assertEqual(self.run_tool("--date", "2026-02-05", "set", "MOD-001", "--status", "rejected").returncode, 0)
        self.assertNotIn("MOD-001", self.ledger.read_text())
        self.assertIn("[MOD-001](closed/2026-W06.md#mod-001) | Low | rejected", self.closed.read_text())
        week = (self.details / "2026-W06.md").read_text()
        self.assertIn("### MOD-001", week)
        self.assertIn("| Closed | 2026-02-05 |", week)
        self.assertIn("[the closed summary](../closed.md)", week)
        self.assertNotIn("None.", week)
        self.assertEqual(self.january.read_text(), JANUARY, "an older file is not touched")
        self.assert_in_step()

    def test_a_project_may_file_by_month(self):
        self.run_tool("--period", "month", "--date", "2026-02-05", "set", "MOD-001", "--status", "rejected")
        self.assertIn("### MOD-001", (self.details / "2026-02.md").read_text())
        self.assertIn("[MOD-001](closed/2026-02.md#mod-001)", self.closed.read_text())
        self.assert_in_step()

    def test_a_week_starts_the_year_it_falls_in(self):
        self.run_tool("--date", "2027-01-01", "set", "MOD-001", "--status", "rejected")
        self.assertTrue((self.details / "2026-W53.md").exists(), "1 January 2027 is in ISO week 53 of 2026")

    def test_a_closed_file_still_holding_details_asks_for_the_migration(self):
        self.closed.write_text(CLOSED + "\n## Details\n\nNone.\n")
        result = self.run_tool("summary")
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
        self.assertIn("| Low | accepted-cost", self.closed.read_text())
        self.assert_in_step()

    def test_a_closed_finding_can_come_back(self):
        self.run_tool("set", "SEC-001", "--status", "accepted", "--severity", "Low", "--note", "Back.")
        text = self.ledger.read_text()
        self.assertIn("### SEC-001", text)
        self.assertIn("[SEC-001](#sec-001) | Low | accepted", text)
        self.assertNotIn("| Closed |", text, "a finding that comes back loses its close date")
        self.assertNotIn("SEC-001", self.closed.read_text())
        self.assertIn("## Details\n\nNone.", self.january.read_text())
        self.assert_in_step()

    def test_a_closed_finding_can_change_its_closed_status(self):
        self.run_tool("--date", "2026-04-04", "set", "SEC-001", "--status", "accepted-risk")
        self.assertIn("[SEC-001](closed/2026-01.md#sec-001) | High | accepted-risk", self.closed.read_text())
        self.assertIn("| Status | accepted-risk |", self.january.read_text(), "it stays under the month it first closed")
        self.assert_in_step()

    def test_summary_counts_closed_rows_in_the_closed_file(self):
        self.assertIn("Closed: 1", self.run_tool("summary").stdout)

    def test_a_decision_is_written(self):
        self.run_tool("set", "MOD-001", "--status", "accepted", "--decision", "Accept, 2026-02-02.")
        self.assertIn("| Decision | Accept, 2026-02-02. |", self.ledger.read_text())

    def test_a_wrong_status_changes_nothing(self):
        result = self.run_tool("set", "MOD-001", "--status", "maybe")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.ledger.read_text(), LEDGER)

    def test_a_change_that_breaks_the_ledger_is_not_written(self):
        # A Where cell with a line break in it would write a second row.
        result = self.run_tool("set", "MOD-001", "--where", "`a.rs:1` |\n| [MOD-001](#mod-001) | Low | proposed | One | `b.rs:2`")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Nothing written", result.stderr)
        self.assertEqual(self.ledger.read_text(), LEDGER)

    def test_a_finding_with_no_status_row_says_so(self):
        self.ledger.write_text(LEDGER.replace("| Status | proposed |\n", "", 1))
        result = self.run_tool("set", "MOD-001", "--decision", "Kept.")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("MOD-001's details have no Status row", result.stderr)
        self.assertNotIn("Traceback", result.stderr)

    def test_a_ledger_with_no_open_heading_says_so(self):
        self.ledger.write_text(LEDGER.replace("\n## Open\n", "\n## Opened\n", 1))
        result = self.run_tool("check")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("The ledger has no ## Open heading", result.stderr)
        self.assertNotIn("Traceback", result.stderr)

    def test_a_finding_with_no_summary_row_says_so(self):
        self.ledger.write_text(LEDGER.replace("| [MOD-001](#mod-001) | Low | proposed | One | `a.rs:1` |\n", ""))
        result = self.run_tool("set", "MOD-001", "--status", "accepted")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("MOD-001 has details but no row", result.stderr)
        self.assertNotIn("Traceback", result.stderr)

    def test_a_deep_run_clears_the_light_runs(self):
        self.run_tool("state", "--last", "def on 2026-02-02, diff.", "--deep", "def on 2026-02-02.")
        text = self.ledger.read_text()
        self.assertIn("Deep reviewed: def on 2026-02-02.", text)
        self.assertIn("Deferred: none.", text)
        self.assertNotIn("`a..b`", text)

    def test_a_light_run_adds_its_row(self):
        self.run_tool("state", "--last", "def on 2026-02-02, diff.", "--light", "| `b..c` | 2026-02-02 | diff |")
        text = self.ledger.read_text()
        self.assertIn("`a..b`", text)
        self.assertIn("`b..c`", text)

    def test_a_run_says_its_depth_passes_and_models_on_one_line(self):
        run = "deep at abc1234 on 2026-12-21: security and structure on opus,\n performance on opus; verify off."
        self.assertEqual(self.run_tool("state", "--last", "abc1234 on 2026-12-21, full.", "--deep", "abc1234 on 2026-12-21.", "--run", run).returncode, 0)
        text = self.ledger.read_text()
        self.assertIn("Deferred: none.\nLast run: deep at abc1234 on 2026-12-21: security and structure on opus, performance on opus; verify off.\n", text)
        self.run_tool("state", "--last", "def5678 on 2026-12-22, diff.", "--run", "light at def5678 on 2026-12-22: security and structure on sonnet.")
        text = self.ledger.read_text()
        self.assertEqual(text.count("Last run:"), 1)
        self.assertIn("Last run: light at def5678", text)
        self.assert_in_step()

    def test_a_deferral_adds_one_and_keeps_last_reviewed(self):
        self.run_tool("--date", "2026-02-03", "defer", "--at", "fed")
        text = self.ledger.read_text()
        self.assertIn("Deferred: 2 times, last at fed on 2026-02-03.", text)
        self.assertIn(LEDGER.splitlines()[2], text.splitlines()[2])

    def test_a_first_deferral_starts_at_one(self):
        self.ledger.write_text(LEDGER.replace("Deferred: 1 times, last at abc on 2026-01-01.", "Deferred: none."))
        self.run_tool("--date", "2026-02-03", "defer", "--at", "fed")
        self.assertIn("Deferred: 1 times, last at fed on 2026-02-03.", self.ledger.read_text())

    def test_check_finds_details_in_the_summary(self):
        self.ledger.write_text(LEDGER.replace("### Fixed, waiting for review\n", "### MOD-009\n\n### Fixed, waiting for review\n", 1))
        self.assertIn("MOD-009: details in the summary", self.run_tool("check").stdout)

    def test_check_finds_a_row_that_disagrees(self):
        self.ledger.write_text(LEDGER.replace("| Low | proposed | One", "| Low | accepted | One"))
        result = self.run_tool("check")
        self.assertEqual(result.returncode, 1)
        self.assertIn("MOD-001", result.stdout)

    def test_a_verified_finding_is_dropped_and_its_id_kept(self):
        self.assertEqual(self.run_tool("--date", "2026-02-05", "set", "MOD-001", "--status", "verified").returncode, 0)
        self.assertNotIn("MOD-001", self.ledger.read_text())
        closed = self.closed.read_text()
        self.assertNotIn("[MOD-001]", closed)
        self.assertIn("Highest IDs used, so none is used again: MOD-001, SEC-001.", closed, "every ID used, kept or not")
        self.assertLess(closed.index("Highest IDs"), closed.index("## Summary"))
        self.assertFalse((self.details / "2026-W06.md").exists(), "nothing is filed")
        self.assert_in_step()
        item = dict(prefix="MOD", title="Next", severity="Low", confidence="High", rule="CS-MOD",
                    where="`a.rs:2`", evidence="E.", why="W.", suggestion="S.")
        path = Path(self.folder.name, "new.json")
        path.write_text(json.dumps([item]))
        self.assertEqual(self.run_tool("add", str(path)).stdout.strip(), "MOD-002", "a dropped ID is not used again")

    def test_a_closed_finding_superseded_leaves_the_closed_files(self):
        self.run_tool("set", "SEC-001", "--status", "superseded")
        closed = self.closed.read_text()
        self.assertNotIn("[SEC-001]", closed)
        self.assertIn("## Summary\n\nNone.", closed)
        self.assertIn("Highest IDs used, so none is used again: MOD-001, SEC-001.", closed)
        self.assertIn("## Details\n\nNone.", self.january.read_text())
        self.assert_in_step()

    def test_the_highest_ids_line_only_goes_up(self):
        self.closed.write_text(CLOSED.replace("Intro.\n", "Intro.\n\nVerified and superseded findings are not kept here; git history has them. Highest IDs used, so none is used again: E2E-051, SEC-009.\n"))
        self.run_tool("set", "MOD-001", "--status", "verified")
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

    def test_archive_files_a_verified_finding_as_a_rejected_one_is(self):
        self.closed.write_text(CLOSED.replace("Intro.\n", "Intro.\n\nVerified and superseded findings are not kept here; git history has them. Highest IDs used, so none is used again: SEC-001.\n"))
        self.run_tool("set", "MOD-001", "--status", "fixed", "--fixed-in", "def5678")
        result = self.run_tool("--keep", "archive", "--date", "2026-02-05", "set", "MOD-001", "--status", "verified")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn("MOD-001", self.ledger.read_text())
        closed = self.closed.read_text()
        self.assertIn("[MOD-001](closed/2026-W06.md#mod-001) | Low | verified", closed)
        self.assertIn("Verified and superseded findings are kept here, by the period they closed in. Highest IDs used, so none is used again: SEC-001.", closed)
        week = (self.details / "2026-W06.md").read_text()
        self.assertIn("| Fixed in | def5678 |", week)
        self.assertIn("| Closed | 2026-02-05 |", week)
        self.assert_in_step()

    def test_archive_prunes_only_past_keep_for_and_never_a_decision(self):
        self.run_tool("--keep", "archive", "--date", "2026-01-10", "set", "MOD-001", "--status", "verified")
        item = dict(prefix="MOD", title="Two", severity="Low", confidence="High", rule="CS-MOD", where="`a.rs:2`", evidence="E.", why="W.", suggestion="S.")
        path = Path(self.folder.name, "new.json")
        path.write_text(json.dumps([item]))
        self.run_tool("add", str(path))
        self.run_tool("--keep", "archive", "--date", "2026-03-01", "set", "MOD-002", "--status", "superseded")
        self.assertIn("Dropped none", self.run_tool("--keep", "archive", "prune").stdout, "no limit, no prune")
        result = self.run_tool("--keep", "archive", "--keep-for", "30d", "--date", "2026-03-05", "prune")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Dropped 1 verified and superseded findings closed more than 30d ago.", result.stdout)
        closed = self.closed.read_text()
        self.assertNotIn("[MOD-001]", closed)
        self.assertIn("[MOD-002]", closed)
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
        self.assertIn("[SEC-001](closed/2026-W52.md#sec-001) | High | superseded", self.closed.read_text(), "refiled under the week it was superseded")
        self.assertIn("| Closed | 2026-12-21 |", (self.details / "2026-W52.md").read_text())
        self.assertIn("Dropped 0", self.run_tool("--keep", "archive", "--keep-for", "90d", "--date", "2026-12-22", "prune").stdout)
        self.assert_in_step()

    def test_a_finding_open_again_loses_its_fixed_in(self):
        self.run_tool("set", "MOD-001", "--status", "fixed", "--fixed-in", "def5678")
        self.run_tool("set", "MOD-001", "--status", "accepted", "--note", "Still there.")
        self.assertNotIn("| Fixed in |", self.ledger.read_text())
        self.run_tool("set", "MOD-001", "--status", "fixed", "--fixed-in", "def5678")
        self.run_tool("--keep", "archive", "--date", "2026-02-05", "set", "MOD-001", "--status", "verified")
        self.assertEqual(self.run_tool("--keep", "archive", "set", "MOD-001", "--status", "accepted").returncode, 0)
        self.assertIn("### MOD-001", self.ledger.read_text())
        self.assertNotIn("| Fixed in |", self.ledger.read_text(), "an archived verified finding that is back")
        self.assert_in_step()

    def test_archive_says_so_in_a_new_closed_file_and_drop_waits_for_the_prune(self):
        self.run_tool("--keep", "archive", "--date", "2026-02-05", "set", "MOD-001", "--status", "verified")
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
            self.run_tool("set", "MOD-001", "--status", "verified")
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
        (log / "review-findings.md").write_text(LEDGER.replace("# Review findings\n", "# Review findings\n\nClosed ones: [closed](review-findings-closed.md).\n"))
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
        check = subprocess.run([sys.executable, "-I", str(TOOL), "--ledger", str(review / "findings.md"), "--closed", str(review / "closed.md"),
                                "--details", str(review / "closed"), "check"], capture_output=True, text=True, check=False)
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

    def test_a_second_run_moves_nothing(self):
        self.migrate()
        result = self.migrate()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("No docs/log/review-findings.md to move", result.stderr)


if __name__ == "__main__":
    unittest.main()

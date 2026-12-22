#!/usr/bin/env python3
"""Edit the review ledger, so a finding's rows stay in step and in the right group.

    ledger.py add <findings.json> [--first ID]
                                      add new findings, each given its next ID
    ledger.py set <ID> [--status S] [--severity S] [--where W]
                       [--note TEXT] [--decision TEXT] [--fixed-in TEXT]
    ledger.py state --last TEXT [--deep TEXT] [--light "| range | date | mode |"]
                         [--run TEXT]    the run's depth, passes, and models
    ledger.py defer --at SHORT_HEAD   count one more deferral, at that commit
    ledger.py summary                 count each group
    ledger.py check                   list rows and details that disagree
    ledger.py prune                   drop the verified and superseded findings,
                                      or with --keep archive those past --keep-for

Run from the repo root. A status decides the group, and a finding moves with
it. A closed finding's row lives in the closed file, and its details in the
closed folder, one file per week it closed (2026-W46.md), or per month with
`--period month` (2026-11.md), so the ledger holds only what is left to do and
no file grows for good. A finding set to verified or superseded is dropped,
row and details, and the closed summary's Highest IDs line keeps its number,
so no ID is used again; `prune` does the same for a ledger that kept them.
With `--keep archive`, a verified or superseded finding is filed as a rejected
one is, and `prune` drops only those closed longer ago than `--keep-for`, such
as 90d or 12w; with no `--keep-for`, none.
`--ledger`, `--closed`, and `--details` name other
places, as the config does. `add` takes a list of objects with prefix,
title, severity, confidence, rule, where, evidence, why, and suggestion, and
optionally note. The date is the --date option, or today.
"""

import argparse
import json
import os
import re
import sys
from collections import Counter
from dataclasses import dataclass, field as fields
from datetime import date, timedelta
from pathlib import Path

# Run with python3 -I, which leaves the script's own folder off the path; its Markdown helpers sit beside it.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ledger_md import ROWS, add_detail, add_row, block_at, cell, drop_field, drop_row, field, fill_group, next_number, none_if_empty, row_of, section, set_field

LEDGER = "docs/log/review/findings.md"
CLOSED = "docs/log/review/closed.md"
DETAILS = "docs/log/review/closed"
OPEN = {"proposed", "accepted", "deferred"}
FIXED = {"fixed"}
CLOSED_STATES = {"verified", "rejected", "accepted-risk", "accepted-cost", "superseded"}
# Closed, and not kept: git history has them.
DROPPED = {"verified", "superseded"}
# A finding's ID, such as SEC-012 or E2E-051: a prefix may hold a digit after its first letter.
ID = r"[A-Z][A-Z0-9]*-\d+"
# The line, however its list is written: up to a period that ends a sentence, or the line's end.
HIGHEST = re.compile(r"Highest IDs used, so none is used again:([^\n]*?)(?:\.(?=\s|$)|$)", re.M)
NOT_KEPT = "Verified and superseded findings are not kept here; git history has them."
# What the closed file's intro says of them, by the keep setting: the same sentence, whichever form it is in.
KEPT_SENTENCE = re.compile(r"Verified and superseded findings are (?:not )?kept here[^.\n]*\.")
KEEP_FOR = re.compile(r"^([1-9]\d{0,3})([dw])$")
# What a run reviewed: a commit, and maybe the changes not yet committed on it.
FIXED_IN = re.compile(r"^[0-9a-f]{7,40}(?: plus uncommitted changes)?$")
# A summary row: its ID, link, severity, and status.
SUMMARY_ROW = re.compile(rf"^\| \[({ID})\]\(([^)]*)\) \| \w+ \| ([\w-]+) \|", re.M)


DAY = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b")
PERIOD_FILE = re.compile(r"^\d{4}-(?:W\d{2}|\d{2})$")


def period_of(text, period):
    """The week (2026-W46) or month (2026-11) of the first date in a text, or None."""
    day = DAY.search(text or "")
    if not day:
        return None
    if period == "month":
        return f"{day.group(1)}-{day.group(2)}"
    year, week, _ = date(*map(int, day.groups())).isocalendar()
    return f"{year}-W{week:02d}"


def kept_sentence(keep, keep_for):
    """What the closed file's intro says of verified and superseded findings, by the keep setting."""
    if keep != "archive":
        return NOT_KEPT
    if not keep_for:
        return "Verified and superseded findings are kept here, by the period they closed in."
    return f"Verified and superseded findings are kept here for {keep_for} after they close; `wf ledger prune` drops older ones, and git history has them."


def intro_said(summary, keep, keep_for):
    """
    The closed summary with its intro saying what the keep setting does: archived, always, before ## Summary if it
    said nothing yet; dropped, once it says anything of it and no verified or superseded row is left to prune.
    """
    sentence = kept_sentence(keep, keep_for)
    said = KEPT_SENTENCE.search(summary)
    if keep != "archive" and any(row[2] in DROPPED for row in SUMMARY_ROW.findall(summary)):
        return summary
    if said:
        return summary[: said.start()] + sentence + summary[said.end() :]
    head = re.search(r"^## Summary$", summary, re.M)
    if keep != "archive" or not head:
        return summary
    return f"{summary[: head.start()]}{sentence}\n\n{summary[head.start() :]}"


def days_of(keep_for):
    """The days a --keep-for gives, such as 90 for 90d or 84 for 12w; exits on any other form."""
    match = KEEP_FOR.match(keep_for)
    if not match:
        sys.exit(f"--keep-for {keep_for!r} is a number of days or weeks from 1, such as 90d or 12w.")
    return int(match.group(1)) * (7 if match.group(2) == "w" else 1)


def period_kind(name):
    """Whether a details file is a week's or a month's, by its name."""
    return "week" if "-W" in name else "month"


@dataclass
class Closed:
    """The closed findings: the summary file's text, and each details file's text by its period."""

    summary: str
    files: dict = fields(default_factory=dict)
    folder: str = "closed"  # the details folder, relative to the summary file
    back: str = "../closed.md"  # the summary file, relative to the details folder
    period: str = "week"  # how a newly closed finding is filed

    def link(self, name, finding):
        """A summary row's link to a finding's details."""
        return f"{self.folder}/{name}.md#{finding.lower()}"

    def find(self, finding):
        """The details file holding a finding, and where in it, or None."""
        for name, text in self.files.items():
            at = block_at(text, finding)
            if at:
                return name, at
        return None


def details_file(name, summary_link):
    """A new details file's head, with an empty Details group."""
    return (
        f"# Closed review findings, {name}\n\n"
        f"The details of the findings that closed in {name}, newest first. Their rows are in [the closed summary]({summary_link}). "
        "Nothing reads this file in full: look a finding up by its ID.\n\n## Details\n\nNone.\n"
    )


def group_of(status):
    """The group a status belongs to."""
    if status in OPEN:
        return "Open"
    if status in FIXED:
        return "Fixed, waiting for review"
    if status in CLOSED_STATES:
        return "Closed"
    sys.exit(f"No status {status!r}.")


def remember(summary, findings, *texts, sentence=NOT_KEPT):
    """
    The closed summary with its Highest IDs line raised to cover the dropped
    findings and every finding the texts still hold, so no ID is used again.
    """
    match = HIGHEST.search(summary)
    highest = {}
    kept = [finding for text in (summary, *texts) for finding in re.findall(rf"^(?:\| \[|### )({ID})\b", text, re.M)]
    for finding in (re.findall(ID, match.group(1)) if match else []) + list(findings) + kept:
        prefix, number = finding.rsplit("-", 1)
        highest[prefix] = max(highest.get(prefix, 0), int(number))
    if not highest:
        return summary
    line = f"Highest IDs used, so none is used again: {', '.join(f'{prefix}-{highest[prefix]:03d}' for prefix in sorted(highest))}."
    if match:
        return summary[: match.start()] + line + summary[match.end() :]
    said = KEPT_SENTENCE.search(summary)
    if said:
        return summary[: said.end()] + f" {line}" + summary[said.end() :]
    head = re.search(r"^## Summary$", summary, re.M)
    if not head:
        sys.exit("The closed summary has no ## Summary heading.")
    return f"{summary[: head.start()]}{sentence} {line}\n\n{summary[head.start() :]}"


def add(args, ledger, closed):
    """Add new findings under Open."""
    today = args.date or date.today().isoformat()
    texts = (ledger, closed.summary, *closed.files.values())
    # Each prefix's last number, read from the files once, then counted on for each finding.
    last = {}
    # Or from the number `wf ledger` reserved for it, so another branch takes none of them.
    first = {prefix: int(number) for prefix, number in (each.rsplit("-", 1) for each in args.first or [])}
    summary_rows, blocks = [], []
    for item in json.loads(Path(args.file).read_text(encoding="utf-8")):
        prefix = item["prefix"]
        last[prefix] = last[prefix] + 1 if prefix in last else max(next_number(prefix, *texts), first.get(prefix, 1))
        finding = f"{prefix}-{last[prefix]:03d}"
        rows = {
            "Status": "proposed",
            "Severity": item["severity"],
            "Confidence": item["confidence"],
            "Rule": item["rule"],
            "Note": item.get("note"),
            "Found": item.get("found", today),
            "Evidence": item["evidence"],
            "Why it matters": item["why"],
            "Suggestion": item["suggestion"],
            "Decision": "",
        }
        table = "".join(f"| {name} | {cell(rows[name])} |\n" for name in ROWS if rows.get(name) is not None)
        block = f"### {finding}\n\n**{item['title']}**\n\n| Field | Value |\n| --- | --- |\n{table}\n"
        row = f"| [{finding}](#{finding.lower()}) | {item['severity']} | proposed | {cell(item['title'])} | {item['where']} |\n"
        summary_rows.append(row)
        blocks.append(block)
        print(finding)
    # Each new finding goes at the top of its group, so the last added is first, as one at a time puts them.
    if summary_rows:
        ledger = add_detail(add_row(ledger, "Open", "".join(reversed(summary_rows))), "Open", "".join(reversed(blocks)))
    return ledger, closed


def set_finding(args, ledger, closed):
    """Change a finding's fields, and move it when its group changes."""
    finding = args.id
    today = args.date or date.today().isoformat()
    in_ledger = block_at(ledger, finding)
    if in_ledger:
        name, place = None, in_ledger
    elif found := closed.find(finding):
        name, place = found
    else:
        sys.exit(f"No finding {finding}.")
    block = (ledger if in_ledger else closed.files[name])[place[0] : place[1]]
    row = row_of(ledger if in_ledger else closed.summary, finding)
    if row is None:
        where = "the ledger's summary" if in_ledger else "the closed file's summary"
        sys.exit(f"{finding} has details but no row in {where}; add its row, then run this again.")
    was = field(block, "Status")
    if was is None:
        sys.exit(f"{finding}'s details have no Status row; add it, then run this again.")
    status = args.status or was
    if args.severity:
        block = set_field(block, "Severity", args.severity)
    if args.status:
        block = set_field(block, "Status", status)
    if args.decision is not None:
        block = set_field(block, "Decision", args.decision)
    if args.fixed_in:
        block = set_field(block, "Fixed in", args.fixed_in)
    if args.note:
        note = field(block, "Note")
        block = set_field(block, "Note", f"{note} {args.note}" if note else args.note)
    new_row = re.sub(rf"\| {re.escape(was)} \|", f"| {status} |", row, count=1)
    if args.severity:
        new_row = re.sub(r"^(\| \[.*?\]\(.*?\) \| )\w+", rf"\g<1>{args.severity}", new_row, count=1)
    if args.where:
        new_row = re.sub(r"\| [^|]* \|\n$", lambda _: f"| {args.where} |\n", new_row)
    if in_ledger:
        ledger = ledger[: place[0]] + ledger[place[1] :]
        ledger = drop_row(fill_group(ledger, group_of(was)), group_of(was), row)
    else:
        text = closed.files[name]
        closed.files[name] = fill_group(text[: place[0]] + text[place[1] :], "Details")
        closed.summary = drop_row(closed.summary, "Summary", row, "##")
    target = group_of(status)

    def relink(link):
        """The row with its link pointed at where the details now are."""
        return re.sub(rf"^(\| \[{ID}\]\()[^)]*\)", lambda m: f"{m.group(1)}{link})", new_row, count=1)

    if status in DROPPED and args.keep != "archive":
        closed.summary = remember(closed.summary, [finding], ledger, *closed.files.values())
        return ledger, closed
    if target == "Closed":
        # A finding is filed under the period it closed in, and stays in its file while it stays closed.
        # Becoming verified or superseded starts its kept time afresh, so an old decision replaced today is kept as long.
        if status in DROPPED and status != was:
            block = set_field(block, "Closed", today)
            name = None
        if not field(block, "Closed"):
            block = set_field(block, "Closed", today)
        if name is None:
            name = period_of(field(block, "Closed"), closed.period)
        text = closed.files.get(name) or details_file(name, closed.back)
        closed.files[name] = add_detail(text, "Details", block)
        closed.summary = add_row(closed.summary, "Summary", relink(closed.link(name, finding)), "##")
        return ledger, closed
    block = drop_field(block, "Closed")
    # A finding open again was not fixed: what a run once saw gone no longer holds.
    if target == "Open":
        block = drop_field(block, "Fixed in")
    ledger = add_detail(ledger, target, block)
    return add_row(ledger, target, relink(f"#{finding.lower()}")), closed


def defer(args, ledger):
    """Count one more deferral on the Deferred line. Last reviewed stays, so the backlog keeps growing."""
    today = args.date or date.today().isoformat()
    match = re.search(r"^Deferred: (?:none\.|(\d+) times?, last at .*)$", ledger, flags=re.M)
    if not match:
        raise SystemExit("The ledger has no Deferred line.")
    count = int(match.group(1) or 0) + 1
    return ledger.replace(match.group(0), f"Deferred: {count} times, last at {args.at} on {today}.", 1)


def state(args, ledger):
    """Set the state lines, and clear or add to the light runs."""
    ledger = re.sub(r"^Last reviewed: .*$", lambda _: f"Last reviewed: {args.last}", ledger, count=1, flags=re.M)
    ledger = re.sub(r"^Deferred: .*$", "Deferred: none.", ledger, count=1, flags=re.M)
    if args.run:
        # What the last run was, for a pull request's review comment: one line, after Deferred, added the first time.
        run = f"Last run: {' '.join(args.run.split())}"
        if re.search(r"^Last run: .*$", ledger, re.M):
            ledger = re.sub(r"^Last run: .*$", lambda _: run, ledger, count=1, flags=re.M)
        elif re.search(r"^Deferred: .*$", ledger, re.M):
            ledger = re.sub(r"^(Deferred: .*)$", lambda m: f"{m.group(1)}\n{run}", ledger, count=1, flags=re.M)
        else:
            sys.exit("The ledger has no Deferred line, which Last run follows.")
    start, end = section(ledger, "##", "Light runs")
    body = ledger[start:end]
    table = "| Range | Date | Mode |\n| --- | --- | --- |\n"
    tail = re.compile(r"(?:^\|.*\n)+|^None\.\n", re.M)
    if args.deep:
        ledger = re.sub(r"^Deep reviewed: .*$", lambda _: f"Deep reviewed: {args.deep}", ledger, count=1, flags=re.M)
        start, end = section(ledger, "##", "Light runs")
        return ledger[:start] + tail.sub("None.\n", ledger[start:end], count=1) + ledger[end:]
    if args.light:
        rows = args.light + "\n"
        new = body.replace(table, table + rows, 1) if table in body else tail.sub(table + rows, body, count=1)
        return ledger[:start] + new + ledger[end:]
    return ledger


def expired(closed, cutoff):
    """The verified and superseded findings whose details say they closed before `cutoff`, an ISO date."""
    out = set()
    for text in closed.files.values():
        for piece in re.split(r"(?=^#{2,3} )", text, flags=re.M):
            head = re.match(rf"^### ({ID})\n", piece)
            day = DAY.search(field(piece, "Closed") or "")
            if head and field(piece, "Status") in DROPPED and day and day.group(0) < cutoff:
                out.add(head.group(1))
    return out


def prune(ledger, closed, keep="drop", keep_for="", today=None):
    """
    Drop every verified and superseded finding, row and details, and keep their
    IDs in the Highest IDs line. Details go only with their row, or when they
    have none, so a row and details that disagree are reported, not cut in half.
    With keep "archive", only those that closed longer ago than keep_for go, and
    none while keep_for is empty.
    """
    if keep == "archive" and not keep_for:
        print("Dropped none: verified and superseded findings are archived, with no --keep-for.")
        return ledger, closed
    only = None
    if keep == "archive":
        cutoff = (date.fromisoformat(today or date.today().isoformat()) - timedelta(days=days_of(keep_for))).isoformat()
        only = expired(closed, cutoff)
    gone, kept, lines = set(), set(), []
    for line in closed.summary.splitlines(keepends=True):
        row = SUMMARY_ROW.match(line)
        if row and row.group(3) in DROPPED and (only is None or row.group(1) in only):
            gone.add(row.group(1))
            continue
        if not row and re.match(rf"^\| \[{ID}\]", line):
            print(f"Kept a row it could not read: {line.strip()}", file=sys.stderr)
        kept.update(re.findall(rf"^\| \[({ID})\]", line))
        lines.append(line)
    closed.summary = none_if_empty("".join(lines), "Summary", "##")
    for name, text in closed.files.items():
        # Each piece starts at a heading; a finding's block runs to the next one.
        pieces = re.split(r"(?=^#{2,3} )", text, flags=re.M)
        out = []
        for piece in pieces:
            head = re.match(rf"^### ({ID})\n", piece)
            if head and (head.group(1) in gone or (only is None and field(piece, "Status") in DROPPED and head.group(1) not in kept)):
                gone.add(head.group(1))
                continue
            if head and field(piece, "Status") in DROPPED and (only is None or head.group(1) in only):
                print(f"Kept {head.group(1)}: its details say {field(piece, 'Status')}, its row does not.", file=sys.stderr)
            out.append(piece)
        closed.files[name] = fill_group("".join(out), "Details")
    closed.summary = remember(closed.summary, gone, ledger, *closed.files.values(), sentence=kept_sentence(keep, keep_for))
    print(f"Dropped {len(gone)} verified and superseded findings{f' closed more than {keep_for} ago' if keep == 'archive' else ''}.")
    return ledger, closed


def open_heading(ledger):
    """Where the ledger's ## Open heading starts, which ends its summary and starts its details."""
    head = re.search(r"^## Open$", ledger, re.M)
    if not head:
        sys.exit("The ledger has no ## Open heading; add it above the open findings' details, then run this again.")
    return head.start()


def summary_of(ledger, closed):
    """Each group's summary rows, and where its details live."""
    head = open_heading(ledger)
    groups = {}
    for name in ["Open", "Fixed, waiting for review"]:
        start, end = section(ledger[:head] + "\n## End\n", "###", name)
        groups[name] = (ledger[start:end], ledger[head:])
    start, end = section(closed.summary, "##", "Summary")
    groups["Closed"] = (closed.summary[start:end], "".join(closed.files.values()))
    return groups


def blocks_of(text):
    """Each finding's detail section in a text, by its ID: (start, end), the first when one is there twice. One pass."""
    heads = list(re.finditer(r"^#{2,3} .*$", text, re.M))
    out = {}
    for at, head in enumerate(heads):
        finding = re.fullmatch(rf"### ({ID})", head.group(0))
        if finding:
            out.setdefault(finding.group(1), (head.start(), heads[at + 1].start() if at + 1 < len(heads) else len(text)))
    return out


def problems(ledger, closed):
    """Rows and details that disagree. Each file is indexed once, so a long archive costs one pass, not one per row."""
    found = []
    groups = summary_of(ledger, closed)
    open_home = groups["Open"][1]
    open_index = blocks_of(open_home)
    closed_index = {}
    for name, text in closed.files.items():
        for finding, span in blocks_of(text).items():
            closed_index.setdefault(finding, (name, span))
    for name, (rows, _) in groups.items():
        for finding, link, status in SUMMARY_ROW.findall(rows):
            if group_of(status) != name:
                found.append(f"{finding}: status {status} under {name}")
            if name == "Closed":
                hit = closed_index.get(finding)
                where = (closed.files[hit[0]], hit[1], closed.link(hit[0], finding)) if hit else None
            else:
                at = open_index.get(finding)
                where = (open_home, at, f"#{finding.lower()}") if at else None
            if not where:
                found.append(f"{finding}: no details")
                continue
            home, at, want = where
            if field(home[at[0] : at[1]], "Status") != status:
                found.append(f"{finding}: row says {status}, details say {field(home[at[0] : at[1]], 'Status')}")
            if link != want:
                found.append(f"{finding}: link points at the wrong place")
    summaries = ledger[: open_heading(ledger)] + closed.summary
    found += [f"{finding}: details in the summary" for finding in re.findall(rf"^### ({ID})$", summaries, re.M)]
    ids = Counter(re.findall(rf"^\| \[({ID})\]", "".join(rows for rows, _ in groups.values()), re.M))
    found += [f"{finding}: two rows" for finding in sorted(i for i, n in ids.items() if n > 1)]
    details = Counter(re.findall(rf"^### ({ID})$", open_home + groups["Closed"][1], re.M))
    found += [f"{finding}: details twice" for finding in sorted(i for i, n in details.items() if n > 1)]
    found += [f"{finding}: details with no row" for finding in sorted(set(details) - set(ids))]
    for name, text in closed.files.items():
        for finding, at in blocks_of(text).items():
            stamp = period_of(field(text[at[0] : at[1]], "Closed"), period_kind(name))
            if stamp and stamp != name:
                found.append(f"{finding}: closed in {stamp}, filed under {name}")
    return found


def read_closed(summary_path, details_path, period="week"):
    """The closed summary and its details files."""
    summary = summary_path.read_text(encoding="utf-8")
    if re.search(r"^## Details$", summary, re.M):
        sys.exit(f"{summary_path} still holds the closed findings' details; run npx wf ledger migrate to move them into {details_path}.")
    files = {path.stem: path.read_text(encoding="utf-8") for path in sorted(details_path.glob("*.md")) if PERIOD_FILE.match(path.stem)} if details_path.is_dir() else {}
    return Closed(summary, files, relative(details_path, summary_path.parent), relative(summary_path, details_path), period)


def relative(path, start):
    """A path as a Markdown link from a folder reads it, with forward slashes."""
    return os.path.relpath(path, start).replace(os.sep, "/")


def main():
    """Read the ledger's files, run the command, and write them back only when they stay in step."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--ledger", default=LEDGER)
    parser.add_argument("--closed", default=CLOSED)
    parser.add_argument("--details", default=DETAILS)
    parser.add_argument("--period", choices=["week", "month"], default="week")
    parser.add_argument("--date")
    parser.add_argument("--keep", choices=["drop", "archive"], default="drop")
    parser.add_argument("--keep-for", default="")
    commands = parser.add_subparsers(dest="command", required=True)
    new = commands.add_parser("add")
    new.add_argument("file")
    new.add_argument("--first", action="append", metavar="ID", help="the first ID to give its prefix, such as SEC-085, when it is past the ledger's own next one")
    change = commands.add_parser("set")
    change.add_argument("id")
    for option in ["--status", "--severity", "--where", "--note", "--decision", "--fixed-in"]:
        change.add_argument(option)
    lines = commands.add_parser("state")
    lines.add_argument("--last", required=True)
    lines.add_argument("--deep")
    lines.add_argument("--light")
    lines.add_argument("--run")
    commands.add_parser("defer").add_argument("--at", required=True)
    commands.add_parser("summary")
    commands.add_parser("check")
    commands.add_parser("prune")
    args = parser.parse_args()
    if args.keep_for:
        days_of(args.keep_for)
    if getattr(args, "fixed_in", None) and not FIXED_IN.match(args.fixed_in):
        sys.exit(f"--fixed-in {args.fixed_in!r} is a commit, such as abc1234, and maybe ' plus uncommitted changes'.")
    ledger_path, closed_path, details_path = Path(args.ledger), Path(args.closed), Path(args.details)
    ledger, closed = ledger_path.read_text(encoding="utf-8"), read_closed(closed_path, details_path, args.period)
    if args.command == "check":
        found = problems(ledger, closed)
        print("\n".join(found) or "The ledger is in step.")
        sys.exit(1 if found else 0)
    if args.command == "summary":
        for name, (rows, _) in summary_of(ledger, closed).items():
            print(f"{name}: {rows.count('| [')}")
        return
    if args.command == "add":
        ledger, closed = add(args, ledger, closed)
    elif args.command == "set":
        ledger, closed = set_finding(args, ledger, closed)
    elif args.command == "prune":
        ledger, closed = prune(ledger, closed, args.keep, args.keep_for, args.date)
    elif args.command == "defer":
        ledger = defer(args, ledger)
    else:
        ledger = state(args, ledger)
    closed.summary = intro_said(closed.summary, args.keep, args.keep_for)
    # A change that would put the files out of step is not written; problems
    # they already had are reported, and do not block a change.
    found = problems(ledger, closed)
    # The files as they were are checked only when the change leaves a problem, to tell an old one from a new one.
    had = set(problems(ledger_path.read_text(encoding="utf-8"), read_closed(closed_path, details_path, args.period))) if found else set()
    new = [problem for problem in found if problem not in had]
    if new:
        sys.exit("Nothing written; the change would leave:\n" + "\n".join(new))
    ledger_path.write_text(ledger, encoding="utf-8", newline="\n")
    closed_path.write_text(closed.summary, encoding="utf-8", newline="\n")
    for name, text in closed.files.items():
        path = details_path / f"{name}.md"
        if not path.exists() or path.read_text(encoding="utf-8") != text:
            details_path.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8", newline="\n")
    if found:
        sys.exit("\n".join(found))


if __name__ == "__main__":
    main()

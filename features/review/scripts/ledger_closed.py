"""The review ledger's closed files, as ledger.py edits them: the closed summary, with a row per finding, and the details
files, one per week or month the findings closed in; and the statuses, IDs, and sections every ledger file shares.
ledger.py, ledger_old.py, and ledger_migrate.py import it from beside them.
"""

import hashlib
import os
import re
import sys
from collections import Counter
from dataclasses import dataclass, field as fields
from datetime import date

from ledger_md import add_detail, add_row, block_at, cell, drop_field, drop_row, field, fill_group, row_of, section, title_of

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


def blocks_of(text):
    """Each finding's detail section in a text, by its ID: (start, end), the first when one is there twice. One pass."""
    heads = list(re.finditer(r"^#{2,3} .*$", text, re.M))
    out = {}
    for at, head in enumerate(heads):
        finding = re.fullmatch(rf"### ({ID})", head.group(0))
        if finding:
            out.setdefault(finding.group(1), (head.start(), heads[at + 1].start() if at + 1 < len(heads) else len(text)))
    return out


def file_closed(closed, filed):
    """
    File closed findings, each (its ID, its section), the last one on top: their details under the period each closed
    in, and their rows, linking there, at the closed summary's top. Each file is changed once, however many it takes.
    """
    rows, blocks = [], {}
    for finding, block in reversed(filed):
        name = period_of(field(block, "Closed"), closed.period)
        block = drop_field(block, "Copied from")
        blocks.setdefault(name, []).append(f"{block.rstrip()}\n\n")
        rows.append(f"| [{finding}]({closed.link(name, finding)}) | {field(block, 'Severity') or ''} | {field(block, 'Status')} | {cell(title_of(block))} | {field(block, 'Where') or ''} |\n")
    for name, added in blocks.items():
        closed.files[name] = add_detail(closed.files.get(name) or details_file(name, closed.back), "Details", "".join(added))
    if rows:
        closed.summary = add_row(closed.summary, "Summary", "".join(rows), "##")


def digest(block):
    """A filed finding's section in eight characters, which its copy keeps, so a filed one changed since is told apart."""
    return hashlib.sha256(block.strip().encode("utf-8")).hexdigest()[:8]


def unfile(closed, finding):
    """Take a finding out of the closed files, its row and its details."""
    name, (start, end) = closed.find(finding)
    closed.files[name] = fill_group(closed.files[name][:start] + closed.files[name][end:], "Details")
    row = row_of(closed.summary, finding)
    if row:
        closed.summary = drop_row(closed.summary, "Summary", row, "##")


def closed_problems(closed):
    """The closed files' rows and details that disagree, are there twice, or have no other half."""
    index = {}
    for name, text in closed.files.items():
        for finding, span in blocks_of(text).items():
            index.setdefault(finding, (name, span))
    start, end = section(closed.summary, "##", "Summary")
    rows = closed.summary[start:end]
    found = []
    for finding, link, status in SUMMARY_ROW.findall(rows):
        if group_of(status) != "Closed":
            found.append(f"{finding}: status {status} under Closed")
        hit = index.get(finding)
        if not hit:
            found.append(f"{finding}: no details")
            continue
        name, at = hit
        said = field(closed.files[name][at[0] : at[1]], "Status")
        if said != status:
            found.append(f"{finding}: row says {status}, details say {said}")
        if link != closed.link(name, finding):
            found.append(f"{finding}: link points at the wrong place")
    found += [f"{finding}: details in the summary" for finding in re.findall(rf"^### ({ID})$", closed.summary, re.M)]
    for name, text in closed.files.items():
        for finding, at in blocks_of(text).items():
            stamp = period_of(field(text[at[0] : at[1]], "Closed"), period_kind(name))
            if stamp and stamp != name:
                found.append(f"{finding}: closed in {stamp}, filed under {name}")
    listed = Counter(re.findall(rf"^\| \[({ID})\]", rows, re.M))
    details = Counter(re.findall(rf"^### ({ID})$", "\n".join(closed.files.values()), re.M))
    found += [f"{finding}: two rows" for finding, count in sorted(listed.items()) if count > 1]
    found += [f"{finding}: details twice" for finding, count in sorted(details.items()) if count > 1]
    return found + [f"{finding}: details with no row" for finding in sorted(set(details) - set(listed))]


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


def relative(path, start):
    """A path as a Markdown link from a folder reads it, with forward slashes."""
    return os.path.relpath(path, start).replace(os.sep, "/")


def read_closed(summary_path, details_path, period="week"):
    """The closed summary and its details files."""
    summary = summary_path.read_text(encoding="utf-8")
    if re.search(r"^## Details$", summary, re.M):
        sys.exit(f"{summary_path} still holds the closed findings' details; run npx wf ledger migrate to move them into {details_path}.")
    files = {path.stem: path.read_text(encoding="utf-8") for path in sorted(details_path.glob("*.md")) if PERIOD_FILE.match(path.stem)} if details_path.is_dir() else {}
    return Closed(summary, files, relative(details_path, summary_path.parent), relative(summary_path, details_path), period)

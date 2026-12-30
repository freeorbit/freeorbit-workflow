"""The review ledger's open files, as ledger.py edits them: findings.md and each branch's own, their state lines, light
runs, and findings, and how a changed finding is put back. Text in memory: ledger.py reads and writes the files.
ledger.py and ledger_own.py import it from beside them.
"""

import re
import sys
from dataclasses import dataclass, field as fields
from pathlib import Path

from ledger_closed import DROPPED, Closed, blocks_of, digest, group_of
from ledger_md import add_detail, drop_field, field, row_of, section, set_field, state_line
from ledger_old import ABOUT, with_where

@dataclass
class Book:
    """One file of the ledger, findings.md or a branch's own: its state lines, its light runs, and a section per finding."""

    path: Path
    text: str
    was: str | None = None  # its text on disk, or None for a file not written yet
    read: tuple | None = None  # the text `findings` last read, and what it found

    def findings(self):
        """Each finding's section, by its ID: (start, end) in the text, worked out once for each text it has."""
        if self.read is None or self.read[0] is not self.text:
            start, end = section(self.text, "##", "Findings")
            self.read = (self.text, {finding: (start + at[0], start + at[1]) for finding, at in blocks_of(self.text[start:end]).items()})
        return self.read[1]


@dataclass
class Ledger:
    """Every file of the ledger, and the branch's own one, which is made when something is first written to it."""

    books: list
    closed: Closed
    own_path: Path | None = None
    branch: str = ""
    gone: list = fields(default_factory=list)  # the files a prune folded into another, to be taken out

    def texts(self):
        """Every file's text, for an ID's next number."""
        return [*(book.text for book in self.books), self.closed.summary, *self.closed.files.values()]

    def own(self):
        """The branch's own file."""
        if self.own_path is None:
            sys.exit("--own names the file of the branch at work, which this writes to; npx wf ledger gives it.")
        for book in self.books:
            if book.path == self.own_path:
                return book
        self.books.append(Book(self.own_path, own_file(self.branch)))
        return self.books[-1]


# What git writes where it could not merge.
MARK = re.compile(r"^(?:<{7}|>{7}) ", re.M)
# The line for the IDs a branch from before v2.36.0 used and no file has now.
USED = "Used and dropped, so none is used again"
# The state lines of a branch's own file, in the order they are written; the Earlier ones, and Folded here, only a week's folded file has.
STATE = ["Branch", "Last reviewed", "Deep reviewed", "Deferred", "Last run", "Recorded", "Earlier reviewed", "Earlier deep reviewed", "Light runs covered", USED, "Folded here"]


def own_file(branch):
    """A branch's own ledger file, with nothing in it yet."""
    return (
        f"# Review findings of {branch}\n\nBranch: {branch}\nLast reviewed: none.\nDeep reviewed: none.\nDeferred: none.\n\n"
        f"## Light runs\n\nNone.\n\n## Findings\n\nNone.\n\n{ABOUT}"
    )


def put_line(text, name, value):
    """A file with a state line set, added in its place when it is not there."""
    line = f"{name}: {value}"
    if state_line(text, name) is not None:
        return re.sub(rf"^{name}: .*$", lambda _: line, text, count=1, flags=re.M)
    for before in reversed(STATE[: STATE.index(name)]):
        if state_line(text, before) is not None:
            return re.sub(rf"^({before}: .*)$", lambda match: f"{match.group(1)}\n{line}", text, count=1, flags=re.M)
    sys.exit(f"The ledger has no state lines for {name} to follow.")


def put(book, block):
    """Put a finding, or several, at the top of a file."""
    book.text = add_detail(book.text, "Findings", f"{block.rstrip()}\n\n")


def found_in(ledger, finding):
    """A finding, as (its file, or None for a filed one, its section); exits when it is not whole."""
    for book in ledger.books:
        at = book.findings().get(finding)
        if at:
            return book, book.text[at[0] : at[1]]
    hit = ledger.closed.find(finding)
    if not hit:
        sys.exit(f"No finding {finding}.")
    name, at = hit
    row = row_of(ledger.closed.summary, finding)
    if row is None:
        sys.exit(f"{finding} has details but no row in the closed file's summary; add its row, then run this again.")
    return None, with_where(row, ledger.closed.files[name][at[0] : at[1]])


def dated(block, status, was, today):
    """A finding's details with the dates its status needs: Closed only while closed, Fixed in never while open."""
    if group_of(status) == "Closed":
        # Becoming verified or superseded starts its kept time afresh, so an old decision replaced today is kept as long.
        fresh = status in DROPPED and status != was
        return set_field(block, "Closed", today) if fresh or not field(block, "Closed") else block
    block = drop_field(block, "Closed")
    # A finding open again was not fixed: what a run once saw gone no longer holds.
    return drop_field(block, "Fixed in") if group_of(status) == "Open" else block


def place(ledger, finding, block):
    """
    Write a changed finding back where it stands. A filed one is copied to the branch's own file, whose words are the
    ones read, and the closed files are left as they are: their rows and sections are neighbours, so two branches that
    changed two of them would conflict.
    """
    book = found_in(ledger, finding)[0]
    if book is None:
        name, at = ledger.closed.find(finding)
        put(ledger.own(), set_field(block, "Copied from", digest(ledger.closed.files[name][at[0] : at[1]])))
        return
    start, end = book.findings()[finding]
    book.text = book.text[:start] + block + book.text[end:]


LIGHT_TABLE = "| Range | Date | Mode |\n| --- | --- | --- |\n"
LIGHT_ROW = re.compile(r"^\| (?!Range \||-+ \|)(.*?) \|", re.M)


def light_runs(text):
    """The range each row of a file's Light runs table names, without its code span."""
    if not re.search(r"^## Light runs$", text, re.M):
        return []
    start, end = section(text, "##", "Light runs")
    return [found.replace("`", "").strip() for found in LIGHT_ROW.findall(text[start:end])]


def covered_runs(text):
    """The light runs a file's deep runs cover, by the ranges its Light runs covered line names."""
    return re.findall(r"`([^`]+)`", state_line(text, "Light runs covered") or "")


def with_light(text, rows):
    """A file with its Light runs table's rows set, or "None." for none."""
    start, end = section(text, "##", "Light runs")
    body = re.sub(r"(?:^\|.*\n)+|^None\.\n", lambda _: LIGHT_TABLE + rows if rows else "None.\n", text[start:end], count=1, flags=re.M)
    return text[:start] + body + text[end:]


def read_books(ledger_path, reviews_path):
    """findings.md, then each branch's own file, by name; a link is no ledger file, since it could lead anywhere."""
    paths = [ledger_path, *(path for path in sorted(reviews_path.glob("*.md")) if path.is_file() and not path.is_symlink())]
    return [Book(path, text, text) for path in paths for text in [path.read_text(encoding="utf-8")]]

#!/usr/bin/env python3
"""Edit the review ledger, so a finding's row and details stay in step, and two branches do not edit the same lines.

    ledger.py add <findings.json> [--first ID]
                                      add new findings, each given its next ID
    ledger.py set <ID> [--status S] [--severity S] [--where W]
                       [--note TEXT] [--decision TEXT] [--fixed-in TEXT]
    ledger.py state --last TEXT [--deep TEXT] [--light "| range | date | mode |"]
                         [--run TEXT]    the run's depth, passes, and models
    ledger.py defer --at SHORT_HEAD   count one more deferral, at that commit
    ledger.py uncopy <ID>             take a finding out of the branch's own file,
                                      when another file has it too
    ledger.py check                   list rows and details that disagree
    ledger.py prune                   file the findings closed over a week ago in
                                      the closed files, and drop the verified and
                                      superseded ones, or with --keep archive
                                      those past --keep-for; with --fold, then
                                      fold the pull request files stdin names
                                      into one a week
    ledger.py migrate                 once, take findings.md's summary tables out
    ledger.py own                     move what a branch wrote in the shared
                                      ledger into its own file, from stdin

Run from the repo root. The ledger is several files read as one: findings.md,
which held every finding before v2.36.0; one file per pull request in the
reviews folder; and the closed files. New findings, runs, and deferrals go in
`--own`, the file of the branch at work, so no other branch writes there.

A finding is one section, and a change to it changes that section alone, with
no table of them beside it: git takes two changed lines next to each other as
one, so two branches that closed two findings in neighbouring rows would
conflict. Closing one, or finding it fixed, moves and deletes nothing either.
Only `prune` does, in a pull request of its own: it files each finding closed
over a week ago, its row in the closed file and its details in the closed
folder, one file per week it closed (2026-W46.md), or per month with
`--period month` (2026-11.md), and drops the verified and superseded ones,
whose IDs the closed summary's Highest IDs line keeps, so none is used again.
With `--keep archive`, those are filed as a rejected one is, and dropped only
once they closed longer ago than `--keep-for`, such as 90d or 12w; with no
`--keep-for`, never. A filed finding that comes back, or whose words change, is
copied to `--own`, and that copy is the one read; the next prune takes the
filed one out.
`--ledger`, `--closed`, `--details`, and `--reviews` name other
places, as the config does. `add` takes a list of objects with prefix,
title, severity, confidence, rule, where, evidence, why, and suggestion, and
optionally note. The date is the --date option, or today.
"""

import argparse
import json
import re
import sys
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

# Run with python3 -I, which leaves the script's own folder off the path; its helpers sit beside it.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ledger_closed import CLOSED_STATES, DAY, DROPPED, FIXED, FIXED_IN, ID, OPEN, SUMMARY_ROW, blocks_of, closed_problems, days_of, digest, expired, file_closed, group_of, intro_said, kept_sentence, read_closed, remember, unfile
from ledger_fold import fold
from ledger_files import LIGHT_ROW, MARK, Ledger, covered_runs, dated, found_in, light_runs, own_file, place, put, put_line, read_books, with_light
from ledger_md import ROWS, cell, field, fill_group, next_number, none_if_empty, section, set_field, state_line, title_of
from ledger_old import fields_of, flat
from ledger_own import carry

LEDGER = "docs/log/review/findings.md"
CLOSED = "docs/log/review/closed.md"
DETAILS = "docs/log/review/closed"
REVIEWS = "docs/log/review/reviews"


def add(args, ledger):
    """Add new findings to the branch's own file."""
    today = args.date or date.today().isoformat()
    texts = ledger.texts()
    # Each prefix's last number, read from the files once, then counted on for each finding.
    last = {}
    # Or from the number `wf ledger` reserved for it, so another branch takes none of them.
    first = {prefix: int(number) for prefix, number in (each.rsplit("-", 1) for each in args.first or [])}
    blocks = []
    for item in json.loads(Path(args.file).read_text(encoding="utf-8")):
        prefix = item["prefix"]
        if not re.fullmatch(r"[A-Z][A-Z0-9]*", str(prefix)):
            sys.exit(f"Nothing written: {prefix!r} is no ID's prefix, which is capital letters, then letters or digits, such as SEC or E2E.")
        last[prefix] = last[prefix] + 1 if prefix in last else max(next_number(prefix, *texts), first.get(prefix, 1))
        finding = f"{prefix}-{last[prefix]:03d}"
        rows = {
            "Status": "proposed",
            "Severity": item["severity"],
            "Confidence": item["confidence"],
            "Rule": item["rule"],
            "Where": item["where"],
            "Note": item.get("note"),
            "Found": item.get("found", today),
            "Evidence": item["evidence"],
            "Why it matters": item["why"],
            "Suggestion": item["suggestion"],
            "Decision": "",
        }
        table = "".join(f"| {name} | {cell(rows[name])} |\n" for name in ROWS if rows.get(name) is not None)
        title = " ".join(item["title"].split())
        blocks.append(f"### {finding}\n\n**{title}**\n\n| Field | Value |\n| --- | --- |\n{table}\n")
        print(finding)
    # Each new finding goes at the top, so the last added is first, as one at a time puts them.
    if blocks:
        put(ledger.own(), "".join(reversed(blocks)))


def set_finding(args, ledger):
    """Change a finding's fields, where it stands."""
    finding = args.id
    block = found_in(ledger, finding)[1]
    was = field(block, "Status")
    if was is None:
        sys.exit(f"{finding}'s details have no Status row; add it, then run this again.")
    status = args.status or was
    group_of(status)
    for name, value in [("Severity", args.severity), ("Status", args.status), ("Where", args.where), ("Decision", args.decision), ("Fixed in", args.fixed_in)]:
        if value or (name == "Decision" and value is not None):
            block = set_field(block, name, value)
    if args.note:
        note = field(block, "Note")
        # The words there are a cell already, so their pipes are escaped once.
        block = set_field(block, "Note", f"{note.replace(chr(92) + '|', '|')} {args.note}" if note else args.note)
    place(ledger, finding, dated(block, status, was, args.date or date.today().isoformat()))


def uncopy(ledger, finding):
    """Take a finding out of the branch's own file, when another file has the same one, whose words are then the ones read."""
    own = next((book for book in ledger.books if book.path == ledger.own_path and finding in book.findings()), None)
    if own is None:
        sys.exit(f"{finding} is not in this branch's own file, {ledger.own_path}.")
    start, end = own.findings()[finding]
    block = own.text[start:end]
    others = [book.text[at[0] : at[1]] for book in ledger.books if book is not own for at in [book.findings().get(finding)] if at]
    if hit := ledger.closed.find(finding):
        others.append(ledger.closed.files[hit[0]][hit[1][0] : hit[1][1]])
    if not any(title_of(other) == title_of(block) for other in others):
        sys.exit(f"Nothing written: no other file has {finding}, \"{title_of(block)}\", so taking it out would lose it.")
    own.text = fill_group(own.text[:start] + own.text[end:], "Findings")
    was = {name: value for name, value in fields_of(block).items() if name in ("Status", "Severity", "Where", "Note", "Decision") and value}
    print(f"Took {finding} out of {own.path}. It said: {'; '.join(f'{name}: {value}' for name, value in was.items())}. Say again what still holds with npx wf ledger set {finding}.")


def defer(args, ledger):
    """Count one more deferral in the branch's own file. Last reviewed stays, so the backlog keeps growing."""
    today = args.date or date.today().isoformat()
    book = ledger.own()
    count = int((re.match(r"(\d+) times?, last at ", state_line(book.text, "Deferred") or "") or [0, 0])[1]) + 1
    book.text = put_line(book.text, "Deferred", f"{count} times, last at {args.at} on {today}.")


def state(args, ledger):
    """Set the branch's own state lines. A deep run names each light run it covers, in any file, and clears its own."""
    book = ledger.own()
    book.text = put_line(book.text, "Last reviewed", args.last)
    book.text = put_line(book.text, "Deferred", "none.")
    if args.run:
        # What the last run was, for a pull request's review comment.
        book.text = put_line(book.text, "Last run", " ".join(args.run.split()))
    # When, to the second: many runs share a day, and the newest is where a new branch's run starts.
    now = f"{args.date}T00:00:00Z" if args.date else datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    book.text = put_line(book.text, "Recorded", now)
    if args.deep:
        book.text = put_line(book.text, "Deep reviewed", args.deep)
        covered = {run for each in ledger.books for run in covered_runs(each.text)}
        waiting = [run for each in ledger.books for run in light_runs(each.text) if run not in covered]
        named = list(dict.fromkeys([*covered_runs(book.text), *waiting]))
        if named:
            book.text = put_line(book.text, "Light runs covered", ", ".join(f"`{run}`" for run in named))
        book.text = with_light(book.text, "")
    elif args.light:
        start, end = section(book.text, "##", "Light runs")
        rows = "".join(line for line in book.text[start:end].splitlines(keepends=True) if LIGHT_ROW.match(line))
        book.text = with_light(book.text, f"{args.light}\n{rows}")
        # A run on work not committed yet can have the range of one a deep run covered before: this one waits anew.
        named, ranges = covered_runs(book.text), LIGHT_ROW.findall(f"{args.light}\n")
        left = [run for run in named if run not in [each.replace("`", "").strip() for each in ranges]]
        if left != named:
            book.text = put_line(book.text, "Light runs covered", ", ".join(f"`{run}`" for run in left) or "none.")


def file_old(ledger, today, after):
    """Move each finding closed over `after` days ago from where it closed into the closed files; gives how many."""
    cutoff = (date.fromisoformat(today) - timedelta(days=after)).isoformat()
    filed = []
    for book in ledger.books:
        # From the last one up, so each place still holds once those after it are gone.
        for finding, (start, end) in reversed(book.findings().items()):
            block = book.text[start:end]
            day = DAY.search(field(block, "Closed") or "")
            if group_of(field(block, "Status")) != "Closed" or not day or day.group(0) > cutoff:
                continue
            filed.append((finding, block))
            book.text = book.text[:start] + book.text[end:]
        book.text = fill_group(book.text, "Findings")
    file_closed(ledger.closed, filed)
    return len(filed)


def prune(ledger, keep="drop", keep_for="", today=None, after=7):
    """
    File the findings closed over `after` days ago in the closed files, then drop every verified and superseded one
    there, row and details, and keep their IDs in the Highest IDs line. Details go only with their row, or when they
    have none, so a row and details that disagree are reported, not cut in half. With keep "archive", only those that
    closed longer ago than keep_for go, and none while keep_for is empty.
    """
    today = today or date.today().isoformat()
    closed = ledger.closed
    # Before any of them goes: one ID on two findings, or a copy made of words that have changed since, loses one.
    if wrong := clashes(ledger.books, closed):
        sys.exit("Nothing written; settle these first:\n" + "\n".join(wrong))
    # A filed finding that a branch's file has too was changed since, and those words are the ones read.
    for finding in [each for book in ledger.books for each in book.findings() if closed.find(each)]:
        unfile(closed, finding)
    moved = file_old(ledger, today, after)
    print(f"Filed {moved} {'finding' if moved == 1 else 'findings'} closed over {after} days ago in the closed files.")
    if keep == "archive" and not keep_for:
        print("Dropped none: verified and superseded findings are archived, with no --keep-for.")
        return
    only = None
    if keep == "archive":
        cutoff = (date.fromisoformat(today) - timedelta(days=days_of(keep_for))).isoformat()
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
    closed.summary = remember(closed.summary, gone, *(book.text for book in ledger.books), *closed.files.values(), sentence=kept_sentence(keep, keep_for))
    print(f"Dropped {len(gone)} verified and superseded findings{f' closed more than {keep_for} ago' if keep == 'archive' else ''}.")


def book_problems(book):
    """One file's sections that are not in the ledger's form, and the IDs of its findings, one each time it is there."""
    start, end = section(book.text, "##", "Findings")
    ids = re.findall(rf"^### ({ID})$", book.text[start:end], re.M)
    found = [f"{finding}: not under ## Findings in {book.path.name}, so nothing reads it" for finding in re.findall(rf"^### ({ID})$", f"{book.text[:start]}\n{book.text[end:]}", re.M)]
    for finding, at in book.findings().items():
        status = field(book.text[at[0] : at[1]], "Status")
        if status not in OPEN | FIXED | CLOSED_STATES:
            found.append(f"{finding}: {f'no status {status!r}' if status else 'no Status row'}")
    return found, ids


def clashes(books, closed):
    """
    The IDs that more than one file has, but for a filed finding's one copy, and the copies whose filed finding has
    changed since they were made: those would hide what another branch said of it.
    """
    homes, found = {}, []
    filed = {finding: text[start:end] for text in closed.files.values() for finding, (start, end) in blocks_of(text).items()}
    for book in books:
        for finding, (start, end) in book.findings().items():
            homes.setdefault(finding, []).append(book.path.name)
            block = book.text[start:end]
            if finding not in filed:
                continue
            if title_of(filed[finding]) != title_of(block):
                homes[finding].append("the closed files")
            elif field(block, "Copied from") != digest(filed[finding]):
                found.append(f"{finding}: changed in the closed files since {book.path.name} copied it. On the branch of that file, run npx wf ledger uncopy {finding}, then make its change again with npx wf ledger set")
    return found + [f"{finding}: two findings have this ID, in {' and '.join(names)}" for finding, names in sorted(homes.items()) if len(names) > 1]


def problems(books, closed):
    """What is wrong in each file and across them. Each file is indexed once, so a long archive costs one pass."""
    found = closed_problems(closed)
    for book in books:
        wrong, ids = book_problems(book)
        found += wrong
        found += [f"{finding}: two findings have this ID, both in {book.path.name}" for finding, count in sorted(Counter(ids).items()) if count > 1]
    return found + clashes(books, closed)


def parse():
    """The command line."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--ledger", default=LEDGER)
    parser.add_argument("--closed", default=CLOSED)
    parser.add_argument("--details", default=DETAILS)
    parser.add_argument("--reviews", default=REVIEWS)
    parser.add_argument("--own", type=Path, help="the file of the branch at work, in the reviews folder, there or not")
    parser.add_argument("--branch", default="", help="the branch --own is for")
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
    commands.add_parser("check")
    file = commands.add_parser("prune", allow_abbrev=False)
    file.add_argument("--after", type=int, default=7, help="how many days a finding stays where it closed, so no open branch is still at work on it")
    file.add_argument("--fold", action="store_true", help="read from stdin which pull request files to fold, as { a week's file: [the files] }")
    commands.add_parser("migrate")
    commands.add_parser("uncopy").add_argument("id")
    commands.add_parser("own")
    args = parser.parse_args()
    if args.keep_for:
        days_of(args.keep_for)
    if getattr(args, "fixed_in", None) and not FIXED_IN.match(args.fixed_in):
        sys.exit(f"--fixed-in {args.fixed_in!r} is a commit, such as abc1234, and maybe ' plus uncommitted changes'.")
    return args


def write(ledger, closed_path, details_path):
    """Write the files that changed, and only those, so a branch's diff holds no more than it did."""
    # A branch's own file with nothing in it is not made.
    texts = [(book.path, book.text, book.was) for book in ledger.books if book.was is not None or book.text != own_file(ledger.branch)]
    texts.append((closed_path, ledger.closed.summary, closed_path.read_text(encoding="utf-8")))
    for name, text in ledger.closed.files.items():
        path = details_path / f"{name}.md"
        texts.append((path, text, path.read_text(encoding="utf-8") if path.exists() else None))
    for path, text, was in texts:
        if text != was:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8", newline="\n")
    # Only once what they held is in another file.
    for path in ledger.gone:
        path.unlink()


def main():
    """Read the ledger's files, run the command, and write them back only when they stay in step."""
    args = parse()
    closed_path, details_path = Path(args.closed), Path(args.details)

    def read():
        marked = [str(path) for path in [Path(args.ledger), closed_path, *sorted(Path(args.reviews).glob("*.md")), *sorted(details_path.glob("*.md"))] if path.is_file() and MARK.search(path.read_text(encoding="utf-8"))]
        if marked:
            sys.exit(f"Nothing read or written: {', '.join(marked)} {'has' if len(marked) == 1 else 'have'} git's conflict marks. In a merge, run npx wf ledger own, or settle each by hand.")
        return Ledger(read_books(Path(args.ledger), Path(args.reviews)), read_closed(closed_path, details_path, args.period), args.own, args.branch)

    if args.command == "migrate":
        path = Path(args.ledger)
        text = flat(path.read_text(encoding="utf-8"))
        if text is not None:
            path.write_text(text, encoding="utf-8", newline="\n")
        print(f"{path} has its findings as sections alone now; npx wf ledger summary puts them in one table." if text is not None else "Nothing to move.")
        return
    ledger = read()
    if args.command == "check":
        found = problems(ledger.books, ledger.closed)
        print("\n".join(found) or "The ledger is in step.")
        sys.exit(1 if found else 0)
    settle = []
    if args.command == "add":
        add(args, ledger)
    elif args.command == "set":
        set_finding(args, ledger)
    elif args.command == "prune":
        prune(ledger, args.keep, args.keep_for, args.date, args.after)
        ledger.closed.summary = intro_said(ledger.closed.summary, args.keep, args.keep_for)
        if args.fold:
            for line in fold(ledger, Path(args.reviews), json.loads(sys.stdin.buffer.read().decode("utf-8"))):
                print(line)
    elif args.command == "defer":
        defer(args, ledger)
    elif args.command == "uncopy":
        uncopy(ledger, args.id)
    elif args.command == "own":
        # By its bytes: Windows reads a pipe in its own code page, which would garble every letter outside ASCII.
        given = json.loads(sys.stdin.buffer.read().decode("utf-8"))
        settle = carry(args, ledger, given["ours"], given["was"], given["theirs"], given["held"], given.get("landed"))
    else:
        state(args, ledger)
    # A change that would put the files out of step is not written; problems
    # they already had are reported, and do not block a change.
    found = problems(ledger.books, ledger.closed)
    # The files as they were are checked only when the change leaves a problem, to tell an old one from a new one.
    before = read() if found else None
    had = set(problems(before.books, before.closed)) if before else set()
    new = [problem for problem in found if problem not in had]
    if new:
        sys.exit("Nothing written; the change would leave:\n" + "\n".join(new))
    write(ledger, closed_path, details_path)
    if args.command == "own" and (settle or found):
        # Written, with these left for a person: its own exit code, since any other failure of own wrote nothing.
        print("\n".join([*settle, *found]), file=sys.stderr)
        sys.exit(3)
    if found:
        sys.exit("\n".join(found))


if __name__ == "__main__":
    main()

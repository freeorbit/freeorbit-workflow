"""What `ledger.py prune` does with pull request files a week after their last run: folds those of one week into that week's
file, so the reviews folder stays short. Every finding is kept as it is written, every light run, and every commit a file's
last run was at. Which files, and that none holds words the kit does not know, ledgerfold.mjs decides.
ledger.py imports it from beside it.
"""

import re

from ledger_closed import DAY
from ledger_files import Book, LIGHT_ROW, LIGHT_TABLE, STATE, USED, covered_runs
from ledger_md import section, state_line
from ledger_old import ABOUT
from ledger_own import recorded

# What a week's file says in place of a branch, which none can be named: a branch's name holds no space.
SEVERAL = "several, folded by week"
COMMIT = re.compile(r"[0-9a-f]{7,40}\b")


def runs_at(text, name, earlier):
    """The commits a file's runs of one kind were at, the newest first: its state line's, then the earlier ones a fold named."""
    first = COMMIT.match(state_line(text, name) or "")
    return [*([first.group(0)] if first else []), *re.findall(r"`([0-9a-f]{7,40})`", state_line(text, earlier) or "")]


def newest(texts, name):
    """The text whose run of one kind is the newest, by the line's own day and then when the file's last run was, or None."""
    named = [text for text in texts if COMMIT.match(state_line(text, name) or "")]
    return max(named, key=lambda text: (day.group(0) if (day := DAY.search(state_line(text, name) or "")) else "", recorded(text)), default=None)


def deferred(texts, run_day):
    """The Deferred line for the deferrals of several files that no run in any file has covered, those from `run_day` on."""
    count, last = 0, ("", "")
    for text in texts:
        found = re.match(r"(\d+) times?, last at (\S+) on (\d{4}-\d{2}-\d{2})", state_line(text, "Deferred") or "")
        if found and found.group(3) >= run_day:
            count += int(found.group(1))
            last = max(last, (found.group(3), found.group(2)))
    return f"{count} times, last at {last[1]} on {last[0]}." if count else "none."


def folded(week, books, run_day):
    """One week's file from several, the one with the newest run first, and the names of the files that are in it now."""
    texts = [book.text for book in sorted(books, key=lambda book: recorded(book.text), reverse=True)]
    last, deep = newest(texts, "Last reviewed"), newest(texts, "Deep reviewed")
    lines = {"Branch": SEVERAL, "Last reviewed": state_line(last, "Last reviewed") if last else "none.", "Deep reviewed": state_line(deep, "Deep reviewed") if deep else "none.", "Deferred": deferred(texts, run_day)}
    if last:
        lines |= {"Last run": state_line(last, "Last run"), "Recorded": recorded(last)}
    for name, earlier, top in [("Last reviewed", "Earlier reviewed", last), ("Deep reviewed", "Earlier deep reviewed", deep)]:
        # The newest one's own first, so the line above is what is left out.
        runs = list(dict.fromkeys(run for text in ([top] if top else []) + texts for run in runs_at(text, name, earlier)))[1:]
        lines[earlier] = f"{', '.join(f'`{run}`' for run in runs)}." if runs else None
    covered = list(dict.fromkeys(run for text in texts for run in covered_runs(text)))
    lines["Light runs covered"] = ", ".join(f"`{run}`" for run in covered) or None
    used = sorted({finding for text in texts for finding in re.findall(r"[A-Z][A-Z0-9]*-\d+", state_line(text, USED) or "")})
    lines[USED] = f"{', '.join(used)}." if used else None
    # By name, for a branch that has a copy still: wf ledger own takes that out (ledgerown.mjs).
    names = {name for text in texts for name in re.findall(r"`([^`]+)`", state_line(text, "Folded here") or "")} | {book.path.name for book in books if book.path.stem != week}
    lines["Folded here"] = f"{', '.join(f'`{name}`' for name in sorted(names))}."
    rows, blocks = [], []
    for text in texts:
        start, end = section(text, "##", "Light runs")
        # Two runs can have one range, as two on work not committed yet; a row another file has whole is a copy of it.
        rows += [line for line in text[start:end].splitlines() if LIGHT_ROW.match(f"{line}\n") and line not in rows]
        book = Book(books[0].path, text)
        blocks += [f"{text[start:end].rstrip()}\n\n" for start, end in book.findings().values()]
    head = "\n".join(f"{name}: {lines[name]}" for name in STATE if lines.get(name))
    light = LIGHT_TABLE + "".join(f"{row}\n" for row in rows) if rows else "None.\n"
    return f"# Review findings of {week}\n\n{head}\n\n## Light runs\n\n{light}\n## Findings\n\n{''.join(blocks) or 'None.' + chr(10) * 2}{ABOUT}"


def fold(ledger, reviews, plan):
    """
    Fold the pull request files `plan` names, { a week's file: [the files] }, each a name in the `reviews` folder. Gives the
    lines that say what it did; the files folded are out of the ledger's books, and in its `gone`.
    """
    run_day = max((recorded(book.text)[:10] for book in ledger.books), default="")
    say, made, count = [], [], 0
    for name, files in sorted(plan.items()):
        path = reviews / name
        if path.is_symlink():
            say.append(f"Left the files of {path.stem} as they are: {path} is a link.")
            continue
        books = [book for book in ledger.books if book.path == path or (book.path.name in files and book.path.parent == reviews)]
        if len(books) < 2:
            continue
        was = next((book.was for book in books if book.path == path), None)
        gone = [book.path for book in books if book.path != path]
        ledger.books = [book for book in ledger.books if book not in books] + [Book(path, folded(path.stem, books, run_day), was)]
        ledger.gone += gone
        count += len(gone)
        made.append(name)
    if made:
        say.insert(0, f"Folded {count} pull request {'file' if count == 1 else 'files'} into {', '.join(made)}, one a week.")
    return say

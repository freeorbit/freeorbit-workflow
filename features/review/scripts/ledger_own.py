"""What `ledger.py own` does in a merge of the base: what a branch wrote in the shared ledger, as each did before v2.36.0,
or in a file the merge conflicts in, moved into the branch's own file, and what the two sides say differently named.
ledger.py imports it from beside it.
"""

import re
import sys
from datetime import date

from ledger_closed import DAY, HIGHEST, ID, group_of
from ledger_files import LIGHT_ROW, STATE, USED, covered_runs, dated, found_in, light_runs, place, put, put_line, with_light
from ledger_md import ROWS, drop_field, field, fill_group, section, set_field, state_line, title_of
from ledger_old import fields_of, merged, version

def settle_copies(ledger):
    """
    Take out of the branch's own file each finding that another file has too, as when a branch this one was built on
    landed, so both had moved it into a file of their own, or that the base has filed since, as when a branch built on
    this one landed first; gives the lines for what the two say differently. A filed one's copy says so, and stays.
    """
    own, say = next((book for book in ledger.books if book.path == ledger.own_path), None), []
    if own is None:
        return say
    for finding in list(own.findings()):
        other = next((book for book in ledger.books if book is not own and finding in book.findings()), None)
        start, end = own.findings()[finding]
        here = own.text[start:end]
        if other:
            at = other.findings()[finding]
            there = other.text[at[0] : at[1]]
        elif (hit := ledger.closed.find(finding)) and field(here, "Copied from") is None:
            there = ledger.closed.files[hit[0]][hit[1][0] : hit[1][1]]
        else:
            continue
        if title_of(here) != title_of(there):
            continue
        ours, theirs = fields_of(here), fields_of(there)
        say += [unsettled(finding, name, theirs.get(name), ours.get(name)) for name in dict.fromkeys([*ours, *theirs]) if name != "Copied from" and ours.get(name) != theirs.get(name)]
        own.text = fill_group(own.text[:start] + own.text[end:], "Findings")
    return say


def unsettled(finding, name, there, here):
    """The line for a field both sides of a merge have words for."""
    return f"{finding}: {name} is \"{there or ''}\" on the base and \"{here or ''}\" here; the base's is kept. Settle it with npx wf ledger set {finding}."


def named_landed(ledger, landed):
    """
    The lines for what this branch says otherwise of findings in `landed`, {name: text}: the files of branches it was
    built on, which landed, and which the base has folded since, so this branch's copy of each file goes.
    """
    say = []
    for finding, here in version({"ledger": "", "closed": "", "files": {}, "reviews": landed}).items():
        book = next((each for each in ledger.books if finding in each.findings()), None)
        there = found_in(ledger, finding)[1] if book or ledger.closed.find(finding) else None
        ours, theirs = fields_of(here), fields_of(there or "")
        if there and title_of(there) == title_of(here):
            say += [unsettled(finding, name, theirs.get(name), ours.get(name)) for name in dict.fromkeys([*ours, *theirs]) if name != "Copied from" and ours.get(name) != theirs.get(name)]
        elif group_of(ours["Status"]) != "Closed":
            say.append(f"{finding}: \"{title_of(here)}\", {ours['Status']} here, is not on the base, which dropped it or gave it another ID; look at whether it is still there.")
    return say


def carry(args, ledger, ours, was, theirs, held, landed=None):
    """
    Take what a branch wrote in the shared ledger, `ours` since `was`, out of it: the findings it raised, its runs, and
    the IDs it dropped go in its own file, and what it changed in an older finding goes where that finding stands now.
    Gives the lines that say what a person must settle.
    """
    mine, base = version(ours, whole=True), version(was)
    today = args.date or date.today().isoformat()
    say = settle_copies(ledger) + named_landed(ledger, landed or {})
    # Raised by a branch this one was built on, seen fixed here, and dropped as kits before v2.36.0 did.
    for finding in held:
        book = next((each for each in ledger.books if finding in each.findings()), None)
        if finding not in mine and finding not in base and book:
            status = fields_of(found_in(ledger, finding)[1])["Status"]
            if group_of(status) != "Closed":
                say.append(f"{finding}: {status} on the base, and seen fixed and dropped on this branch. If it is gone, run npx wf ledger set {finding} --status verified.")
    for finding in reversed([each for each in mine if each not in base]):
        if not any(finding in book.findings() for book in ledger.books) and not ledger.closed.find(finding):
            put(ledger.own(), mine[finding])
            continue
        now = found_in(ledger, finding)[1]
        # The same finding on both, as after a branch this one was built on landed, is the base's to keep, and what this
        # branch says of it otherwise is named, since nothing tells which side changed it last.
        if title_of(now) == title_of(mine[finding]):
            here, there = fields_of(mine[finding]), fields_of(now)
            say += [unsettled(finding, name, there.get(name), here.get(name)) for name in dict.fromkeys([*here, *there]) if name != "Copied from" and here.get(name) != there.get(name)]
        else:
            sys.exit(f"Nothing written: {finding} is another finding on the base now. Undo the merge (git merge --abort), run npx wf id renumber --write on this branch, commit, and merge again.")
    for finding, block in base.items():
        if finding in mine and fields_of(mine[finding]) == fields_of(block):
            continue
        # One gone here was seen fixed, and dropped as kits before v2.36.0 did; the next prune drops it.
        change = fields_of(mine[finding]) if finding in mine else {**fields_of(block), "Status": "verified"}
        if not any(finding in book.findings() for book in ledger.books) and (finding not in mine or not ledger.closed.find(finding)):
            if finding in mine:
                say.append(f"{finding}: dropped on the base, and changed here to {change['Status']}; look at whether it is still there.")
            continue
        now = found_in(ledger, finding)[1]
        before = fields_of(now)
        after, clash = merged(change, fields_of(block), before)
        say += [unsettled(finding, name, before.get(name), word) for name, word in clash.items()]
        for name in ROWS:
            if after.get(name) is None:
                now = drop_field(now, name)
            elif after[name] != field(now, name):
                # The words are cells already, so their pipes are escaped once.
                now = set_field(now, name, after[name].replace("\\|", "|"))
        place(ledger, finding, dated(now, after["Status"], after["Status"], today))
    carry_state(ledger, ours, was, theirs)
    return say


def carry_state(ledger, ours, was, theirs):
    """
    The branch's runs, deferrals, and the IDs only it used, into its own file: from the shared ledger's lines, and from
    each branch's file the merge conflicts in, where neither the merge base nor the base has them.
    """
    book = ledger.own()
    sources = [(ours["ledger"], [was["ledger"], theirs["ledger"]])]
    sources += [(text, [was["reviews"].get(name, ""), theirs["reviews"].get(name, "")]) for name, text in ours["reviews"].items()]
    # The oldest first, so the newest run's lines are the ones left.
    for text, others in sorted(sources, key=lambda each: recorded(each[0])):
        take_lines(book, text, others)
        take_light(book, text, others)
    # An ID raised and dropped on the branch is only on its Highest IDs line.
    highest = [set(re.findall(ID, found.group(1))) if (found := HIGHEST.search(texts["closed"])) else set() for texts in (ours, was)]
    used = sorted({*re.findall(ID, state_line(book.text, USED) or ""), *(highest[0] - highest[1])})
    if used:
        book.text = put_line(book.text, USED, f"{', '.join(used)}.")


def recorded(text):
    """When a file's last run was, as text that sorts by time: its Recorded line, else the start of its Last reviewed day."""
    day = DAY.search(state_line(text, "Last reviewed") or "")
    return state_line(text, "Recorded") or (f"{day.group(0)}T00:00:00Z" if day else "")


def take_lines(book, text, others):
    """The state lines of a text that none of `others` has, into a branch's own file, unless its own run is newer."""
    changed = {name: state_line(text, name) for name in STATE[1:5] if state_line(text, name) not in (None, "none.", *(state_line(each, name) for each in others))}
    if not changed or recorded(book.text) > recorded(text):
        return
    # The old line counted every branch's deferrals since the last run, and the base's file has its own still.
    count, before = (int((re.match(r"(\d+) times?, ", state_line(each, "Deferred") or "") or [0, 0])[1]) for each in (text, others[0]))
    if "Deferred" in changed and before and state_line(text, "Last reviewed") == state_line(others[0], "Last reviewed"):
        changed["Deferred"] = re.sub(r"^\d+", str(max(count - before, 1)), changed["Deferred"] or "")
    for name, value in changed.items():
        book.text = put_line(book.text, name, value)
    if "Last reviewed" in changed and recorded(text):
        book.text = put_line(book.text, "Recorded", recorded(text))


def take_light(book, text, others):
    """The light runs of a text that none of `others` has, into a branch's own file, and those a deep run there covered."""
    known = [run for each in [*others, book.text] for run in light_runs(each)]
    new = [run for run in light_runs(text) if run not in known]
    if new:
        start, end = section(text, "##", "Light runs")
        rows = [line for line in text[start:end].splitlines(keepends=True) if (found := LIGHT_ROW.match(line)) and found.group(1).replace("`", "").strip() in new]
        own_start, own_end = section(book.text, "##", "Light runs")
        rows += [line for line in book.text[own_start:own_end].splitlines(keepends=True) if LIGHT_ROW.match(line)]
        book.text = with_light(book.text, "".join(rows))
    # Named there, or, before v2.36.0, cleared from the table by a deep run.
    deep = state_line(text, "Deep reviewed") not in [state_line(each, "Deep reviewed") for each in others]
    covered = [*covered_runs(text), *(run for run in light_runs(others[0]) if deep and run not in light_runs(text))]
    named = list(dict.fromkeys([*covered_runs(book.text), *covered]))
    if named and named != covered_runs(book.text):
        book.text = put_line(book.text, "Light runs covered", ", ".join(f"`{run}`" for run in named))

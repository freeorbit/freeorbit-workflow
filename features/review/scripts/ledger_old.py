"""The review ledger as a kit before v2.36.0 wrote it, with summary tables in findings.md and every branch's words in it:
the tables taken out, and what one branch wrote told apart from the base's. Text in, text out: nothing here reads or
writes a file. ledger.py imports it from beside it.
"""

import re
import sys
from collections import Counter

from ledger_closed import ID, blocks_of
from ledger_md import HEAD, field, row_cells, set_field, title_of

def with_where(row, block):
    """A section that says where its finding is, which only a summary row did before v2.36.0."""
    cells = row_cells(row) if row else None
    return set_field(block, "Where", cells[3].replace("\\|", "|")) if cells and field(block, "Where") is None else block


# The headings a ledger kept its findings' sections under, by what was left to do.
GROUPS = {"Open", "Fixed, waiting for review"}
# The last section of each file of the ledger: it says what the file is, and keeps the last finding off the file's end,
# where git would take a change to it and the next one's removal as one change.
ABOUT = (
    "## About this file\n\nPart of the review ledger, which only `npx wf ledger` writes. A finding stays in the file that raised it and changes there, "
    "whatever its status, until `npx wf ledger prune` files it, or folds its file into its week's. `npx wf ledger summary` puts every finding of every file in one page.\n"
)


def heading(part):
    """The words of the ## heading a part of the text starts with."""
    return part.split("\n", 1)[0][3:].strip()


def loose_in(part, rows):
    """The lines of the old summary that are none of its headings, its tables, or its rows, which would be lost."""
    fixed = {"", "None.", *HEAD.splitlines(), *(f"### {name}" for name in GROUPS), *(row.strip() for row in rows.values())}
    return [line for line in part.split("\n")[1:] if line.strip() not in fixed]


def flat(text):
    """
    findings.md from before v2.36.0 with its summary tables gone, each finding's section saying where it is instead, and
    its open and fixed ones under one heading, any other heading's text after them; None for a file in that form
    already. Exits, naming each, on what it would lose: an ID two findings have, and text that is no finding's.
    """
    summary = re.search(r"^## Summary$", text, re.M)
    opened = re.search(r"^## Open$", text, re.M)
    if not summary:
        return None
    if not opened or opened.start() < summary.start():
        sys.exit("The ledger has no ## Open heading; add it above the open findings' details, then run this again.")
    parts = [part for part in re.split(r"(?=^## )", text[summary.start() :], flags=re.M) if part]
    listed = re.findall(rf"^(\| \[({ID})\]\(.*\n)", parts[0], re.M)
    rows = {finding: row for row, finding in listed}
    found = [f"\"{line.strip()[:60]}\" under ## Summary is in no finding" for line in loose_in(parts[0], rows)]
    blocks, others, heads = [], [], []
    for part in parts[1:]:
        named = re.findall(r"^### (.*)$", part, re.M)
        if heading(part) not in GROUPS:
            others.append(part)
            found += [f"{name}: under ## {heading(part)}, which is neither Open nor Fixed" for name in named if re.fullmatch(ID, name)]
            continue
        first = re.search(r"^### ", part, re.M)
        loose = re.sub(r"^## .*\n", "", part[: first.start() if first else len(part)]).replace("None.", "").strip()
        if loose:
            found.append(f"\"{loose.splitlines()[0][:60]}\" is in no finding")
        found += [f"\"### {name[:60]}\" is no finding's ID alone" for name in named if not re.fullmatch(ID, name)]
        heads += [name for name in named if re.fullmatch(ID, name)]
        for finding, (start, end) in blocks_of(part).items():
            block = part[start:end]
            cells = row_cells(rows[finding]) if finding in rows else None
            if not cells:
                found.append(f"{finding}: details with no row")
            elif field(block, "Status") != cells[1]:
                found.append(f"{finding}: row says {cells[1]}, details say {field(block, 'Status')}")
            if re.search(r"^# ", block, re.M):
                found.append(f"{finding}: a line that starts with \"# \" would end the findings there; indent it")
            blocks.append(f"{with_where(rows.get(finding), block).rstrip()}\n\n")
    found += [f"{finding}: no details" for finding in rows if finding not in heads]
    found += [f"{finding}: two findings have this ID" for finding, count in sorted((Counter(heads) | Counter(finding for _, finding in listed)).items()) if count > 1]
    if found:
        sys.exit("Nothing written; settle these in findings.md first:\n" + "\n".join(found))
    top = f"{text[: summary.start()]}## Findings\n\n{''.join(blocks) or 'None.'}".rstrip()
    return "\n\n".join([top, *(part.rstrip() for part in others), ABOUT.rstrip()]) + "\n"


def version(texts, whole=False):
    """
    The ledger at one commit, as {ID: its section, saying where the finding is}, from its texts: { ledger, closed, files,
    reviews }. A filed finding that an open file has too is that file's, changed since. With `whole`, exits on an ID two
    findings have, since one of them would be lost.
    """
    rows = {match.group(1): match.group(0) for text in (texts["closed"], texts["ledger"]) for match in re.finditer(rf"^\| \[({ID})\]\(.*\n", text, re.M)}
    filed = {finding: text[at[0] : at[1]] for text in texts["files"].values() for finding, at in blocks_of(text).items()}
    details = [texts["ledger"], *texts["reviews"].values()]
    opened = {finding: text[at[0] : at[1]] for text in details for finding, at in blocks_of(text).items()}
    twice = [finding for finding, count in Counter(re.findall(rf"^### ({ID})$", "\n".join(details), re.M)).items() if count > 1]
    twice += [finding for finding in opened if finding in filed and title_of(opened[finding]) != title_of(filed[finding])]
    if whole and twice:
        sys.exit(f"Nothing written: this branch has two findings for {', '.join(twice)}. Undo the merge (git merge --abort), give one of each a new ID, commit, and merge again.")
    return {finding: with_where(rows.get(finding), block) for finding, block in {**filed, **opened}.items()}


def fields_of(block):
    """A finding's words as one dict, by its detail rows' names."""
    out = dict(re.findall(r"^\| ([A-Z][\w ]*) \| (.*) \|$", block, re.M))
    out.pop("Field", None)
    return out


def merged(ours, was, now):
    """
    A finding's words with what the branch changed since `was` put on `now`, and the names both sides changed, as
    { name: the branch's word }, which stay as `now` has them. A date both set stays, and a Note both added to keeps both.
    """
    out, clash = dict(now), {}
    for name in dict.fromkeys([*ours, *was]):
        mine, base, theirs = ours.get(name), was.get(name), now.get(name)
        if mine in (base, theirs):
            continue
        if theirs == base:
            out[name] = mine
        elif name == "Note" and mine and theirs and mine.startswith(base or "") and theirs.startswith(base or ""):
            added = mine[len(base or "") :].strip()
            # Twice, when this is run again and the base's words are the ones it wrote.
            out[name] = theirs if theirs.endswith(added) else f"{theirs} {added}"
        elif name not in ("Closed", "Fixed in"):
            clash[name] = mine
    return out, clash

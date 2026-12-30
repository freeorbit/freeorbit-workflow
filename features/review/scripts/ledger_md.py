"""The review ledger's Markdown, as ledger.py edits it: a finding's section and the rows of its detail table, a closed
finding's summary row, a heading's section, a state line, and the next free number for an ID's prefix. Nothing
here reads or writes a file. ledger.py and ledger_migrate.py import it from beside them.
"""

import re
import sys

# A summary table's head, which a group's rows follow.
HEAD = "| ID | Severity | Status | Title | Where |\n| --- | --- | --- | --- | --- |\n"
# A detail table's rows, in the order they are written.
ROWS = ["Status", "Severity", "Confidence", "Rule", "Where", "Note", "Found", "Fixed in", "Closed", "Copied from", "Evidence", "Why it matters", "Suggestion", "Decision"]


def cell(text):
    """Text as one table cell."""
    return re.sub(r"\r\n|\r|\n", " ", text).replace("|", "\\|")


def block_at(text, finding):
    """Where a finding's detail section starts and ends, or None."""
    start = re.search(rf"^### {re.escape(finding)}\n", text, re.M)
    if not start:
        return None
    end = re.compile(r"^#{2,3} ", re.M).search(text, start.end())
    return start.start(), end.start() if end else len(text)


def drop_field(block, name):
    """Take a detail row out, if it is there."""
    return re.sub(rf"^\| {name} \| .* \|\n", "", block, count=1, flags=re.M)


def field(block, name):
    """One row of a detail table."""
    match = re.search(rf"^\| {name} \| (.*) \|$", block, re.M)
    return match.group(1) if match else None


def set_field(block, name, value):
    """Set a detail row, adding it in its place when it is missing."""
    if field(block, name) is not None:
        return re.sub(rf"^\| {name} \| .* \|$", lambda _: f"| {name} | {cell(value)} |", block, flags=re.M)
    later = ROWS[ROWS.index(name) + 1 :]
    for other in later:
        found = re.search(rf"^\| {other} \|", block, re.M)
        if found:
            return f"{block[: found.start()]}| {name} | {cell(value)} |\n{block[found.start() :]}"
    return block.rstrip("\n") + f"\n| {name} | {cell(value)} |\n\n"


def section(text, level, name):
    """Where a heading's body starts and ends."""
    head = re.search(rf"^{level} {re.escape(name)}\n", text, re.M)
    if not head:
        sys.exit(f"No heading {level} {name}.")
    end = re.compile(rf"^#{{1,{len(level)}}} ", re.M).search(text, head.end())
    return head.end(), end.start() if end else len(text)


def row_of(text, finding):
    """A finding's summary row."""
    match = re.search(rf"^\| \[{finding}\]\(.*\n", text, re.M)
    return match.group(0) if match else None


def add_row(text, group, row, level="###"):
    """Put a summary row at the top of its group."""
    start, end = section(text, level, group)
    body = text[start:end]
    if HEAD in body:
        return text[:start] + body.replace(HEAD, HEAD + row, 1) + text[end:]
    return f"{text[:start]}\n{HEAD}{row}\n{text[end:]}"


def drop_row(text, group, row, level="###"):
    """Take a summary row out, and say "None." if its table is left empty."""
    return none_if_empty(text.replace(row, "", 1), group, level)


def row_cells(row):
    """A summary row's Severity, Status, Title, and Where, as they are written, or None for a row in another form."""
    match = re.match(r"^\| \[[^\]]*\]\([^)]*\) \| ((?:\\\||[^|])*?) \| ((?:\\\||[^|])*?) \| ((?:\\\||[^|])*?) \| ((?:\\\||[^|])*?) \|$", row.rstrip("\n"))
    return list(match.groups()) if match else None


def title_of(block):
    """A finding's title, from the bold line under its heading."""
    match = re.search(r"^\*\*(.*)\*\*$", block, re.M)
    return match.group(1) if match else ""


def state_line(text, name):
    """A state line's words, such as Last reviewed's, or None."""
    match = re.search(rf"^{name}: (.*)$", text, re.M)
    return match.group(1) if match else None


def none_if_empty(text, group, level="###"):
    """Say "None." under a group whose summary table has no rows left."""
    start, end = section(text, level, group)
    if HEAD in text[start:end] and "| [" not in text[start:end]:
        text = f"{text[:start]}\nNone.\n\n{text[end:]}"
    return text


def add_detail(text, group, block):
    """Put a detail section at the top of its group in the ledger."""
    start, end = section(text, "##", group)
    body = text[start:end].lstrip("\n")
    if body.startswith("None."):
        body = body[len("None.") :].lstrip("\n")
    return f"{text[:start]}\n{block}{body}{text[end:]}"


def fill_group(text, group):
    """Say "None." under a ledger group left with no details."""
    start, end = section(text, "##", group)
    if not text[start:end].strip():
        return f"{text[:start]}\nNone.\n\n{text[end:]}"
    return text


def next_number(prefix, *texts):
    """The next free number for a prefix."""
    # Not inside another ID, such as D-UI-145 for the prefix UI.
    used = [int(n) for text in texts for n in re.findall(rf"(?<![\w-]){re.escape(prefix)}-(\d{{3,}})\b", text)]
    return max(used, default=0) + 1

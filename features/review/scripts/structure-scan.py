#!/usr/bin/env python3
"""Measure what a structure review should not spend a model on.

    python3 -I structure-scan.py <output folder> [file with paths to keep]

Writes <output folder>/structure.txt. Each line is a fact for the reviewer to
judge, not a finding. With a list, only those paths are reported.

It measures Rust, TypeScript, JavaScript, and Python: .rs, .ts, .tsx, .mts,
.cts, .js, .jsx, .mjs, .cjs, and .py files, and the tests in them and in
.test.* and _test.py files. It skips bindings.ts and what review.diffExclude
leaves out (docs/ by default, and the project's fixtures where it lists them),
and reads tokens.css for inline styles. It reads no link, which could lead out of the project. Its first line names the extensions it
measured and how many files of each; a section with no files of its kind says
"not measured", never 0. A project on another stack lists its own structure
scan under review.scans.structure.
"""

import io
import re
import subprocess
import sys
import tokenize
from collections import Counter
from pathlib import Path

FILE_NEAR = 400
FILE_OVER = 600
TEST_FILE_OVER = 1000
FUNCTION_LOOK = 60
FUNCTION_OVER = 100
FOLDER_OVER = 10
RECENT_COMMITS = 40
MOST_CHANGED = 15
GETTER = 3
SAME_SHAPE = 3
MOST_TESTS = 10

CODE = (".rs", ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".py")
# Where inline styles and hard-coded colors are looked for.
UI = (".tsx", ".jsx", ".css")
GENERATED = "bindings.ts"
NO_NAMES = {"utils", "helpers", "misc", "common", "constants", "enums", "interfaces"}
RUST_FN = re.compile(r"^(\s*)(pub(?:\([a-z]+\))? )?(?:async )?fn (\w+)")
# A function declaration, or a const bound to an arrow function whose body is a block on that line.
TS_FN = re.compile(r"^(\s*)(export )?(?:default )?(?:async )?(?:function\*?\s+|const\s+(?=[\w$]+\s*=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*=>\s*\{\s*$))([\w$]+)")
PY_DEF = re.compile(r"^(\s*)(?:async\s+)?(def|class)\s+(\w+)")
# Python 3.12 gives an f-string as tokens of its own, from its start to its end.
FSTRING_START = getattr(tokenize, "FSTRING_START", None)
FSTRING_END = getattr(tokenize, "FSTRING_END", None)
# The most lines a def's or class's head may span before the scan takes it as one line.
PY_HEAD_LINES = 40
COLOR = re.compile(r"#[0-9a-fA-F]{3,8}\b|\brgba?\(")
RUST_TEST = re.compile(r"^\s*#\[(?:tokio::)?test\b")
JS_TEST = re.compile(r"^(\s*)(?:it|test)(?:\.\w+)?\(\s*([\"'`])(.*?)\2")
JS_TESTS = (".test.ts", ".test.tsx", ".test.mjs", ".test.js", ".test.cjs", ".test.jsx")
VALUES = re.compile(r"\"(?:[^\"\\]|\\.)*\"|'(?:[^'\\]|\\.)*'|`[^`]*`|\b\d+(?:\.\d+)?\b")


# The scans run with python3 -I, which leaves the script's own folder off the
# path; the shared helpers sit beside it, in the kit, so that folder is added.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from scanlib import before_tests, excluded, git, is_test_file, tracked as tracked_paths  # noqa: E402


def readable(path):
    """Whether a tracked path is a file here to read: not gone, and not a link, which could lead out of the project."""
    file = Path(path)
    return not file.is_symlink() and file.is_file()


def tracked():
    """Every tracked path, with generated files and what the review leaves out left out."""
    skip = excluded()
    return [path for path in tracked_paths() if not skip(path) and not path.endswith(GENERATED)]


def functions(lines, pattern):
    """Each top-level or method function: line, name, length, whether it is
    public, and whether a comment sits above it."""
    found = []
    for at, line in enumerate(lines):
        match = pattern.match(line)
        if not match:
            continue
        indent = match.group(1)
        for end in range(at + 1, len(lines)):
            if lines[end].startswith(indent + "}") or lines[end].startswith(indent + ")"):
                if "{" in lines[end] and lines[end].rstrip().endswith("{"):
                    continue
                above = at - 1
                while above >= 0 and lines[above].strip().startswith("#["):
                    above -= 1
                said = above >= 0 and lines[above].strip().startswith(("///", "//", "*/", "/**"))
                found.append((at + 1, match.group(3), end - at, match.group(2) is not None, said))
                break
    return found


def indent_of(line):
    """How far a line is indented, a tab as up to the next eighth column."""
    return len(line.expandtabs()) - len(line.expandtabs().lstrip())


def head_end(lines, at):
    """Where a def's or class's head ends: (its last line, whether its body follows the colon on that line). The
    colon is the first outside brackets and quotes; a head with none within PY_HEAD_LINES is taken as one line."""
    depth = 0
    for row in range(at, min(at + PY_HEAD_LINES, len(lines))):
        line = lines[row]
        quote = None
        for col, char in enumerate(line):
            if quote:
                if char == quote:
                    quote = None
            elif char in "\"'":
                quote = char
            elif char == "#":
                break
            elif char in "([{":
                depth += 1
            elif char in ")]}":
                depth -= 1
            elif char == ":" and depth <= 0:
                rest = line[col + 1 :].strip()
                return row, bool(rest) and not rest.startswith("#")
    return at, True


def string_lines(lines):
    """Whether each of a Python file's lines starts inside a string that spans lines, by Python's own tokenizer, so
    a triple quote inside another string or a comment is not one. A file it cannot read has no such lines."""
    inside = [False] * len(lines)
    opened = []
    try:
        for token in tokenize.generate_tokens(io.StringIO("\n".join(lines) + "\n").readline):
            if token.type == FSTRING_START:
                opened.append(token.start[0])
                continue
            if token.type == FSTRING_END and opened:
                start = opened.pop()
            elif token.type == tokenize.STRING:
                start = token.start[0]
            else:
                continue
            # Rows count from 1, so the rows after the string's first are these lines' indexes.
            for row in range(start, min(token.end[0], len(lines))):
                inside[row] = True
    except (tokenize.TokenError, SyntaxError):
        return [False] * len(lines)
    return inside


def python_defs(lines):
    """Each def and class in Python lines: a dict of its line, name, kind, last line, whether it is public, and
    whether it says what it is. It runs to the last line, not blank or a comment, before one indented no deeper;
    a line inside a triple-quoted string never ends it. Public is a name without a leading underscore, at the top
    or in a class; said is a docstring first in its body, or a # comment above it and its decorators."""
    strings = string_lines(lines)
    found = []
    open_defs = []
    for at, line in enumerate(lines):
        match = None if strings[at] else PY_DEF.match(line)
        if not match:
            continue
        depth = indent_of(line)
        while open_defs and open_defs[-1][0] >= depth:
            open_defs.pop()
        within = open_defs[-1][1] if open_defs else None
        open_defs.append((depth, match.group(2)))
        head, inline = head_end(lines, at)
        last = head
        for end in range(head + 1, len(lines)) if not inline else ():
            stripped = lines[end].strip()
            if not stripped or (stripped.startswith("#") and not strings[end]):
                continue
            if not strings[end] and indent_of(lines[end]) <= depth:
                break
            last = end
        first = next((lines[i].strip() for i in range(head + 1, last + 1) if lines[i].strip()), "")
        above = at - 1
        while above >= 0 and lines[above].strip().startswith("@"):
            above -= 1
        said = bool(re.match(r"^[rRbBuU]?(\"\"\"|\'\'\')", first)) or (above >= 0 and lines[above].strip().startswith("#"))
        public = not match.group(3).startswith("_") and within in (None, "class")
        found.append({"line": at + 1, "name": match.group(3), "kind": match.group(2), "head": head, "last": last, "public": public, "said": said})
    return found


def functions_in(path, lines):
    """Each function in a file's lines, by its language: (line, name, length, public, said)."""
    if path.endswith(".py"):
        # A def's length is the lines it spans; a class's is its methods', so it is given as 0.
        return [(d["line"], d["name"], d["last"] - d["line"] + 2 if d["kind"] == "def" else 0, d["public"], d["said"]) for d in python_defs(lines)]
    return functions(lines, RUST_FN if path.endswith(".rs") else TS_FN)


def scan_code(path, report):
    """File size, function size, missing comments, and unwinding in one file."""
    text = Path(path).read_text(encoding="utf-8", errors="replace")
    rust = path.endswith(".rs")
    lines = before_tests(text) if rust else text.split("\n")
    count = len(lines)
    limit = TEST_FILE_OVER if is_test_file(path) else FILE_OVER
    if count > limit:
        report["size"].append(f"{path}: {count} lines, over {limit}")
    elif count > FILE_NEAR and not is_test_file(path):
        report["size"].append(f"{path}: {count} lines, near")
    if is_test_file(path):
        return
    for line, name, length, public, said in functions_in(path, lines):
        if length > FUNCTION_OVER:
            report["functions"].append(f"{path}:{line} {name}: {length} lines, over {FUNCTION_OVER}")
        elif length > FUNCTION_LOOK:
            report["functions"].append(f"{path}:{line} {name}: {length} lines")
        # A class is held to its docstring whatever its length; its length is its methods'.
        if public and not said and (length > GETTER or length == 0):
            report["comments"].append(f"{path}:{line} {name}")
    for at, line in enumerate(lines, 1):
        if rust and "Result<" in line and re.search(r"Result<[^;{]*, String>", line):
            report["errors"].append(f"{path}:{at} returns a bare String error")
        if rust and re.search(r"\.unwrap\(\)|\bpanic!\(|\.expect\(", line):
            report["unwinds"].append(f"{path}:{at} {line.strip()[:70]}")
        if path.endswith((".tsx", ".jsx")) and "style={{" in line:
            report["ui"].append(f"{path}:{at} inline style")


def rust_tests(lines):
    """Each Rust test as (line, name, body): the function after #[test]."""
    out = []
    for at, line in enumerate(lines):
        if not RUST_TEST.match(line):
            continue
        for start in range(at + 1, min(at + 4, len(lines))):
            match = RUST_FN.match(lines[start])
            if match:
                indent = match.group(1)
                end = next((e for e in range(start + 1, len(lines)) if lines[e].startswith(indent + "}")), len(lines) - 1)
                out.append((start + 1, match.group(3), "\n".join(lines[start + 1:end])))
                break
    return out


def python_tests(lines):
    """Each unittest or pytest test in Python lines as (line, name, body): a def whose name starts with test."""
    defs = python_defs(lines)
    return [(d["line"], d["name"], "\n".join(lines[d["head"] + 1 : d["last"] + 1])) for d in defs if d["kind"] == "def" and d["name"].startswith("test")]


def test_reader(path):
    """The function that finds a test file's tests, by its name, or None for a file whose tests it does not read."""
    if path.endswith(".rs"):
        return rust_tests
    if path.endswith(JS_TESTS):
        return js_tests
    if path.endswith(".py") and is_test_file(path):
        return python_tests
    return None


def js_tests(lines):
    """Each node:test, vitest, or jest test as (line, name, body)."""
    out = []
    for at, line in enumerate(lines):
        match = JS_TEST.match(line)
        if not match:
            continue
        indent = match.group(1)
        end = next((e for e in range(at + 1, len(lines)) if lines[e].startswith(indent + "})")), len(lines) - 1)
        out.append((at + 1, match.group(3), "\n".join(lines[at + 1:end])))
    return out


CALL = re.compile(r"\b([A-Za-z_]\w*!?)\s*\(")


def shape(body):
    """A test's skeleton: the calls and asserts it makes, in order, with every
    value left out. Two tests with one skeleton set up, act, and check the same
    way, and differ only in what they pass: one table could hold them."""
    calls = CALL.findall(VALUES.sub("V", body))
    return " ".join(calls) if len(calls) >= 3 else ""


def scan_tests(paths, report):
    """Tests per file, and tests in one file that differ only in their values (CS-TEST)."""
    counts = []
    for path in paths:
        reader = test_reader(path)
        if reader is None or not readable(path):
            continue
        lines = Path(path).read_text(encoding="utf-8", errors="replace").split("\n")
        tests = reader(lines)
        if not tests:
            continue
        counts.append((len(tests), path))
        groups = {}
        for line, name, body in tests:
            skeleton = shape(body)
            if skeleton:
                groups.setdefault(skeleton, []).append((line, name))
        for same in groups.values():
            if len(same) >= SAME_SHAPE:
                names = ", ".join(name for _, name in same[:6]) + (", …" if len(same) > 6 else "")
                report["same"].append(f"{path}:{same[0][0]} {len(same)} tests differ only in their values: {names}")
    for n, path in sorted(counts, reverse=True)[:MOST_TESTS]:
        report["tests"].append(f"{path}: {n} tests")


def scan_css(path, report):
    """Colors written by hand, outside the token file."""
    if path.endswith("tokens.css"):
        return
    text = Path(path).read_text(encoding="utf-8", errors="replace")
    for at, line in enumerate(text.split("\n"), 1):
        if COLOR.search(line):
            report["ui"].append(f"{path}:{at} hard-coded color: {line.strip()[:50]}")


def scan_folders(paths, report):
    """Folders past the line, counting a component and its styles as one."""
    folders = {}
    for path in paths:
        if path.endswith(CODE):
            folder, _, name = path.rpartition("/")
            folders.setdefault(folder, set()).add(name.split(".")[0])
    for folder, names in sorted(folders.items()):
        if len(names) > FOLDER_OVER:
            report["folders"].append(f"{folder}: {len(names)} code files")


def scan_names(paths, report):
    """File names the rubric does not allow."""
    for path in paths:
        if Path(path).stem.lower() in NO_NAMES and path.endswith(CODE):
            report["names"].append(path)


def most_changed(paths, report):
    """Code files that changed most lately, where a review pays off most."""
    out = subprocess.check_output(
        [git(), "-c", "core.quotePath=false", "log", f"-{RECENT_COMMITS}", "--name-only", "--format="], text=True, encoding="utf-8"
    )
    wanted = set(paths)
    counts = Counter(line for line in out.splitlines() if line in wanted)
    for path, times in counts.most_common(MOST_CHANGED):
        report["changed"].append(f"{path}: {times} of the last {RECENT_COMMITS} commits")


# The files each section measures, by what it says when a project has none of them.
KINDS = {
    "size": "code files",
    "functions": "code files",
    "comments": "code files",
    "errors": "Rust files",
    "unwinds": "Rust files",
    "ui": ".tsx, .jsx, or .css files",
    "folders": "code files",
    "names": "code files",
    "same": "test files it reads",
    "tests": "test files it reads",
    "changed": "code files",
}


def measured_line(code):
    """The report's first line: the extensions it reads, and how many files of each it measured."""
    counts = Counter(Path(path).suffix for path in code)
    each = ", ".join(f"{ext} {counts[ext]}" for ext in CODE if counts[ext]) or "none"
    return f"Measured {len(code)} code files ({each}), of the extensions it reads: {', '.join(CODE)}.\n"


def main():
    """Write structure.txt in the folder the first argument names, for the paths the second lists, or all."""
    folder = Path(sys.argv[1])
    paths = tracked()
    if len(sys.argv) > 2:
        keep = set(Path(sys.argv[2]).read_text(encoding="utf-8").split())
        paths = [path for path in paths if path in keep]
    code = [path for path in paths if path.endswith(CODE) and readable(path)]
    keys = ["size", "functions", "comments", "errors", "unwinds", "ui", "folders", "names", "same", "tests", "changed"]
    report = {key: [] for key in keys}
    for path in code:
        scan_code(path, report)
    for path in paths:
        if path.endswith(".css") and readable(path):
            scan_css(path, report)
    scan_folders(code, report)
    scan_names(code, report)
    scan_tests(paths, report)
    if code:
        most_changed(code, report)
    present = {
        "code files": bool(code),
        "Rust files": any(path.endswith(".rs") for path in code),
        ".tsx, .jsx, or .css files": any(path.endswith(UI) and readable(path) for path in paths),
        "test files it reads": any(test_reader(path) and readable(path) for path in paths),
    }
    titles = {
        "size": "File size (CS-SIZE, Rust counted above its tests)",
        "functions": "Long functions (CS-FUNC)",
        "comments": "Public functions and classes with no comment (CS-CMT)",
        "errors": "Bare String errors (CS-ERR)",
        "unwinds": "unwrap, expect, and panic outside tests (CS-ERR)",
        "ui": "Inline styles and hard-coded colors (CS-UI)",
        "folders": "Folders past the line (CS-FOLDER)",
        "names": "File names not allowed (CS-NAME, CS-TYPES)",
        "same": "Tests that differ only in their values, one table each (CS-TEST)",
        "tests": "Most tests in one file",
        "changed": "Most changed lately, read these first",
    }
    with open(folder / "structure.txt", "w", encoding="utf-8", newline="\n") as out:
        out.write(measured_line(code) + "\n")
        for key in keys:
            if not present[KINDS[key]]:
                out.write(f"## {titles[key]}: not measured, no {KINDS[key]} in scope\n\n")
                continue
            out.write(f"## {titles[key]}: {len(report[key])}\n")
            for line in report[key]:
                out.write(f"{line}\n")
            out.write("\n")


if __name__ == "__main__":
    main()

"""What the review's scans share: git, the tracked files, what a test file is,
and a Rust file's lines above its tests. structure-scan.py, perf-scan.py, and
ledger_migrate.py import it from beside them, so they read one rule.
"""

import os
import re
import subprocess
import sys

# A file of tests, by its name, in every language the scans read.
TEST_SUFFIXES = (".test.ts", ".test.tsx", ".test.js", ".test.mjs", ".spec.ts", ".spec.tsx", ".spec.js", ".spec.mjs", "_test.py")
# Folders that hold only tests.
TEST_FOLDERS = {"test", "tests", "plugin_tests"}


def git(env=None, windows=os.name == "nt"):
    """git as a program: WF_GIT, which the kit sets to git's full path, else git.
    On Windows a bare name is looked for in the project's folder first, so there
    it is WF_GIT or nothing.
    """
    found = (os.environ if env is None else env).get("WF_GIT")
    if found:
        return found
    if windows:
        raise SystemExit("WF_GIT is not set: run this through npx wf, which finds git on PATH")
    return "git"


def program(name, env=None, windows=os.name == "nt", exists=os.path.isfile):
    """A program to run, such as cargo: its name, or on Windows its full path on
    PATH alone, never the project's folder, which Windows searches first. On
    Windows with none on PATH, it stops rather than run the bare name.
    """
    if not windows:
        return name
    env = os.environ if env is None else env
    folders = [f for f in env.get("PATH", "").split(";") if re.match(r"^[A-Za-z]:[\\/]", f)]
    for folder in folders:
        for ending in (".exe", ".com"):
            found = os.path.join(folder, name + ending)
            if exists(found):
                return found
    raise SystemExit(f"no {name} found on PATH")


def utf8_stdin():
    """Read stdin as UTF-8, as cargo and git write it: on Windows Python reads a
    pipe in the code page, and -I keeps PYTHONUTF8 from changing that."""
    sys.stdin.reconfigure(encoding="utf-8")


def tracked():
    """Every tracked path."""
    # -z: each path as it is, not quoted; UTF-8 whatever the code page, as git writes paths.
    out = subprocess.check_output([git(), "ls-files", "-z"], text=True, encoding="utf-8")
    return [path for path in out.split("\0") if path]


def is_test_file(path):
    """True for a whole file of tests: by its name, or a folder of tests above it."""
    return path.endswith(TEST_SUFFIXES) or bool(TEST_FOLDERS & set(path.split("/")[:-1]))


def before_tests(text):
    """A Rust file's lines above its test module."""
    return re.split(r"#\[cfg\((?:all\()?test", text)[0].split("\n")

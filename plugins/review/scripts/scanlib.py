"""What the review's scans share: git, the tracked files, what a test file is,
and a Rust file's lines above its tests. structure-scan.py, perf-scan.py, and
ledger_migrate.py import it from beside them, so they read one rule.
"""

import os
import re
import subprocess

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

#!/usr/bin/env python3
"""Tests for structure-scan.py and direct-outdated.py, on small fixture trees.

    python3 -I features/review/scripts/scan_test.py
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

# The helpers sit beside the tests, which run with python3 -I too.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from scanlib import git as git_program, program

HERE = Path(__file__).parent
STRUCTURE = HERE / "structure-scan.py"
# What wf scan passes for review.diffExclude ["docs/**", "plugins/*/testdata/fixtures/**"]:
# the kit's own matcher's regular expressions (features/review/lib/scan.mjs excludePatterns).
EXCLUDE = json.dumps(["^docs\\/.*$", "^plugins\\/[^/]*\\/testdata\\/fixtures\\/.*$"])
OUTDATED = HERE / "direct-outdated.py"

# On Windows the scripts run only the git WF_GIT names, as the kit sets it.
if os.name == "nt":
    os.environ.setdefault("WF_GIT", shutil.which("git") or "")


def long_body(lines):
    return "".join(f"    let x{i} = {i};\n" for i in range(lines))


# One file per fact the scan reports, plus files it must leave out.
TREE = {
    "src/big.rs": "fn a() {}\n" * 610,
    "src/near.rs": "fn a() {}\n" * 410,
    "src/long.rs": (
        "/// Said.\npub fn long_one() {\n" + long_body(105) + "}\n"
        "pub fn medium_one() {\n" + long_body(65) + "}\n"
        "fn tiny() {\n    1;\n}\n"
        "#[cfg(test)]\nmod tests {\n" + long_body(700) + "}\n"
    ),
    "src/errors.rs": (
        "/// Said.\npub fn bad() -> Result<(), String> {\n    x.unwrap();\n    Ok(())\n}\n"
    ),
    "web/view.tsx": (
        "export function View() {\n  return <div style={{ color: 1 }} />;\n"
        + "".join(f"  // {i}\n" for i in range(5))
        + "}\n"
    ),
    "web/said.ts": "/** Said. */\nexport function said() {\n  return 1;\n  return 2;\n  return 3;\n}\n",
    "web/view.css": ".a { color: #fff; }\n",
    "web/tokens.css": ":root { --a: #000; }\n",
    "web/utils.ts": "export const a = 1;\n",
    "web/bindings.ts": "export function generated() {\n" + "  1;\n" * 700 + "}\n",
    "docs/page.rs": "fn a() {}\n" * 900,
    "plugins/uplink/testdata/fixtures/x.rs": "fn a() {}\n" * 900,
    # A fixtures folder the project does not list is scanned like any other.
    "tools/testdata/fixtures/y.rs": "fn a() {}\n" * 900,
    "crate/tests/whole.rs": "fn a() {}\n" * 900,
    # Three tests of one shape, which one table could hold, and one that differs.
    "src/dates.rs": (
        "/// Said.\npub fn due(d: u32) -> u32 {\n    d\n}\n"
        "#[cfg(test)]\nmod tests {\n"
        + "".join(f"    #[test]\n    fn case_{n}() {{\n        assert_eq!(due(parse(\"{n}\")), parse(\"{n + 1}\"));\n        check(due({n}));\n    }}\n" for n in range(3))
        + "    #[tokio::test]\n    async fn other() {\n        let x = setup();\n        x.run().await;\n        assert!(x.done());\n    }\n}\n"
    ),
    "web/parts.test.mjs": (
        "import { test } from 'node:test';\n"
        + "".join(f"test('label {n}', () => {{\n  assert.equal(label(make({n})), name('{n}'));\n}});\n" for n in range(4))
    ),
}
for i in range(11):
    TREE[f"many/m{i}.ts"] = "export const a = 1;\n"


def git(root, *args):
    subprocess.run(["git", *args], cwd=root, check=True, capture_output=True)


class StructureScan(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        root = Path(cls.tmp.name) / "repo"
        root.mkdir()
        git(root, "init", "-q")
        git(root, "config", "user.email", "scan@example.test")
        git(root, "config", "user.name", "Scan Test")
        for path, text in TREE.items():
            (root / path).parent.mkdir(parents=True, exist_ok=True)
            (root / path).write_text(text)
        git(root, "add", ".")
        git(root, "commit", "-q", "-m", "one")
        (root / "src/errors.rs").write_text(TREE["src/errors.rs"] + "\n")
        git(root, "commit", "-qam", "two")
        cls.root = root

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def scan(self, keep=None, exclude: str | None = EXCLUDE):
        out = Path(self.tmp.name) / "out"
        out.mkdir(exist_ok=True)
        args = [sys.executable, "-I", str(STRUCTURE), str(out)]
        if keep is not None:
            listed = Path(self.tmp.name) / "keep.txt"
            listed.write_text("\n".join(keep))
            args.append(str(listed))
        env = {key: value for key, value in os.environ.items() if key != "WF_EXCLUDE"}
        if exclude is not None:
            env["WF_EXCLUDE"] = exclude
        subprocess.run(args, cwd=self.root, check=True, capture_output=True, env=env)
        return (out / "structure.txt").read_text()

    def section(self, text, title):
        part = text.split(f"## {title}")[1]
        return part.split("\n## ")[0]

    def test_file_size_over_and_near_with_rust_counted_above_its_tests(self):
        size = self.section(self.scan(), "File size")
        self.assertIn("src/big.rs: 611 lines, over 600", size)
        self.assertIn("src/near.rs: 411 lines, near", size)
        # Its test module would put it over; above the tests it is short.
        self.assertNotIn("src/long.rs", size)

    def test_left_out_paths_and_whole_test_files(self):
        text = self.scan()
        for path in ("docs/page.rs", "plugins/uplink/testdata/fixtures/x.rs", "web/bindings.ts"):
            self.assertNotIn(path, text)
        self.assertIn("tools/testdata/fixtures/y.rs", text)
        # Run by hand, with no WF_EXCLUDE, nothing but the generated file is left out.
        by_hand = self.scan(exclude=None)
        self.assertIn("docs/page.rs", by_hand)
        self.assertNotIn("web/bindings.ts", by_hand)
        # A whole test file is held to the higher line only, with no function
        # facts; it still counts among the most changed.
        self.assertNotIn("crate/tests/whole.rs", text.split("## Most changed")[0])

    def test_tests_of_one_shape_and_the_most_tests_in_a_file(self):
        text = self.scan()
        same = self.section(text, "Tests that differ only in their values")
        self.assertRegex(same, r"src/dates.rs:\d+ 3 tests differ only in their values: case_0, case_1, case_2\n")
        self.assertRegex(same, r"web/parts.test.mjs:2 4 tests differ only in their values: label 0, label 1, label 2, label 3\n")
        self.assertNotIn("other", same)
        most = self.section(text, "Most tests in one file")
        self.assertIn("src/dates.rs: 4 tests", most)
        self.assertIn("web/parts.test.mjs: 4 tests", most)

    def test_long_functions_and_missing_comments(self):
        text = self.scan()
        functions = self.section(text, "Long functions")
        self.assertIn("src/long.rs:2 long_one: 106 lines, over 100", functions)
        self.assertRegex(functions, r"src/long.rs:\d+ medium_one: 66 lines\n")
        comments = self.section(text, "Public functions and classes with no comment")
        self.assertRegex(comments, r"src/long.rs:\d+ medium_one")
        self.assertIn("web/view.tsx:1 View", comments)
        self.assertNotIn("long_one", comments)
        self.assertNotIn("said", comments)
        self.assertNotIn("tiny", comments)

    def test_errors_unwinds_and_ui(self):
        text = self.scan()
        self.assertIn("src/errors.rs:2 returns a bare String error", self.section(text, "Bare String errors"))
        self.assertIn("src/errors.rs:3 x.unwrap();", self.section(text, "unwrap, expect"))
        ui = self.section(text, "Inline styles")
        self.assertIn("web/view.tsx:2 inline style", ui)
        self.assertIn("web/view.css:1 hard-coded color", ui)
        self.assertNotIn("tokens.css", ui)

    def test_folders_names_and_most_changed(self):
        text = self.scan()
        self.assertIn("many: 11 code files", self.section(text, "Folders past the line"))
        self.assertIn("web/utils.ts", self.section(text, "File names not allowed"))
        changed = self.section(text, "Most changed lately")
        self.assertIn("src/errors.rs: 2 of the last 40 commits", changed)

    def test_a_list_keeps_only_those_paths(self):
        text = self.scan(keep=["src/big.rs"])
        self.assertIn("src/big.rs: 611 lines", text)
        self.assertNotIn("src/near.rs", text)
        self.assertNotIn("many:", text)

    def test_the_first_line_counts_each_extension(self):
        first = self.scan().split("\n")[0]
        self.assertRegex(first, r"^Measured \d+ code files \(\.rs \d+, \.ts \d+, \.tsx 1, \.mjs 1\), of the extensions it reads: \.rs, .*, \.py\.$")


def py_body(lines, indent="        "):
    return "".join(f"{indent}x{i} = {i}\n" for i in range(lines))


# A JavaScript and Python project, as the kit is: no Rust, no JSX, no CSS.
JS_PY_TREE = {
    "lib/big.mjs": "export const a = 1;\n" * 610,
    "lib/long.mjs": (
        "/** Said. */\nexport function longOne() {\n" + "  a();\n" * 105 + "}\n"
        "export const arrow = (x) => {\n" + "  b(x);\n" * 65 + "};\n"
        "export const short = (x) => x + 1;\n"
        "function inner() {\n  return 1;\n  return 2;\n  return 3;\n}\n"
    ),
    "lib/old.cjs": "module.exports = 1;\n" * 420,
    "tools/run.py": (
        "import sys\n\n\n"
        "class Runner:\n    def go(self):\n" + py_body(70) + "\n"
        "    def _quiet(self):\n        return 1\n\n\n"
        "def main():\n"
        '    """Said, with a string that runs back to the margin:\n'
        'this line is in it, not the end of main.\n    """\n' + py_body(110, "    ") + "\n\n"
        "# Said above.\n@decorated\ndef helper(a,\n           b):\n" + py_body(5, "    ") + "\n\n"
        'class Said:\n    """A class with a docstring."""\n\n    x = 1\n'
        # Triple quotes inside an ordinary string, a comment, and a docstring of the other kind open no string.
        'QUOTES = re.compile(r\'"""|\\\'\\\'\\\'\')  # and """ here\n\n\n'
        'def after_quotes():\n    """It says \'\'\' inside."""\n' + py_body(65, "    ") + "\n\n"
        "def last_one():\n" + py_body(5, "    ")
    ),
    "tools/run_test.py": (
        "import unittest\n\n\nclass RunTest(unittest.TestCase):\n"
        + "".join(f"    def test_case_{n}(self):\n        self.assertEqual(run(make({n})), name('{n}'))\n        check({n})\n\n" for n in range(3))
    ),
    # One-line heads: each is one line long, and thousands of them cost one pass.
    "tools/small.py": "def f(x): return x\n\nclass E(Exception): pass\n\n" + "def h(): return {'a': 1}\n" * 3000 + "def g(a: dict[str, int] = {'k': 1}) -> int:\n" + py_body(70, "    "),
    "lib/parts.test.mjs": "import { test } from 'node:test';\n" + "".join(f"test('t {n}', () => {{\n  assert.ok(f({n}));\n}});\n" for n in range(2)),
}


class StructureScanJsPython(unittest.TestCase):
    """The scan on a project of .mjs, .cjs, and .py files: each measured, and what it has none of said so."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        root = Path(cls.tmp.name) / "repo"
        root.mkdir()
        git(root, "init", "-q")
        git(root, "config", "user.email", "scan@example.test")
        git(root, "config", "user.name", "Scan Test")
        for path, text in JS_PY_TREE.items():
            (root / path).parent.mkdir(parents=True, exist_ok=True)
            (root / path).write_text(text)
        # A tracked link to a file outside the project, which the scan must not read.
        outside = Path(cls.tmp.name) / "outside.py"
        outside.write_text("def leaked_name():\n" + py_body(700, "    "))
        try:
            os.symlink(outside, root / "tools" / "link_test.py")
            cls.linked = True
        except OSError:
            cls.linked = False
        git(root, "add", ".")
        git(root, "commit", "-q", "-m", "one")
        cls.root = root
        cls.text = cls.scan()

    @classmethod
    def scan(cls, keep=None):
        out = Path(cls.tmp.name) / ("out" if keep is None else "kept")
        out.mkdir(exist_ok=True)
        args = [sys.executable, "-I", str(STRUCTURE), str(out)]
        if keep is not None:
            listed = Path(cls.tmp.name) / "keep.txt"
            listed.write_text("\n".join(keep))
            args.append(str(listed))
        env = {key: value for key, value in os.environ.items() if key != "WF_EXCLUDE"}
        subprocess.run(args, cwd=cls.root, check=True, capture_output=True, env=env)
        return (out / "structure.txt").read_text()

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def section(self, title):
        return self.text.split(f"## {title}")[1].split("\n## ")[0]

    def test_the_first_line_names_what_it_measured(self):
        first = self.text.split("\n")[0]
        self.assertEqual(first, "Measured 7 code files (.mjs 3, .cjs 1, .py 3), of the extensions it reads: .rs, .ts, .tsx, .mts, .cts, .js, .jsx, .mjs, .cjs, .py.")

    def test_sizes_and_long_functions_in_javascript_and_python(self):
        size = self.section("File size")
        self.assertIn("lib/big.mjs: 611 lines, over 600", size)
        self.assertIn("lib/old.cjs: 421 lines, near", size)
        functions = self.section("Long functions")
        self.assertIn("lib/long.mjs:2 longOne: 106 lines, over 100", functions)
        self.assertRegex(functions, r"lib/long.mjs:\d+ arrow: 66 lines\n")
        self.assertNotIn("short", functions)
        self.assertIn("tools/run.py:5 go: 71 lines\n", functions)
        self.assertRegex(functions, r"tools/run.py:\d+ main: 11\d lines, over 100\n")
        self.assertRegex(functions, r"tools/small.py:\d+ g: 71 lines\n")
        self.assertRegex(functions, r"tools/run.py:\d+ after_quotes: 67 lines\n")
        self.assertNotRegex(functions, r"tools/small.py:\d+ [fhE]:")

    def test_python_comments_are_docstrings_or_a_comment_above(self):
        comments = self.section("Public functions and classes with no comment")
        self.assertRegex(comments, r"lib/long.mjs:\d+ arrow\n")
        self.assertIn("tools/run.py:4 Runner\n", comments)
        self.assertIn("tools/run.py:5 go\n", comments)
        self.assertRegex(comments, r"tools/run.py:\d+ last_one\n")
        for said in ("longOne", "main", "helper", "Said", "_quiet", "inner"):
            self.assertNotRegex(comments, rf" {said}\n", said)

    def test_python_tests_of_one_shape(self):
        same = self.section("Tests that differ only in their values")
        self.assertIn("tools/run_test.py:5 3 tests differ only in their values: test_case_0, test_case_1, test_case_2\n", same)
        self.assertIn("tools/run_test.py: 3 tests", self.section("Most tests in one file"))

    def test_a_section_with_no_files_of_its_kind_says_not_measured(self):
        self.assertIn("## Bare String errors (CS-ERR): not measured, no Rust files in scope\n", self.text)
        self.assertIn("## unwrap, expect, and panic outside tests (CS-ERR): not measured, no Rust files in scope\n", self.text)
        self.assertIn("## Inline styles and hard-coded colors (CS-UI): not measured, no .tsx, .jsx, or .css files in scope\n", self.text)
        self.assertIn("## Folders past the line (CS-FOLDER): 0\n", self.text)
        self.assertIn("lib/big.mjs: 1 of the last 40 commits", self.section("Most changed lately"))

    def test_a_link_out_of_the_project_is_not_read(self):
        if not self.linked:
            self.skipTest("this system makes no symbolic links")
        self.assertNotIn("leaked_name", self.text)
        self.assertNotIn("link_test.py", self.text)

    def test_a_scope_with_no_code_measures_nothing(self):
        text = self.scan(keep=["README.md"])
        self.assertTrue(text.startswith("Measured 0 code files (none), "), text)
        self.assertNotRegex(text, r": \d+\n")
        self.assertIn("## File size (CS-SIZE, Rust counted above its tests): not measured, no code files in scope\n", text)


METADATA = {
    "workspace_members": ["app 0.1.0"],
    "packages": [
        {"id": "app 0.1.0", "name": "app", "version": "0.1.0", "source": None},
        {"id": "serde 1.0.1", "name": "serde", "version": "1.0.1", "source": "registry+https://github.com/rust-lang/crates.io-index"},
        {"id": "serde 1.0.9", "name": "serde", "version": "1.0.9", "source": "registry+https://github.com/rust-lang/crates.io-index"},
        {"id": "rand 0.8.5", "name": "rand", "version": "0.8.5", "source": "registry+https://github.com/rust-lang/crates.io-index"},
        {"id": "local 0.1.0", "name": "local", "version": "0.1.0", "source": None},
        {"id": "deep 2.0.0", "name": "deep", "version": "2.0.0", "source": "registry+https://github.com/rust-lang/crates.io-index"},
    ],
    "resolve": {
        "nodes": [
            {"id": "app 0.1.0", "deps": [{"pkg": "serde 1.0.1"}, {"pkg": "rand 0.8.5"}, {"pkg": "local 0.1.0"}]},
            # Only a workspace crate's own deps count: a dep's dep does not.
            {"id": "rand 0.8.5", "deps": [{"pkg": "serde 1.0.9"}, {"pkg": "deep 2.0.0"}]},
        ]
    },
}


class Git(unittest.TestCase):
    def test_git_is_what_wf_git_names_and_on_windows_nothing_else(self):
        self.assertEqual(git_program({"WF_GIT": "C:\\Program Files\\Git\\cmd\\git.exe"}, windows=True), "C:\\Program Files\\Git\\cmd\\git.exe")
        self.assertEqual(git_program({}, windows=False), "git")
        # A bare git on Windows could be a git.exe in the project's folder.
        with self.assertRaises(SystemExit):
            git_program({}, windows=True)

    def test_a_program_on_windows_is_found_on_path_alone_never_by_its_bare_name(self):
        self.assertEqual(program("cargo", {}, windows=False), "cargo")
        env = {"PATH": ".;relative;C:\\Users\\a\\.cargo\\bin"}
        found = program("cargo", env, windows=True, exists=lambda f: f.endswith("cargo.exe"))
        self.assertTrue(found.startswith("C:\\Users\\a\\.cargo\\bin") and found.endswith("cargo.exe"), found)
        with self.assertRaises(SystemExit):
            program("cargo", {"PATH": "."}, windows=True, exists=lambda f: True)


# The stand-in cargo is a script with no ending, which Windows cannot run by name, so there the runner's own cargo would answer.
@unittest.skipIf(os.name == "nt", "Windows runs no stand-in cargo script by name")
class DirectOutdated(unittest.TestCase):
    def run_script(self, answers, failing=()):
        """Run the script with a stand-in cargo that answers `cargo search` from `answers`."""
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        folder = Path(tmp.name)
        bin_dir = folder / "bin"
        bin_dir.mkdir()
        cargo = bin_dir / "cargo"
        cargo.write_text(
            f"#!{sys.executable}\n"
            "import json, sys\n"
            f"answers = {json.dumps(answers)}\n"
            f"failing = {json.dumps(list(failing))}\n"
            "name = sys.argv[2]\n"
            "if name in failing:\n"
            "    print('error: network down', file=sys.stderr)\n"
            "    sys.exit(101)\n"
            "if name in answers:\n"
            "    print(f'{name} = \"{answers[name]}\"    # a crate')\n"
        )
        cargo.chmod(0o755)
        env = {**os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}"}
        result = subprocess.run(
            [sys.executable, "-I", str(OUTDATED), str(folder)],
            input=json.dumps(METADATA), capture_output=True, text=True, env=env,
        )
        report = (folder / "direct-outdated.txt").read_text() if (folder / "direct-outdated.txt").exists() else ""
        return result, report

    def test_lists_only_direct_registry_deps_behind_the_newest(self):
        result, report = self.run_script({"serde": "1.0.9", "rand": "0.8.5"})
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("serde\tlocked 1.0.1\tlatest 1.0.9", report)
        self.assertNotIn("rand", report)
        self.assertNotIn("deep", report)
        self.assertNotIn("local", report)
        self.assertIn("2 direct deps, 1 behind", result.stdout)

    def test_a_crate_search_does_not_find_is_reported_unknown(self):
        result, report = self.run_script({"rand": "0.8.5"})
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("serde\tlocked 1.0.1\tlatest ?", report)

    def test_a_failed_search_is_reported_on_its_own_not_as_behind(self):
        result, report = self.run_script({"rand": "0.8.5"}, failing=["serde"])
        self.assertEqual(result.returncode, 0, result.stderr)
        behind, _, failed = report.partition("# Searches that failed")
        self.assertNotIn("serde", behind)
        self.assertIn("serde\terror: network down", failed)
        self.assertIn("1 not checked: cargo search failed", result.stdout)


if __name__ == "__main__":
    unittest.main()

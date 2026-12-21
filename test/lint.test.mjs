import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { jsFolders, readEslint, readPyright, readRuff, readTsc, TSC_SKIPPED } from "../dev/lint.mjs";

const ROOT = "/kit";

test("tsc's errors are read with their further lines, and the codes TSC_SKIPPED names are only counted", () => {
  const stdout = [
    "shared/a.mjs(3,5): error TS2304: Cannot find name 'x'.",
    "features/b.mjs(10,2): error TS2339: Property 'y' does not exist on type '{}'.",
    "features/b.mjs(11,2): error TS2322: Type 'string' is not assignable to type 'number'.",
    "  Type 'string' is not assignable.",
    "",
  ].join("\n");
  const { findings, skipped } = readTsc({ status: 2, stdout, stderr: "" });
  assert.deepEqual(findings, [{ file: "shared/a.mjs", line: 3, col: 5, rule: "TS2304", code: 2304, message: "Cannot find name 'x'." }]);
  assert.deepEqual([...skipped], [[2339, 1], [2322, 1]]);
  assert.ok(TSC_SKIPPED.has(2339) && !TSC_SKIPPED.has(2304), "an undefined name is reported");
  assert.deepEqual(readTsc({ status: 0, stdout: "", stderr: "" }).findings, [], "a clean run");
});

test("a tool that did not check is an error, never a clean run", () => {
  const rows = [
    // [what it shows, the reader, its result]
    ["tsc failing with no error listed", readTsc, { status: 1, stdout: "error TS5058: The specified path does not exist.\n", stderr: "" }],
    ["tsc stopped by a signal", readTsc, { status: null, stdout: "", stderr: "" }],
    ["tsc exiting past 2", readTsc, { status: 3, stdout: "a.mjs(1,1): error TS2304: Cannot find name 'x'.\n", stderr: "" }],
    ["ESLint's config error", readEslint, { status: 2, stdout: "", stderr: "Oops! Something went wrong!" }],
    ["ESLint with no JSON", readEslint, { status: 1, stdout: "not json", stderr: "" }],
    ["ruff's own error", readRuff, { status: 2, stdout: "", stderr: "ruff failed" }],
    ["pyright's fatal error", readPyright, { status: 3, stdout: "", stderr: "Config file could not be parsed" }],
  ];
  for (const [what, read, result] of rows) assert.throws(() => read(result, ROOT), /did not run|gave no report/, what);
});

test("ESLint's, ruff's, and pyright's reports become one finding per line, with paths from the kit's root", () => {
  const eslint = [{ filePath: "/kit/shared/a.mjs", messages: [{ line: 2, column: 3, ruleId: "no-unused-vars", message: "'x' is unused." }, { line: 1, column: 1, ruleId: null, message: "Parsing error" }] }];
  assert.deepEqual(readEslint({ status: 1, stdout: JSON.stringify(eslint) }, ROOT), [
    { file: "shared/a.mjs", line: 2, col: 3, rule: "no-unused-vars", message: "'x' is unused." },
    { file: "shared/a.mjs", line: 1, col: 1, rule: "parse", message: "Parsing error" },
  ]);
  const ruff = [{ filename: "/kit/features/review/scripts/a.py", location: { row: 4, column: 1 }, code: "F401", message: "`os` imported but unused" }];
  assert.deepEqual(readRuff({ status: 1, stdout: JSON.stringify(ruff) }, ROOT), [{ file: "features/review/scripts/a.py", line: 4, col: 1, rule: "F401", message: "`os` imported but unused" }]);
  const pyright = { generalDiagnostics: [{ file: "/kit/features/review/scripts/a.py", severity: "error", rule: "reportOptionalSubscript", message: "Object of type \"None\"\n  is not subscriptable", range: { start: { line: 0, character: 4 } } }] };
  assert.deepEqual(readPyright({ status: 1, stdout: JSON.stringify(pyright) }, ROOT), [
    { file: "features/review/scripts/a.py", line: 1, col: 5, rule: "reportOptionalSubscript", message: "Object of type \"None\" is not subscriptable" },
  ]);
});

test("ESLint reads the folders tsc's config includes, so both check the same files", () => {
  assert.deepEqual(jsFolders('// a comment\n{ "include": ["../../bin/**/*.mjs", "../../features/**/*.mjs", "../../features/x.mjs"] }'), ["bin", "features"]);
  const config = readFileSync(new URL("../dev/lint/tsconfig.json", import.meta.url), "utf8");
  assert.deepEqual(jsFolders(config), ["bin", "shared", "features", "dev", "test"], "npm test's folders, and the kit's own scripts");
});

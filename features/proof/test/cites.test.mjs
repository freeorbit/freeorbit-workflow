import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { project } from "../../config/lib/config.mjs";
import { codeFiles, namedInCode, testsCiting } from "../lib/cites.mjs";

/** Every path, each citing GM-01.1, as a project gives them. */
const citing = (...paths) => ({ tracked: paths, files: (path) => SAMPLES[/\.\w+$/.exec(path)?.[0]] ?? "# GM-01.1\n" });
/** A whole test that cites it, in the languages whose tests are read one by one. */
const SAMPLES = { ".js": '// GM-01.1\ntest("a code works once", () => {});\n', ".py": "# GM-01.1\ndef test_a_code_works_once():\n    pass\n", ".rs": "#[test]\n// GM-01.1\nfn a_code_works_once() {}\n" };
const COUNTED = ["tests/x.sh", "tests/run", "x.bats", "test_x.sh", "x_spec.lua", "x_test.go", "app/SignInTest.kt", "App/SignInTests.swift", "web/__tests__/form.jsx", "e2e/flow.feature", "src/lib_tests.cpp", "test.sh", "scripts/test-sign-in.sh", "test-sign-in.bash", "app/tests.py", "t/sign-in.t", "t/0001-sign-in.sh", "lib/sign-in.t", "spec/x_spec.rb", "spec/sign_in.rb", "Tests/SignIn.swift", "tests/flow.yaml", "sign_in_test", "bin/test", "web/form.spec.ts"];
const NOT_COUNTED = ["tests/README.md", "tests/fixtures/x.sh", "tests/shot.png", "tests/data.csv", "tests/old.tar.gz", "scripts/check.sh", "src/latest.sh", "src/contest.go", "docs/tests/x.sh", "node_modules/a/tests/x.sh", "openapi-spec.yaml", "api/openapi-spec.json", "design.spec.html", "spec/openapi.yaml", "docs-site/spec/page.html", ".github/workflows/test.yml", "tsconfig.test.json", "src/latest", "app/t/[id]/page.tsx", "Tests/Fixtures/x.sh", "web/__fixtures__/x.test.js", "tests/fixtures/sample.test.js", "tests/fixtures/test_x.py", "crates/a/fixtures/lib.rs"];

test("with any, a test file in any language counts, by its folder or its name; docs, images, archives, fixtures, plain scripts, and descriptions do not", () => {
  const ctx = citing(...COUNTED, ...NOT_COUNTED);
  assert.deepEqual(testsCiting(ctx, ["GM-01.1"], { any: true }).get("GM-01.1").map((each) => each.path), COUNTED);
  for (const path of COUNTED) assert.ok(namedInCode(citing(path), { tests: true, any: true }).has("GM-01.1"), path);
  for (const path of NOT_COUNTED) assert.ok(!namedInCode(citing(path), { tests: true, any: true }).has("GM-01.1"), path);
});

test("without any, only the code the kit knows counts, as a project with a test-data spec is judged", () => {
  const ctx = citing(...COUNTED, ...NOT_COUNTED, "tests/x.py");
  // A fault of an older rule, which a project with a spec is still judged by: a description named as a spec counts.
  const KNOWN = ["tests/flow.yaml", "web/form.spec.ts", "openapi-spec.yaml", "api/openapi-spec.json", "tsconfig.test.json", "web/__fixtures__/x.test.js", "tests/fixtures/sample.test.js", "tests/fixtures/test_x.py", "crates/a/fixtures/lib.rs", "tests/x.py"];
  assert.deepEqual(testsCiting(ctx, ["GM-01.1"]).get("GM-01.1").map((each) => each.path), KNOWN);
  assert.deepEqual([...namedInCode(citing("x.bats", "test.sh", "app/tests.py", "Tests/SignIn.swift", "sign_in_test"), { tests: true })], []);
});

test("with any, a binary file, one past a megabyte, and a link to a folder are left unread, so a large recording stops nothing", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-cites-"));
  const texts = {
    ".workflow/config.json": "{}",
    "tests/ok.sh": "# GM-01.1\n",
    "tests/rec.bin": Buffer.concat([Buffer.from([1, 0, 2]), Buffer.from("GM-01.1")]),
    "tests/late.dat": Buffer.concat([Buffer.from("a".repeat(300)), Buffer.from([0]), Buffer.from("GM-01.1")]),
    "tests/rec.dat": `GM-01.1\n${"a".repeat(1_000_000)}`,
    "data/kept.sh": "true\n",
  };
  for (const [path, text] of Object.entries(texts)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  // Windows lets only some users make a link.
  if (process.platform !== "win32") symlinkSync("../data", join(root, "tests/linked"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  const ctx = project(root);
  const read = [];
  const watched = { ...ctx, files: (path) => (read.push(path), ctx.files(path)) };
  assert.deepEqual(testsCiting(watched, ["GM-01.1"], { any: true }).get("GM-01.1").map((each) => each.path), ["tests/ok.sh"]);
  assert.deepEqual([...new Set(read)].filter((path) => path.startsWith("tests/")), ["tests/late.dat", "tests/ok.sh"], "only one whose first bytes look like text is read whole");
  assert.equal(ctx.size("tests/ok.sh"), 10);
  assert.ok(!codeFiles(ctx).some((path) => path.startsWith("tests/")), "none of them is listed without any");
});

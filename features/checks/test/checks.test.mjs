import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { chosen, line, logName, passed, runChecks, skipReason } from "../lib/checks.mjs";
import { merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";

// No event, as on a laptop, whatever event the CI that runs these tests is on.
const NO_EVENT = {};

test("cargo's and node's test counts are read, and no count is null", () => {
  assert.equal(passed("test result: ok. 3 passed; 0 failed\ntest result: ok. 4 passed; 0 failed\n"), 7);
  assert.equal(passed("ℹ pass 26\nℹ fail 0\n"), 26);
  assert.equal(passed("# pass 5\n"), 5);
  assert.equal(passed("Finished dev"), null);
});

test("the quick run leaves out the slow steps, and a line says what happened", () => {
  const steps = [{ name: "lint", command: "x" }, { name: "rust tests", command: "y", slow: true }];
  assert.deepEqual(chosen(steps, false).map((s) => s.name), ["lint"]);
  assert.equal(chosen(steps, true).length, 2);
  assert.equal(line("build", true, 4, null), "ok   build (4s)");
  assert.equal(line("rust tests", false, 90, 12), "FAIL rust tests (90s, 12 passed)");
  assert.equal(logName("rust tests"), "rust-tests.log");
});

test("wf check runs each step, saves its output, and fails with the failing step's tail", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-check-"));
  const steps = [{ name: "lint", command: "ok" }, { name: "ui tests", command: "bad" }, { name: "slow one", command: "slow", slow: true }];
  const out = [];
  const run = (command) => (command === "bad" ? { status: 1, stdout: "line 1\nboom\n" } : { status: 0, stdout: "ℹ pass 3\n" });
  const code = runChecks(root, merge(DEFAULTS, { check: { steps } }), [], (l) => out.push(l), run);
  assert.equal(code, 1);
  assert.match(out[0], /^ok {3}lint \(\d+s, 3 passed\)$/);
  assert.match(out[1], /^FAIL ui tests/);
  assert.ok(out.includes("line 1\nboom"));
  assert.ok(out.includes("skip slow one: run npx wf check --all at chunk end"));
  assert.equal(out.at(-1), "Failed: ui tests.");
  assert.equal(readFileSync(join(root, ".cache/check/ui-tests.log"), "utf8"), "line 1\nboom\n");
  assert.equal(runChecks(root, merge(DEFAULTS, {}), [], () => {}), 2);
});

test("check logs must stay inside the project", () => {
  const out = [];
  const steps = [{ name: "a", command: "x" }];
  assert.equal(runChecks("/tmp/p", merge(DEFAULTS, { check: { steps, logs: "../elsewhere" } }), [], (l) => out.push(l), () => ({ status: 0 })), 2);
  assert.match(out[0], /not a folder inside the project/);
  assert.equal(runChecks("/tmp/p", merge(DEFAULTS, { check: { steps, logs: "/var/tmp/x" } }), [], () => {}, () => ({ status: 0 })), 2);
});

test("a step with paths runs only when the branch changes a matching file, or with --all", () => {
  const step = { name: "release tests", command: "r", paths: ["scripts/release/**", "release.config.json"] };
  assert.equal(skipReason(step, false, ["scripts/release/check.mjs"]), null);
  assert.equal(skipReason(step, false, ["src/app.ts"]), "no change to scripts/release/**, release.config.json");
  assert.equal(skipReason(step, true, ["src/app.ts"]), null);
  assert.equal(skipReason(step, false, null), null);
  assert.equal(skipReason({ name: "lint", command: "l" }, false, []), null);
  for (const file of [".workflow/config.json", ".github/workflows/check.yml", "package.json", "Cargo.lock"]) assert.equal(skipReason(step, false, ["src/app.ts", file]), null, `${file} sets every step`);
  assert.equal(skipReason(step, false, ["apps/web/package.json"]), "no change to scripts/release/**, release.config.json", "only the root's packages set every step");
});

test("wf check prints a skipped path step as SKIP, and runs it when the base is unknown or a file that sets every step changed", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-check-paths-"));
  const steps = [{ name: "lint", command: "lint" }, { name: "infra", command: "infra", paths: ["infra/**"] }];
  const config = merge(DEFAULTS, { check: { steps } });
  const ran = [];
  const run = (command) => (ran.push(command), { status: 0, stdout: "" });
  const out = [];
  assert.equal(runChecks(root, config, [], (l) => out.push(l), run, () => ["src/a.ts"], NO_EVENT), 0);
  assert.deepEqual(ran, ["lint"]);
  assert.ok(out.includes("SKIP infra: no change to infra/**"));
  ran.length = 0;
  out.length = 0;
  runChecks(root, config, [], (l) => out.push(l), run, () => null, NO_EVENT);
  assert.deepEqual(ran, ["lint", "infra"]);
  assert.ok(out.some((l) => /^infra: runs, since the base main cannot be found/.test(l)));
  ran.length = 0;
  out.length = 0;
  runChecks(root, config, [], (l) => out.push(l), run, () => ["docs/a.md", "pnpm-lock.yaml"], NO_EVENT);
  assert.deepEqual(ran, ["lint", "infra"]);
  assert.ok(out.includes("infra: runs, since pnpm-lock.yaml changed, which can change what every step runs"));
  ran.length = 0;
  let looked = false;
  runChecks(root, config, ["--all"], () => {}, run, () => ((looked = true), []), NO_EVENT);
  assert.deepEqual(ran, ["lint", "infra"]);
  assert.equal(looked, false);
});

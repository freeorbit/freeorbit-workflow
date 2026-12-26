import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const LIMIT = new URL("limit.mjs", import.meta.url).href;

/** Run one test file under both limits, as npm test does, with a test's own at 2 seconds; the run is stopped after 20 seconds, so a limit that does not work fails here. */
function run(code, limitMs) {
  const cwd = mkdtempSync(join(tmpdir(), "wf-limit-"));
  writeFileSync(join(cwd, "it.test.mjs"), code);
  const env = { ...process.env, WF_TEST_FILE_LIMIT_MS: String(limitMs) };
  // Set by the run this test is in; with it, node --test would not start a run of its own.
  delete env.NODE_TEST_CONTEXT;
  return spawnSync(process.execPath, ["--test", `--import=${LIMIT}`, "--test-timeout=2000", "it.test.mjs"], { cwd, env, encoding: "utf8", timeout: 20_000 });
}

test("a file whose failed start left a process open ends at the limit, with its name and the failure", () => {
  const { status, stdout, stderr } = run(
    `import { spawn } from "node:child_process";
    import { before, test } from "node:test";
    before(() => {
      spawn(process.execPath, ["-e", "setTimeout(() => {}, 12000)"], { stdio: "ignore" });
      throw new Error("the other browser did not start");
    });
    test("two browsers", () => {});`,
    // Time for a slow runner to start the file and fail it, and well short of the 12 seconds the open process lasts.
    5000,
  );
  assert.equal(status, 1, stdout + stderr);
  assert.match(stdout + stderr, /it\.test\.mjs did not end in 5 seconds\. Still open: .*ProcessWrap/);
  assert.match(stdout, /the other browser did not start/);
});

test("a file that ends by itself is not held to its limit", () => {
  const { status, stdout, stderr } = run('import { test } from "node:test"; test("quick", () => {});', 60_000);
  assert.equal(status, 0, stdout + stderr);
  assert.doesNotMatch(stdout + stderr, /did not end in/);
});

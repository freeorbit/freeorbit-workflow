import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("a command that deletes or writes files refuses an argument it does not take, and does nothing", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-stray-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify({ project: "P", ai: { tools: ["claude"] }, disk: { leftovers: ["junk"] } }));
  mkdirSync(join(root, "junk"));
  const wf = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL("../bin/wf.mjs", import.meta.url)), ...args], { cwd: root, encoding: "utf8" });
  for (const args of [["disk", "--help"], ["disk", "--dry"], ["docs", "sync", "--check"], ["ai:sync", "--help"], ["ai:check", "-v"]]) {
    const result = wf(...args);
    assert.equal(result.status, 2, args.join(" "));
    assert.match(result.stdout, /is not something this command takes\.\nUsage: wf /, args.join(" "));
  }
  assert.ok(statSync(join(root, "junk")).isDirectory(), "wf disk --help removed nothing");
  assert.match(wf("ai:sync").stdout, /OpenCode is not in ai\.tools/, "a Claude-only project is not told of OpenCode files");
});

test("bin/wf.mjs holds no command, and statically imports only the config (P-7, with the layout test's rule for each commands.mjs)", () => {
  const source = readFileSync(new URL("../bin/wf.mjs", import.meta.url), "utf8");
  const statics = [...source.matchAll(/^import .* from "(\.\.\/[^"]+)";$/gm)].map((m) => m[1]);
  assert.deepEqual(statics, ["../features/config/lib/config.mjs"]);
  assert.match(source, /^const commands = \{\};$/m, "every command is in a features/<id>/commands.mjs");
});

test("CI runs every test file and Python suite npm test runs, on each system", () => {
  // A --test-shard flag after the globs is not read, so CI names the globs itself; a glob that matches nothing passes.
  const script = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts.test;
  const workflow = readFileSync(new URL("../.github/workflows/check.yml", import.meta.url), "utf8");
  const globs = [...script.matchAll(/"([^"]+\.test\.mjs)"/g)].map((m) => m[1]);
  assert.equal(globs.length, 3, "npm test names its globs");
  assert.deepEqual(workflow.match(/^ {2}TEST_FILES: (.+)$/m)?.[1].split(" "), globs);
  const suites = [...script.matchAll(/python3 -I (\S+_test\.py)/g)].map((m) => m[1]);
  assert.ok(suites.length >= 3, "npm test runs the Python suites");
  for (const run of ["python3 -I", "py -3 -I"]) for (const suite of suites) assert.ok(workflow.includes(`run: ${run} ${suite}`), `CI runs ${run} ${suite}`);
  assert.equal(workflow.split("run: python3 -I features/review/scripts/ledger_test.py").length - 1, 2, "on Linux and on macOS");
});

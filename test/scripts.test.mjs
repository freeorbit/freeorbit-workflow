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

test("CI's lint job fails on a finding, as dev/lint.mjs's exit code 1 says, not only on a tool that cannot run", () => {
  const workflow = readFileSync(new URL("../.github/workflows/check.yml", import.meta.url), "utf8");
  const job = /^  lint:\n([\s\S]*?)(?=^  [\w-]+:\n|(?![\s\S]))/m.exec(workflow)?.[1];
  assert.ok(job, "check.yml has a lint job");
  assert.deepEqual([...job.matchAll(/^\s+- run: (.*)$/gm)].map((m) => m[1]), ["node dev/lint.mjs"]);
  assert.doesNotMatch(job, /continue-on-error/);
});

test("each CI job runs npm test's files and Python suites, with its flags and time limits", () => {
  // CI names them itself, since a flag after npm test's globs is read as one more glob; a glob that matches nothing passes.
  const script = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts.test;
  const workflow = readFileSync(new URL("../.github/workflows/check.yml", import.meta.url), "utf8");
  const globs = [...script.matchAll(/"[^"]+\.test\.mjs"/g)].map((m) => m[0]).join(" ");
  const runs = [...workflow.matchAll(/node --test (?:--\S+ )*(.+?) \|\|/g)].map((m) => m[1]);
  // Each run's temp folders go in one folder test/temp.mjs makes and removes, so a run leaves nothing in the system's temp.
  const scripts = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts;
  for (const name of ["test", "test:windows"]) assert.match(scripts[name], /^node --test --test-global-setup=test\/temp\.mjs /, `npm run ${name}`);
  // The same flags too, the time limits among them; CI adds only how many files run at once.
  const flags = (command) => /node --test ((?:--\S+ )*)/.exec(command)[1].trim().split(" ").filter((flag) => !flag.startsWith("--test-concurrency="));
  assert.deepEqual(flags(scripts["test:windows"]), flags(scripts.test));
  for (const limit of [/^--import=\.\/test\/limit\.mjs$/, /^--test-timeout=\d+$/]) assert.ok(flags(scripts.test).some((flag) => limit.test(flag)), `npm test has ${limit}`);
  const jobs = [...workflow.matchAll(/node --test (?:--\S+ )+/g)].map((m) => flags(m[0]));
  assert.deepEqual(jobs, Array(3).fill(flags(scripts.test)), "each CI job's flags");
  assert.deepEqual(runs, [globs, globs, globs], "the check, macos, and windows jobs");
  const suites = [...script.matchAll(/python3 -I (\S+_test\.py)/g)].map((m) => m[1]);
  assert.ok(suites.length >= 3, "npm test runs the Python suites");
  for (const suite of suites) {
    assert.equal(workflow.split(`python3 -I ${suite}`).length - 1, 2, `${suite} on Linux and macOS`);
    assert.equal(workflow.split(`py -3 -I ${suite}`).length - 1, 1, `${suite} on Windows`);
  }
});

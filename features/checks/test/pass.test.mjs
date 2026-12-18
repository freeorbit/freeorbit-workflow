// A step's pass, remembered: wf check does not run a step with paths again
// while the inputs it passed with hold, never in CI or with --fresh; and
// --slow, which runs the slow steps but keeps the paths rule.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { groupProblems, prSteps, runsAll, runsSlow } from "../lib/checkgroups.mjs";
import { fileHash, inputsHash, keepPass, PASSES_FILE, projectFiles, readPasses, salt } from "../lib/checkpass.mjs";
import { inCI, parseArgs, runChecks, withCI } from "../lib/checks.mjs";
import { merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";

// No CI and no event, as on a laptop, whatever the CI that runs these tests sets.
const LAPTOP = {};

/** A git project holding `files`, each path to its text. */
function project(files = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-pass-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  for (const [file, text] of Object.entries(files)) put(root, file, text);
  return root;
}

function put(root, file, text) {
  mkdirSync(join(root, file, ".."), { recursive: true });
  writeFileSync(join(root, file), text);
}

const STEPS = [
  { name: "lint", command: "lint" },
  { name: "infra", command: "infra", paths: ["infra/**"] },
];
const configOf = (steps = STEPS) => merge(DEFAULTS, { check: { steps } });

/** A runner that records each command, and fails the ones in `failing`. */
function runner(failing = []) {
  const ran = [];
  const run = (command) => (ran.push(command), { status: failing.includes(command) ? 1 : 0, stdout: "" });
  return { ran, run };
}

const CHANGED = () => ["infra/main.tf"];

test("a step with paths that passed is not run again while its inputs hold, and runs when one changes", () => {
  const root = project({ "infra/main.tf": "a\n", "src/app.ts": "x\n" });
  const { ran, run } = runner();
  const out = [];
  assert.equal(runChecks(root, configOf(), [], () => {}, run, CHANGED, LAPTOP), 0);
  assert.deepEqual(ran, ["lint", "infra"]);
  ran.length = 0;
  assert.equal(runChecks(root, configOf(), [], (l) => out.push(l), run, CHANGED, LAPTOP), 0);
  assert.deepEqual(ran, ["lint"], "a step with no paths always runs");
  assert.ok(out.includes("ok   infra (passed before with these inputs; --fresh runs it)"));
  // A file outside its paths leaves the pass as it was.
  put(root, "src/app.ts", "y\n");
  ran.length = 0;
  runChecks(root, configOf(), [], () => {}, run, CHANGED, LAPTOP);
  assert.deepEqual(ran, ["lint"]);
  // One inside them, or a new one there, runs it again.
  put(root, "infra/main.tf", "b\n");
  ran.length = 0;
  runChecks(root, configOf(), [], () => {}, run, CHANGED, LAPTOP);
  assert.deepEqual(ran, ["lint", "infra"]);
  put(root, "infra/extra.tf", "c\n");
  ran.length = 0;
  runChecks(root, configOf(), [], () => {}, run, CHANGED, LAPTOP);
  assert.deepEqual(ran, ["lint", "infra"]);
  // A file that sets every step runs it again too.
  put(root, "package.json", "{}\n");
  ran.length = 0;
  runChecks(root, configOf(), [], () => {}, run, CHANGED, LAPTOP);
  assert.deepEqual(ran, ["lint", "infra"]);
});

test("--all reuses a pass, as wf done's gate does after the chunk end's full check", () => {
  const root = project({ "infra/main.tf": "a\n" });
  const { ran, run } = runner();
  runChecks(root, configOf(), ["--all"], () => {}, run, CHANGED, LAPTOP);
  ran.length = 0;
  runChecks(root, configOf(), ["--all"], () => {}, run, CHANGED, LAPTOP);
  assert.deepEqual(ran, ["lint"]);
});

test("--fresh, WF_CHECK_FRESH=1, and CI each run the step, and CI keeps no pass", () => {
  const root = project({ "infra/main.tf": "a\n" });
  const { ran, run } = runner();
  runChecks(root, configOf(), [], () => {}, run, CHANGED, LAPTOP);
  for (const [args, env] of [[["--fresh"], LAPTOP], [[], { WF_CHECK_FRESH: "1" }], [[], { WF_CHECK_FRESH: "true" }], [[], { CI: "true" }], [[], { CI: "1" }], [[], { JENKINS_URL: "http://ci.example.test/" }], [[], { TF_BUILD: "True" }]]) {
    ran.length = 0;
    runChecks(root, configOf(), args, () => {}, run, CHANGED, env);
    assert.deepEqual(ran, ["lint", "infra"], JSON.stringify({ args, env }));
  }
  const fresh = project({ "infra/main.tf": "a\n" });
  runChecks(fresh, configOf(), [], () => {}, run, CHANGED, { CI: "true" });
  assert.equal(existsSync(join(fresh, ".cache/check", PASSES_FILE)), false);
  assert.equal(inCI({ CI: "false" }), false);
  assert.equal(inCI({ CI: "0" }), false);
  // One meaning of CI for the whole command: CI=1 streams too.
  assert.deepEqual(withCI([], { CI: "1" }), ["--stream"]);
});

test("a failure drops the pass, and a step that changes its own inputs keeps none", () => {
  const root = project({ "infra/main.tf": "a\n" });
  const ok = runner();
  runChecks(root, configOf(), [], () => {}, ok.run, CHANGED, LAPTOP);
  assert.ok(readPasses(join(root, ".cache/check")).infra);
  // A fresh pass is kept, for the next run to reuse.
  writeFileSync(join(root, ".cache/check", PASSES_FILE), "{}\n");
  runChecks(root, configOf(), ["--fresh"], () => {}, ok.run, CHANGED, LAPTOP);
  assert.ok(readPasses(join(root, ".cache/check")).infra);
  const bad = runner(["infra"]);
  // --fresh runs it, and its failure forgets the pass it had.
  assert.equal(runChecks(root, configOf(), ["--fresh"], () => {}, bad.run, CHANGED, LAPTOP), 1);
  assert.equal(readPasses(join(root, ".cache/check")).infra, undefined);
  const writing = (command) => {
    if (command === "infra") put(root, "infra/generated.tf", `${Date.now()}\n`);
    return { status: 0, stdout: "" };
  };
  runChecks(root, configOf(), [], () => {}, writing, CHANGED, LAPTOP);
  assert.equal(readPasses(join(root, ".cache/check")).infra, undefined);
});

test("a reused pass keeps the step's last time, and a project git cannot list runs every step", () => {
  const root = project({ "infra/main.tf": "a\n" });
  const { ran, run } = runner();
  runChecks(root, configOf(), [], () => {}, run, CHANGED, LAPTOP);
  const times = join(root, ".cache/check/times.json");
  writeFileSync(times, '{ "infra": 40 }\n');
  runChecks(root, configOf(), [], () => {}, run, CHANGED, LAPTOP);
  assert.equal(JSON.parse(readFileSync(times, "utf8")).infra, 40);
  const plain = mkdtempSync(join(tmpdir(), "wf-pass-nogit-"));
  assert.equal(projectFiles(plain), null);
  ran.length = 0;
  runChecks(plain, configOf(), [], () => {}, run, CHANGED, LAPTOP);
  runChecks(plain, configOf(), [], () => {}, run, CHANGED, LAPTOP);
  assert.deepEqual(ran, ["lint", "infra", "lint", "infra"]);
});

test("the hash covers the command, the paths, the salt, and each matching file's path and bytes", () => {
  const root = project({ "infra/a.tf": "a\n", "src/b.ts": "b\n" });
  const files = projectFiles(root);
  const step = { name: "infra", command: "infra", paths: ["infra/**"] };
  const hash = inputsHash(root, step, files, "s");
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(inputsHash(root, step, files, "s"), hash);
  assert.notEqual(inputsHash(root, { ...step, command: "infra --deep" }, files, "s"), hash);
  assert.notEqual(inputsHash(root, { ...step, paths: ["infra/**", "src/**"] }, files, "s"), hash);
  assert.notEqual(inputsHash(root, step, files, "t"), hash);
  // A file in the index but gone from the disk counts as gone, not as an error.
  assert.notEqual(inputsHash(root, step, [...files, "infra/gone.tf"], "s"), hash);
  // A pass file that is not one wf check wrote is read as none.
  const logs = join(root, "logs");
  mkdirSync(logs);
  writeFileSync(join(logs, PASSES_FILE), '{ "infra": "yes", "lint": ["x"] }\n');
  assert.deepEqual(readPasses(logs), {});
});

test("--slow runs the slow steps but skips a step with paths the branch did not touch, and runs every step in CI outside a pull request", () => {
  const steps = [...STEPS, { name: "e2e", command: "e2e", slow: true, paths: ["web/**"] }, { name: "deep", command: "deep", slow: true }];
  const root = project({ "infra/main.tf": "a\n" });
  const { ran, run } = runner();
  const out = [];
  assert.equal(runChecks(root, configOf(steps), ["--slow"], (l) => out.push(l), run, () => ["src/a.ts"], LAPTOP), 0);
  assert.deepEqual(ran, ["lint", "deep"]);
  assert.ok(out.includes("SKIP infra: no change to infra/**"));
  assert.ok(out.includes("SKIP e2e: no change to web/**"));
  assert.ok(!out.some((l) => l.startsWith("skip ")), "no hint to run the slow steps, which ran");
  assert.equal(out.at(-1), "Checks passed, the slow ones too.");
  ran.length = 0;
  out.length = 0;
  let looked = false;
  runChecks(root, configOf(steps), ["--slow"], (l) => out.push(l), run, () => ((looked = true), []), { CI: "true", GITHUB_EVENT_NAME: "workflow_dispatch" });
  assert.deepEqual(ran, ["lint", "infra", "e2e", "deep"]);
  assert.equal(looked, false);
  assert.ok(out.includes("infra: runs, since --slow in CI outside a pull request runs every step"));
  ran.length = 0;
  runChecks(root, configOf(steps), ["--slow"], () => {}, run, () => ["web/a.ts"], { CI: "true", GITHUB_EVENT_NAME: "pull_request" });
  assert.deepEqual(ran, ["lint", "e2e", "deep"]);
  // --all still runs every step, whatever changed.
  ran.length = 0;
  runChecks(root, configOf(steps), ["--all", "--fresh"], () => {}, run, () => [], LAPTOP);
  assert.deepEqual(ran, ["lint", "infra", "e2e", "deep"]);
});

test("the check workflow takes wf check --slow, which runs the slow steps on a pull request and still skips by paths", () => {
  const steps = [{ name: "web", command: "w", group: "web", paths: ["web/**"] }, { name: "e2e", command: "e", group: "e2e", slow: true, paths: ["web/**"] }];
  assert.equal(runsSlow("npx wf check --slow"), true);
  assert.equal(runsAll("npx wf check --slow"), false);
  assert.equal(runsSlow("npx wf check --all"), true);
  assert.equal(runsSlow("npx wf check"), false);
  assert.deepEqual(prSteps(steps, "npx wf check --slow").map((step) => step.name), ["web", "e2e"]);
  const config = (command) => merge(DEFAULTS, { check: { steps }, github: { checkWorkflow: true, check: { command } } });
  assert.deepEqual(groupProblems(config("npx wf check --slow")), []);
  assert.ok(groupProblems(config("npx wf check")).some((problem) => /check group e2e holds only slow steps/.test(problem)));
  assert.ok(groupProblems(config("npx wf check --slow --fresh")).some((problem) => /cannot run one group/.test(problem)));
});

test("a file git ignores is not an input, a reused step says only that it passed, and --all with --slow is refused", () => {
  const root = project({ ".gitignore": "infra/*.log\n", "infra/main.tf": "a\n" });
  const { ran, run } = runner();
  const changed = () => ["infra/main.tf", "package.json"];
  runChecks(root, configOf(), [], () => {}, run, changed, LAPTOP);
  put(root, "infra/run.log", "noise\n");
  ran.length = 0;
  const out = [];
  runChecks(root, configOf(), [], (l) => out.push(l), run, changed, LAPTOP);
  assert.deepEqual(ran, ["lint"]);
  assert.ok(!out.some((l) => l.startsWith("infra: runs")), "no line says it runs before it is found to have passed");
  assert.match(parseArgs(["--all", "--slow"]).problem, /do not go together/);
});

test("a file is hashed whole, however large, and one that is gone or a folder is named so", () => {
  const root = project();
  const big = Buffer.alloc(3 * (1 << 20) + 5, 1);
  writeFileSync(join(root, "big.bin"), big);
  const first = fileHash(join(root, "big.bin"));
  big[big.length - 1] = 2;
  writeFileSync(join(root, "big.bin"), big);
  assert.notEqual(fileHash(join(root, "big.bin")), first, "a change past the first piece is seen");
  assert.equal(fileHash(join(root, "missing.bin")), "gone");
  mkdirSync(join(root, "sub"));
  assert.equal(fileHash(join(root, "sub")), null, "a folder's files are not listed, so it cannot be hashed");
  assert.match(salt(), new RegExp(`^freeorbit-workflow \\d+\\.\\d+\\.\\d+; node ${process.version.replaceAll(".", "\\.")}; ${process.platform} ${process.arch}$`));
});

test("two runs at once keep each other's passes", () => {
  const logs = mkdtempSync(join(tmpdir(), "wf-pass-logs-"));
  keepPass(logs, "a", "1".repeat(64));
  keepPass(logs, "b", "2".repeat(64));
  keepPass(logs, "a", null);
  assert.deepEqual(readPasses(logs), { b: "2".repeat(64) });
});

test("a link's target and a file's execute bit are inputs, and a linked folder keeps no pass", { skip: process.platform === "win32" && "links and execute bits need a Unix file system" }, () => {
  const root = project({ "infra/run.sh": "echo\n", "infra/a.txt": "same\n", "infra/b.txt": "same\n" });
  const step = { name: "infra", command: "infra", paths: ["infra/**"] };
  const hash = () => inputsHash(root, step, projectFiles(root), "s");
  const first = hash();
  chmodSync(join(root, "infra/run.sh"), 0o755);
  assert.notEqual(hash(), first);
  symlinkSync("a.txt", join(root, "infra/to.txt"));
  const linked = hash();
  execFileSync("git", ["-C", root, "add", "-A"]);
  execFileSync("rm", [join(root, "infra/to.txt")]);
  symlinkSync("b.txt", join(root, "infra/to.txt"));
  assert.notEqual(hash(), linked, "the same bytes through another link");
  const outside = mkdtempSync(join(tmpdir(), "wf-pass-out-"));
  symlinkSync(outside, join(root, "infra/mods"));
  assert.equal(hash(), null);
  const { ran, run } = runner();
  runChecks(root, configOf(), [], () => {}, run, CHANGED, LAPTOP);
  runChecks(root, configOf(), [], () => {}, run, CHANGED, LAPTOP);
  assert.deepEqual(ran, ["lint", "infra", "lint", "infra"]);
});

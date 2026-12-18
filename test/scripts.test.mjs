import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { chosen, line, logName, passed, runChecks, skipReason } from "../lib/checks.mjs";
import { merge } from "../lib/config/config.mjs";
import { DEFAULTS } from "../lib/config/defaults.mjs";
import { shell } from "../shared/shell.mjs";
import { chained, hooksLine, HOOKS_PATH, install, isProtected, nameProblem, pushProblems, runHook, scopesOf, shim } from "../lib/setup/hooks.mjs";
import { report, runTools, toolRows } from "../lib/setup/tools.mjs";

const config = merge(DEFAULTS, { scopes: ["app", "release", "workflow"], areas: [{ id: "uplink", prefix: "GM", docs: "docs/plugins/uplink" }] });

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

const TABLE = [
  "| Tool | What it is for | Need | Runs on | Without it |",
  "| --- | --- | --- | --- | --- |",
  "| `cargo` | Builds it. | required | all | Nothing builds. |",
  "| `gh` | Pull requests. | optional | all | Use the website. |",
  "| `Xvfb` | A hidden display. | optional | linux | The window shows. |",
  "",
  "| Tool | What it is for | Need | Runs on | Without it |",
  "| --- | --- | --- | --- | --- |",
  "| `gh` | Again. | optional | all | Use the website. |",
].join("\n");

test("every table's tools are read once, and only a required tool fails", () => {
  const rows = toolRows(TABLE);
  assert.deepEqual(rows.map((row) => row.name), ["cargo", "gh", "Xvfb"]);
  assert.equal(report(rows, (name) => name === "cargo", "linux").failed, false);
  assert.equal(report(rows, () => false, "linux").failed, true);
  assert.deepEqual(report(rows, (name) => name !== "Xvfb", "darwin").lines, []);
  assert.equal(hooksLine(HOOKS_PATH), "");
  assert.match(hooksLine(""), /npx wf hooks install/);
});

test("the base and release lines are protected, and a branch is a scope and a hyphenated slug", () => {
  assert.deepEqual(scopesOf(config), ["app", "release", "workflow", "uplink"]);
  assert.equal(isProtected("main", config), true);
  assert.equal(isProtected("release/0.2", config), true);
  assert.equal(isProtected("release/feed-notes", config), false);
  assert.equal(isProtected("mainline", config), false);
  assert.equal(nameProblem("uplink/chunk-21-scan", config), "");
  assert.match(nameProblem("downlink-frames", config), /not <scope>\/<slug>/);
  assert.match(nameProblem("claude/fix", config), /not a scope/);
  assert.match(nameProblem("app/Fix_Thing", config), /lowercase/);
  assert.match(nameProblem(`app/${"a".repeat(41)}`, config), /longer than 40/);
});

test("a push to the base is refused, a tag push is not, and a commit on the base is refused", () => {
  const sha = "0".repeat(40);
  const lines = [`refs/heads/main ${sha} refs/heads/main ${sha}`, `refs/tags/v0.2.0 ${sha} refs/tags/v0.2.0 ${sha}`, `refs/heads/x ${sha} refs/heads/workflow/rules ${sha}`, `refs/heads/y ${sha} refs/heads/temp ${sha}`];
  const problems = pushProblems(lines, config);
  assert.equal(problems.length, 2);
  assert.match(problems[0], /main takes changes only through a pull request/);
  assert.equal(runHook("/nowhere", config, "pre-commit", { branch: "main" }).code, 1);
  assert.equal(runHook("/nowhere", config, "pre-commit", { branch: "app/x" }).code, 0);
  assert.equal(runHook("/nowhere", config, "pre-push", { input: lines.join("\n") }).lines.length, 3);
});

test("with branches.pattern, a branch matches it whole, and its scope and slug groups keep their rules", () => {
  const own = merge(config, { branches: { pattern: "^(?<user>[a-z]+)/(?<ref>RUM-\\d+|\\d{9,12})-(?<slug>[a-z0-9-]+)$" } });
  assert.equal(nameProblem("sumneet/2929080561-home-page", own), "");
  assert.equal(nameProblem("tom/RUM-699-board", own), "");
  assert.equal(nameProblem("main", own), "");
  assert.match(nameProblem("app/home-page", own), /does not match branches\.pattern/);
  assert.match(nameProblem(`tom/2929080561-${"a".repeat(41)}`, own), /longer than 40/);
  assert.match(nameProblem("tom/2929080561-Home", own), /does not match/);
  const scoped = merge(config, { branches: { pattern: "^(?<scope>[a-z]+)/(?<slug>.+)$" } });
  assert.match(nameProblem("claude/fix", scoped), /not a scope/);
  assert.match(nameProblem("app/Fix_Thing", scoped), /lowercase/);
  assert.match(runHook("/nowhere", own, "pre-commit", { branch: "main" }).lines[0], /Start a branch named as branches\.pattern says/);
});

test("hooks.chain runs the project's runner after the kit's check passes, with git's arguments and stdin, and never after a refusal", { skip: process.platform === "win32" && "Windows runs only a runner found on PATH, which this runner is not; the next tests cover that lookup" }, () => {
  const sha = "0".repeat(40);
  const push = `refs/heads/app/x ${sha} refs/heads/app/x ${sha}\n`;
  const calls = [];
  const run = (file, args, stdin) => {
    calls.push([file, args, stdin]);
    return { status: 0 };
  };
  const preCommit = merge(config, { hooks: { chain: "pre-commit" } });
  assert.equal(runHook("/nowhere", preCommit, "pre-push", { input: push, args: ["origin", "git@x:y.git"], run }).code, 0);
  const [file, args, stdin] = calls.pop();
  assert.equal(file, "pre-commit");
  assert.deepEqual(args.slice(0, 3), ["hook-impl", "--config=.pre-commit-config.yaml", "--hook-type=pre-push"]);
  assert.deepEqual(args.slice(-3), ["--", "origin", "git@x:y.git"]);
  assert.equal(stdin, push);
  // A refused push never reaches the runner.
  assert.equal(runHook("/nowhere", preCommit, "pre-push", { input: `refs/heads/main ${sha} refs/heads/main ${sha}\n`, run }).code, 1);
  assert.equal(calls.length, 0);
  // The runner's failure is the hook's, and a runner that is not installed says so.
  assert.deepEqual(runHook("/nowhere", preCommit, "pre-commit", { branch: "app/x", run: () => ({ status: 3 }) }), { code: 3, lines: ["hooks.chain: pre-commit stopped the pre-commit."] });
  assert.match(runHook("/nowhere", preCommit, "pre-commit", { branch: "app/x", run: () => ({ status: null, error: { code: "ENOENT" } }) }).lines[0], /not installed here/);
  assert.deepEqual(chained("/r", merge(config, { hooks: { chain: "lefthook" } }), "pre-commit"), ["lefthook", ["run", "pre-commit"]]);
  // A folder runs its script for the hook: as itself when executable, through sh when not, and nothing when it has none.
  const root = mkdtempSync(join(tmpdir(), "wf chain "));
  mkdirSync(join(root, ".husky"));
  writeFileSync(join(root, ".husky", "pre-commit"), "exit 0\n");
  const husky = merge(config, { hooks: { chain: ".husky" } });
  // An execute bit is Linux's and macOS's; Windows has none to read or set, so the file is run either way there.
  if (process.platform !== "win32") {
    assert.deepEqual(chained(root, husky, "pre-commit", [], "", "linux"), ["sh", ["-e", join(root, ".husky", "pre-commit")]]);
    chmodSync(join(root, ".husky", "pre-commit"), 0o755);
    assert.deepEqual(chained(root, husky, "pre-commit", [], "", "linux"), [join(root, ".husky", "pre-commit"), []]);
  }
  assert.equal(chained(root, husky, "pre-push"), null);
  // On Windows a script with no #! line, as husky v9 writes them, is read by sh; one with a #! line runs by it, as git runs a hook there.
  assert.deepEqual(chained(root, husky, "pre-commit", ["x"], "", "win32")[1], ["-e", join(root, ".husky", "pre-commit"), "x"]);
  const withShebang = readFileSync(join(root, ".husky", "pre-commit"), "utf8");
  writeFileSync(join(root, ".husky", "pre-commit"), `#!/bin/sh\n${withShebang}`);
  assert.deepEqual(chained(root, husky, "pre-commit", ["x"], "", "win32")[1], ["-c", '"$0" "$@"', join(root, ".husky", "pre-commit"), "x"]);
  assert.equal(chained(root, config, "pre-commit"), null);
  // A chained folder that is not there stops the hook, so a typo cannot turn the project's checks off.
  assert.deepEqual(runHook(root, merge(config, { hooks: { chain: ".huskey" } }), "pre-commit", { branch: "app/x", run }), { code: 1, lines: ["hooks.chain names .huskey, which is not in the project. Fix the name, or empty hooks.chain."] });
});

test("install writes runnable shims and points the clone at them", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-hooks-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  install(root);
  assert.equal(execFileSync("git", ["config", "core.hooksPath"], { cwd: root, encoding: "utf8" }).trim(), HOOKS_PATH);
  assert.equal(readFileSync(join(root, HOOKS_PATH, "pre-push"), "utf8"), shim("pre-push"));
  // Windows has no execute bit; git runs a hook there through its own sh.
  if (process.platform !== "win32") assert.ok(statSync(join(root, HOOKS_PATH, "pre-commit")).mode & 0o100);
  assert.match(shim("pre-commit"), /exec "\$wf" hooks pre-commit/);
  assert.deepEqual(install(mkdtempSync(join(tmpdir(), "wf-nogit-")), () => { throw new Error("not a repo"); }), ["not a git clone: hooks not installed"]);
});

test("the shim runs the project's own wf from a path with spaces, and fails closed without it", () => {
  const root = mkdtempSync(join(tmpdir(), "wf shim "));
  execFileSync("git", ["init", "-q"], { cwd: root });
  install(root);
  const hook = join(root, HOOKS_PATH, "pre-commit");
  // git runs a hook itself on Linux and macOS, and through Git for Windows' sh on Windows.
  const runHookFile = () => (process.platform === "win32" ? spawnSync(shell(), [hook], { cwd: root, encoding: "utf8" }) : spawnSync(hook, { cwd: root, encoding: "utf8" }));
  const missing = runHookFile();
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /the workflow kit is not installed/);
  mkdirSync(join(root, "node_modules/.bin"), { recursive: true });
  const bin = join(root, "node_modules/.bin/wf");
  writeFileSync(bin, '#!/bin/sh\necho "ran $*"\nexit 3\n');
  chmodSync(bin, 0o755);
  const ran = runHookFile();
  assert.equal(ran.stdout, "ran hooks pre-commit\n");
  assert.equal(ran.status, 3);
});

test("a hooks path git will not set leaves the hooks off without failing the install", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-hooks-ro-"));
  const git = (args) => {
    if (args[0] === "config") throw new Error("could not lock config file");
    return "";
  };
  assert.match(install(root, git).at(-1), /core.hooksPath could not be set: hooks are off/);
});

test("a bad protected pattern names itself", () => {
  assert.throws(() => isProtected("main", merge(DEFAULTS, { branches: { protected: ["release/("] } })), /branches.protected has "release\/\(", which is not a valid pattern/);
});

test("wf tools fails with no list, and with a list that yields no tools", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-tools-"));
  const out = [];
  assert.equal(runTools(root, merge(DEFAULTS, {}), (l) => out.push(l)), 1);
  assert.match(out[0], /tools.md is missing/);
  mkdirSync(join(root, "docs/workflow"), { recursive: true });
  writeFileSync(join(root, "docs/workflow/tools.md"), "# Tools\n\n| Tool | Use |\n| --- | --- |\n| node | x |\n");
  assert.equal(runTools(root, merge(DEFAULTS, {}), (l) => out.push(l)), 1);
  assert.match(out.at(-1), /no tools found/);
});

test("check logs must stay inside the project", () => {
  const out = [];
  const steps = [{ name: "a", command: "x" }];
  assert.equal(runChecks("/tmp/p", merge(DEFAULTS, { check: { steps, logs: "../elsewhere" } }), [], (l) => out.push(l), () => ({ status: 0 })), 2);
  assert.match(out[0], /not a folder inside the project/);
  assert.equal(runChecks("/tmp/p", merge(DEFAULTS, { check: { steps, logs: "/var/tmp/x" } }), [], () => {}, () => ({ status: 0 })), 2);
});

test("wf hooks with an unknown hook prints its usage and exits 2", () => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("../bin/wf.mjs", import.meta.url)), "hooks", "post-merge"], { encoding: "utf8" });
  assert.equal(result.status, 2);
  assert.match(result.stdout, /Usage: wf hooks <install \| pre-commit \| pre-push>/);
});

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

// No event, as on a laptop, whatever event the CI that runs these tests is on.
const NO_EVENT = {};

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

test("wf loads only the config statically, and each command imports its own modules when it runs (P-7)", () => {
  const source = readFileSync(new URL("../bin/wf.mjs", import.meta.url), "utf8");
  const statics = [...source.matchAll(/^import .* from "(\.\.\/lib\/[^"]+)";$/gm)].map((m) => m[1]);
  assert.deepEqual(statics, ["../lib/config/config.mjs"]);
});

test("wf tools finds the browser as the kit runs it: Chrome under another name, or design.browser", async () => {
  const { toolFinder } = await import("../lib/setup/tools.mjs");
  const plain = merge(DEFAULTS, {});
  // Linux's names; windows.test.mjs has Windows' lookups.
  assert.equal(toolFinder(plain, (name) => name === "google-chrome", "linux")("chromium"), true, "Chrome counts");
  assert.equal(toolFinder(plain, (name) => name === "chromium-browser", "linux")("chromium"), true, "Ubuntu's name counts");
  assert.equal(toolFinder(merge(DEFAULTS, { design: { browser: process.execPath } }), () => false)("chromium"), true, "the browser the config names, where it is");
  assert.equal(toolFinder(merge(DEFAULTS, { design: { browser: "/opt/no-such/brave" } }), () => false)("chromium"), false, "a path that is not there is not a browser");
  assert.equal(toolFinder(merge(DEFAULTS, { design: { browser: "brave" } }), (name) => name === "brave", "linux")("chromium"), true, "a program on the PATH");
  assert.equal(toolFinder(plain, () => false, "linux")("magick"), false, "any other tool is its own name");
});

test("init keeps a project's own prepare and runs the kit's hooks install after it", async () => {
  const { withPackage } = await import("../lib/setup/init.mjs");
  const config = { project: "Demo" };
  assert.equal(JSON.parse(withPackage("", config, "v1.0.0")).scripts.prepare, "wf hooks install");
  assert.equal(JSON.parse(withPackage('{"scripts":{"prepare":"husky"}}', config, "v1.0.0")).scripts.prepare, "husky && wf hooks install");
  assert.equal(JSON.parse(withPackage('{"scripts":{"prepare":"husky && wf hooks install"}}', config, "v1.0.0")).scripts.prepare, "husky && wf hooks install");
});

test("a chained runner from the project's own install, a husky file with no #! on Windows, and none at all", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { chained, runHook } = await import("../lib/setup/hooks.mjs");
  const { DEFAULTS } = await import("../lib/config/defaults.mjs");
  const { merge } = await import("../lib/config/config.mjs");
  const root = mkdtempSync(join(tmpdir(), "wf-chain-"));
  mkdirSync(join(root, "node_modules/.bin"), { recursive: true });
  writeFileSync(join(root, "node_modules/.bin/lefthook"), "#!/bin/sh\n");
  const lefthook = merge(DEFAULTS, { hooks: { chain: "lefthook" } });
  assert.equal(chained(root, lefthook, "pre-commit", [], "", "linux")[0], join(root, "node_modules/.bin/lefthook"));
  mkdirSync(join(root, ".husky"));
  writeFileSync(join(root, ".husky/pre-commit"), "npm test\n");
  const husky = merge(DEFAULTS, { hooks: { chain: ".husky" } });
  const [, argv] = chained(root, husky, "pre-commit", ["x"], "", "win32");
  assert.deepEqual(argv, ["-e", join(root, ".husky/pre-commit"), "x"], "sh reads a file with no #! line");
  const bare = mkdtempSync(join(tmpdir(), "wf-chain-"));
  const pre = merge(DEFAULTS, { hooks: { chain: "pre-commit" } });
  if (process.platform === "win32") {
    const result = runHook(bare, pre, "pre-commit", { branch: "workflow/x", run: () => assert.fail("no bare name is run") });
    assert.match(result.lines.join(" "), /not installed here/);
  }
});

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";
import { shell } from "../../../shared/shell.mjs";
import { chained, hooksLine, HOOKS_PATH, install, isProtected, nameProblem, pushProblems, runHook, scopesOf, shim } from "../lib/hooks.mjs";

const config = merge(DEFAULTS, { scopes: ["app", "release", "workflow"], areas: [{ id: "uplink", prefix: "GM", docs: "docs/plugins/uplink" }] });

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

test("hooksLine says to install the hooks until the clone points at them", () => {
  assert.equal(hooksLine(HOOKS_PATH), "");
  assert.match(hooksLine(""), /npx wf hooks install/);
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

test("wf hooks with an unknown hook prints its usage and exits 2", () => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url)), "hooks", "post-merge"], { encoding: "utf8" });
  assert.equal(result.status, 2);
  assert.match(result.stdout, /Usage: wf hooks <install \| pre-commit \| pre-push>/);
});

test("a chained runner from the project's own install, a husky file with no #! on Windows, and on Windows a bare name it does not run", () => {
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

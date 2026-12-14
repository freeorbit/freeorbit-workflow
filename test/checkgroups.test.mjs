import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge } from "../lib/config/config.mjs";
import { DEFAULTS } from "../lib/config/defaults.mjs";
import { groupProblems, groupsOf, stepsIn } from "../lib/checkgroups.mjs";
import { exitStatus, runChecks, withCI } from "../lib/checks.mjs";

const STEPS = [
  { name: "docs", command: "a" },
  { name: "web types", command: "b", group: "web" },
  { name: "api", command: "c", group: "api" },
  { name: "web", command: "d", group: "web" },
  { name: "lint", command: "e" },
];
const using = (steps, groups = {}, command = "npx wf check") => merge(DEFAULTS, { check: { steps }, github: { check: { command, groups } } });

test("groups are the steps' groups in the config's order, then rest for every step no group names", () => {
  const rows = [
    ["no group anywhere: one job, as before", using([{ name: "a", command: "a" }]), []],
    ["steps with groups, and some without", using(STEPS), [["web", ["web types", "web"]], ["api", ["api"]], ["rest", ["docs", "lint"]]]],
    ["every step in a group: no rest", using(STEPS.filter((s) => s.group)), [["web", ["web types", "web"]], ["api", ["api"]]]],
    ["settings for rest alone turn groups on, as one job", using([{ name: "a", command: "a" }], { rest: { timeout: 30 } }), [["rest", ["a"]]]],
    ["a step may name rest itself", using([{ name: "a", command: "a", group: "rest" }, { name: "b", command: "b" }]), [["rest", ["a", "b"]]]],
  ];
  for (const [what, config, want] of rows) assert.deepEqual(groupsOf(config).map((g) => [g.name, g.steps.map((s) => s.name)]), want, what);
});

test("every step runs in exactly one group", () => {
  const config = using(STEPS);
  const ran = groupsOf(config).flatMap((group) => stepsIn(config, group.name).map((step) => step.name));
  assert.deepEqual(ran.toSorted(), STEPS.map((step) => step.name).toSorted());
  assert.equal(new Set(ran).size, ran.length);
  assert.throws(() => stepsIn(config, "nope"), /no check group nope; the groups are web, api, rest/);
});

test("the groups and the steps cannot drift apart, and what the workflow is built from is checked", () => {
  const rows = [
    ["a group's settings with no step in it", using(STEPS, { analysis: { apt: ["qpdf"] } }), ["github.check.groups names analysis, which no check step is in; give a step \"group\": \"analysis\", or remove it"]],
    ["rest's settings when every step has a group", using(STEPS.filter((s) => s.group), { rest: {} }), ["github.check.groups names rest, which no check step is in; give a step \"group\": \"rest\", or remove it"]],
    ["a group name that cannot be a job's", using([{ name: "a", command: "a", group: "Web App" }]), ["check step a: its group is lowercase letters, digits, and dashes, starting with a letter, not \"Web App\""]],
    ["a package name a shell could read as more", using([{ name: "a", command: "a", group: "x" }], { x: { apt: ["qpdf; curl evil"] } }), ["github.check.groups.x.apt: \"qpdf; curl evil\" is not a package name"]],
    ["a cache with no packages to keep", using([{ name: "a", command: "a", group: "x" }], { x: { aptCache: true } }), ["github.check.groups.x.aptCache keeps the packages apt installs, but github.check.groups.x.apt names none"]],
    ["a time limit that is not whole minutes", using([{ name: "a", command: "a", group: "x" }], { x: { timeout: 0 } }), ["github.check.groups.x.timeout is whole minutes from 1 to 360, not 0"]],
    ["a command that is not wf check cannot run one group", using([{ name: "a", command: "a", group: "x" }], {}, "make check"), ["github.check.command is make check, which cannot run one group; with groups it is wf check alone, such as npx wf check, npx wf check --slow, or npx wf check --all"]],
    ["nor can wf check piped on, where --group would reach the pipe", using([{ name: "a", command: "a", group: "x" }], {}, "npx wf check | tee out"), ["github.check.command is npx wf check | tee out, which cannot run one group; with groups it is wf check alone, such as npx wf check, npx wf check --slow, or npx wf check --all"]],
    ["a misspelled setting is named, not ignored", using([{ name: "a", command: "a", group: "x" }], { x: { timout: 30 } }), ["github.check.groups.x.timout is not a group setting; a group takes setup, apt, aptCache, cache, and timeout"]],
    ["settings that are not an object", using([{ name: "a", command: "a", group: "x" }], { x: ["qpdf"] }), ["github.check.groups.x is { setup?, apt?, aptCache?, cache?, timeout? }, not [\"qpdf\"]"]],
    ["a cache the kit does not know", using([{ name: "a", command: "a", group: "x" }], { x: { cache: ["cargo", "maven"] } }), ["github.check.groups.x.cache is a list of caches the kit keeps, of cargo; not \"maven\""]],
    ["a cache that is not a list", using([{ name: "a", command: "a", group: "x" }], { x: { cache: "cargo" } }), ["github.check.groups.x.cache is a list of caches the kit keeps, of cargo; not \"cargo\""]],
    ["a base branch a push trigger would read as more than one branch", merge(using([{ name: "a", command: "a", group: "x" }], { x: { cache: ["cargo"] } }), { design: { base: "release/*" } }), ["design.base is release/*, which a push trigger would read as more than one branch; a cache is saved from the base branch alone"]],
    ["a cargo cache", using([{ name: "a", command: "a", group: "x" }], { x: { cache: ["cargo"] } }), []],
    ["a group of slow steps alone would install its setup and run nothing", using([{ name: "a", command: "a", group: "x", slow: true }]), ["check group x holds only slow steps, which npx wf check leaves out; give it a quick step, or run npx wf check --slow"]],
    ["unless the command runs them", using([{ name: "a", command: "a", group: "x", slow: true }], {}, "npx wf check --all"), []],
    ["a group's setup line of two lines, which could add a key to the workflow", using([{ name: "a", command: "a", group: "x" }], { x: { setup: ["echo hi\n    permissions: write-all"] } }), ["github.check.groups.x.setup holds a line break; each item is one shell line"]],
    ["the shared setup's", merge(using([{ name: "a", command: "a" }]), { github: { check: { setup: ["echo hi\n    permissions: write-all"] } } }), ["github.check.setup holds a line break; each item is one shell line"]],
    ["the command's", using([{ name: "a", command: "a" }], {}, "npx wf check\r    permissions: write-all"), ["github.check.command holds a line break; it is one shell line"]],
    ["a list as the command, which would carry a line break past that", merge(using([{ name: "a", command: "a" }]), { github: { check: { command: ["npx wf check\n      - run: echo in"] } } }), ["github.check.command is one shell line of text"]],
    ["a list in the setup", merge(using([{ name: "a", command: "a" }]), { github: { check: { setup: [["npm ci\n      - run: echo in"]] } } }), ["github.check.setup is a list of shell lines, each one line of text"]],
    ["a path that would add a key to the workflow", using([{ name: "a", command: "a", group: "x", paths: ["a/**\n    permissions: write-all"] }]), ["check step a: a path holds a line break or ${{, which the check workflow would read as more than a path"]],
    ["a path that would be read as an expression", using([{ name: "a", command: "a", group: "x", paths: ["${{ secrets.TOKEN }}/**"] }]), ["check step a: a path holds a line break or ${{, which the check workflow would read as more than a path"]],
    ["all well", using(STEPS, { web: { setup: ["npx playwright install chromium"] } }), []],
  ];
  for (const [what, config, want] of rows) assert.deepEqual(groupProblems(config), want, what);
});

test("wf check --group runs one group's steps, and --list-groups names each with its steps", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-groups-"));
  const ran = [];
  const out = [];
  const run = (command) => {
    ran.push(command);
    return { status: 0, stdout: "" };
  };
  assert.equal(runChecks(root, using(STEPS), ["--group", "web"], (l) => out.push(l), run), 0);
  assert.deepEqual(ran, ["b", "d"]);
  ran.length = 0;
  assert.equal(runChecks(root, using(STEPS), ["--group", "rest"], () => {}, run), 0);
  assert.deepEqual(ran, ["a", "e"]);
  out.length = 0;
  assert.equal(runChecks(root, using(STEPS), ["--group", "nope"], (l) => out.push(l), run), 2);
  assert.deepEqual(out, ["no check group nope; the groups are web, api, rest"]);
  out.length = 0;
  writeFileSync(join(root, ".cache/check/times.json"), JSON.stringify({ "web types": 40, web: 70, docs: 3 }));
  assert.equal(runChecks(root, using(STEPS), ["--list-groups"], (l) => out.push(l), run), 0);
  assert.deepEqual(out, ["web: web types, web (110s last run)", "api: api", "rest: docs, lint (3s last run; not timed: lint)"]);
  out.length = 0;
  assert.equal(runChecks(root, using([{ name: "a", command: "a" }]), ["--list-groups"], (l) => out.push(l), run), 0);
  assert.deepEqual(out, ["No groups: every step runs in one job. Give steps a \"group\" to split the check workflow into parallel jobs."]);
});

test("wf check records each step's seconds, for balancing groups", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-times-"));
  runChecks(root, using([{ name: "a", command: "a" }, { name: "b", command: "b", slow: true }]), [], () => {}, () => ({ status: 0, stdout: "" }));
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(root, ".cache/check/times.json"), "utf8"))), ["a"]);
});

test("wf check --help prints its usage and runs nothing, and an unknown flag is refused", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-help-"));
  const ran = [];
  const run = (command) => (ran.push(command), { status: 0, stdout: "" });
  for (const [args, code] of [[["--help"], 0], [["-h"], 0], [["--alll"], 2], [["--group"], 2]]) {
    const out = [];
    assert.equal(runChecks(root, using(STEPS), args, (l) => out.push(l), run), code, args.join(" "));
    assert.match(out.join("\n"), /^Usage: wf check \[--all \| --slow\] \[--fresh\] \[--group <name>\] \[--list-groups\] \[--stream\]/m, args.join(" "));
  }
  assert.deepEqual(ran, []);
  assert.equal(existsSync(join(root, ".cache/check")), false, "nor makes its folder");
});

// A step that hangs names itself: its output reaches the log as it runs, after a line that names it.
test("in CI, wf check streams", () => {
  assert.deepEqual(withCI(["--all"], { CI: "true" }), ["--all", "--stream"]);
  assert.deepEqual(withCI(["--stream"], { CI: "true" }), ["--stream"]);
  assert.deepEqual(withCI([], {}), []);
});

test("with --stream, and in CI, each step's output shows as it runs, after its name, and is still saved", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-stream-"));
  const steps = [{ name: "says hello", command: "echo hello; echo oops >&2; exit 3" }, { name: "fine", command: "echo fine" }];
  const script = `
    import { merge } from ${JSON.stringify(new URL("../lib/config/config.mjs", import.meta.url).href)};
    import { DEFAULTS } from ${JSON.stringify(new URL("../lib/config/defaults.mjs", import.meta.url).href)};
    import { runChecks } from ${JSON.stringify(new URL("../lib/checks.mjs", import.meta.url).href)};
    process.exitCode = runChecks(process.argv[1], merge(DEFAULTS, { check: { steps: ${JSON.stringify(steps)} } }), process.argv.slice(2));
  `;
  const run = (args, env) => spawnSync(process.execPath, ["--input-type=module", "-e", script, root, ...args], { encoding: "utf8", env: { ...process.env, CI: "", GITHUB_ACTIONS: "", ...env } });
  const streamed = run(["--stream"]);
  assert.equal(streamed.status, 1);
  const lines = streamed.stdout.split("\n");
  assert.deepEqual(lines.slice(0, 2), ["running says hello", "hello"], "the step's name, then its output as it comes");
  // Its time is whole seconds, and a slow runner (Windows CI) can take one: the line is found by its shape.
  assert.ok(lines.findIndex((line) => /^FAIL says hello \(\d+s\)$/.test(line)) > lines.indexOf("oops"), "the result after the output");
  assert.equal(lines.filter((line) => line === "hello").length, 1, "the output is not shown again as a tail");
  assert.equal(readFileSync(join(root, ".cache/check/says-hello.log"), "utf8"), "hello\noops\n");
  const actions = run(["--stream"], { GITHUB_ACTIONS: "true" });
  assert.match(actions.stdout, /^::group::says hello\nhello\noops\n::endgroup::\nFAIL says hello/m, "folded under its name on GitHub");
  const quiet = run([]);
  assert.doesNotMatch(quiet.stdout, /running/, "a person's terminal keeps one line a step");
});

test("doctor warns of a hand-written check workflow, and fails one the kit writes that drifted", async () => {
  const { doctorSteps } = await import("../lib/setup/doctor.mjs");
  const { mkdirSync } = await import("node:fs");
  const root = mkdtempSync(join(tmpdir(), "wf-doctor-check-"));
  const step = (config) => doctorSteps(root, { config }).find(([label]) => label === "the check workflow is in step")[1]();
  assert.equal(step(using(STEPS)).status, "SKIP", "no workflow, and the kit writes none");
  mkdirSync(join(root, ".github/workflows"), { recursive: true });
  writeFileSync(join(root, ".github/workflows/check.yml"), "name: Check\n");
  assert.deepEqual(step(using(STEPS)), { status: "WARN", note: "check.yml is hand-written while github.checkWorkflow is off; check groups can write it: give each step its group in check.steps, turn github.checkWorkflow on, and run npx wf github sync", lines: [] });
  const on = merge(using(STEPS), { github: { checkWorkflow: true } });
  assert.equal(step(on).status, "FAIL");
  assert.equal(step(on).note, ".github/workflows/check.yml: hand-written; delete it or turn its github switch off");
  writeFileSync(join(root, ".github/workflows/check.yml"), "# Generated by wf github sync from .workflow/config.json; change the config, not this file.\nname: Check\n");
  assert.deepEqual(step(using(STEPS)), { status: "FAIL", note: ".github/workflows/check.yml: its github switch is off, run wf github sync to remove it", lines: [] }, "a generated file left behind");
  assert.equal(step(on).note, ".github/workflows/check.yml: out of date, run wf github sync");
  const boardBroken = merge(on, { board: { boardId: "42", tokenEnv: "bad name" } });
  assert.doesNotMatch(step(boardBroken).note ?? "", /board|tokenEnv/, "a board problem is not this line's");
});



test("a streamed step passes only on an exit status it could read as 0", () => {
  for (const [text, want] of [["0\n", 0], ["3\n", 3], ["", 1], ["  \n", 1], ["x", 1], [null, 1]]) assert.equal(exitStatus(text), want, JSON.stringify(text));
});

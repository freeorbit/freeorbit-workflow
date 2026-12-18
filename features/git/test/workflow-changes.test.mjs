// The check workflow's changes job and its last job, run as the shell they
// generate: a group whose steps' paths a pull request does not touch skips
// before its setup, and the required check still fails on any group that did
// not pass.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { SETS_EVERY_STEP } from "../../checks/lib/checkgroups.mjs";
import { runChecks } from "../../checks/lib/checks.mjs";
import { merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";
import { syncGithub } from "../lib/github.mjs";
import { changedFiles } from "../../../lib/tracks.mjs";

const STEPS = [
  { name: "docs", command: "a" },
  { name: "web", command: "b", group: "web", paths: ["apps/web/**", "vite.config.ts"] },
  { name: "web types", command: "c", group: "web", paths: ["apps/web/**"] },
  { name: "api", command: "d", group: "api", paths: ["apps/api/**", "it's/odd [1].txt"] },
  { name: "api end to end", command: "e", group: "api", slow: true },
  { name: "lint", command: "f", group: "lint" },
];
const using = (steps = STEPS, command = "npx wf check") => merge(DEFAULTS, { check: { steps }, github: { checkWorkflow: true, check: { command, setup: ["npm ci"] } } });

/** The workflow sync writes for a config. */
function workflow(config) {
  const root = mkdtempSync(join(tmpdir(), "wf-changes-"));
  writeFileSync(join(root, "Cargo.toml"), "[workspace]\n");
  assert.deepEqual(syncGithub(root, config, { write: true }).problems, []);
  return readFileSync(join(root, ".github/workflows/check.yml"), "utf8");
}

/** One job's text. */
const job = (text, id) => text.split(new RegExp(`^  ${id}:\\n`, "m"))[1]?.split(/^ {2}\S/m)[0] ?? null;

/** A `run: |` block's script, under the step named. */
function script(text, name) {
  const after = text.split(`- name: ${name}\n`)[1];
  const lines = after.split("\n");
  const start = lines.findIndex((line) => line.trim() === "run: |");
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith("          ")) break;
    body.push(line.slice(10));
  }
  return body.join("\n");
}

/** A step's env block, as { NAME: "${{ expression }}" }. */
function envOf(text, name) {
  const block = text.split(`- name: ${name}\n`)[1].split(/\n {8}run:/)[0];
  return Object.fromEntries([...block.matchAll(/^ {10}([A-Z0-9_]+): (.*)$/gm)].map((match) => [match[1], match[2]]));
}

/** A pull request's merge commit: the base, holding `base`, then a merge of a branch that adds `files` and makes each move in `moves`. */
function pullRequest(files, { base = [], moves = [] } = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-pr-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.test");
  git("config", "user.name", "t");
  writeFileSync(join(root, "README.md"), "base\n");
  for (const file of base) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), "old\n");
  }
  git("add", ".");
  git("commit", "-qm", "base");
  git("switch", "-q", "-c", "change");
  for (const [from, to] of moves) {
    mkdirSync(dirname(join(root, to)), { recursive: true });
    git("mv", from, to);
  }
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), "changed\n");
  }
  git("add", ".");
  git("commit", "-qm", "change");
  git("switch", "-q", "main");
  writeFileSync(join(root, "other.md"), "main moved on\n");
  git("add", ".");
  git("commit", "-qm", "main moved on");
  git("merge", "-q", "--no-ff", "-m", "merge", "change");
  return root;
}

/** The changes job's outputs for a pull request that changes `files`, run as the job runs it; `path` puts other programs first. */
function outputs(text, root, path = "", event = "pull_request") {
  const out = join(mkdtempSync(join(tmpdir(), "wf-out-")), "output");
  writeFileSync(out, "");
  const run = spawnSync("bash", ["-e", "-c", script(text, "Name the groups this pull request touches")], { cwd: root, encoding: "utf8", env: { ...process.env, PATH: `${path}${process.env.PATH}`, GITHUB_OUTPUT: out, RUNNER_TEMP: dirname(out), GITHUB_EVENT_NAME: event } });
  assert.equal(run.status, 0, run.stderr);
  assert.doesNotMatch(run.stderr, /grep/, "grep reads each pattern without a warning");
  return Object.fromEntries(readFileSync(out, "utf8").trim().split("\n").map((line) => line.split("=")));
}

test("a group whose quick steps all have paths waits on the changes job and runs only when one is touched", () => {
  const text = workflow(using());
  const changes = job(text, "changes");
  assert.match(changes, /^ {4}runs-on: ubuntu-24\.04\n {4}timeout-minutes: 5\n {4}outputs:\n {6}web: \$\{\{ steps\.groups\.outputs\.web \}\}\n {6}api: \$\{\{ steps\.groups\.outputs\.api \}\}\n/);
  assert.match(changes, /fetch-depth: 2\n/, "the merge commit and its base");
  assert.match(job(text, "group-web"), /^ {4}name: check \(web\)\n {4}needs: changes\n {4}if: needs\.changes\.outputs\.web == 'true'\n/);
  assert.match(job(text, "group-api"), /if: needs\.changes\.outputs\.api == 'true'\n/, "its slow step without paths does not run on a pull request");
  for (const id of ["group-lint", "group-rest"]) assert.doesNotMatch(job(text, id), /needs:|if:/, `${id}: a quick step with no paths always runs, so it waits on nothing`);
  assert.match(job(text, "check"), /^ {4}needs: \[changes, group-web, group-api, group-lint, group-rest\]\n/);
});

test("the changes job names the groups a pull request touches, by the same globs wf check reads", () => {
  const text = workflow(using());
  const rows = [
    ["docs only", ["docs/guide.md"], { web: "false", api: "false" }],
    ["the web app", ["apps/web/src/a.tsx"], { web: "true", api: "false" }],
    ["a root file one step names", ["vite.config.ts"], { web: "true", api: "false" }],
    ["a nested file is not the root one", ["apps/x/vite.config.ts"], { web: "false", api: "false" }],
    ["a name with a quote and brackets, taken as it is", ["it's/odd [1].txt"], { web: "false", api: "true" }],
    ["brackets are not a set of characters", ["it's/odd 1.txt"], { web: "false", api: "false" }],
    ["a dot is a dot", ["vite-config.ts"], { web: "false", api: "false" }],
    ["both", ["apps/web/a.ts", "apps/api/b.ts"], { web: "true", api: "true" }],
  ];
  for (const [what, files, want] of rows) assert.deepEqual(outputs(text, pullRequest(files)), want, what);
});

// A group skipped while one of its files changed would let the required check pass without it.
test("a change the plain file list would hide still touches its group: a name git quotes, a move out, the config", () => {
  const text = workflow(using());
  const rows = [
    ["a name git would quote", pullRequest(["apps/web/café.ts"]), { web: "true", api: "false" }],
    // Windows allows no tab in a file name.
    ...(process.platform === "win32" ? [] : [["a tab in a name", pullRequest(["apps/api/a\tb.ts"]), { web: "false", api: "true" }]]),
    ["a file moved out of a watched folder", pullRequest([], { base: ["apps/web/old.ts"], moves: [["apps/web/old.ts", "lib-old.ts"]] }), { web: "true", api: "false" }],
    ["the config alone runs every group", pullRequest([".workflow/config.json"]), { web: "true", api: "true" }],
    ["so does the check workflow", pullRequest([".github/workflows/check.yml"]), { web: "true", api: "true" }],
    ["and a lockfile", pullRequest(["pnpm-lock.yaml"]), { web: "true", api: "true" }],
  ];
  for (const [what, root, want] of rows) assert.deepEqual(outputs(text, root), want, what);
});

// A group run for the config, then skipping every step inside wf check, would pass the one pull request that most needs its setup proven.
test("a file that sets every step runs each group's job and, inside it, each of its steps", () => {
  const config = using();
  const text = workflow(config);
  for (const file of SETS_EVERY_STEP) {
    const root = pullRequest([file]);
    assert.deepEqual(outputs(text, root), { web: "true", api: "true" }, `${file}: every group's job runs`);
    for (const group of ["web", "api"]) {
      const ran = [];
      const run = (command) => (ran.push(command), { status: 0, stdout: "" });
      const changes = () => changedFiles(root, "main", { GITHUB_EVENT_NAME: "pull_request" });
      assert.equal(runChecks(root, config, ["--group", group], () => {}, run, changes, {}), 0);
      assert.deepEqual(ran, group === "web" ? ["b", "c"] : ["d"], `${file}: the ${group} job runs its steps`);
    }
  }
});

// A push to the base saves each group's cache, so each group runs, and each of its steps, whatever the push changed.
test("with a cache, a push to the base runs every group and every step in it", () => {
  const config = merge(using(), { github: { check: { groups: { web: { cache: ["cargo"] } } } } });
  const text = workflow(config);
  const root = pullRequest(["docs/a.md"]);
  assert.deepEqual(outputs(text, root), { web: "false", api: "false" }, "a pull request that touches neither skips both");
  assert.deepEqual(outputs(text, root, "", "push"), { web: "true", api: "true" }, "a push runs both");
  const ran = [];
  const out = [];
  const run = (command) => (ran.push(command), { status: 0, stdout: "" });
  assert.equal(runChecks(root, config, ["--group", "web"], (l) => out.push(l), run, null, { GITHUB_EVENT_NAME: "push" }), 0);
  assert.deepEqual(ran, ["b", "c"]);
  assert.ok(out.includes("web: runs, since a push to the base branch runs every step, so each group's cache is saved whole"), out.join("\n"));
  ran.length = 0;
  const changes = () => changedFiles(root, "main", {});
  runChecks(root, using(), ["--group", "web"], () => {}, run, changes, { GITHUB_EVENT_NAME: "push" });
  assert.deepEqual(ran, [], "with no cache, a push is read as any branch is, from what it changed");
});

test("a grep that fails, not one that finds nothing, runs the group", () => {
  const text = workflow(using());
  const bin = mkdtempSync(join(tmpdir(), "wf-bin-"));
  writeFileSync(join(bin, "grep"), "#!/bin/sh\nexit 2\n", { mode: 0o755 });
  assert.deepEqual(outputs(text, pullRequest(["docs/a.md"]), `${bin}:`), { web: "true", api: "true" });
});

test("a group job's run lines are quoted, so one cannot swallow the next or read as more than a command", () => {
  const config = merge(using(), { github: { check: { groups: { web: { setup: ["'", "echo a: b # not a comment", "x\u2028y"] } } } } });
  const web = job(workflow(config), "group-web");
  assert.match(web, /- run: "npm ci"\n {6}- run: "'"\n {6}- run: "echo a: b # not a comment"\n {6}- run: "x\\u2028y"\n {6}- run: "npx wf check --group web"\n$/);
});


test("with no base to compare, every group runs, as wf check runs a step with paths in a clone with no base", () => {
  const text = workflow(using());
  const root = mkdtempSync(join(tmpdir(), "wf-shallow-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFileSync(join(root, "a.md"), "a\n");
  execFileSync("git", ["-c", "user.email=t@example.test", "-c", "user.name=t", "commit", "-qm", "one", "--allow-empty"], { cwd: root });
  assert.deepEqual(outputs(text, root), { web: "true", api: "true" });
});

test("the required check passes only when each group passed, or was skipped because the pull request did not touch it", () => {
  const text = workflow(using());
  const env = envOf(text, "Every group passed");
  assert.deepEqual(Object.keys(env).sort(), ["API_RAN", "API_RESULT", "CHANGES", "LINT_RESULT", "REST_RESULT", "WEB_RAN", "WEB_RESULT"]);
  assert.equal(env.CHANGES, "${{ needs.changes.result }}");
  assert.equal(env.WEB_RESULT, "${{ needs['group-web'].result }}");
  assert.equal(env.WEB_RAN, "${{ needs.changes.outputs.web }}");
  const all = { CHANGES: "success", WEB_RESULT: "success", WEB_RAN: "true", API_RESULT: "success", API_RAN: "true", LINT_RESULT: "success", REST_RESULT: "success" };
  const rows = [
    ["every group passed", {}, 0],
    ["an untouched group skipped", { WEB_RESULT: "skipped", WEB_RAN: "false" }, 0],
    ["a group failed", { API_RESULT: "failure" }, 1],
    ["a group cancelled", { LINT_RESULT: "cancelled" }, 1],
    ["a touched group skipped", { WEB_RESULT: "skipped", WEB_RAN: "true" }, 1],
    ["a group that always runs skipped", { REST_RESULT: "skipped" }, 1],
    ["the changes job failed, so its groups skipped", { CHANGES: "failure", WEB_RESULT: "skipped", WEB_RAN: "", API_RESULT: "skipped", API_RAN: "" }, 1],
    ["an output that is neither", { WEB_RESULT: "skipped", WEB_RAN: "maybe" }, 1],
    ["the changes job failed partway, after naming a group untouched", { CHANGES: "failure", WEB_RESULT: "skipped", WEB_RAN: "false" }, 1],
  ];
  for (const [what, change, code] of rows) {
    const run = spawnSync("bash", ["-e", "-c", script(text, "Every group passed")], { encoding: "utf8", env: { PATH: process.env.PATH, ...all, ...change } });
    assert.equal(run.status, code, what);
  }
});

test("no changes job when nothing could skip: groups with no paths, a command that runs every step, or no groups", () => {
  for (const [what, config] of [
    ["no step has paths", using(STEPS.map(({ paths, ...step }) => step))],
    ["--all runs a step whatever changed", using(STEPS, "npx wf check --all")],
    ["one job", using(STEPS.map(({ group, ...step }) => step))],
  ]) {
    const text = workflow(config);
    assert.equal(job(text, "changes"), null, what);
    assert.doesNotMatch(text, /needs\.changes/, what);
  }
});


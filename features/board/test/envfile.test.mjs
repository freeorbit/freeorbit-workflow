import { test } from "node:test";
import assert from "node:assert/strict";

import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ignored, tokenFrom } from "../lib/envfile.mjs";
import { teamFor } from "../../team/lib/client.mjs";

const NAME = "MONDAY_API_TOKEN";
const gitWith = ({ tracked = "", rule = ".gitignore:3:.env\t.env" } = {}) => (args) =>
  args[0] === "ls-files" ? tracked : args[0] === "check-ignore" ? rule : "";
const file = (text) => () => text;

test("the environment wins over .env", () => {
  const read = () => assert.fail(".env read although the environment has the token");
  assert.deepEqual(tokenFrom("/repo", NAME, { env: { [NAME]: "from-env" }, git: gitWith(), readEnvFile: read }), { token: "from-env" });
});

test("a gitignored .env gives the token", () => {
  const text = "# monday\nOTHER=1\nMONDAY_API_TOKEN=\"abc.def-123\"\n";
  assert.deepEqual(tokenFrom("/repo", NAME, { env: {}, git: gitWith(), readEnvFile: file(text) }), { token: "abc.def-123" });
});

test("no .env, or one without the name, gives nothing", () => {
  assert.deepEqual(tokenFrom("/repo", NAME, { env: {}, git: gitWith(), readEnvFile: file(null) }), {});
  assert.deepEqual(tokenFrom("/repo", NAME, { env: {}, git: gitWith(), readEnvFile: file("OTHER=1\n") }), {});
});

test("a tracked .env is refused, naming no token", () => {
  const got = tokenFrom("/repo", NAME, { env: {}, git: gitWith({ tracked: ".env\n" }), readEnvFile: file(`${NAME}=secret-value\n`) });
  assert.equal(got.token, undefined);
  assert.match(got.problem, /tracked by git/);
  assert.doesNotMatch(got.problem, /secret-value/);
});

test("a .env git does not ignore is refused", () => {
  for (const rule of ["", ".gitignore:4:!.env\t.env"]) {
    const got = tokenFrom("/repo", NAME, { env: {}, git: gitWith({ rule }), readEnvFile: file(`${NAME}=secret-value\n`) });
    assert.equal(got.token, undefined);
    assert.match(got.problem, /not in \.gitignore/);
  }
});

// A linked worktree has no .env of its own, since git does not copy ignored
// files; the main checkout's .env is read instead, under the same rules.

const yes = () => true;
const realGit = (cwd) => (args) => spawnSync("git", args, { cwd, encoding: "utf8" }).stdout ?? "";
const run = (cwd, ...args) => {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
};
const repoWithWorktree = (envText, { ignore = true, track = false } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), "wf-envfile-"));
  const main = join(dir, "main checkout");
  const tree = join(main, ".claude", "worktrees", "side");
  run(dir, "init", "-q", "-b", "main", main);
  run(main, "config", "user.email", "t@example.com");
  run(main, "config", "user.name", "t");
  writeFileSync(join(main, ".gitignore"), ignore ? ".env\n.claude/\n" : ".claude/\n");
  if (envText !== null) writeFileSync(join(main, ".env"), envText);
  run(main, "add", ".gitignore", ...(track ? ["-f", ".env"] : []));
  run(main, "commit", "-q", "-m", "init");
  run(main, "worktree", "add", "-q", "-b", "side", tree);
  return { dir, main, tree };
};

test("a worktree with no .env reads the main checkout's", (t) => {
  const { dir, tree } = repoWithWorktree(`${NAME}=from-main\n`);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(tokenFrom(tree, NAME, { env: {}, git: realGit(tree), mainAgrees: yes }), { token: "from-main" });
});

test("a worktree's own .env with the name wins over the main checkout's", (t) => {
  const { dir, tree } = repoWithWorktree(`${NAME}=from-main\n`);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(tree, ".env"), `${NAME}=from-tree\n`);
  assert.deepEqual(tokenFrom(tree, NAME, { env: {}, git: realGit(tree), mainAgrees: yes }), { token: "from-tree" });
});

test("a worktree's .env without the name falls back to the main checkout's", (t) => {
  const { dir, tree } = repoWithWorktree(`${NAME}=from-main\n`);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(tree, ".env"), "OTHER=1\n");
  assert.deepEqual(tokenFrom(tree, NAME, { env: {}, git: realGit(tree), mainAgrees: yes }), { token: "from-main" });
});

test("the main checkout's .env is refused when git does not ignore it there", (t) => {
  const { dir, tree } = repoWithWorktree(`${NAME}=secret-value\n`, { ignore: false });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const got = tokenFrom(tree, NAME, { env: {}, git: realGit(tree), mainAgrees: yes });
  assert.equal(got.token, undefined);
  assert.match(got.problem, /main checkout's \.env is not in \.gitignore/);
  assert.doesNotMatch(got.problem, /secret-value/);
});

test("no .env in the worktree or the main checkout gives nothing", (t) => {
  const { dir, main, tree } = repoWithWorktree(null);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(tokenFrom(tree, NAME, { env: {}, git: realGit(tree), mainAgrees: yes }), {});
  assert.deepEqual(tokenFrom(main, NAME, { env: {}, git: realGit(main) }), {});
});

test("the main checkout's tracked .env is refused, naming no token", (t) => {
  const { dir, tree } = repoWithWorktree(`${NAME}=secret-value\n`, { track: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.match(tokenFrom(tree, NAME, { env: {}, git: realGit(tree), mainAgrees: yes }).problem, /^\.env is tracked by git/);
  rmSync(join(tree, ".env"));
  const got = tokenFrom(tree, NAME, { env: {}, git: realGit(tree), mainAgrees: yes });
  assert.equal(got.token, undefined);
  assert.match(got.problem, /main checkout's \.env is tracked by git/);
  assert.doesNotMatch(got.problem, /secret-value/);
});

test("the main checkout's token is refused when its config would send it elsewhere", (t) => {
  const { dir, main, tree } = repoWithWorktree(`${NAME}=secret-value\n`);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const asked = [];
  const got = tokenFrom(tree, NAME, { env: {}, git: realGit(tree), mainAgrees: (m) => (asked.push(m), false) });
  assert.equal(got.token, undefined);
  assert.deepEqual(asked, [realpathSync.native(main)]);
  assert.match(got.problem, /not read for MONDAY_API_TOKEN/);
  assert.doesNotMatch(got.problem, /secret-value/);
});

test("a worktree of a bare repository has no main checkout to read", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wf-envfile-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const seed = join(dir, "seed");
  run(dir, "init", "-q", "-b", "main", seed);
  run(seed, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init");
  run(dir, "clone", "-q", "--bare", seed, "bare.git");
  writeFileSync(join(dir, "bare.git", ".env"), `${NAME}=from-bare\n`);
  run(join(dir, "bare.git"), "worktree", "add", "-q", join(dir, "tree"), "main");
  assert.deepEqual(tokenFrom(join(dir, "tree"), NAME, { env: {}, git: realGit(join(dir, "tree")), mainAgrees: yes }), {});
});

test("the team server reads the main checkout's token only when its config names the same server", (t) => {
  const { dir, main, tree } = repoWithWorktree("WF_TEAM_TOKEN=from-main\n");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const team = (url) => ({ teamServer: { url, project: "demo" } });
  const write = (root, config) => {
    spawnSync("mkdir", ["-p", join(root, ".workflow")]);
    writeFileSync(join(root, ".workflow", "config.json"), JSON.stringify(config));
  };
  write(main, team("https://asks.example.com"));
  assert.equal(teamFor(team("https://asks.example.com"), {}, tree).token, "from-main");
  assert.throws(() => teamFor(team("https://elsewhere.example"), {}, tree), /not read for WF_TEAM_TOKEN/);
  assert.throws(() => teamFor({ teamServer: { url: "https://asks.example.com", project: "demo", tokenEnv: "OTHER" } }, {}, tree), /OTHER is not set/);
});

test("a .env rule from a file on a Windows drive is read past the drive's colon, so a ! rule still un-ignores", () => {
  assert.equal(ignored(() => "C:/Users/a/.config/git/ignore:3:!.env\t.env"), false);
  assert.equal(ignored(() => "C:/Users/a/.config/git/ignore:3:.env\t.env"), true);
  assert.equal(ignored(() => ".gitignore:1:.env\t.env"), true);
  assert.equal(ignored(() => ""), false);
});
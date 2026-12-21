// `wf screens scope` and the lists a run reads: each screen due from its own mark, the review's record, and the marks git
// can still check.

import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { dueLists, leftByLight, LOST_WHY, NEVER_WHY, untilAccepted } from "../lib/due.mjs";
import { screens } from "../lib/run.mjs";
import { afterAccept, markOf, readState, recordDir, statePath, writeState } from "../lib/state.mjs";
import { markedRepo } from "./fixtures/marked.mjs";

test("each screen is due from its own mark: the project's module is asked once a mark, as if the whole app were marked there", async () => {
  const asked = [];
  // Since the base, b changed in one place and the shell reached a and b; since x, only c changed.
  const listsAt = async (at) => {
    asked.push(at);
    return at === "base"
      ? { light: new Map([["b", ["b.tsx"]]]), deep: new Map([["a", ["shell.tsx"]], ["b", ["shell.tsx"]]]) }
      : { light: new Map([["c", ["c.tsx"]]]), deep: new Map() };
  };
  const state = { version: 2, marks: { a: { "wide-default": "x" }, c: { "wide-default": "x" } } };
  const { light, deep, marks } = await dueLists(["a", "b", "c"], state, ["wide-default"], listsAt, "base");
  assert.deepEqual(new Set(light.keys()), new Set(["b", "c"]), "a's mark is past the shell change; b has none, so is due from the base");
  assert.deepEqual(new Set(deep.keys()), new Set(["b", "c"]), "the deep list holds every screen due");
  assert.deepEqual(deep.get("b"), ["shell.tsx", "b.tsx"]);
  assert.deepEqual([asked.sort(), marks], [["base", "x"], 1], "the base is asked about, but is not a mark");
  // A screen left open before marks is due whatever changed, on the deep list only, until an accept takes it.
  const held = await dueLists(["a", "b", "c"], { ...state, pending: ["a", "c", "gone"] }, ["wide-default"], listsAt, "base");
  assert.deepEqual([new Set(held.light.keys()), held.deep.get("a")], [new Set(["b"]), ["left out of an accept"]]);
  assert.ok(!held.deep.has("gone"), "a screen off the list is not due");
  assert.deepEqual(afterAccept({ version: 2, marks: {}, pending: ["a", "c"] }, { a: ["wide-default"] }, "x").pending, ["c"]);
  assert.ok(!("pending" in afterAccept({ version: 2, marks: {}, pending: ["a"] }, { a: ["wide-default"] }, "x")), "none left, none kept");
  // A run with a picture a screen never had takes that picture from the base.
  const narrow = await dueLists(["a"], state, ["wide-default", "narrow-default"], listsAt, "base");
  assert.deepEqual([...narrow.deep.keys()], ["a"], "a's narrow picture was never accepted, so the shell change is due");
});

test("the review's record is the main checkout's, shared by its worktrees, and a removed commit counts from the base", () => {
  const main = mkdtempSync(join(tmpdir(), "wf-record-"));
  const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  git(main, "init", "-q", "-b", "main");
  git(main, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "one");
  const tree = join(mkdtempSync(join(tmpdir(), "wf-record-")), "wt");
  git(main, "worktree", "add", "-q", tree);
  const shared = join(realpathSync.native(main), ".cache/screens");
  assert.equal(recordDir(main), shared);
  assert.equal(recordDir(tree), shared, "a worktree reads and writes the main checkout's record");
  assert.equal(statePath(tree), join(shared, "state.json"));
  const outside = mkdtempSync(join(tmpdir(), "wf-record-"));
  assert.equal(recordDir(outside), join(outside, ".cache/screens"), "outside git, the project's own");

  const head = git(tree, "rev-parse", "HEAD");
  const gone = "0123456789abcdef0123456789abcdef01234567";
  writeState({ version: 2, marks: { a: { "wide-default": head }, b: { "wide-default": gone } }, last: head, deferred: { count: 0, at: null } }, statePath(tree));
  assert.ok(!readdirSync(shared).some((f) => f.endsWith(".part")), "written whole, through a file beside it");
  const state = readState(statePath(main), "origin/main", main);
  assert.equal(markOf(state, "a", "wide-default"), head, "a commit the repository has stays");
  assert.equal(markOf(state, "b", "wide-default"), "origin/main", "a commit since removed is lost, and what changed for it is counted from the base");
  writeState({ last: head, deep: gone, lightRuns: [], deferred: { count: 0, at: null } }, statePath(tree));
  assert.equal(readState(statePath(main), "origin/main", main).deep, "origin/main", "and so in a record from before marks");
});

test("a git that cannot check the record's commits stops the read, so no mark is dropped", () => {
  const notRepo = mkdtempSync(join(tmpdir(), "wf-not-repo-"));
  const path = join(notRepo, "state.json");
  writeFileSync(path, JSON.stringify({ version: 2, marks: { a: { "wide-default": "0123456789abcdef0123456789abcdef01234567" } } }));
  assert.throws(() => readState(path, "origin/main", notRepo), /git could not check the screen record's commits/);
  writeFileSync(path, JSON.stringify({ version: 2, marks: {}, pending: "a", deferred: 5, last: "HEAD" }));
  const odd = readState(path, "origin/main", notRepo);
  assert.deepEqual([odd.pending, odd.deferred, odd.last], [undefined, { count: 0, at: null }, null], "values that are not what the record holds are dropped");
});

test("a mark is a commit id the repository has; any other is lost, and stays lost once written back", () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "wf-marks-")));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "one"], { cwd: root });
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const path = join(root, "state.json");
  writeFileSync(path, JSON.stringify({ version: 2, marks: { a: { "wide-default": head, "narrow-default": "HEAD", junk: "x" }, b: { "wide-default": "--output=/tmp/x" }, c: { "wide-default": ["HEAD"] }, d: { "wide-default": "0123456789abcdef0123456789abcdef01234567" }, e: "x" } }));
  const state = readState(path, "origin/main", root);
  const lost = { "wide-default": null };
  assert.deepEqual(state.marks, { a: { "wide-default": head, "narrow-default": null }, b: lost, c: lost, d: lost });
  writeState(state, path);
  assert.deepEqual(readState(path, "origin/main", root).marks, state.marks, "still lost after a write, such as a deferral's");
});

test("what waits for an accept: never accepted, marked but never taken, or a lost mark; never an accepted screen, or an unreached one once looked at", () => {
  const screen = (name, reach = "`s › go #/`") => ({ name, reach });
  const all = [screen("fine"), screen("new"), screen("mismarked"), screen("lost"), screen("narrow-only"), screen("looked-at", "cannot: a hover"), screen("unseen", "cannot: a hover")];
  const w = "wide-default";
  const n = "narrow-default";
  const marks = { fine: { [w]: "x", [n]: null }, mismarked: { [w]: "x" }, lost: { [w]: null }, "narrow-only": { [n]: "x" }, "looked-at": { [w]: "x" } };
  const accepted = { fine: { [w]: "h", [n]: "h" }, lost: { [w]: "h" }, "narrow-only": { [n]: "h" } };
  const due = (shots) => Object.fromEntries(untilAccepted(all, { marks }, accepted, shots));
  assert.deepEqual(due([w]), { new: NEVER_WHY, mismarked: NEVER_WHY, lost: LOST_WHY, "narrow-only": NEVER_WHY, unseen: NEVER_WHY });
  assert.deepEqual(due([n]), { fine: LOST_WHY, new: NEVER_WHY, mismarked: NEVER_WHY, lost: LOST_WHY, unseen: NEVER_WHY }, "a lost picture is due when a run takes it");
});

test("a screen that only waits for an accept is not counted as shared code's", () => {
  const deep = new Map([["new", [NEVER_WHY]], ["failed", [NEVER_WHY, "left out of an accept"]], ["shared", ["shell.tsx", NEVER_WHY]], ["old", ["shell.tsx"]], ["held", ["left out of an accept"]], ["changed", ["c.tsx", NEVER_WHY]]]);
  assert.deepEqual(leftByLight(new Map([["changed", ["c.tsx"]]]), deep), { shared: 2, waiting: 2 }, "held, left out of an accept, is neither");
});

test("a lost Narrow mark is said, and a damaged accepted record does not crash scope", async () => {
  const { root, head, record, say } = markedRepo();
  writeState({ version: 2, marks: { a: { "wide-default": head, "narrow-default": null }, b: { "wide-default": head } }, last: null, deferred: { count: 0, at: null } }, statePath(root));
  assert.match(await say("scope"), /Deep: 0 screens[\s\S]*Narrow or Stress: 1 pictures/);
  writeFileSync(join(record, "accepted.json"), '{"a":null}');
  assert.equal(await say("scope", "--names", "deep"), "a\nb");
  writeFileSync(join(record, "accepted.json"), '{"a":');
  await assert.rejects(say("scope"), /accepted\.json is not JSON/);
});

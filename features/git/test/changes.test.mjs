import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { branchChanges } from "../lib/changes.mjs";

test("changed files are the branch's commits and untracked files, and null with no base", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-tracks-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  writeFileSync(join(root, "a.md"), "a\n");
  git("add", "."); git("commit", "-qm", "base");
  git("checkout", "-qb", "core/x");
  writeFileSync(join(root, "app.rs"), "fn main() {}\n");
  git("add", "."); git("commit", "-qm", "change");
  writeFileSync(join(root, "new.md"), "n\n");
  assert.deepEqual(branchChanges(root, "main", {}).sort(), ["app.rs", "new.md"]);
  assert.equal(branchChanges(root, "trunk", {}), null);
  writeFileSync(join(root, "café.md"), "c\n");
  git("mv", "a.md", "moved.md");
  git("add", "."); git("commit", "-qm", "more");
  assert.deepEqual(branchChanges(root, "main", {}).sort(), ["a.md", "app.rs", "café.md", "moved.md", "new.md"], "a name as it is, and a move as both its paths");
});

test("on a pull request in CI, the changed files are those its merge commit adds to the base, with no history before them", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-tracks-pr-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  writeFileSync(join(root, "a.md"), "a\n");
  git("add", "."); git("commit", "-qm", "base");
  git("checkout", "-qb", "core/x");
  writeFileSync(join(root, "app.rs"), "fn main() {}\n");
  git("add", "."); git("commit", "-qm", "change");
  git("checkout", "-q", "main");
  writeFileSync(join(root, "b.md"), "b\n");
  git("add", "."); git("commit", "-qm", "main moved on");
  git("merge", "-q", "--no-ff", "-m", "merge", "core/x");
  const pr = { GITHUB_EVENT_NAME: "pull_request" };
  assert.deepEqual(branchChanges(root, "trunk", pr), ["app.rs"], "no base branch is needed");
  git("checkout", "-q", "HEAD^1");
  assert.equal(branchChanges(root, "trunk", pr), null, "a commit that is not a merge has no pull request to read");
});

test("on a pull request whose workflow checks out the branch's own head, a merge of main into it is not taken for GitHub's", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-tracks-head-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8" }).trim();
  const add = (path) => { writeFileSync(join(root, path), "x\n"); git("add", "."); git("commit", "-qm", path); };
  git("init", "-q", "-b", "main");
  add("a.md");
  git("checkout", "-qb", "core/x");
  add("app.rs");
  git("checkout", "-q", "main");
  add("b.md");
  git("checkout", "-q", "core/x");
  git("merge", "-q", "--no-ff", "-m", "main into it", "main");
  const pr = { GITHUB_EVENT_NAME: "pull_request" };
  assert.deepEqual(branchChanges(root, "main", { ...pr, GITHUB_SHA: "0".repeat(40) }), ["app.rs"], "the branch's change, not what main brought");
  assert.deepEqual(branchChanges(root, "main", { ...pr, GITHUB_SHA: git("rev-parse", "HEAD") }), ["b.md"], "GitHub's own merge commit is read from its first parent");
});

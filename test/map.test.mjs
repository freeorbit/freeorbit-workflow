// dev/map.mjs's list of the kit's files, as it reads them from git.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { trackedFiles } from "../dev/map.mjs";

test("mid-merge, a conflicted file is listed once, not once for each stage", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-map-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  writeFileSync(join(root, "a.mjs"), "base\n");
  writeFileSync(join(root, "b.mjs"), "same\n");
  git("add", ".");
  git("commit", "-qm", "base");
  git("checkout", "-qb", "side");
  writeFileSync(join(root, "a.mjs"), "side\n");
  git("commit", "-qam", "side");
  git("checkout", "-q", "main");
  writeFileSync(join(root, "a.mjs"), "main\n");
  git("commit", "-qam", "main");
  const merge = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "merge", "-q", "side"], { cwd: root, encoding: "utf8" });
  assert.notEqual(merge.status, 0, "the merge conflicts");
  assert.equal(git("ls-files").split("\n").filter((f) => f === "a.mjs").length, 3, "git lists the conflicted file once a stage");
  assert.deepEqual(trackedFiles(root), ["a.mjs", "b.mjs"]);
});

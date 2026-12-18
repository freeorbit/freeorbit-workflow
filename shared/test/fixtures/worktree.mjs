// A git repository with a linked worktree, for the tests of what a worktree reads from its main checkout: git does
// not copy ignored files, such as .env, into a worktree.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Run git in `cwd`, failing the test when it fails. */
export const run = (cwd, ...args) => {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
};
/** A main checkout with an .env of `envText` (none when null), gitignored or tracked, and a worktree of it. */
export const repoWithWorktree = (envText, { ignore = true, track = false } = {}) => {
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

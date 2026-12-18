// The files a branch changes from its base: its commits and untracked files on a computer, and on a pull request in
// CI the merge commit's, as the check workflow's changes job reads them. wf ready, wf done, and wf check use it.

import { spawnSync } from "node:child_process";

import { mergeBase } from "../../../shared/process.mjs";
import { gitProgram } from "../../../shared/shell.mjs";

const git = (root, ...args) => spawnSync(gitProgram(), args, { cwd: root, encoding: "utf8" });
// The changed paths as they are: unquoted, so a name with a byte past ASCII or a tab is read whole, and a move as both its paths.
const DIFF = ["-c", "core.quotePath=false", "diff", "--name-only", "--no-renames", "-z"];
const names = (out) => out.split("\0").filter(Boolean);

/**
 * Files this branch changes from its base, committed or not, or null when the
 * base cannot be found. The remote's base wins, since a local one is often behind.
 */
export function branchChanges(root, base, env = process.env) {
  // On a pull request in CI, HEAD is GitHub's merge commit, and its first parent is the base it merges into,
  // as the check workflow's changes job reads it; so two commits are enough. A commit that is not a merge has none to read.
  if (env.GITHUB_EVENT_NAME === "pull_request") {
    if (git(root, "rev-parse", "--verify", "--quiet", "HEAD^2").status !== 0) return null;
    return names(git(root, ...DIFF, "HEAD^1", "HEAD").stdout);
  }
  const at = mergeBase(root, base);
  if (!at) return null;
  const committed = names(git(root, ...DIFF, at).stdout);
  const untracked = names(git(root, "ls-files", "-z", "--others", "--exclude-standard").stdout);
  return [...new Set([...committed, ...untracked])];
}

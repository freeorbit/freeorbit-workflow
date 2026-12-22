// The files a branch changes from its base: its commits and untracked files on a computer, and on a pull request in
// CI the merge commit's, as the check workflow's changes job reads them. wf ready, wf done, and wf check use it.

import { spawnSync } from "node:child_process";

import { mergeBase } from "../../../shared/process.mjs";
import { gitProgram } from "../../../shared/shell.mjs";

const git = (root, ...args) => spawnSync(gitProgram(), args, { cwd: root, encoding: "utf8" });
// The changed paths as they are: unquoted, so a name with a byte past ASCII or a tab is read whole, and a move as both its paths.
const DIFF = ["-c", "core.quotePath=false", "diff", "--name-only", "--no-renames", "-z"];
const names = (out) => out.split("\0").filter(Boolean);

/** Whether this is a pull request's run in CI. */
const onPull = (env) => env.GITHUB_EVENT_NAME === "pull_request";

/**
 * The commit this branch is measured from, or null when it cannot be found. The remote's base wins, since a local
 * one is often behind.
 */
export function branchBase(root, base, env = process.env) {
  // On a pull request in CI, HEAD is GitHub's merge commit, and its first parent is the base it merges into,
  // as the check workflow's changes job reads it; so two commits are enough. A workflow that checks out the branch's
  // own head may have a merge there too, one of main into the branch, which GITHUB_SHA, GitHub's commit, tells apart.
  if (onPull(env) && git(root, "rev-parse", "--verify", "--quiet", "HEAD^2").status === 0) {
    if (!env.GITHUB_SHA || git(root, "rev-parse", "HEAD").stdout.trim() === env.GITHUB_SHA) return "HEAD^1";
  }
  return mergeBase(root, base) || null;
}

/** Files this branch changes from its base, committed or not, or null when the base cannot be found. */
export function branchChanges(root, base, env = process.env) {
  const at = branchBase(root, base, env);
  if (!at) return null;
  if (onPull(env)) return names(git(root, ...DIFF, at, "HEAD").stdout);
  const committed = names(git(root, ...DIFF, at).stdout);
  const untracked = names(git(root, "ls-files", "-z", "--others", "--exclude-standard").stdout);
  return [...new Set([...committed, ...untracked])];
}

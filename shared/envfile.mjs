// A token for `wf board` or the team server: the environment first, then a
// .env at the repo root (docs/features/board-sync.md, "Token and where sync
// runs"). In a linked worktree, which git gives no copy of an ignored .env,
// the main checkout's .env is read when the worktree's own does not hold the
// name, and only when `mainAgrees` says the main checkout's config sends it
// where the worktree's would: a branch checked out in a worktree must not
// send the main checkout's secret to a host, or under a name, of its own. A
// .env is read only when git ignores it and does not track it, so a token is
// never read from a file that could be committed. Nothing is written
// to process.env, and the token is never logged.

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parseEnv } from "node:util";

const readDefault = (path) => (existsSync(path) ? readFileSync(path, "utf8") : null);

/**
 * { token } from `env`, else from <root>/.env, else from the main checkout's
 * .env when root is a linked worktree; { problem } when the .env holding the
 * name is tracked by git or not ignored, or is the main checkout's and
 * `mainAgrees(mainDir)` is false. `git` runs git in root and returns its
 * output, or "" when git fails.
 */
export function tokenFrom(root, name, { env, git, readEnvFile = readDefault, mainAgrees = () => false }) {
  if (env[name]) return { token: env[name] };
  const here = fromFile(root, name, { git, readEnvFile, where: ".env" });
  if (here.token || here.problem) return here;
  const main = mainCheckout(git);
  if (!main || same(main, root)) return {};
  const there = fromFile(main, name, { git: (args) => git(["-C", main, ...args]), readEnvFile, where: "the main checkout's .env" });
  if (there.token && !mainAgrees(main)) return { problem: `the main checkout's .env is not read for ${name}: this worktree's config sends the token somewhere the main checkout's does not; set ${name} in the environment, or in this worktree's gitignored .env` };
  return there;
}

// One folder by two names, such as macOS's /var and /private/var, is one.
const real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};
const same = (a, b) => real(a) === real(b);

const fromFile = (dir, name, { git, readEnvFile, where }) => {
  const text = readEnvFile(join(dir, ".env"));
  if (text === null) return {};
  const value = parseEnv(text)[name];
  if (!value) return {};
  if (git(["ls-files", "--", ".env"]).trim()) return { problem: `${where} is tracked by git, so ${name} is not read from it; untrack it and rotate the token` };
  if (!ignored(git)) return { problem: `${where} is not in .gitignore, so ${name} is not read from it; add .env to .gitignore` };
  return { token: value };
};

// The main checkout is the folder holding the repository's common .git, as
// features/screens/lib/state.mjs finds it for the screens record; a bare repository,
// or one whose .git is kept elsewhere, has none.
const mainCheckout = (git) => {
  const common = git(["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim();
  // resolve: the folder in this platform's own form, as git writes C:/... on Windows.
  return common && basename(common) === ".git" ? resolve(dirname(common)) : null;
};

// check-ignore -v prints the rule that decides the path, as
// <source>:<line>:<pattern><TAB><path>, and nothing when no rule does. A
// pattern starting with ! un-ignores it.
// The source may hold colons of its own, such as a Windows drive's, so the line and pattern are the first :<digits>: on.
export const ignored = (git) => {
  const line = git(["check-ignore", "-v", "--", ".env"]).trim();
  const pattern = line.split("\t")[0].match(/^.*?:\d+:(.*)$/s)?.[1] ?? "";
  return Boolean(line) && !pattern.startsWith("!");
};

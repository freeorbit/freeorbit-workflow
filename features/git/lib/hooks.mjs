// The git hooks that hold branches.md: nothing is committed or pushed to a
// protected branch (the base, or a release line), and a pushed branch is named
// <scope>/<slug>, with its scope from `scopes` or an area's id, or as the
// project's branches.pattern says. A runner the project already uses, named in
// hooks.chain, runs after the kit's check passes.
//
//   wf hooks install      write the shims to .workflow/hooks/ and point this clone at them
//   wf hooks pre-commit   run by the shim
//   wf hooks pre-push     run by the shim, with git's ref lines on stdin

import { execFileSync, spawnSync } from "node:child_process";
import { accessSync, chmodSync, closeSync, constants, existsSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { branchPattern } from "../../config/lib/refs.mjs";
import { gitProgram, onWindowsPath, shell } from "../../../shared/shell.mjs";

export const HOOKS_PATH = ".workflow/hooks";
export const HOOKS = ["pre-commit", "pre-push"];

/** A hook's shim: it runs the kit from the project's own install, so it needs no network. */
export function shim(hook) {
  return [
    "#!/bin/sh",
    "# Holds the branch rules in branches.md through the workflow kit. Written by wf hooks install.",
    'wf="$(git rev-parse --show-toplevel)/node_modules/.bin/wf"',
    'if [ ! -x "$wf" ]; then echo "Branch rules: the workflow kit is not installed; run the package install first." >&2; exit 1; fi',
    `exec "$wf" hooks ${hook} "$@"`,
    "",
  ].join("\n");
}

/** The scopes a branch may start with: the config's scopes and every area id. */
export function scopesOf(config) {
  return [...new Set([...config.scopes, ...config.areas.map((area) => area.id)])];
}

/** True for a branch nothing is committed or pushed to directly. */
export function isProtected(branch, config) {
  return config.branches.protected.some((pattern) => {
    let match;
    try {
      match = new RegExp(`^(?:${pattern})$`);
    } catch {
      throw new Error(`branches.protected has ${JSON.stringify(pattern)}, which is not a valid pattern`);
    }
    return match.test(branch);
  });
}

/** What a branch is named as, for a message: the project's pattern, or <scope>/<slug>. */
export function nameForm(config) {
  return config.branches.pattern ? "as branches.pattern says" : "<scope>/<slug>";
}

/** Why a slug breaks the rules, or "". */
function slugProblem(slug, config) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return `"${slug}" is not lowercase words joined by hyphens.`;
  if (slug.length > config.branches.slugMax) return `"${slug}" is longer than ${config.branches.slugMax} characters.`;
  return "";
}

/** Why a branch name breaks the rules, or "" when it keeps them. */
export function nameProblem(branch, config) {
  if (isProtected(branch, config)) return "";
  const known = scopesOf(config);
  const pattern = branchPattern(config);
  if (pattern) {
    const match = pattern.exec(branch);
    if (!match) return `"${branch}" does not match branches.pattern, ${config.branches.pattern}. Rename it before pushing: git branch -m <name>.`;
    const { scope, slug } = match.groups ?? {};
    if (scope !== undefined && !known.includes(scope)) return `"${scope}" is not a scope. Use one of: ${known.join(", ")}.`;
    return slug === undefined ? "" : slugProblem(slug, config);
  }
  const [scope, slug, ...rest] = branch.split("/");
  if (rest.length || slug === undefined) return `"${branch}" is not <scope>/<slug>, such as workflow/branch-rules. Rename it before pushing: git branch -m <scope>/<slug>.`;
  // A tool that names its own branches, such as claude/… or Orca's, is renamed before the first push.
  if (!known.includes(scope)) return `"${scope}" is not a scope. Use one of: ${known.join(", ")}. Rename the branch before pushing: git branch -m <scope>/<slug>.`;
  return slugProblem(slug, config);
}

/** The problems with a push, from the lines git gives pre-push: `<local ref> <sha> <remote ref> <sha>`. */
export function pushProblems(lines, config) {
  return lines
    .map((line) => line.split(" ")[2] ?? "")
    .filter((ref) => ref.startsWith("refs/heads/"))
    .map((ref) => ref.slice("refs/heads/".length))
    .map((branch) => (isProtected(branch, config) ? `${branch} takes changes only through a pull request.` : nameProblem(branch, config)))
    .filter(Boolean);
}

/** A line when this clone does not run the hooks, or "". */
export function hooksLine(hooksPath) {
  return hooksPath === HOOKS_PATH ? "" : "branch hooks off: run npx wf hooks install. See branches.md.";
}

/** This clone's core.hooksPath, or "". */
export function hooksPathOf(root) {
  try {
    return execFileSync(gitProgram(), ["config", "core.hooksPath"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

/** Write the shims and point this clone at them; returns what it did. */
export function install(root, git = (args) => execFileSync(gitProgram(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })) {
  // An install outside a clone, such as a packed copy or a container build, has no hooks to set.
  try {
    git(["rev-parse", "--git-dir"]);
  } catch {
    return ["not a git clone: hooks not installed"];
  }
  mkdirSync(join(root, HOOKS_PATH), { recursive: true });
  for (const hook of HOOKS) {
    const file = join(root, HOOKS_PATH, hook);
    writeFileSync(file, shim(hook));
    chmodSync(file, 0o755);
    // Windows has no execute bit, so a shim committed there is 644 to git, and Linux and macOS clones would see it change
    // after each install. One git already tracks, unchanged from what is staged, is marked executable in the index
    // instead; one that changed is left for the person to add, since marking it would stage the change with it.
    if (process.platform === "win32") {
      try {
        const shim = `${HOOKS_PATH}/${hook}`;
        if (git(["ls-files", "-s", "--", shim]).startsWith("100644") && !git(["diff", "--name-only", "--", shim]).trim()) git(["update-index", "--chmod=+x", "--", shim]);
      } catch {
        // Not tracked yet: nothing to mark; the first install after it is added marks it.
      }
    }
  }
  // A failed config write leaves the hooks off but must not fail the package install; wf tools reports it.
  try {
    git(["config", "core.hooksPath", HOOKS_PATH]);
  } catch {
    return [`${HOOKS_PATH}: written`, "core.hooksPath could not be set: hooks are off; run git config core.hooksPath " + HOOKS_PATH];
  }
  return [`${HOOKS_PATH}/${HOOKS.join(`, ${HOOKS_PATH}/`)}: written`, `core.hooksPath: ${HOOKS_PATH}`];
}

/** Whether a script starts with #!, as one a program runs does. */
function startsWithShebang(file) {
  const head = Buffer.alloc(2);
  const fd = openSync(file, "r");
  try {
    return readSync(fd, head, 0, 2, 0) === 2 && head.toString("latin1") === "#!";
  } finally {
    closeSync(fd);
  }
}

/**
 * The command hooks.chain runs for a hook, as [file, args], or null when
 * nothing is chained or the chained folder has no script for this hook.
 * `gitHooks` is git's own hooks folder, where pre-commit looks for a hook it
 * replaced.
 */
export function chained(root, config, hook, args = [], gitHooks = "", platform = process.platform) {
  const chain = config.hooks.chain;
  if (!chain) return null;
  const runner = (name, argv) => {
    // The project's own install first, as npm i -D lefthook puts it, which is not on the PATH a hook runs with.
    const own = join(root, "node_modules", ".bin", name);
    if (platform !== "win32") return [existsSync(own) ? own : name, argv];
    // Windows: npm's sh shim beside its .cmd, which sh reads; else the runner on PATH alone, never the project's folder,
    // and one that is not an .exe, such as an npm .cmd, through sh. With none, it is not installed, and no bare name runs.
    if (existsSync(own)) return [shell(), [own, ...argv]];
    const file = onWindowsPath(name);
    if (!file) return [name, argv, "missing"];
    return /\.exe$/i.test(file) ? [file, argv] : [shell(), ["-c", '"$0" "$@"', file, ...argv]];
  };
  if (chain === "pre-commit") return runner("pre-commit", ["hook-impl", "--config=.pre-commit-config.yaml", `--hook-type=${hook}`, `--hook-dir=${gitHooks}`, "--skip-on-missing-config", "--", ...args]);
  if (chain === "lefthook") return runner("lefthook", ["run", hook, ...args]);
  const script = resolve(root, chain, hook);
  if (!existsSync(script)) return null;
  // Windows runs no script by itself, and has no execute bit to read: one with a #! line runs by it, as git runs it, and
  // one with none, as husky v9 writes them, is read by sh, as on Linux.
  if (platform === "win32") return startsWithShebang(script) ? [shell(), ["-c", '"$0" "$@"', script, ...args]] : [shell(), ["-e", script, ...args]];
  // A script git could run itself runs as itself; one with no execute bit, as husky writes them, runs through sh.
  try {
    accessSync(script, constants.X_OK);
    return [script, args];
  } catch {
    return [shell(), ["-e", script, ...args]];
  }
}

/**
 * git's own hooks folder, where pre-commit leaves a hook it replaced. Not
 * `--git-path hooks`, which follows core.hooksPath to the kit's own folder.
 */
function gitHooksDir(root) {
  try {
    return join(resolve(root, execFileSync(gitProgram(), ["rev-parse", "--git-common-dir"], { cwd: root, encoding: "utf8" }).trim()), "hooks");
  } catch {
    return join(root, ".git", "hooks");
  }
}

/**
 * Run one hook; returns its exit code and the lines to print on stderr. When
 * the kit's check passes, the chained runner gets the hook's arguments and,
 * for pre-push, the same lines git gave on stdin. `run` stands in for spawning
 * it in a test.
 */
export function runHook(root, config, hook, { branch, input, args = [], run } = {}) {
  const lines = hook === "pre-push" ? (input ?? readFileSync(0, "utf8")) : "";
  const problems =
    hook === "pre-commit"
      ? (() => {
          const current = branch ?? execFileSync(gitProgram(), ["branch", "--show-current"], { cwd: root, encoding: "utf8" }).trim();
          return isProtected(current, config) ? [`do not commit on ${current}. Start a branch named ${nameForm(config)}: git switch -c <name>.`] : [];
        })()
      : pushProblems(lines.split("\n").filter(Boolean), config);
  if (problems.length) return { code: 1, lines: [...problems.map((problem) => `Branch rules: ${problem}`), "See branches.md."] };
  // A folder that is not there, such as a typo, would quietly run nothing; it stops the hook instead.
  const chain = config.hooks.chain;
  if (chain && !["pre-commit", "lefthook"].includes(chain) && !existsSync(resolve(root, chain))) return { code: 1, lines: [`hooks.chain names ${chain}, which is not in the project. Fix the name, or empty hooks.chain.`] };
  const next = chained(root, config, hook, args, config.hooks.chain === "pre-commit" ? gitHooksDir(root) : "");
  if (!next) return { code: 0, lines: [] };
  const [file, argv, missing] = next;
  if (missing) return { code: 1, lines: [`hooks.chain runs ${file}, which is not installed here. Install it, or empty hooks.chain.`] };
  const spawn = run ?? ((f, a, stdin) => spawnSync(f, a, { cwd: root, input: stdin, stdio: ["pipe", "inherit", "inherit"] }));
  const done = spawn(file, argv, lines);
  if (done.error?.code === "ENOENT") return { code: 1, lines: [`hooks.chain runs ${file}, which is not installed here. Install it, or empty hooks.chain.`] };
  return { code: done.status ?? 1, lines: done.status === 0 ? [] : [`hooks.chain: ${config.hooks.chain} stopped the ${hook}.`] };
}

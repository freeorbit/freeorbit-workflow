// The highest number each run of IDs has reached anywhere this clone can see: every branch, origin's and its own, and
// every worktree's files, uncommitted ones included. reserve.mjs starts the shared counter past it, so a number taken
// by hand, or by an older kit, is never given out again.
//
// A series is an ID without its number: Q for Q-012, D-GM, SEC, CH, GM for a story, and "" for a chunk with no letters,
// such as 37n. A number counts where an ID is defined, a table's first cell or a heading, so an example in a sentence
// moves nothing; a finding's counts anywhere in the ledger's files, whose Highest IDs and Used and dropped lines name the ones gone.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, posix } from "node:path";

import { gitProgram } from "../../../../shared/shell.mjs";

// A git hook sets these for the repository it runs in, and another worktree's files would be read by them.
const HOOK_ENV = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_PREFIX"];

// A sign-in git does not already hold is a failure, never a question: not in the terminal, nor in a desktop's password
// window, which GIT_ASKPASS or SSH_ASKPASS opens whatever GIT_TERMINAL_PROMPT says. An empty GIT_ASKPASS is none.
export const SILENT = { GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "", SSH_ASKPASS_REQUIRE: "never", GCM_INTERACTIVE: "never" };

/** Git in a folder, with no prompt, its messages in English, and a time limit: spawnSync's result, its output as text. */
export function gitIn(cwd, args, { input, timeout = 15_000, env = {} } = {}) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !HOOK_ENV.includes(name)));
  return spawnSync(gitProgram(), args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    timeout,
    input: input ?? "",
    env: { ...clean, LC_ALL: "C", ...SILENT, ...env },
  });
}

const firstLine = (res) => String(res.error?.message || res.stderr || `exit ${res.status}`).trim().split("\n")[0];

/** The searches that find these series: each a pattern, the files it holds in, and how a hit is read. */
function searches(config, wants) {
  const { ledger, ledgerReviews, ledgerClosed, ledgerClosedDetails } = config.logs;
  const of = (test) => wants.filter(test).map((want) => want.series);
  const findings = of((want) => want.kind === "finding");
  const bare = of((want) => want.series === "");
  const defined = of((want) => want.kind !== "finding" && want.series !== "");
  const out = [];
  // The kit's own docs hold example IDs, such as DS-GM-22.
  if (defined.length) out.push({ pattern: `^(\\| *|#{2,4} +)\`?\\[?(${defined.join("|")})-[0-9]+`, paths: ["*.md", ...(config.docs?.workflow ? [`:(exclude)${config.docs.workflow}`] : [])] });
  if (findings.length) out.push({ pattern: `(^|[^A-Za-z0-9_-])(${findings.join("|")})-[0-9]{3,}`, paths: [ledger, ledgerReviews, ledgerClosed, ledgerClosedDetails].filter(Boolean) });
  if (bare.length) {
    const { file, done } = config.buildOrder;
    // The number, its letters or lane, then the cell's end or a title, so a table of dates in the same file counts for nothing.
    out.push({ pattern: "^\\| *`?[0-9]{1,4}([a-z][a-z0-9]*)?(-[a-z]+)?`?([. ]|\\|)", paths: [file, done, `${posix.dirname(file)}/build-order`], number: /^\|\s*`?()(\d+)/ });
  }
  return out;
}

/** The other worktrees' folders for this project, which may sit below the repository's top; a bare repository has no files. */
function worktrees(root) {
  const prefix = gitIn(root, ["rev-parse", "--show-prefix"]).stdout.trim();
  const list = gitIn(root, ["worktree", "list", "--porcelain"]).stdout;
  const top = gitIn(root, ["rev-parse", "--show-toplevel"]).stdout.trim();
  return list
    .split("\n\n")
    .filter((entry) => entry && !/^bare$/m.test(entry))
    .map((entry) => entry.split("\n")[0].slice("worktree ".length))
    .filter((dir) => dir !== top)
    .map((dir) => join(dir, prefix))
    .filter((dir) => existsSync(dir));
}

/**
 * Every number these series have in sight, as a Map of series to a Set of numbers. `wants` is [{ series, kind }].
 * Throws when any of it cannot be read, a folder that is no repository included, since a number missed is one given twice.
 */
export function numbersSeen(root, config, wants) {
  const seen = new Map(wants.map((want) => [want.series, new Set()]));
  const here = gitIn(root, ["rev-parse", "--git-dir"]);
  if (here.status !== 0) throw new Error(firstLine(here));
  const head = gitIn(root, ["rev-parse", "--verify", "--quiet", "HEAD"]).stdout.trim();
  const dirs = worktrees(root);
  for (const { pattern, paths, number = /([A-Z][A-Z0-9-]*-)([0-9]+)$/ } of searches(config, wants)) {
    const find = new RegExp(pattern, "g");
    const take = (line) => {
      for (const [hit] of line.matchAll(find)) {
        const match = number.exec(hit);
        if (match) seen.get(match[1].slice(0, -1))?.add(Number(match[2]));
      }
    };
    /** Git's output, "" when it found nothing. Any other end could hide a number, so it stops here, but for another worktree left half removed. */
    const read = (cwd, args, mayFail = false) => {
      const res = gitIn(cwd, args, { timeout: 60_000 });
      if (res.status === 0) return res.stdout;
      if (mayFail || (args[0] === "grep" && res.status === 1 && !res.error)) return "";
      throw new Error(`git ${args[0]} failed: ${firstLine(res)}`);
    };
    const grep = (cwd, extra, mayFail) => read(cwd, ["grep", "-h", "-I", "-E", "--no-color", "--no-line-number", "--no-column", "--no-recurse-submodules", ...extra, "--", ...paths], mayFail).split("\n").forEach(take);
    if (head) grep(root, ["-e", pattern, head]);
    grep(root, ["--untracked", "-e", pattern]);
    for (const dir of dirs) grep(dir, ["--untracked", "-e", pattern], true);
    // The other branches by the lines they add, not each one's whole tree: squash-merged ones pile up, and 300 took six seconds.
    const log = read(root, ["log", "--branches", "--remotes=origin", ...(head ? ["--not", head] : []), "--cc", "-U0", "--format=", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--", ...paths]);
    for (const line of log.split("\n")) if (line.startsWith("+") && !line.startsWith("+++ ")) take(line.replace(/^\++/, ""));
  }
  return seen;
}

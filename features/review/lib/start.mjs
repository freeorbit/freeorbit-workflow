// Where a review run starts, so it reads what no run has. While review.gates.pr holds every pull request to a review,
// that is what the branch adds to the base, less what its own runs read: neither what the base brought in, nor, after a
// conflict resolved by hand, anything but the files it was in. `wf scan diff` and the choice page ask here.

import { git, gitRun, zPaths } from "../../../shared/process.mjs";
import { matcher } from "../../config/lib/config.mjs";
import { lightRanges, recordedAt, runCommits, stateCommit, wholeState } from "./ledger.mjs";
import { baseCommit, baseRemote, changedFiles, ledgerFiles, ownFiles } from "./ledgerfiles.mjs";
import { configAt, reviewIgnored } from "./gate.mjs";

// The most of the branch's runs weighed against each other, the newest first: each is one merge in memory and a diff.
const MOST_RUNS = 6;
// The start is a commit only this clone holds, with no person's work in it, so it is made the same whoever makes it.
const MAKER = ["-c", "user.name=wf", "-c", "user.email=wf@localhost"];
const MADE_AT = { GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z" };

const text = (root, args) => git(root, args, { quiet: true }).trim();
const lines = (out) => out.split("\n").filter(Boolean);
const isAncestor = (root, a, b) => gitRun(root, ["merge-base", "--is-ancestor", a, b]).status === 0;
/** Of commits as the ledger names them, those this clone holds, as a Map of each name to its whole hash, in their order and from one git call. */
export function heldOf(root, named) {
  const names = [...new Set(named.filter(Boolean))];
  if (!names.length) return new Map();
  const out = gitRun(root, ["cat-file", "--batch-check=%(objecttype) %(objectname)"], { input: names.map((name) => `${name}^{commit}\n`).join("") });
  const found = lines(out.status === 0 ? out.stdout : "").map((line) => line.match(/^commit ([0-9a-f]+)$/)?.[1]);
  return new Map(names.map((name, i) => [name, found[i]]).filter(([, hash]) => hash));
}

/**
 * The git options that run `instead` for each merge driver this clone sets: neither GitHub nor CI has one, and it can
 * drop one side without a word. By default a command that fails, so what a driver would settle counts as a conflict.
 */
export const noDrivers = (root, instead = "false") => lines(text(root, ["config", "--name-only", "--get-regexp", "^merge\\..*\\.driver$"])).flatMap((name) => ["-c", `${name}=${instead}`]);

/**
 * Git's own merge of two commits, made a commit so any diff can start from it, as { commit, conflicts }, the files it
 * conflicts in, whose text there holds git's marks; or null when git cannot make it, as one older than 2.38.
 */
export function mergedCommit(root, ours, theirs) {
  const merged = gitRun(root, [...noDrivers(root), "merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", ours, theirs]);
  if (merged.status !== 0 && merged.status !== 1) return null;
  const [tree, ...conflicts] = zPaths(merged.stdout);
  const made = gitRun(root, [...MAKER, "commit-tree", tree, "-p", ours, "-p", theirs, "-m", "a review's start: what was read, on the base merged in since"], { env: MADE_AT });
  return made.status === 0 ? { commit: made.stdout.trim(), conflicts } : null;
}

/**
 * The base as the head holds it, as { bases, commit, conflicts }: its merge base with the base's tip, or, after a
 * criss-cross merge, git's own merge of each of them, since one alone would hide what a merge took back of another.
 * Null with no history in common, or when git cannot merge them.
 */
function baseHeld(root, tip) {
  const bases = lines(text(root, ["merge-base", "--all", "HEAD", tip]));
  if (!bases.length) return null;
  let at = { commit: bases[0], conflicts: [] };
  for (const other of bases.slice(1)) {
    const both = mergedCommit(root, at.commit, other);
    if (!both) return null;
    at = { commit: both.commit, conflicts: [...at.conflicts, ...both.conflicts] };
  }
  return { bases, tip, line: new Set(lines(text(root, ["rev-list", "--first-parent", tip]))), ...at };
}

/**
 * Where a run after the one at `run` starts, as { since, conflicts }: what that one read, on the base the head holds
 * now. Null when git cannot merge the two, or when the run shares with the base a commit that is not on the base's own
 * line, as after the branch it was built on landed by a merge commit: the run was compared with a base that did not
 * hold that branch's change yet, so it may have taken some of it back unseen.
 */
function carried(root, run, base) {
  if (lines(text(root, ["merge-base", "--all", run, base.tip])).some((each) => !base.line.has(each))) return null;
  if (base.bases.every((each) => isAncestor(root, each, run))) return { since: run, conflicts: [] };
  const merged = mergedCommit(root, run, base.commit);
  return merged && { since: merged.commit, conflicts: [...new Set([...base.conflicts, ...merged.conflicts])] };
}

/** How much a run from `since` reads, of the files a review holds, as [files, lines]: a file a merge conflicted in counts, changed or not. */
function toRead(root, { since, conflicts }, ignored) {
  const out = git(root, ["diff", "-z", "--no-renames", "--ignore-submodules=dirty", "--numstat", since, "HEAD"], { quiet: true });
  const changed = zPaths(out).map((line) => line.split("\t")).filter(([, , file]) => file && !ignored(file));
  const size = changed.reduce((sum, [added, removed]) => sum + (Number(added) || 0) + (Number(removed) || 0), 0);
  return [new Set([...changed.map(([, , file]) => file), ...conflicts.filter((file) => !ignored(file))]).size, size];
}

/** The ledger's files, the one with the newest run first. */
const newestFirst = (files) => files.toSorted((a, b) => recordedAt(b.text).localeCompare(recordedAt(a.text)));

/** The commits a ledger file's runs were at: its last one's, its last deep one's, and each light run's end. */
const runsNamed = (words) => [stateCommit(words, "Last reviewed"), stateCommit(words, "Deep reviewed"), ...lightRanges(words).map((range) => range.match(/\.\.([0-9a-f]{7,40})\b/)?.[1])].filter(Boolean);

/** The commits a branch's own runs were at, the newest file first: of a file the base has too, those the base's does not name. */
function runsOf(root, config, files, base) {
  const [changed, own] = [changedFiles(root, config), ownFiles(root, config)];
  return newestFirst(files).flatMap((file) => {
    // On disk, not as committed: a run just recorded may not be committed yet.
    if (own(file.path)) return runsNamed(file.text);
    if (!changed(file.path)) return [];
    const before = new Set(runsNamed(git(root, ["show", `${base}:${file.path}`], { quiet: true })));
    return runsNamed(file.text).filter((commit) => !before.has(commit));
  });
}

/**
 * The review settings a run on a pull request's branch reads by, as { diffExclude, depFiles }: what both the branch's
 * config and the base's leave out, since CI's gate goes by the base's. Either list as it is while the base's cannot be read.
 */
function heldSettings(root, config, tip) {
  const { diffExclude, depFiles } = config.review;
  const base = configAt(root, tip)?.review;
  if (!base) return { diffExclude, depFiles };
  return { diffExclude: diffExclude.filter((glob) => base.diffExclude.includes(glob)), depFiles: [...new Set([...depFiles, ...base.depFiles])] };
}

/** What a run left out that is code by `review` now, as { globs }, or null for nothing, by its config and the base's as it held it then. */
function outgrown(root, config, run, review) {
  const then = configAt(root, run)?.review;
  if (!then) return null;
  const tip = baseCommit(root, config);
  const its = tip ? configAt(root, text(root, ["merge-base", run, tip]) || run)?.review : null;
  const globs = then.diffExclude.filter((glob) => !review.diffExclude.includes(glob) && (its ?? then).diffExclude.includes(glob));
  return globs.length || review.depFiles.some((file) => !then.depFiles.includes(file)) ? { globs } : null;
}

/** Whether a run here reads a pull request's branch alone: every one is held to a review, and this is not the base branch. */
export const onBranch = (root, config) => gateOn(config) && text(root, ["branch", "--show-current"]) !== config.design.base;

/** The settings a run from a commit named by hand reads by: on a branch the same as from the scan's own start, else null for the config's. */
export function namedSettings(root, config) {
  const tip = onBranch(root, config) && baseCommit(root, config);
  return tip ? heldSettings(root, config, tip) : null;
}

/** The commands that bring the base into this clone, for a scan that cannot tell the branch's change without it. */
function fetchAdvice(root, config) {
  const { base } = config.design;
  const remote = baseRemote(root, config);
  if (!remote) return `Set which remote has it, git config branch.${base}.remote <remote>, and fetch it`;
  const deepen = text(root, ["rev-parse", "--is-shallow-repository"]) === "true" ? " --unshallow" : "";
  return `Fetch it: git fetch${deepen} ${remote} +refs/heads/${base}:refs/remotes/${remote}/${base}`;
}

/**
 * What a light run on a branch reads while every pull request is held to a review, as `runStart` gives it: the base's
 * code was read in its own, so a branch's first run starts where it parts from the base, and a later one from the run
 * that leaves the least to read, carried onto the base the head holds now.
 */
function branchStart(root, config, files, short) {
  const noBase = (why) => ({ problem: `${why}, so the scan cannot tell this branch's change from the base's. ${fetchAdvice(root, config)}. Then run this again, or name the commit to start from.` });
  const tip = baseCommit(root, config);
  if (!tip) return noBase(`no ${config.design.base} from a remote is in this clone`);
  const base = baseHeld(root, tip);
  if (!base) return noBase(`git found no commit this branch and ${config.design.base} share, or could not merge the ones they do, which needs git 2.38`);
  const review = heldSettings(root, config, tip);
  const ignored = reviewIgnored({ ...config, review: { ...config.review, ...review } });
  const runs = [...new Set(heldOf(root, runsOf(root, config, files, base.bases[0])).values())].slice(0, MOST_RUNS);
  // The fewest files, then lines: the marks of a conflict add lines, though the rest of the branch was read before.
  const starts = [
    ...runs.filter((run) => !outgrown(root, config, run, review)).map((run) => ({ ...carried(root, run, base), from: run, sides: [run, ...base.bases], words: `this branch's run at ${short(run)}` })).filter((start) => start.since),
    { since: base.commit, conflicts: base.conflicts, from: base.bases[0], sides: base.bases, words: `where this branch parts from ${config.design.base}, at ${short(base.bases[0])}` },
  ].map((start) => ({ ...start, read: toRead(root, start, ignored) }));
  const { since, from, sides, words, conflicts } = starts.reduce((best, each) => ((each.read[0] - best.read[0] || each.read[1] - best.read[1]) < 0 ? each : best));
  const said = `${words}${since === from ? "" : `, with ${config.design.base} as this branch holds it merged in`}`;
  return { since, from, words: said, conflicts: conflicts.filter((file) => !ignored(file)), froms: [{ since, sides, conflicts, words: said }], review, gated: true };
}

/** The files the head tracks that a run's config left out and are code by `review` now, which that run did not read. */
function grownFiles(root, config, run, review) {
  const then = outgrown(root, config, run, review);
  if (!then?.globs.length) return [];
  const [was, now] = [matcher(then.globs), matcher(review.diffExclude)];
  return zPaths(git(root, ["ls-tree", "-r", "-z", "--name-only", "--full-tree", "HEAD"], { quiet: true })).filter((file) => was(file) && !now(file));
}

/**
 * Where a run starts, light or deep, as { froms, range, words, conflicts, review, gated, whole, since }. It reads all
 * that differs from any of `froms`, each { since, sides, conflicts, words }: the commit a diff is from, and, where that
 * is git's own merge, the commits it merged and the files it conflicts in, whose text there holds git's marks. `range` is what to
 * record it by; `conflicts` the files read whatever a diff shows; `review` the settings it reads by; `gated` whether it
 * reads the branch alone; and `whole` files to read though nothing changed them. Or { problem }, why it cannot be told.
 * Null when nothing was reviewed yet.
 *
 * A light run on a branch, while review.gates.pr is on, is `branchStart`'s. Any other starts from the newest run git
 * here holds, a deep one from the newest deep run, since the base may hold code no run has read. A deep run on such a
 * branch starts from what a light one does as well: from the last deep run alone, a file whose newer text on the base a
 * merge took back reads as unchanged.
 */
export function runStart(root, config, { light = true } = {}) {
  const files = newestFirst(ledgerFiles(root, config));
  const state = wholeState(files, ownFiles(root, config));
  if (!state.last) return null;
  const head = text(root, ["rev-parse", "--short", "HEAD"]);
  const short = (commit) => text(root, ["rev-parse", "--short", commit]) || commit.slice(0, 7);
  const ranged = (start) => (start.problem ? start : { ...start, range: `${short(start.from)}..${head}` });
  const branch = onBranch(root, config) ? branchStart(root, config, files, short) : null;
  if (branch && (light || branch.problem)) return ranged(branch);
  const deep = !light && state.deep;
  // While light runs leave the base's code to its own pull requests, the last one is no place for a deep run to start.
  if (!light && !deep && gateOn(config)) return { problem: "no deep run is recorded yet, and with review.gates.pr on a light run does not read what the base holds, so only a full run reads it all: npx wf scan full." };
  const line = light || !deep ? "Last reviewed" : "Deep reviewed";
  const named = [(deep || state.last).commit, ...files.map((file) => stateCommit(file.text, line)), ...files.flatMap((file) => runCommits(file.text, line).slice(1))];
  const [since] = heldOf(root, named).values();
  if (!since) return { problem: `git here holds none of the commits the ledger's ${line} lines name, such as ${named[0]}, as in a clone made after their branches were deleted. Run npx wf scan full, or name the commit to start from` };
  const review = branch?.review ?? { diffExclude: config.review.diffExclude, depFiles: config.review.depFiles };
  const words = `${light ? "the last run" : deep ? "the last deep run" : "the last run, as no deep one is recorded"}, at ${short(since)}`;
  return ranged({ since, from: since, words, conflicts: branch?.conflicts ?? [], froms: [{ since, sides: [since], conflicts: [], words }, ...(branch?.froms ?? [])], review, gated: false, whole: grownFiles(root, config, since, review) });
}

/** Whether every pull request is held to a review: review.gates.pr on. */
export const gateOn = (config) => ["light", "deep"].includes(config.review.gates?.pr);

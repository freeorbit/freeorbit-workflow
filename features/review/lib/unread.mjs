// The code on the base branch that no run read. While review.gates.pr is on, a light run on a branch leaves the base's
// code to the pull requests that brought it, so what came in with no review, as a bot's or an admin's merge can, is
// named by `wf scan` and counted on the choice page, for a deep run to read.

import { git, gitRun, zPaths } from "../../../shared/process.mjs";
import { plural } from "../../../shared/words.mjs";
import { reviewIgnored } from "./gate.mjs";
import { lightRanges, runCommits } from "./ledger.mjs";
import { baseCommit, ledgerFiles } from "./ledgerfiles.mjs";
import { gateOn, heldOf, mergedCommit, noDrivers } from "./start.mjs";

// The most of the base's commits looked through, the most landings compared with the run they recorded, and the most named.
const MOST_COMMITS = 500;
const MOST_COMPARED = 60;
const MOST_NAMED = 5;
// Before each commit's hash in git's output: no path or ledger line starts with it.
const MARK = "\u0001";

const text = (root, args) => git(root, args, { quiet: true });
const lines = (out) => out.split("\n").filter(Boolean);
/** Each commit's part of a git log whose format starts with MARK, as [hash, the rest]. */
const parts = (out) => out.split(MARK).slice(1).map((entry) => {
  const [hash] = entry.match(/^[0-9a-f]+/) ?? [""];
  return [hash, entry.slice(hash.length)];
});

/** The commits a recorded light run read, of those `among`: its range's own line, so none that a merge in it brought. */
function readByRuns(root, files, among) {
  const ends = [...new Set(files.flatMap((file) => lightRanges(file.text)))].map((range) => range.match(/\b([0-9a-f]{7,40})\.\.([0-9a-f]{7,40})\b/)).filter(Boolean);
  const held = heldOf(root, ends.flatMap(([, from, to]) => [from, to]));
  const read = new Set();
  for (const [, from, to] of ends) {
    const end = held.get(to);
    if (!end || !among.has(end)) continue;
    const start = held.get(from);
    for (const commit of start ? lines(text(root, ["rev-list", "--first-parent", end, `^${start}`])) : [end]) read.add(commit);
  }
  return read;
}

/** Whether a landing holds code the run it recorded at `run` did not read: it is not git's own merge of that run with what it landed on. */
function movedOn(root, landing, run, ignored) {
  const parent = text(root, ["rev-parse", "--verify", "--quiet", `${landing}^1`]).trim();
  const merged = parent && mergedCommit(root, run, parent);
  if (!merged) return false;
  return zPaths(text(root, ["diff", "-z", "--no-renames", "--ignore-submodules=dirty", "--name-only", merged.commit, landing])).some((file) => !ignored(file));
}

/**
 * The commits the base holds, which this branch holds too, that changed code since the last deep run and that no run
 * read, as { commits, all }: short hashes, the newest first, and whether every commit was looked at. A merge changed what
 * it holds that git's own merge of its parents does not, as a conflict resolved by hand. None is named that recorded a run of its own and holds only what it read, where git
 * here still has that run; none a light run's range has; and none the run from `start` is about to read. A deferral or
 * a verdict alone is no run. None while the gate is off, when every run reads what the base brought. Null when it
 * cannot be told: no deep run is recorded, or git here holds the commit of none.
 */
export function unreadOnBase(root, config, start) {
  if (!gateOn(config)) return { commits: [], all: true };
  const files = ledgerFiles(root, config);
  const tip = baseCommit(root, config);
  // Every deep run held, not the newest alone: one on a branch that parted earlier does not undo what another read.
  const deep = [...heldOf(root, files.flatMap((file) => runCommits(file.text, "Deep reviewed"))).values()];
  if (!deep.length || !tip) return null;
  const since = deep.map((commit) => `^${commit}`);
  let all = true;
  // Git's own text merge for each driver: one that fails leaves no conflict's marks, so the merge would read as git's own.
  const drivers = noDrivers(root, "git merge-file --marker-size=%L %A %O %B");
  // A log git could not make, as one too old for --diff-merges=remerge, leaves its commits not looked at.
  const log = (...args) => {
    const out = gitRun(root, [...drivers, "log", "--no-show-signature", "--no-renames", "--ignore-submodules=dirty", "--no-color", "--no-ext-diff", "--no-textconv", `--format=${MARK}%H`, "-n", String(MOST_COMMITS), ...args], { maxBuffer: 1 << 30 });
    const found = out.status === 0 ? parts(out.stdout) : [];
    if (out.status !== 0 || found.length === MOST_COMMITS) all = false;
    return found;
  };
  const ignored = reviewIgnored(start?.review ? { ...config, review: { ...config.review, ...start.review } } : config);
  // Merges apart, so a git that cannot show them still names the rest; one of three parents or more git makes only when nothing conflicts.
  const looked = [log("--no-merges", "-z", "--name-only", tip, ...since), log("--min-parents=2", "--max-parents=2", "-z", "--name-only", "--diff-merges=remerge", tip, ...since)].flat();
  const changed = new Set(looked.filter(([, rest]) => zPaths(rest.replace(/^[\n\0]+/, "")).some((file) => !ignored(file.replace(/^\n/, "")))).map(([hash]) => hash));
  const code = lines(text(root, ["rev-list", "HEAD", ...since])).filter((commit) => changed.has(commit));
  if (!code.length) return { commits: [], all };
  const { ledger, ledgerReviews } = config.logs;
  const recorded = new Map(log("--no-merges", "-p", "-U0", tip, ...since, "--", ledger, ledgerReviews).map(([hash, rest]) => [hash, [...rest.matchAll(/^\+Last reviewed: ([0-9a-f]{7,40})\b/gm)].map(([, run]) => run)]).filter(([, runs]) => runs.length));
  const held = heldOf(root, [...recorded.values()].flat());
  const read = readByRuns(root, files, new Set(lines(text(root, ["rev-list", tip, ...since]))));
  const now = new Set(start && !start.gated ? lines(text(root, ["rev-list", "HEAD", `^${start.since}`])) : []);
  let compared = 0;
  const unread = code.filter((commit) => {
    if (read.has(commit) || now.has(commit)) return false;
    if (!recorded.has(commit)) return true;
    // Several, when one landing brought a branch built on another: any of them that read it all will do.
    const runs = recorded.get(commit).map((run) => held.get(run)).filter(Boolean);
    if (!runs.length) return false;
    compared += 1;
    if (compared <= MOST_COMPARED) return runs.every((run) => movedOn(root, commit, run, ignored));
    all = false;
    return false;
  });
  return { commits: unread.map((commit) => text(root, ["rev-parse", "--short", commit]).trim()), all };
}

/** What `wf scan` says of those commits, or "" for none. */
export function unreadLine(unread, config) {
  if (!unread) return `Whether ${config.design.base} has code no run read cannot be told: no deep run is recorded, or git here does not hold its commit. A full run reads it all.`;
  const { commits, all } = unread;
  const rest = all ? "" : `Not every commit on ${config.design.base} since the last deep run could be checked for code no run read; a deep run reads them all.`;
  if (!commits.length) return rest;
  const more = commits.length > MOST_NAMED ? ` and ${commits.length - MOST_NAMED} more` : "";
  return `Not read by any run: ${plural(commits.length, "commit")} on ${config.design.base} since the last deep run changed code no recorded review read, ${commits.slice(0, MOST_NAMED).join(", ")}${more}. Only a deep run reads ${commits.length === 1 ? "it" : "them"}.${rest && ` ${rest}`}`;
}

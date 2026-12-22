// The review gates: whether a review run covers HEAD, read from the committed ledger. `wf review check` is the
// commit's and the pull request's gate; the chunk track's `reviewed` gate (gates.mjs) reads the ledger with
// `runCovers` or `reviewCovers` and `reviewedAfter`; the screen review asks `reviewCoversHead`, which uses them
// too. Each ignores the same files after the run, by `reviewIgnored`, so they agree on a commit.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { git, gitRun, zPaths } from "../../../shared/process.mjs";
import { plural } from "../../../shared/words.mjs";
import { matcher, merge, parseJson } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { deferral, stateCommit } from "./ledger.mjs";

/** Whether a change touches a dependency manifest or lockfile, by its name. */
export const touchesDeps = (paths, depFiles) => paths.some((p) => depFiles.includes(path.basename(p)));

/** The ledger, its closed file, and the closed details folder, which a review or deferral writes. */
export const ledgerFiles = (config) => [config.logs.ledger, config.logs.ledgerClosed, config.logs.ledgerClosedDetails].filter(Boolean);

/** Whether a path is one of `files` or inside one of them, as the ledger's files and its closed details folder. */
export const isOneOf = (files) => (path) => files.some((each) => path === each || path.startsWith(`${each}/`));

/**
 * What every review gate ignores after a run, from a config, called *such files* below: the ledger's files, and
 * what review.diffExclude leaves out, such as docs, but no file review.depFiles names, wherever it is. A
 * dependency manifest or lockfile decides what an install runs, so it is code here, though the review's diff
 * leaves it to the scans.
 */
export function reviewIgnored(config) {
  const own = isOneOf(ledgerFiles(config));
  const excluded = matcher(config.review?.diffExclude ?? []);
  const deps = config.review?.depFiles ?? [];
  return (file) => own(file) || (excluded(file) && !touchesDeps([file], deps));
}

/** Whether a ledger's commit is `head`: both short hashes, of any length from seven. */
const sameCommit = (commit, head) => head.startsWith(commit) || (head.length >= 7 && commit.startsWith(head));

/**
 * Whether the code review ledger has reviewed or deferred at this commit, so a chunk-end screen review shoots
 * the code the review left. A named commit also covers HEAD when `after` says nothing after it needs a review
 * (`reviewedAfter`).
 */
export function reviewCovers(ledger, head, after = () => false) {
  const covers = (commit) => Boolean(commit) && (sameCommit(commit, head) || after(commit));
  return covers(stateCommit(ledger, "Last reviewed")) || covers(deferral(ledger).at);
}

/**
 * Whether a run of `depth` covers `head`, as { commit, covers }: a light gate by `Last reviewed`, which any
 * run moves, and a deep one by `Deep reviewed`; a deferral covers neither. A commit covers the head when
 * it is the head, or when `after` says nothing after it needs a review.
 */
export function runCovers(ledger, head, depth, after = () => false) {
  const commit = stateCommit(ledger, depth === "deep" ? "Deep reviewed" : "Last reviewed") ?? "";
  return { commit, covers: Boolean(commit) && (sameCommit(commit, head) || after(commit)) };
}

/**
 * git in `root` for the gates: (...args) gives spawnSync's result; `timeout` ms ends a call as a failure, and
 * `late`, when given, keeps the first command that ran out of time, so the check can say so.
 */
const gitIn = (root, timeout, late = null) => (...args) => {
  const out = gitRun(root, args, { timeout });
  if (late && !late.command && out.error?.code === "ETIMEDOUT") late.command = args[0];
  return out;
};

/** The paths git lists with -z, by `run`, or null when git fails. */
function namesIn(run, args) {
  const out = run(...args);
  return out.status === 0 ? zPaths(out.stdout) : null;
}

/** The files `depFiles` names that any of `trees` holds as symbolic links, by `run`, each once, or null when git fails. */
function linkedIn(run, depFiles, trees) {
  const linked = new Set();
  for (const tree of trees) {
    const entries = namesIn(run, ["ls-tree", "-r", "-z", "--full-tree", tree]);
    if (!entries) return null;
    for (const entry of entries) {
      const file = entry.slice(entry.indexOf("\t") + 1);
      if (entry.startsWith("120000 ") && touchesDeps([file], depFiles)) linked.add(file);
    }
  }
  return [...linked];
}

/**
 * The files `depFiles` names that any of `trees` holds as symbolic links, each once, or null when git fails.
 * The gate counts a lockfile by its name, so a lockfile that links to a file the review leaves out, such as
 * one under docs/, would take that file's later edits past it unreviewed.
 */
export const linkedDeps = (root, depFiles, trees = ["HEAD"], { timeout } = {}) => linkedIn(gitIn(root, timeout), depFiles, trees);

/** Git's own merge of the commits `ours` and `theirs`: [the tree it writes, ...the files left in conflict], or [] when git cannot merge them. */
function mergeOf(run, ours, theirs) {
  const merged = run("merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", ours, theirs);
  return merged.status === 0 || merged.status === 1 ? zPaths(merged.stdout) : [];
}

/**
 * Where a reviewed commit stands to HEAD: "ancestor" when HEAD's history holds it, "off" when git holds it but
 * HEAD's history does not, as after a squash merge or a rebase, and "missing" when git here holds no such
 * commit, as in a clone made after its branch was deleted. `commit` is a ledger's hex.
 */
function reviewedAt(run, commit) {
  if (run("merge-base", "--is-ancestor", commit, "HEAD").status === 0) return "ancestor";
  return run("rev-parse", "--verify", "--quiet", `${commit}^{commit}`).status === 0 ? "off" : "missing";
}

/** Whether `check` gives true for each of `items`, as true, or the first other answer it gives: false, or null when git failed. */
function each(items, check) {
  for (const item of items) {
    const answer = check(item);
    if (answer !== true) return answer;
  }
  return true;
}

/** Whether every file `git diff` lists for `revs`, two commits or trees, or a range, passes `ignored`, or null when git fails. */
const onlyIgnoredIn = (run, ignored, ...revs) => namesIn(run, ["diff", "-z", "--no-renames", "--name-only", ...revs])?.every(ignored) ?? null;

/**
 * Whether git's own merge of the commits `ours` and `theirs` gives `tree` outside the files `ignored` passes: true
 * when it leaves no conflict but in such files and the tree it writes differs from `tree` only in them, false
 * when not, and null when git cannot merge them, as a git older than 2.38's `merge-tree --write-tree`. A
 * conflict counts even where its file reads as one side, as a file one side deletes and the other changes. It
 * writes the merge's objects, as `git merge` does, and touches no work tree or index.
 */
function mergesTo(run, ours, theirs, tree, ignored) {
  const [own, ...conflicted] = mergeOf(run, ours, theirs);
  if (!own) return null;
  if (!conflicted.every(ignored)) return false;
  return onlyIgnoredIn(run, ignored, own, tree);
}

/**
 * Whether each merge `git rev-list` gives for `range` is git's own merge of its parents outside the files
 * `ignored` passes, by `mergesTo`. A merge of more than two parents, which `merge-tree` cannot make, must
 * differ from each parent only in such files, so whichever parent it keeps, it keeps no code the others lack.
 * Null when git fails. Two git calls a merge: `git log --remerge-diff`, one call for them all, lists no file for
 * a conflict that leaves no markers, as a file one side deletes and the other changes, which `mergesTo` counts.
 */
function mergesOwn(run, range, ignored) {
  const out = run("rev-list", "--merges", "--parents", ...range);
  if (out.status !== 0) return null;
  return each(out.stdout.split("\n").filter(Boolean), (line) => {
    const [merged, ...parents] = line.split(" ");
    return parents.length === 2 ? mergesTo(run, ...parents, merged, ignored) : each(parents, (parent) => onlyIgnoredIn(run, ignored, parent, merged));
  });
}

/**
 * Whether a reviewed commit covers HEAD with nothing after it that needs a review, as { at, covers }, `at` as
 * `reviewedAt` gives it, or what failed: "error" when git could not list the files, "merge" for a merge after it,
 * and "base" for a head off its history that is not git's merge of it with the base.
 *
 * On HEAD's history: every file the commits after it change, not counting the commits `base` holds, is one
 * `ignored` passes, each commit but a merge by its own change, and each merge is git's own merge of its parents
 * there (`mergesOwn`), so a clean merge of the base adds nothing, and a conflict resolved by hand, or a merge that
 * keeps one side (`git merge -s ours`), needs a run. Off HEAD's history, after a squash merge or a rebase: every
 * file HEAD's tree differs from it in is one `ignored` passes, so a base that moved on with code fails it, and,
 * with `base`, HEAD is git's own merge of it with each merge base of HEAD and the base, so a head that keeps the
 * reviewed tree over the base's newer code fails too. A commit git does not hold covers nothing.
 */
function coverage(run, commit, ignored, base = null) {
  const at = reviewedAt(run, commit);
  if (at === "missing") return { at, covers: false };
  const result = (covers, failed = at) => (covers === null ? { at: "error", covers: false } : { at: covers ? at : failed, covers });
  if (at === "off") {
    const same = onlyIgnoredIn(run, ignored, commit, "HEAD");
    if (same !== true || !base) return result(same);
    // --all: after a criss-cross merge, HEAD can hold the base by more than one merge base.
    const held = run("merge-base", "--all", "HEAD", base);
    const bases = held.status === 0 ? held.stdout.split("\n").filter(Boolean) : [];
    return result(bases.length ? each(bases, (one) => mergesTo(run, commit, one, "HEAD", ignored)) : null, "base");
  }
  const range = [`${commit}..HEAD`, ...(base ? ["--not", base] : [])];
  const commits = namesIn(run, ["log", "-z", "--no-merges", "--no-renames", "--format=", "--name-only", ...range])?.every(ignored) ?? null;
  return commits === true ? result(mergesOwn(run, range, ignored), "merge") : result(commits);
}

/**
 * The rule the commit's gate, the chunk's `reviewed` gate, and the screen review use, with no base: whether a
 * named commit covers HEAD in the project at `root`, by `coverage` with `reviewIgnored(config)`, as `wf review
 * check` without `--base` decides it. While HEAD holds a review.depFiles file as a symbolic link, only HEAD
 * itself is covered, as `wf review check` fails then (`linkedDeps`).
 */
export function reviewedAfter(root, config, { timeout } = {}) {
  const run = gitIn(root, timeout);
  const ignored = reviewIgnored(config);
  let linked;
  return (commit) => {
    linked ??= linkedIn(run, config.review?.depFiles ?? [], ["HEAD"]);
    return Boolean(linked && !linked.length) && coverage(run, commit, ignored).covers;
  };
}

/**
 * Whether merging the branch into `base` changes no file but those `ignored` passes: git's own merge of the two,
 * as a pull request's merge or squash makes it, has no conflict outside them and differs from the base only in
 * them. By the merge, not `git diff <base>...HEAD`, which diffs from one merge base: after a criss-cross merge,
 * HEAD can hold the base by two, and that diff misses what the merge takes back. A merge that keeps the
 * branch's side over the base's newer code shows that code as changed.
 */
const onlyIgnoredSince = (run, ignored, base) => mergesTo(run, base, "HEAD", base, ignored) === true;

/** The project's config as the commit `base` holds it, on the defaults, or null when it holds none git can read. */
function configAt(root, base, { timeout, run = gitIn(root, timeout) } = {}) {
  const shown = run("show", `${base}:.workflow/config.json`);
  if (shown.status !== 0) return null;
  try {
    return merge(DEFAULTS, parseJson(shown.stdout));
  } catch {
    return null;
  }
}

/**
 * The gate's settings at the pull request's base: its config, the defaults when the base lists no config, or
 * null when git here does not hold the base or what its config holds, or it does not parse, so the check can
 * never fall back to the pull request's own, or to the defaults, where the gate is off.
 */
export function baseSettings(root, base, { timeout, run = gitIn(root, timeout) } = {}) {
  const at = configAt(root, base, { run });
  if (at) return at;
  // By the base's list of files, not by reading this one: a checkout with filter: blob:none lists a file it does
  // not hold, and a .workflow that is a link or a submodule is listed as itself, with no way to see what it holds.
  const listed = namesIn(run, ["ls-tree", "-r", "-z", "--full-tree", "--name-only", base, "--", ".workflow"]);
  return listed && !listed.some((path) => path === ".workflow" || path === ".workflow/config.json") ? DEFAULTS : null;
}

/** How the reviewed commit stands, for the check's FAIL line, by `coverage`'s `at`. */
const NOT_COVERED = {
  ancestor: (commit) => `is ${commit}, and a commit after it changes code`,
  off: (commit) => `is ${commit}, which is not on this history, perhaps after a squash merge or a rebase, and the head's code differs from it`,
  missing: (commit) => `is ${commit}, which is not on this history, perhaps after a squash merge or a rebase, and git here does not hold it, as in a clone made after its branch was deleted`,
  merge: (commit) => `is ${commit}, and a merge after it is not git's own merge of its parents: it resolves a conflict by hand, or keeps one side over the other, as \`git merge -s ours\` does`,
  base: (commit) => `is ${commit}, which is not on this history, perhaps after a squash merge or a rebase, and the head is not git's own merge of it with the base it holds, so it leaves out or changes the base's newer code`,
  error: (commit) => `is ${commit}, and git could not list the files changed since it, or merge them: a merge needs git 2.38 or later, and what each file holds, which a checkout with filter: blob:none, as review.yml had before v2.15.3, leaves out; run npx wf github sync`,
};

/**
 * `wf review check [--depth light|deep] [--base <commit>]`: whether a review of that depth, or review.gates.pr's,
 * covers HEAD, from the committed ledger; 0 when it does, when the branch changes no code since the base, or
 * when the gate is off, and 1 when none holds, saying what to run. After the run's commit, a commit may change
 * only the files `reviewIgnored` passes, and each merge must be git's own merge of its parents but there; a run
 * off HEAD's history, after a squash merge or a rebase, covers it when the head's tree differs from it only
 * there, and, with the base, the head is git's own merge of it with the base the head holds (`coverage`). CI
 * gives the pull request's base: the gate's settings are then the base's, so a pull request that changes the
 * config does not change its own check, and fails when they cannot be read, and the base's own commits, merged
 * in, are not counted. A review.depFiles file that HEAD holds as a symbolic link fails it (`linkedDeps`).
 * `timeout` ends each git call as a failure, for the review comment, which never waits on git.
 */
export function runReviewCheck(root, config, log = console.log, { depth = null, base = null, timeout } = {}) {
  const late = { command: null };
  const run = gitIn(root, timeout, late);
  // A git call that ran out of time decides nothing, so the line says that, not what a failed call would mean.
  const fail = (why) => {
    log(late.command ? `FAIL git ${late.command} did not answer within ${timeout < 1000 ? `${timeout} ms` : plural(Math.round(timeout / 1000), "second")} here, so the gate could not decide: run the check again.` : `FAIL ${why}`);
    return 1;
  };
  const atBase = base ? baseSettings(root, base, { run }) : null;
  if (base && !atBase) return fail(`the base's config at ${base.slice(0, 7)} cannot be read here, so the gate's settings are unknown: check out the pull request with its whole history and what each file holds, which a checkout with filter: blob:none, as review.yml had before v2.15.3, leaves out (npx wf github sync writes today's), and fix the base's .workflow/config.json if it does not parse, or is reached through a link.`);
  const settings = atBase ?? config;
  depth ??= settings.review.gates?.pr ?? "off";
  if (depth === "off") {
    log(`review.gates.pr is off${atBase ? " at the base" : ""}: no review is checked here.`);
    return 0;
  }
  const shown = run("rev-parse", "HEAD");
  if (shown.status !== 0) return fail("git could not read HEAD here, so no review can be checked: run it in the project's checkout, with a commit.");
  const head = shown.stdout.trim();
  const ledger = settings.logs.ledger;
  const ignored = reviewIgnored(settings);
  const deps = settings.review.depFiles ?? [];
  // With the base, the tree the pull request would merge to as well, so a link the base holds counts; the base's own tree when git cannot merge.
  const linked = linkedIn(run, deps, base ? ["HEAD", mergeOf(run, base, "HEAD")[0] ?? base] : ["HEAD"]);
  if (!linked || linked.length) {
    const named = linked ? `${linked.map((each) => each.replace(/[^\w./ -]/g, "?")).join(", ")} ${linked.length === 1 ? "is a symbolic link" : "are symbolic links"}` : "git could not list the files the head holds";
    return fail(`${named}, and review.depFiles names ${linked ? (linked.length === 1 ? "it" : "them") : "the files the gate holds as code"}: the gate counts a lockfile by its name, so a link's target, which the review may leave out, could change what an install runs unreviewed. Commit each as a file.`);
  }
  // A branch that changes no code needs no review, whatever its ledger says, as a docs change after a squash merge.
  if (base && onlyIgnoredSince(run, ignored, base)) {
    log(`ok   the branch changes only the ledger and what the review leaves out since ${base.slice(0, 7)}: no review is needed.`);
    return 0;
  }
  const file = path.join(root, ledger);
  if (!existsSync(file)) {
    return fail(`${ledger.replace(/[^\w./ -]/g, "?")} is not here, so no review covers ${head.slice(0, 7)}: run the code-review-ledger skill, a ${depth} run, and commit its ledger.`);
  }
  // The predicate keeps where the commit stood, so the line below words what decided the check.
  let at = "head";
  const { commit, covers } = runCovers(readFileSync(file, "utf8"), head, depth, (named) => {
    const result = coverage(run, named, ignored, base);
    at = result.at;
    return result.covers;
  });
  if (covers) {
    const why = { head: "", ancestor: ", and the commits after it change only the ledger and what the review leaves out", off: ", which is not on this history, perhaps after a squash merge or a rebase, and the head differs from it only in the ledger and what the review leaves out" }[at];
    log(`ok   a ${depth === "deep" ? "deep" : "review"} run at ${commit} covers ${head.slice(0, 7)}${why}.`);
    return 0;
  }
  const line = depth === "deep" ? "Deep reviewed" : "Last reviewed";
  return fail(`the review gate is ${depth}, and no ${depth === "deep" ? "deep " : ""}run covers ${head.slice(0, 7)}: the ledger's ${line} ${commit ? NOT_COVERED[at](commit) : "names no commit"}. Commit the code, run the code-review-ledger skill${depth === "deep" ? ", a deep or full run," : ""} at this head, and commit its ledger; a deferral does not pass.`);
}

/**
 * Whether the code review covers HEAD in the project at `root`, which the screen review and the screens' choice
 * page ask (TB-3), by the rule `wf review check` uses (`reviewedAfter`). Gives { covers, head }, head as a short
 * commit.
 */
export function reviewCoversHead(root, config) {
  const head = git(root, ["rev-parse", "--short", "HEAD"]).trim();
  const file = path.join(root, config.logs.ledger);
  const covers = existsSync(file) && reviewCovers(readFileSync(file, "utf8"), head, reviewedAfter(root, config));
  return { covers, head };
}

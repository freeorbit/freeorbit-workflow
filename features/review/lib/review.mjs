// The review module's scripts. `scan` runs the scanners a project lists in its
// config into .cache/review-scan, works out the files in scope, and writes the
// diff the reviewer starts from. `ledger` runs ledger.py on the config's ledger
// files. Nothing here knows a language: the commands come from the config.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { KIT_ROOT } from "../../../shared/kit.mjs";
import { movedScan } from "../../setup/lib/ai.mjs";
import { globRegex, matcher, merge, parseJson } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { languagesIn, languagesText } from "./languages.mjs";

export const SCAN_DIR = ".cache/review-scan";
export const SCRIPTS = path.join(KIT_ROOT, "features", "review", "scripts");

import { git } from "../../../shared/process.mjs";
import { gitProgram, python as pythonCommand, shell } from "../../../shared/shell.mjs";

/** review.diffExclude as the scans read it, in WF_EXCLUDE: a JSON list of the globs' regular expressions, so a Python scan leaves out what inScope does. */
export const excludePatterns = (globs) => JSON.stringify(globs.map((glob) => globRegex(glob).source));

/** The changed paths a review looks at: none that an exclude glob matches, and none that no longer exist. */
export function inScope(paths, exclude, exists) {
  const skip = matcher(exclude);
  return [...new Set(paths)].filter((p) => p && !skip(p) && exists(p)).sort();
}

/** The files changed since `since`, committed or not, untracked included. */
export function changedFiles(root, since) {
  // -z: each path as it is, not quoted, as git quotes one with a space or a letter outside ASCII.
  const committed = git(root, ["diff", "-z", "--name-only", `${since}..HEAD`]).split("\0");
  return [...committed, ...statusPaths(git(root, ["status", "--porcelain", "-z", "--untracked-files=all"]))];
}

/** The paths in `git status --porcelain -z`: each entry's path, a rename's or copy's new one, whose old one follows it. */
export function statusPaths(out) {
  const parts = out.split("\0");
  const paths = [];
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    paths.push(parts[i].slice(3));
    if (/^[RC]/.test(parts[i])) i += 1;
  }
  return paths;
}

/** Whether a change touches a dependency manifest or lockfile, by its name. */
export const touchesDeps = (paths, depFiles) => paths.some((p) => depFiles.includes(path.basename(p)));

/**
 * What `wf scan diff` says of a changed dependency file after its Scope line: whether the deps scans ran, and, when
 * one review.diffExclude leaves out of the review's diff changed, such as a lockfile, that its lines that say what an
 * install fetches are in deps.diff (`depsDiff`) for the security pass; "" when none changed.
 */
export function depsLine(changed, scans, depsDiff) {
  if (!changed) return "";
  const ran = scans.length ? " A dependency file changed, so the deps scans ran" : " A dependency file changed, and review.scans.deps lists no scan";
  if (depsDiff) return `${ran}; the lines the review's diff leaves out of it, such as a lockfile's sources and hashes, are in ${SCAN_DIR}/deps.diff, for the security pass.`;
  return scans.length ? `${ran}.` : `${ran}, so the review's diff is all that checks it.`;
}

/**
 * A changed lockfile line that says which bytes an install fetches: where from, their hash, or their version, in
 * npm's, Yarn's, pnpm's, and Bun's words, or any hash or address on it, such as Bun's package arrays and a
 * dependency's spec that names a tarball.
 */
const FETCH_LINE = /\b(?:resolved|resolution|tarball|integrity|checksum|version)\b|\bsha(?:1|256|384|512)-|:\/\//i;

/**
 * The part of a `git diff -U0` of dependency files the security pass reads: each file's header lines, and each hunk
 * that changes a FETCH_LINE, with only those lines. Returns { text, kept, left }, the changed lines kept and left out.
 */
export function fetchLines(diff) {
  const out = [];
  let inHunk = false;
  let hunk = null;
  let kept = 0;
  let left = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ") || (!inHunk && !line.startsWith("@@"))) {
      if (line.startsWith("diff --git ")) inHunk = false;
      if (line) out.push(line);
    } else if (line.startsWith("@@")) {
      inHunk = true;
      hunk = line;
    } else if (line.startsWith("+") || line.startsWith("-")) {
      if (!FETCH_LINE.test(line.slice(1))) {
        left += 1;
        continue;
      }
      if (hunk) out.push(hunk);
      hunk = null;
      out.push(line);
      kept += 1;
    }
  }
  return { text: out.length ? `${out.join("\n")}\n` : "", kept, left };
}

/** The hot paths a hot-paths doc lists, each { name, files }: its Hot paths table's Path cell, and the globs in code spans in its Files cell. */
export function hotPaths(text) {
  const body = text.split(/^## Hot paths[ \t]*$/m)[1]?.split(/^## /m)[0] ?? "";
  const rows = body.split("\n").filter((line) => line.trim().startsWith("|"));
  const cells = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((cell) => cell.trim());
  const head = rows.length ? cells(rows[0]) : [];
  const [name, files] = [head.indexOf("Path"), head.indexOf("Files")];
  if (name < 0 || files < 0) return [];
  return rows
    .slice(1)
    .map(cells)
    .filter((row) => !/^-+$/.test(row[0] ?? ""))
    .map((row) => ({ name: row[name], files: [...(row[files] ?? "").matchAll(/`([^`]+)`/g)].map((match) => match[1]) }))
    .filter((path) => path.name && path.files.length);
}

/**
 * Whether the performance pass runs, and the hot paths it walks. A full run
 * walks them all; a diff run walks those whose files the scope touches. With
 * "deep", a light run with none touched skips the pass.
 */
export function performancePass(setting, { mode, light, scope, paths }) {
  const touched = paths.filter((path) => mode === "full" || scope.some(matcher(path.files))).map((path) => path.name);
  const runs = setting === "always" || (setting === "deep" && (mode === "full" || !light || touched.length > 0));
  return { runs, touched };
}

/** One line on whether the performance pass runs, and why. */
export function performanceLine(review, { runs, touched }) {
  if (review.performance === "off") return "Performance pass: off.";
  if (!runs) return "Performance pass: skipped; this light run touches no hot path's files.";
  const walk = touched.length ? `walk ${touched.join(", ")}, in .cache/review-scan/hot-paths.txt` : review.hotPaths ? "the changes touch no hot path, so it walks the PERF rules on the scope" : "review.hotPaths is not set, so it walks the PERF rules on the scope";
  return `Performance pass: runs; ${walk}.`;
}

/** The diff the reviewer starts from: tracked changes since `since`, plus each untracked file in scope as new. */
function writeDiff(root, since, scope, review) {
  const leaveOut = review.diffExclude.map((glob) => `:(exclude,glob)${glob}`);
  let diff = git(root, ["diff", since, "--", ".", ...leaveOut]);
  const untracked = new Set(git(root, ["ls-files", "--others", "--exclude-standard"]).split("\n").filter(Boolean));
  for (const file of scope.filter((p) => untracked.has(p))) {
    diff += spawnSync(gitProgram(), ["diff", "--no-index", "--", "/dev/null", file], { cwd: root, encoding: "utf8" }).stdout;
  }
  writeFileSync(path.join(root, SCAN_DIR, "changes.diff"), diff);
}

/**
 * deps.diff, for the security pass: the change since `since` to each of `files`, the dependency files
 * review.diffExclude leaves out of changes.diff, cut to fetchLines. `--text` and no textconv or external diff, so a
 * committed .gitattributes cannot show a lockfile as binary or through a filter; only Bun's binary lockb stays one.
 * Returns whether it wrote the file: false when git shows no change, as for a change undone in the work tree.
 */
function writeDepsDiff(root, since, files) {
  const plain = ["-U0", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames"];
  const binary = (file) => file.endsWith(".lockb");
  const untracked = new Set(git(root, ["ls-files", "--others", "--exclude-standard", "-z"]).split("\0").filter(Boolean));
  const literal = (list) => list.map((file) => `:(literal)${file}`);
  const tracked = files.filter((file) => !untracked.has(file));
  let diff = "";
  for (const [list, text] of [[tracked.filter((file) => !binary(file)), ["--text"]], [tracked.filter(binary), []]]) {
    if (list.length) diff += git(root, ["diff", ...plain, ...text, since, "--", ...literal(list)]);
  }
  for (const file of files.filter((each) => untracked.has(each))) {
    diff += spawnSync(gitProgram(), ["diff", "--no-index", ...plain, ...(binary(file) ? [] : ["--text"]), "--", "/dev/null", file], { cwd: root, encoding: "utf8", maxBuffer: 1 << 30 }).stdout ?? "";
  }
  if (!diff.trim()) return false;
  const { text, left } = fetchLines(diff);
  const intro = `# The change since ${since} to the dependency files review.diffExclude leaves out of changes.diff, cut to the lines that say where a package comes from, its hash, or its version: resolved, resolution, tarball, integrity, checksum, or version, or a hash or an address. ${left} other changed ${left === 1 ? "line is" : "lines are"} left out; read the file at a hunk's lines for them, such as the package a line belongs to.\n`;
  writeFileSync(path.join(root, SCAN_DIR, "deps.diff"), intro + text);
  return true;
}

/**
 * The Python 3 program a scan runs as "$PYTHON": python3, WF_PYTHON, or on
 * Windows the interpreter the py launcher's -3 picks, by its full path, as the
 * ledger runs, since "$PYTHON" takes no arguments of its own. With none, a
 * name no shell finds, so the scan reads as not run (exit 127), never as the
 * Microsoft Store's python3 stand-in, whose exit reads as a finding.
 */
export function scanPython({ platform = process.platform, find = pythonCommand, run = spawnSync } = {}) {
  let program;
  let args;
  try {
    [program, args] = find();
  } catch {
    return "wf-found-no-python3";
  }
  if (platform !== "win32" || !args.length) return program;
  const asked = run(program, [...args, "-c", "import sys; print(sys.executable)"], { encoding: "utf8", windowsHide: true, timeout: 20_000 });
  const exe = asked.status === 0 ? String(asked.stdout).trim() : "";
  return /^[A-Za-z]:[\\/].*\.exe$/i.test(exe) ? exe : "wf-found-no-python3";
}

/** Run each scan's shell command at once, with SCAN, FILES, KIT, PYTHON, WF_GIT, and WF_EXCLUDE set; resolves to [name, exit code] pairs. */
function runAll(root, scans, env) {
  return Promise.all(
    scans.map(
      (scan) =>
        new Promise((resolve) => {
          let sh;
          try {
            sh = shell();
          } catch (error) {
            resolve([scan.name, error.message]);
            return;
          }
          const child = spawn(sh, ["-c", scan.run], { cwd: root, env: { ...process.env, ...env }, stdio: "ignore", windowsHide: true });
          // A shell that cannot start, such as a WF_SH that names none, did not run the scan.
          child.on("error", (error) => resolve([scan.name, error.message]));
          // A signal leaves no code; report it as the signal so it reads as "did not finish".
          child.on("close", (code, signal) => resolve([scan.name, code ?? signal]));
        }),
    ),
  );
}

/**
 * A review's scans. `mode` is "full" or "diff"; a diff run needs `since`, and `light` also writes changes.diff.
 * Returns { scope, ran: [[name, code]], deps, depsDiff, performance: { runs, touched }, languages }, depsDiff
 * whether it wrote deps.diff, the change to the dependency files review.diffExclude leaves out, and leaves every
 * output in .cache/review-scan, with hot-paths.txt naming the hot paths the performance pass walks,
 * and languages.txt the files in scope each language rubric covers.
 */
export async function scan(root, config, { mode, since, light = false, performance: override = null }) {
  // --performance on or off overrides review.performance for this run.
  const review = override ? { ...config.review, performance: override === "on" ? "always" : "off" } : config.review;
  if (mode === "diff") {
    // Check the commit before emptying the folder, so a bad one keeps the last run's output.
    const ok = !since.startsWith("-") && spawnSync(gitProgram(), ["rev-parse", "--verify", "--quiet", `${since}^{commit}`], { cwd: root }).status === 0;
    if (!ok) throw new Error(`${since} is not a commit; give the commit to review from, such as the ledger's Last reviewed`);
  }
  const dir = path.join(root, SCAN_DIR);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let scope = [];
  let deps = mode === "full";
  let depsDiff = false;
  if (mode === "diff") {
    const changed = changedFiles(root, since);
    deps = touchesDeps(changed, review.depFiles);
    scope = inScope(changed, review.diffExclude, (p) => existsSync(path.join(root, p)));
    writeFileSync(path.join(dir, "scope.txt"), scope.length ? `${scope.join("\n")}\n` : "");
    // A lockfile the review's diff leaves out still changes what an install fetches, so the security pass reads that part of it.
    const leftOut = matcher(review.diffExclude);
    const depsLeftOut = [...new Set(changed)].filter((each) => each && leftOut(each) && touchesDeps([each], review.depFiles)).sort();
    if (depsLeftOut.length) depsDiff = writeDepsDiff(root, since, depsLeftOut);
  }
  const languages = languagesIn(review.languages, { mode, scope });
  if (languages.length) writeFileSync(path.join(dir, "languages.txt"), languagesText(config, languages));
  // PYTHON is the Python 3 the kit runs, python3 or Windows' py launcher, so a scan written with "$PYTHON" runs on both.
  // FILES with /, as SCAN is, so a scan that names or compares it reads it the same on every platform.
  // WF_EXCLUDE: what the review leaves out, so a scan of every file, such as the structure scan, leaves it out too.
  const env = { SCAN: SCAN_DIR, FILES: mode === "diff" ? `${SCAN_DIR}/scope.txt` : "", KIT: KIT_ROOT, PYTHON: scanPython(), WF_GIT: gitProgram(), WF_EXCLUDE: excludePatterns(review.diffExclude) };
  // A scan that still names the scanners' old folder runs from the new one; ai:sync rewrites it in the config.
  const moved = (list) => list.map((each) => ({ ...each, run: movedScan(each.run) }));
  const groups = moved([...review.scans.every, ...(deps ? review.scans.deps : []), ...(mode === "full" ? review.scans.full : [])]);
  const ran = await runAll(root, groups, env);
  ran.push(...(await runAll(root, moved(review.scans.structure), env)));
  const doc = review.hotPaths && existsSync(path.join(root, review.hotPaths)) ? readFileSync(path.join(root, review.hotPaths), "utf8") : "";
  const performance = performancePass(review.performance, { mode, light, scope, paths: hotPaths(doc) });
  if (performance.runs) {
    writeFileSync(path.join(dir, "hot-paths.txt"), performance.touched.length ? `${performance.touched.join("\n")}\n` : "");
    ran.push(...(await runAll(root, moved(review.scans.perf), env)));
  }
  if (mode === "diff" && light) writeDiff(root, since, scope, review);
  return { scope, ran, deps, depsDiff, performance, languages };
}

/** Whether a scan's result means it never ran or never finished: a missing command (127), one it could not run (126), or a signal. */
export const didNotRun = (code) => code === 127 || code === 126 || typeof code === "string";

/** Where the ledger lived before v1.3.0 moved it into its own folder. */
export const OLD_LEDGER = { ledger: "docs/log/review-findings.md", closed: "docs/log/review-findings-closed.md" };

/**
 * The ledger files `wf ledger migrate` would move, or null when there is
 * nothing to move: a closed file that still holds the details, or, with no
 * ledger at the config's path, the two files where they were before v1.3.0.
 */
export function ledgerToMove(root, config) {
  const { ledger: file, ledgerClosed: closed } = config.logs;
  const at = (p) => path.join(root, p);
  if (existsSync(at(closed)) && /^## Details$/m.test(readFileSync(at(closed), "utf8"))) return { ledger: file, closed };
  if (!existsSync(at(file)) && existsSync(at(OLD_LEDGER.ledger)) && existsSync(at(OLD_LEDGER.closed))) return { ...OLD_LEDGER };
  return null;
}

/** What doctor and `wf ledger` say while the ledger waits for its move, or "". */
export const ledgerMoveLine = (move, config) => (move ? `the closed findings' details are still in ${move.closed}; run npx wf ledger migrate to move the ledger into ${path.posix.dirname(config.logs.ledgerClosed)}/` : "");

/**
 * Run ledger.py on the config's ledger files with the given arguments, or
 * `migrate` once to move an older layout; returns the exit code.
 */
export function ledger(root, config, args) {
  const { ledger: file, ledgerClosed: closed, ledgerClosedDetails: details, ledgerClosedPeriod: period, ledgerKeep: keep, ledgerKeepFor: keepFor } = config.logs;
  const places = ["--ledger", file, "--closed", closed, "--details", details, "--period", period];
  const [py, pyArgs] = pythonCommand();
  const python = (script, rest) => spawnSync(py, [...pyArgs, "-I", path.join(SCRIPTS, script), ...rest], { cwd: root, stdio: "inherit", env: { ...process.env, WF_GIT: gitProgram() } }).status ?? 1;
  const move = ledgerToMove(root, config);
  if (args[0] === "migrate") {
    if (!move) {
      console.log(`Nothing to move: the ledger is at ${file} and the closed details in ${details}/.`);
      return 0;
    }
    const code = python("ledger_migrate.py", ["--from-ledger", move.ledger, "--from-closed", move.closed, ...places, ...args.slice(1)]);
    if (code === 0) console.log("Next: npx wf docs sync, which updates the docs index and the config schema, then commit the move.");
    return code;
  }
  if (move) {
    console.error(`The review ledger is in its older layout: ${ledgerMoveLine(move, config)}.`);
    return 1;
  }
  return python("ledger.py", [...places, "--keep", keep, "--keep-for", keepFor, ...args]);
}

/**
 * Whether the code review ledger has reviewed or deferred at this commit, so a
 * chunk-end screen review shoots the code the review left. Both are short
 * hashes, of any length. A named commit also covers HEAD when `ledgerOnlyAfter`
 * says so: every commit after it changes only the ledger, since the ledger edit
 * is committed after the commit it names, or, off HEAD's history after a squash
 * merge or a rebase, HEAD's tree differs from it only there.
 */
export function reviewCovers(ledger, head, ledgerOnlyAfter = () => false) {
  const at = (pattern) => ledger.match(pattern)?.[1] ?? "";
  const covers = (commit) => commit.length >= 7 && (head.startsWith(commit) || commit.startsWith(head) || ledgerOnlyAfter(commit));
  return covers(at(/^Last reviewed: ([0-9a-f]+)/m)) || covers(at(/^Deferred: .*last at ([0-9a-f]+)/m));
}

/** Run git in `root` for the review gates, its output as text. */
const gitIn = (root) => (...args) => spawnSync(gitProgram(), args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/** The paths in git's -z name output, each as it is, not quoted. */
const names = (out) => out.split("\0").filter(Boolean);

/** The paths git lists with -z in `root`, each as it is, not quoted, or null when git fails. */
function namesIn(root, args) {
  const out = gitIn(root)(...args);
  return out.status === 0 ? out.stdout.split("\0").filter(Boolean) : null;
}

/**
 * The files `depFiles` names that any of `trees` holds as symbolic links, each once, or null when git fails.
 * The gate counts a lockfile by its name, so a lockfile that links to a file the review leaves out, such as
 * one under docs/, would take that file's later edits past it unreviewed.
 */
export function linkedDeps(root, depFiles, trees = ["HEAD"]) {
  const linked = new Set();
  for (const tree of trees) {
    const entries = namesIn(root, ["ls-tree", "-r", "-z", "--full-tree", tree]);
    if (!entries) return null;
    for (const entry of entries) {
      const file = entry.slice(entry.indexOf("\t") + 1);
      if (entry.startsWith("120000 ") && touchesDeps([file], depFiles)) linked.add(file);
    }
  }
  return [...linked];
}

/** Git's own merge of the commits `ours` and `theirs`: [the tree it writes, ...the files left in conflict], or [] when git cannot merge them. */
function mergeOf(root, ours, theirs) {
  const merged = gitIn(root)("merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", ours, theirs);
  return merged.status === 0 || merged.status === 1 ? names(merged.stdout) : [];
}

/**
 * Where a reviewed commit stands to HEAD in the repository at `root`: "ancestor" when HEAD's history holds it,
 * "off" when git holds it but HEAD's history does not, as after a squash merge or a rebase, and "missing" when
 * git here holds no such commit, as in a clone made after its branch was deleted. `commit` is a ledger's hex.
 */
export function reviewedAt(root, commit) {
  const run = gitIn(root);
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
const onlyIgnoredIn = (root, ignored, ...revs) => namesIn(root, ["diff", "-z", "--no-renames", "--name-only", ...revs])?.every(ignored) ?? null;

/**
 * Whether git's own merge of the commits `ours` and `theirs` gives `tree` outside the files `ignored` passes: true
 * when it leaves no conflict but in such files and the tree it writes differs from `tree` only in them, false
 * when not, and null when git cannot merge them, as a git older than 2.38's `merge-tree --write-tree`. A
 * conflict counts even where its file reads as one side, as a file one side deletes and the other changes. It
 * writes the merge's objects, as `git merge` does, and touches no work tree or index.
 */
function mergesTo(root, ours, theirs, tree, ignored) {
  const [own, ...conflicted] = mergeOf(root, ours, theirs);
  if (!own) return null;
  if (!conflicted.every(ignored)) return false;
  return onlyIgnoredIn(root, ignored, own, tree);
}

/**
 * Whether each merge `git rev-list` gives for `range` is git's own merge of its parents outside the files
 * `ignored` passes, by `mergesTo`. A merge of more than two parents, which `merge-tree` cannot make, must
 * differ from each parent only in such files, so whichever parent it keeps, it keeps no code the others lack.
 * Null when git fails.
 */
function mergesOwn(root, range, ignored) {
  const out = gitIn(root)("rev-list", "--merges", "--parents", ...range);
  if (out.status !== 0) return null;
  return each(out.stdout.split("\n").filter(Boolean), (line) => {
    const [merge, ...parents] = line.split(" ");
    return parents.length === 2 ? mergesTo(root, ...parents, merge, ignored) : each(parents, (parent) => onlyIgnoredIn(root, ignored, parent, merge));
  });
}

/**
 * Whether a reviewed commit covers HEAD, as { at, covers }, `at` as `reviewedAt` gives it, or what failed:
 * "error" when git could not list the files, "merge" for a merge after it, and "base" for a head off its history
 * that is not git's merge of it with the base. On HEAD's history it covers HEAD when every file the commits
 * after it change, not counting `base`'s, passes `ignored`: with `remerge`, each commit but a merge by its own
 * change, and each merge by `mergesOwn`; without, each merge by all it changes from each parent (-m). Off it,
 * when every file HEAD's tree differs from it in does, so the code at HEAD is the code reviewed, and, with
 * `base`, when HEAD is git's own merge of it with each merge base of HEAD and the base, so the head leaves none
 * of the base's code out. A commit git does not hold covers nothing.
 */
export function coverage(root, commit, ignored, { base = null, remerge = false } = {}) {
  const at = reviewedAt(root, commit);
  if (at === "missing") return { at, covers: false };
  const result = (covers, failed = at) => (covers === null ? { at: "error", covers: false } : { at: covers ? at : failed, covers });
  if (at === "off") {
    const same = onlyIgnoredIn(root, ignored, commit, "HEAD");
    if (same !== true || !base) return result(same);
    // --all: after a criss-cross merge, HEAD can hold the base by more than one merge base.
    const held = gitIn(root)("merge-base", "--all", "HEAD", base);
    const bases = held.status === 0 ? held.stdout.split("\n").filter(Boolean) : [];
    return result(bases.length ? each(bases, (one) => mergesTo(root, commit, one, "HEAD", ignored)) : null, "base");
  }
  const range = [`${commit}..HEAD`, ...(base ? ["--not", base] : [])];
  const commits = namesIn(root, ["log", "-z", remerge ? "--no-merges" : "-m", "--no-renames", "--format=", "--name-only", ...range])?.every(ignored) ?? null;
  return commits === true && remerge ? result(mergesOwn(root, range, ignored), "merge") : result(commits);
}

/** Whether a path is one of `files` or inside one of them, as the ledger's files and its closed details folder. */
export const isOneOf = (files) => (path) => files.some((each) => path === each || path.startsWith(`${each}/`));

/**
 * Whether a commit covers HEAD for the ledger files alone: on HEAD's history with each commit after it changing
 * only the ledger, or off it, after a squash merge or a rebase, with HEAD's tree differing from it only there.
 */
export function ledgerOnlyAfter(root, ledgerFiles) {
  // -m lists a merge's files from each parent, and --no-renames both names of a move.
  return (commit) => coverage(root, commit, isOneOf(ledgerFiles)).covers;
}

/** The ledger, its closed file, and the closed details folder, which a review or deferral writes. */
export const ledgerFiles = (config) => [config.logs.ledger, config.logs.ledgerClosed, config.logs.ledgerClosedDetails].filter(Boolean);

/**
 * Whether a run of `depth` covers `head`, as { commit, covers }: a light gate by `Last reviewed`, which any
 * run moves, and a deep one by `Deep reviewed`; a deferral covers neither. A commit covers the head when
 * it is the head, or when `onlyLedgerAfter` says nothing after it needs a review.
 */
export function runCovers(ledger, head, depth, onlyLedgerAfter = () => false) {
  const commit = ledger.match(depth === "deep" ? /^Deep reviewed: ([0-9a-f]{7,40})\b/m : /^Last reviewed: ([0-9a-f]{7,40})\b/m)?.[1] ?? "";
  return { commit, covers: Boolean(commit) && (head.startsWith(commit) || (head.length >= 7 && commit.startsWith(head)) || onlyLedgerAfter(commit)) };
}

/**
 * Whether a commit covers HEAD with nothing after it that needs a review, as { at, covers } by `coverage`. On
 * HEAD's history: every file the commits after it change, not counting the commits `base` holds, is one
 * `ignored` passes, and each merge is git's own merge of its parents there, so a clean merge of the base adds
 * nothing, and a conflict resolved by hand, or a merge that keeps one side (`git merge -s ours`), needs a run.
 * Off HEAD's history, after a squash merge or a rebase: every file HEAD's tree differs from it in is one
 * `ignored` passes, so a base that moved on with code fails it, and, with `base`, HEAD is git's own merge of
 * it with the base HEAD holds, so a head that keeps the reviewed tree over the base's newer code fails too.
 */
export function onlyIgnoredAfter(root, ignored, base = null) {
  return (commit) => coverage(root, commit, ignored, { base, remerge: true });
}

/**
 * Whether merging the branch into `base` changes no file but those `ignored` passes: git's own merge of the two,
 * as a pull request's merge or squash makes it, has no conflict outside them and differs from the base only in
 * them. By the merge, not `git diff <base>...HEAD`, which diffs from one merge base: after a criss-cross merge,
 * HEAD can hold the base by two, and that diff misses what the merge takes back. A merge that keeps the
 * branch's side over the base's newer code shows that code as changed.
 */
export function onlyIgnoredSince(root, ignored, base) {
  return mergesTo(root, base, "HEAD", base, ignored) === true;
}

/** The project's config as the commit `base` holds it, on the defaults, or null when it holds none git can read. */
export function configAt(root, base) {
  const shown = spawnSync(gitProgram(), ["show", `${base}:.workflow/config.json`], { cwd: root, encoding: "utf8" });
  if (shown.status !== 0) return null;
  try {
    return merge(DEFAULTS, parseJson(shown.stdout));
  } catch {
    return null;
  }
}

/**
 * The gate's settings at the pull request's base: its config, the defaults when the base holds no config, or
 * null when git here does not hold the base, or its config does not parse, so the check can never fall back
 * to the pull request's own.
 */
export function baseSettings(root, base) {
  const at = configAt(root, base);
  if (at) return at;
  const run = gitIn(root);
  const held = run("rev-parse", "--verify", "--quiet", `${base}^{commit}`).status === 0;
  return held && run("cat-file", "-e", `${base}:.workflow/config.json`).status !== 0 ? DEFAULTS : null;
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
 * the ledger and what review.diffExclude leaves out, such as docs, but no file review.depFiles names, and each merge must be git's own merge of its
 * parents but there; a run off HEAD's history, after a squash merge or a rebase, covers it when the head's tree
 * differs from it only there, and, with the base, the head is git's own merge of it with the base the head
 * holds (`onlyIgnoredAfter`). CI gives the pull request's
 * base: the gate's settings are then the base's, so a pull request that changes the config does not change its
 * own check, and fails when they cannot be read, and the base's own commits, merged in, are not counted. A
 * review.depFiles file that HEAD holds as a symbolic link fails it (`linkedDeps`).
 */
export function runReviewCheck(root, config, log = console.log, { depth = null, base = null } = {}) {
  const atBase = base ? baseSettings(root, base) : null;
  if (base && !atBase) {
    log(`FAIL the base's config at ${base.slice(0, 7)} cannot be read here, so the gate's settings are unknown: check out the pull request with its whole history, and fix the base's .workflow/config.json if it does not parse.`);
    return 1;
  }
  const settings = atBase ?? config;
  depth ??= settings.review.gates?.pr ?? "off";
  if (depth === "off") {
    log(`review.gates.pr is off${atBase ? " at the base" : ""}: no review is checked here.`);
    return 0;
  }
  const head = git(root, ["rev-parse", "HEAD"]).trim();
  const ledger = settings.logs.ledger;
  const own = isOneOf(ledgerFiles(settings));
  const excluded = matcher(settings.review.diffExclude ?? []);
  // A dependency manifest or lockfile decides what an install runs, so it is code here though the review's diff leaves it to the scans.
  const deps = settings.review.depFiles ?? [];
  const ignored = (each) => own(each) || (excluded(each) && !touchesDeps([each], deps));
  // With the base, the tree the pull request would merge to as well, so a link the base holds counts; the base's own tree when git cannot merge.
  const linked = linkedDeps(root, deps, base ? ["HEAD", mergeOf(root, base, "HEAD")[0] ?? base] : ["HEAD"]);
  if (!linked || linked.length) {
    const named = linked ? `${linked.map((each) => each.replace(/[^\w./ -]/g, "?")).join(", ")} ${linked.length === 1 ? "is a symbolic link" : "are symbolic links"}` : "git could not list the files the head holds";
    log(`FAIL ${named}, and review.depFiles names ${linked ? (linked.length === 1 ? "it" : "them") : "the files the gate holds as code"}: the gate counts a lockfile by its name, so a link's target, which the review may leave out, could change what an install runs unreviewed. Commit each as a file.`);
    return 1;
  }
  // A branch that changes no code needs no review, whatever its ledger says, as a docs change after a squash merge.
  if (base && onlyIgnoredSince(root, ignored, base)) {
    log(`ok   the branch changes only the ledger and what the review leaves out since ${base.slice(0, 7)}: no review is needed.`);
    return 0;
  }
  const file = path.join(root, ledger);
  if (!existsSync(file)) {
    log(`FAIL ${ledger.replace(/[^\w./ -]/g, "?")} is not here, so no review covers ${head.slice(0, 7)}: run the code-review-ledger skill, a ${depth} run, and commit its ledger.`);
    return 1;
  }
  // The predicate keeps where the commit stood, so the line below words what decided the check.
  let at = "head";
  const after = onlyIgnoredAfter(root, ignored, base);
  const { commit, covers } = runCovers(readFileSync(file, "utf8"), head, depth, (named) => {
    const result = after(named);
    at = result.at;
    return result.covers;
  });
  if (covers) {
    const why = { head: "", ancestor: ", and the commits after it change only the ledger and what the review leaves out", off: ", which is not on this history, perhaps after a squash merge or a rebase, and the head differs from it only in the ledger and what the review leaves out" }[at];
    log(`ok   a ${depth === "deep" ? "deep" : "review"} run at ${commit} covers ${head.slice(0, 7)}${why}.`);
    return 0;
  }
  const line = depth === "deep" ? "Deep reviewed" : "Last reviewed";
  log(`FAIL the review gate is ${depth}, and no ${depth === "deep" ? "deep " : ""}run covers ${head.slice(0, 7)}: the ledger's ${line} ${commit ? NOT_COVERED[at](commit) : "names no commit"}. Commit the code, run the code-review-ledger skill${depth === "deep" ? ", a deep or full run," : ""} at this head, and commit its ledger; a deferral does not pass.`);
  return 1;
}

/**
 * Whether the code review covers HEAD in the project at `root`: the one
 * question the screen review, the track gates, and the choice page ask (TB-3).
 * Gives { covers, head }, head as a short commit.
 */
export function reviewCoversHead(root, config) {
  const head = git(root, ["rev-parse", "--short", "HEAD"]).trim();
  const file = path.join(root, config.logs.ledger);
  const covers = existsSync(file) && reviewCovers(readFileSync(file, "utf8"), head, ledgerOnlyAfter(root, ledgerFiles(config)));
  return { covers, head };
}

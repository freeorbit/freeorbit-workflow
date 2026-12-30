// `wf scan`: runs the scanners a project lists in its config into .cache/review-scan, works out the files in scope,
// and writes the diff the reviewer starts from, each scan's errors beside its output. Nothing here knows a
// language: the commands come from the config.

import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { git, gitRun, zPaths } from "../../../shared/process.mjs";
import { KIT_ROOT } from "../../../shared/kit.mjs";
import { gitProgram, python as pythonCommand, shell } from "../../../shared/shell.mjs";
import { globRegex, matcher } from "../../config/lib/config.mjs";
import { movedScan } from "../../setup/lib/ai.mjs";
import { binaryNote, goneDiff, writeChangesDiff } from "./changesdiff.mjs";
import { writeDepsDiff } from "./depsdiff.mjs";
import { touchesDeps } from "./gate.mjs";
import { cellsOf } from "../../docs/lib/table.mjs";
import { languagesIn, languagesText } from "./languages.mjs";

export const SCAN_DIR = ".cache/review-scan";

// The most of a scan's errors kept, its last part: enough for a traceback's end, never a log that fills the disk.
const ERR_KEPT = 256 * 1024;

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
  const committed = zPaths(git(root, ["diff", "-z", "--no-renames", "--name-only", "--ignore-submodules=dirty", `${since}..HEAD`]));
  return [...committed, ...statusPaths(git(root, ["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"]))];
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

/**
 * What `wf scan diff` says of a changed dependency file after its Scope line: whether the deps scans ran, and, when
 * one review.diffExclude leaves out of the review's diff changed, such as a lockfile, that its change is in deps.diff
 * (`depsDiff`) for the security pass; "" when none changed.
 */
export function depsLine(changed, scans, depsDiff) {
  if (!changed) return "";
  const ran = scans.length ? " A dependency file changed, so the deps scans ran" : " A dependency file changed, and review.scans.deps lists no scan";
  if (depsDiff) return `${ran}; the change to the ones the review's diff leaves out, such as a lockfile, is in ${SCAN_DIR}/deps.diff, with what to look at first, for the security pass.`;
  return scans.length ? `${ran}.` : `${ran}, so the review's diff is all that checks it.`;
}

/** The hot paths a hot-paths doc lists, each { name, files }: its Hot paths table's Path cell, and the globs in code spans in its Files cell. */
export function hotPaths(text) {
  const body = text.split(/^## Hot paths[ \t]*$/m)[1]?.split(/^## /m)[0] ?? "";
  const rows = body.split("\n").filter((line) => line.trim().startsWith("|"));
  const head = rows.length ? cellsOf(rows[0]) : [];
  const [name, files] = [head.indexOf("Path"), head.indexOf("Files")];
  if (name < 0 || files < 0) return [];
  return rows
    .slice(1)
    .map(cellsOf)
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

/** A scan's name as a file name in the scan folder: letters, digits, dots, dashes, and underscores, any other character as "-". */
export const scanFile = (name) => String(name).replace(/[^\w.-]/g, "-").replace(/^\.+/, "") || "scan";

/**
 * A scan's errors with the credentials an error may echo hidden: an address's user and password, and the value
 * after a name such as token, password, secret, or Authorization. The reviewer reads the scan folder, so a
 * deps scan's failed login does not put its token there.
 */
export const redacted = (text) =>
  String(text ?? "")
    .replace(/(\b[a-z][\w+.-]*:\/\/)[^\s/@]+@/gi, "$1***@")
    .replace(/\b((?:authorization|proxy-authorization)\s*[:=]\s*)(?:(?:bearer|basic|token)\s+)?\S+/gi, "$1***")
    .replace(/\b([\w-]*(?:token|password|passwd|secret|api[_-]?key|auth)[\w-]*["']?\s*[:=]\s*["']?)[^\s"',;]+/gi, "$1***");

/** The last line a scan wrote to stderr that holds anything, one line of plain text, cut to 300 characters; "" for none. */
export function lastLine(text) {
  const line = String(text ?? "").split(/\r?\n/).map((each) => each.trim()).filter(Boolean).pop() ?? "";
  // Colour codes go; any other control, C1 ones included, and each mark that turns text's direction show as "?".
  const plain = line.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/[\x00-\x1f\x7f-\x9f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "?");
  return plain.length > 300 ? `${plain.slice(0, 299)}…` : plain;
}

/** Whether a scan left output of its own in the scan folder: a file that holds anything, named for it, not the errors this file writes. */
function wroteOutput(dir, file) {
  const names = existsSync(dir) ? readdirSync(dir) : [];
  return names.some((name) => (name === file || (name.startsWith(`${file}.`) && name !== `${file}.err`)) && statSync(path.join(dir, name)).size > 0);
}

/**
 * Run each scan's shell command at once, with SCAN, FILES, KIT, PYTHON, WF_GIT, and WF_EXCLUDE set; resolves to
 * [name, exit code, last error line] for each. What a scan writes to stderr, its last 256 KiB with credentials
 * hidden (`redacted`), goes to <scan folder>/<name>.err, after what the scan wrote there itself, so a scan that
 * crashed keeps its traceback. The last error line is given only for a scan that failed and left no output of its own, which `wf scan` prints.
 */
function runAll(root, scans, env) {
  const dir = path.join(root, SCAN_DIR);
  return Promise.all(
    scans.map(
      (scan) =>
        new Promise((resolve) => {
          let sh;
          try {
            sh = shell();
          } catch (error) {
            resolve([scan.name, error.message, ""]);
            return;
          }
          const child = spawn(sh, ["-c", scan.run], { cwd: root, env: { ...process.env, ...env }, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
          const chunks = [];
          let size = 0;
          child.stderr.on("data", (chunk) => {
            chunks.push(chunk);
            size += chunk.length;
            while (chunks.length > 1 && size - chunks[0].length >= ERR_KEPT) size -= chunks.shift().length;
          });
          // A shell that cannot start, such as a WF_SH that names none, did not run the scan.
          child.on("error", (error) => resolve([scan.name, error.message, ""]));
          child.on("close", (code, signal) => {
            const file = scanFile(scan.name);
            const err = redacted(Buffer.concat(chunks).toString("utf8"));
            if (err) appendFileSync(path.join(dir, `${file}.err`), err);
            const last = code !== 0 && !wroteOutput(dir, file) ? lastLine(err) : "";
            // A signal leaves no code; report it as the signal so it reads as "did not finish".
            resolve([scan.name, code ?? signal, last]);
          });
        }),
    ),
  );
}

/** The files a run from `start`, as `runStart` gives it, reads: all that differ from any commit it is from, those a merge conflicted in, and those that are code now and were not. */
export const filesFrom = (root, start) => [...new Set([...start.froms.flatMap((from) => changedFiles(root, from.since)), ...(start.conflicts ?? []), ...(start.whole ?? [])])];

/**
 * A review's scans. `mode` is "full" or "diff"; a diff run needs `since`, a commit named by hand, or `start`, where the
 * run starts as `runStart` gives it, with the `settings` a named one reads by, and reads all that differs from any commit that is from; `light` also writes
 * changes.diff, which a deep run writes only for what no whole file shows.
 * Returns { scope, gone, noted, ran: [[name, code, last error line]], deps, depsDiff, performance: { runs, touched }, languages },
 * gone the changed files that are not there any more, whose change is in changes.diff alone, noted those a merge
 * conflicted in that it names at its top, depsDiff
 * whether it wrote deps.diff (depsdiff.mjs), the change to the dependency files review.diffExclude leaves out, and leaves every
 * output in .cache/review-scan, with hot-paths.txt naming the hot paths the performance pass walks,
 * and languages.txt the files in scope each language rubric covers.
 */
export async function scan(root, config, { mode, since = null, start: given = null, settings = null, light = false, performance: override = null }) {
  const start = mode === "diff" ? (given ?? { froms: [{ since }], review: settings }) : null;
  // --performance on or off overrides review.performance for this run; a branch's run reads by the base's settings too.
  const review = { ...config.review, ...(start?.review ?? {}), ...(override ? { performance: override === "on" ? "always" : "off" } : {}) };
  if (since !== null) {
    // Check the commit before emptying the folder, so a bad one keeps the last run's output.
    const ok = !since.startsWith("-") && gitRun(root, ["rev-parse", "--verify", "--quiet", `${since}^{commit}`]).status === 0;
    if (!ok) throw new Error(`${since} is not a commit; give the commit to review from, or none, and the scan finds its own start`);
  }
  const dir = path.join(root, SCAN_DIR);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let scope = [];
  // Changed files with nothing to read in the work tree, those of them taken out, and the ones the diff's note names.
  let absent = [];
  let gone = [];
  let noted = [];
  let deps = mode === "full";
  let depsDiff = false;
  if (start) {
    const changed = filesFrom(root, start);
    deps = touchesDeps(changed, review.depFiles);
    scope = inScope(changed, review.diffExclude, (file) => readable(root, file));
    absent = inScope(changed, review.diffExclude, (file) => !readable(root, file));
    noted = inScope(start.conflicts ?? [], review.diffExclude, () => true);
    writeFileSync(path.join(dir, "scope.txt"), scope.length ? `${scope.join("\n")}\n` : "");
    // A lockfile the review's diff leaves out still changes what an install fetches, so the security pass reads its change.
    if (deps) depsDiff = writeDepsDiff(root, dir, start.froms, review, changed);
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
  if (start) {
    // A light run starts from the whole diff. A deep one reads whole files, so its diff holds only what they cannot show.
    const note = conflictNote(noted);
    const file = path.join(dir, "changes.diff");
    const { taken, deleted } = missing(root, start.froms, absent);
    gone = [...taken, ...deleted].sort();
    // A light run's diff, up to the work tree, shows every other one already.
    const lost = goneDiff(root, start.froms, light ? deleted : absent);
    if (light) writeChangesDiff(root, file, { since: start.froms[0].since, scope: [...scope, ...absent], exclude: review.diffExclude, note, more: lost });
    else if (note || lost) writeFileSync(file, note + binaryNote(lost) + lost);
  }
  return { scope, gone, noted, ran, deps, depsDiff, performance, languages };
}

/** Whether the work tree has a changed path to read: not one gone, a link to nothing, or a file whose name a folder now has, but a submodule's folder. */
function readable(root, file) {
  const at = path.join(root, file);
  if (!existsSync(at)) return false;
  // git names a repository inside this one, not added yet, with a / at its end.
  if (file.endsWith("/") || !lstatSync(at).isDirectory()) return true;
  return zPaths(git(root, ["ls-files", "-s", "-z", "--", `:(literal)${file}`], { quiet: true })).some((entry) => entry.startsWith("160000 ") && entry.endsWith(`\t${file}`));
}

/**
 * Of `absent`, changed files with nothing to read in the work tree, { taken, deleted }: those a commit of `froms` has and
 * the head has not, and those the head has, deleted since and not committed. A link to nothing, or a file outside a sparse checkout, is neither.
 */
function missing(root, froms, absent) {
  if (!absent.length) return { taken: [], deleted: [] };
  const [head, index] = [["ls-tree", "-r", "-z", "--name-only", "--full-tree", "HEAD"], ["ls-files", "-z", "--deleted"]].map((args) => new Set(zPaths(git(root, args))));
  const staged = new Set(zPaths(git(root, ["diff", "-z", "--cached", "--no-renames", "--name-only", "--diff-filter=D", "HEAD"])));
  const isFolder = (file) => lstatSync(path.join(root, file), { throwIfNoEntry: false })?.isDirectory();
  const off = absent.filter((file) => !head.has(file));
  const before = new Set(off.length ? froms.flatMap(({ since }) => zPaths(git(root, ["ls-tree", "-r", "-z", "--name-only", "--full-tree", since]))) : []);
  return { taken: off.filter((file) => before.has(file)), deleted: absent.filter((file) => head.has(file) && (index.has(file) || staged.has(file) || isFolder(file))) };
}

/** The note at the top of changes.diff on the files a merge conflicted in, or "" for none. */
export const conflictNote = (files) =>
  files.length
    ? `# A merge conflicted in ${files.length === 1 ? "this file" : `these ${files.length} files`} since the last run, and a person chose what each holds. Read each whole, even one with no change below. A line taken out below that is between <<<<<<< and >>>>>>> is from git's own merge of the two sides, never in the code.\n${files.map((file) => `# - ${file}\n`).join("")}`
    : "";

/** Whether a scan's result means it never ran or never finished: a missing command (127), one it could not run (126), or a signal. */
export const didNotRun = (code) => code === 127 || code === 126 || typeof code === "string";
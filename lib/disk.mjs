// `wf disk [--dry-run] [minimum GB]`: check free disk space, and clean only
// leftovers named in `disk` in the config, cheapest first. With no minimum
// (`disk.minimumGb` 0, the default) steps 1 and 2 run each time, and step 3
// when space is short; with one, the check stops once that much is free. Nothing it removes needs a download
// afterward: it never touches what git tracks, and a path git does not
// ignore is skipped.
//
//   1. leftovers   test output, and the app driver's state folders when its app is stopped
//   2. stale       build output untouched for `stale.days`: whole unit folders matching
//                  `stale.units` (cargo 1.100 keeps a unit's run, out, and fingerprint in
//                  target/<profile>/build/<crate>/<hash>/), and loose files in `stale.files`
//   3. incremental incremental build data, only when space is short: under the minimum, or
//                  with none, under `incrementalBelowGb`; the next build is slower
//
// Steps 2 and 3 wait while a build process in `busy` runs.

import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, rmSync, statfsSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { agentBase } from "./app/appsettings.mjs";
import { heldLately } from "./app/holder.mjs";
import { processRunner } from "./app/runner.mjs";
import { gitProgram } from "./shell.mjs";
import { imageRunning } from "./windows.mjs";

/** Whole gigabytes free for this user on the disk that holds `path`. */
export function freeGb(path) {
  const { bavail, bsize } = statfsSync(path);
  return Math.floor((bavail * bsize) / 2 ** 30);
}

/** Bytes under a path: du -sk where it runs (POSIX), else, and on Windows, a walk that does not follow links. */
export function sizeOf(path) {
  const du = process.platform === "win32" ? null : spawnSync("du", ["-sk", path], { encoding: "utf8" });
  if (du?.status === 0) return Number(du.stdout.split(/\s/)[0]) * 1024;
  const stat = lstatSync(path);
  if (!stat.isDirectory()) return stat.size;
  let total = 0;
  for (const entry of readdirSync(path)) total += sizeOf(join(path, entry));
  return total;
}

const human = (bytes) => (bytes >= 2 ** 30 ? `${(bytes / 2 ** 30).toFixed(1)}G` : `${Math.round(bytes / 2 ** 20)}M`);

/** Files under a folder last changed more than `days` ago. */
export function staleFiles(dir, days, now = Date.now()) {
  const out = [];
  const walk = (path) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const full = join(path, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && now - statSync(full).mtimeMs > days * 86_400_000) out.push(full);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

/** A pattern segment as a test of a folder name, `*` any run of characters and `?` one. */
const segmentTest = (pattern) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`);

/**
 * Whether a unit folder was used since `cutoff`: any file in it written or
 * read since. Cargo writes nothing in a unit it reuses, but reads its
 * fingerprint, and rustc its outputs, and with relatime, the usual mount,
 * a read moves a file's access time once a day. A folder's own times are not
 * counted: they move when anything in it is removed. Stops at the first file
 * that says so; a folder that cannot be read counts as used.
 */
function usedSince(path, cutoff) {
  try {
    let any = false;
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (walk(full)) return true;
          continue;
        }
        any = true;
        const { mtimeMs, atimeMs } = lstatSync(full);
        if (Math.max(mtimeMs, atimeMs) > cutoff) return true;
      }
      return false;
    };
    return walk(path) || (!any && lstatSync(path).mtimeMs > cutoff);
  } catch {
    return true;
  }
}

/** Why a unit pattern may not be used, or "": a path inside the project, with no . or .. part, and a fixed folder before its first wildcard. */
export function unitPatternProblem(pattern) {
  const parts = String(pattern).split("/");
  if (isAbsolute(String(pattern)) || parts.some((p) => p === "" || p === "." || p === "..")) return `${pattern}: a unit pattern is a path inside the project, with no . or .. part`;
  if (!parts.length || /[*?]/.test(parts[0])) return `${pattern}: a unit pattern starts with a folder git ignores, before any * or ?`;
  return "";
}

/**
 * Build unit folders matching `pattern` under `root`, a path whose segments
 * may hold `*` and `?`, whose newest file is older than `days`: a unit goes
 * whole, so none keeps a fingerprint without the outputs it names.
 */
export function staleUnits(root, pattern, days, now = Date.now()) {
  if (unitPatternProblem(pattern)) return [];
  let paths = [root];
  for (const segment of pattern.split("/")) {
    const next = [];
    const wild = /[*?]/.test(segment) ? segmentTest(segment) : null;
    for (const path of paths) {
      if (!wild) {
        if (existsSync(join(path, segment))) next.push(join(path, segment));
        continue;
      }
      if (!existsSync(path) || !lstatSync(path).isDirectory()) continue;
      for (const entry of readdirSync(path, { withFileTypes: true })) if (entry.isDirectory() && wild.test(entry.name)) next.push(join(path, entry.name));
    }
    paths = next;
  }
  const cutoff = now - days * 86_400_000;
  return paths.filter((path) => lstatSync(path).isDirectory() && !usedSince(path, cutoff)).sort();
}

/** The part of a pattern before its first wildcard, which git must ignore for the step to touch it. */
const patternBase = (pattern) => {
  const parts = pattern.split("/");
  return parts.slice(0, parts.findIndex((p) => /[*?]/.test(p)) === -1 ? parts.length : parts.findIndex((p) => /[*?]/.test(p))).join("/");
};

// A build by its program's name: pgrep on Linux and macOS, tasklist on Windows, where the name ends in .exe.
const running = (names) => names.some((name) => (process.platform === "win32" ? imageRunning(`${name}.exe`) : spawnSync("pgrep", ["-x", name], { stdio: "ignore" }).status === 0));
const ignored = (root, path) => spawnSync(gitProgram(), ["check-ignore", "-q", path], { cwd: root }).status === 0;
const unitActive = (unit) => process.platform !== "win32" && spawnSync("systemctl", ["--user", "-q", "is-active", unit], { stdio: "ignore" }).status === 0;
// The app runs under systemd, or any unit runs under the process runner, which keeps every instance's pid files in
// the first instance's state folder: a second instance's app, or a server they share, holds that folder too.
const appActive = (name, state) => {
  if (unitActive(`${name}-agent-app.service`)) return true;
  const runner = processRunner(state);
  let pids = [];
  try {
    pids = readdirSync(join(state, "units")).filter((file) => file.endsWith(".pid"));
  } catch {
    return false;
  }
  return pids.some((file) => runner.active(file.slice(0, -".pid".length)));
};

/** Why a removal failed, in words: on Windows a file another program has open, else the error's own. */
const whyNotRemoved = (error) => (process.platform === "win32" && ["EBUSY", "EPERM"].includes(error.code) ? "another program has a file in it open" : error.code ?? error.message);

/**
 * Run the check. `io` holds what touches the machine, so a test can stand in
 * for it: free(), busy(), ignored(path), appRunning(), remove(path).
 * Resolves to the exit code: 0 when enough is free, 1 when still short or a
 * build was running.
 */
export function diskCheck(root, config, { dryRun = false, minimum = config.disk.minimumGb, log = console.log, io = {} } = {}) {
  const { disk, app } = config;
  const free = io.free ?? (() => freeGb(root));
  const busy = io.busy ?? (() => running(disk.busy));
  const isIgnored = io.ignored ?? ((path) => ignored(root, path));
  const appRunning = io.appRunning ?? (() => Boolean(app.name) && appActive(app.name, agentBase(app.name)));
  const building = io.building ?? ((state) => heldLately(join(state, "data.lock")));
  // On Windows a file another program has open a moment is waited for, and one held longer is said, not fatal.
  const remove = io.remove ?? ((path) => rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  // No minimum means clean each time: never enough before every step has run, and never short after.
  const enough = () => minimum > 0 && free() >= minimum;
  const report = () => log(minimum > 0 ? `${free()} GB free, need ${minimum} GB.` : `${free()} GB free.`);
  const at = (path) => (isAbsolute(path) ? path : join(root, path));

  const clear = (path) => {
    const full = at(path);
    if (!existsSync(full)) return;
    if (!isIgnored(path)) {
      log(`skip ${path}: not ignored by git`);
      return;
    }
    const size = human(sizeOf(full));
    if (dryRun) log(`would remove ${path} (${size})`);
    else {
      try {
        remove(full);
        log(`removed ${path} (${size})`);
      } catch (error) {
        log(`skip ${path}: ${whyNotRemoved(error)}`);
      }
    }
  };
  const done = () => {
    if (dryRun || !enough()) return false;
    report();
    return true;
  };

  report();
  if (enough()) return 0;

  // Step 1: leftovers from testing. Nothing uses these again.
  for (const path of disk.leftovers) clear(path);
  if (!dryRun) for (const path of disk.recreate) mkdirSync(at(path), { recursive: true });
  // The app driver's state folders, outside the repo, only while its app is stopped.
  if (app.name && !appRunning()) {
    const state = agentBase(app.name);
    if (existsSync(state)) {
      if (building(state)) log(`skip ${state}: a start is building its data there`);
      else if (dryRun) log(`would remove ${state}`);
      else {
        try {
          remove(state);
          log(`removed ${state}`);
        } catch (error) {
          log(`skip ${state}: ${whyNotRemoved(error)}`);
        }
      }
    }
  }
  if (done()) return 0;

  // The next steps change what a running build needs, so wait for it to finish.
  if (busy()) {
    log("A build is running, so build output was left alone. Run this again when it ends.");
    report();
    return 1;
  }

  // Step 2: build output untouched for a while, mostly from old dependency versions.
  const { days } = disk.stale;
  const each = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  // Whole unit folders, as cargo 1.100 lays them out.
  for (const pattern of disk.stale.units ?? []) {
    const problem = unitPatternProblem(pattern);
    if (problem) {
      log(`skip ${problem}`);
      continue;
    }
    const base = patternBase(pattern);
    if (!existsSync(at(base))) continue;
    if (!isIgnored(base)) {
      log(`skip ${base}: not ignored by git`);
      continue;
    }
    // A build that started since the check began needs its units: they stay.
    if (busy()) {
      log("A build started, so the rest of the build output was left alone. Run this again when it ends.");
      report();
      return 1;
    }
    const units = staleUnits(root, pattern, days);
    if (dryRun) log(`would remove ${each(units.length, "stale build unit")} from ${pattern}`);
    else {
      for (const unit of units) remove(unit);
      log(`removed ${each(units.length, "stale build unit")} from ${pattern}`);
    }
  }
  // Loose files, as cargo laid them out before; `stale.dirs` is their old name.
  for (const dir of [...new Set([...(disk.stale.files ?? []), ...(disk.stale.dirs ?? [])])]) {
    if (existsSync(at(dir)) && !isIgnored(dir)) {
      log(`skip ${dir}: not ignored by git`);
      continue;
    }
    const files = staleFiles(at(dir), days);
    if (dryRun) log(`would remove ${each(files.length, "stale file")} from ${dir}`);
    else {
      for (const file of files) remove(file);
      log(`removed ${each(files.length, "stale file")} from ${dir}`);
    }
  }
  if (done()) return 0;

  // Step 3: incremental build data, only when space is short, since the next build is slower without it; nothing downloads.
  const short = minimum > 0 ? free() < minimum : free() < (disk.incrementalBelowGb ?? 10);
  if (short) {
    if (busy()) {
      log("A build started, so its incremental data was left alone. Run this again when it ends.");
      report();
      return 1;
    }
    for (const path of disk.incremental) clear(path);
  }

  report();
  if (!dryRun && minimum > 0 && !enough()) {
    log("Still short. What is left is in use, so ask the owner. Largest here:");
    const sizes = disk.report.filter((path) => existsSync(at(path))).map((path) => [sizeOf(at(path)), path]);
    for (const [bytes, path] of sizes.sort((a, b) => b[0] - a[0])) log(`${human(bytes)}\t${path}`);
    return 1;
  }
  return 0;
}

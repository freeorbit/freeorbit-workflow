// How `wf app` starts the project's servers and the app, and stops them.
//
//   systemd  each one a systemd user unit, under the memory cap and the time
//            limit, with its output in the journal (Linux)
//   process  each one a detached process group, its pid and output in the
//            state folder, stopped by a watchdog after the time limit; there
//            is no memory cap (macOS, or Linux without a user systemd). On
//            Windows each one is a process tree, started and held by the
//            kit's supervisor, and stopped with taskkill (docs/platforms/windows.md)
//
// `app.runner` picks one; "auto" uses systemd where `systemd-run --user` works.

import { spawn } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { uptime } from "node:os";
import path, { join } from "node:path";
import { fileURLToPath } from "node:url";

import { alive, ownFolder, sh } from "../../../../shared/process.mjs";
import { launch, launchable } from "../../../../shared/shell.mjs";
import { killTree, processTable, runs, treeMb } from "../../../../shared/windows.mjs";

/** What starts and holds each unit for the Windows runner, a script of the kit's own, run by the kit's Node. */
const SUPERVISOR = fileURLToPath(new URL("./supervisor.mjs", import.meta.url));

/** Which runner a config means on this computer. */
// A user manager must be running, not only installed: a container or an ssh
// login without lingering has systemd-run but no bus to reach.
const userSystemd = () => process.platform === "linux" && sh("systemctl", ["--user", "show-environment"]).ok && sh("systemd-run", ["--user", "--version"]).ok;

/** How the app's processes run: app.runner when it names one, else systemd user units where they work, else plain processes. */
export function runnerKind(config, probe = userSystemd, platform = process.platform) {
  const wanted = config.app.runner;
  if (wanted === "systemd" && platform === "win32") throw new Error('app.runner is "systemd", which runs on Linux only; on Windows set it to "auto" or "process"');
  if (wanted === "systemd" || wanted === "process") return wanted;
  return probe() ? "systemd" : "process";
}

/** systemd's -p limits as the time limit a process runner can keep, in seconds. */
export function timeLimit(limits) {
  const at = limits.findIndex((part, i) => limits[i - 1] === "-p" && part.startsWith("RuntimeMaxSec="));
  return at >= 0 ? Number(limits[at].split("=")[1]) : null;
}

/** The systemd runner: units, the journal, and the unit's memory. */
export function systemdRunner() {
  const active = (unit) => sh("systemctl", ["--user", "is-active", "--quiet", unit]).ok;
  const stop = (unit) => {
    sh("systemctl", ["--user", "stop", unit]);
    sh("systemctl", ["--user", "reset-failed", unit]);
  };
  return {
    kind: "systemd",
    active,
    stop,
    run(unit, args, { env = {}, cwd, limits = [] } = {}) {
      stop(unit);
      const setenv = Object.entries(env).flatMap(([k, v]) => ["--setenv", `${k}=${v}`]);
      const res = sh("systemd-run", ["--user", `--unit=${unit}`, "--collect", "--quiet", `--working-directory=${cwd}`, ...limits, ...setenv, ...args]);
      if (!res.ok) throw new Error(`could not start ${unit}: ${res.out}`);
    },
    log: (unit, lines = 40) => sh("journalctl", ["--user", "-u", unit, "-n", String(lines), "--no-pager", "-o", "cat"]).out.trim(),
    memoryMb(unit) {
      const bytes = Number(sh("systemctl", ["--user", "show", "-p", "MemoryCurrent", "--value", unit]).out.trim());
      return Number.isFinite(bytes) ? Math.round(bytes / 1048576) : 0;
    },
  };
}

/** Where a process runner keeps each unit's pid, its watchdog's, and its output. */
function unitFiles(dir) {
  const units = join(dir, "units");
  return {
    units,
    pid: (unit) => join(units, `${unit}.pid`),
    watch: (unit) => join(units, `${unit}.watchdog`),
    log: (unit) => join(units, `${unit}.log`),
  };
}

/** A unit's last lines of output, from its log file. */
function lastLines(file, lines) {
  if (!existsSync(file)) return "";
  return readFileSync(file, "utf8").trimEnd().split(/\r?\n/).slice(-lines).join("\n");
}

const sleepMs = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** The process runner for this platform: process groups on Linux and macOS, process trees on Windows. */
export function processRunner(dir, platform = process.platform) {
  return platform === "win32" ? windowsRunner(dir) : groupRunner(dir);
}

/** The process runner on Linux and macOS: a detached process group per unit, with its pid and output under `dir`. */
function groupRunner(dir) {
  const { units, pid: pidFile, watch: watchFile, log: logFile } = unitFiles(dir);
  // Only a positive pid read from the file; anything else is no process.
  const readPid = (file) => {
    const id = existsSync(file) ? Number(readFileSync(file, "utf8").trim()) : NaN;
    return Number.isInteger(id) && id > 1 ? id : null;
  };
  // A unit is started as its own group's leader. A pid that is no longer a
  // leader of its own group is a stale file or a reused pid: not ours to signal.
  // An exited one this process has not reaped yet (a zombie, state Z) is gone too.
  const leading = (id) => {
    if (id === null) return false;
    const [group, state = ""] = sh("ps", ["-o", "pgid=,stat=", "-p", String(id)]).out.trim().split(/\s+/);
    return Number(group) === id && !state.startsWith("Z");
  };
  const pid = (unit) => readPid(pidFile(unit));
  const signal = (id, sig) => {
    try {
      process.kill(-id, sig);
    } catch {
      // Already gone.
    }
  };
  const stop = (unit) => {
    const id = pid(unit);
    // The group holds the unit and anything it started, such as Chromium's helpers.
    if (leading(id)) {
      signal(id, "SIGTERM");
      // Wait for it to let go of its port and profile, as systemctl stop does, then insist.
      for (let waited = 0; waited < 3000 && leading(id); waited += 100) sleepMs(100);
      if (leading(id)) signal(id, "SIGKILL");
    }
    rmSync(pidFile(unit), { force: true });
    // Its watchdog has nothing left to stop.
    const watchdog = readPid(watchFile(unit));
    if (leading(watchdog)) signal(watchdog, "SIGTERM");
    rmSync(watchFile(unit), { force: true });
  };
  return {
    kind: "process",
    active: (unit) => leading(pid(unit)),
    stop,
    run(unit, args, { env = {}, cwd, limits = [] } = {}) {
      stop(unit);
      // Its pid files and logs sit under the run's state folder in /tmp, so both are this user's alone.
      ownFolder(dir);
      ownFolder(units);
      const out = openSync(logFile(unit), "w");
      const child = spawn(args[0], args.slice(1), { cwd, env: { ...process.env, ...env }, detached: true, stdio: ["ignore", out, out] });
      closeSync(out);
      // A missing program fails here, by pid, not later as an uncaught error.
      child.on("error", () => {});
      if (!child.pid) throw new Error(`could not start ${unit}: ${args[0]} was not found`);
      child.unref();
      writeFileSync(pidFile(unit), String(child.pid));
      // A turn that leaves the unit running does not leave it for good.
      const seconds = timeLimit(limits);
      if (seconds) {
        const watchdog = spawn("sh", ["-c", `sleep ${seconds}; kill -TERM -${child.pid} 2>/dev/null || kill -TERM ${child.pid} 2>/dev/null`], { detached: true, stdio: "ignore" });
        watchdog.unref();
        writeFileSync(watchFile(unit), String(watchdog.pid));
      }
    },
    log: (unit, lines = 40) => lastLines(logFile(unit), lines),
    memoryMb(unit) {
      const id = pid(unit);
      if (!leading(id)) return 0;
      // The group's resident memory, from ps, which macOS and Linux both have.
      const rows = sh("ps", ["-o", "pgid=,rss=", "-A"]).out.split("\n").map((line) => line.trim().split(/\s+/).map(Number));
      return Math.round(rows.filter(([group]) => group === id).reduce((sum, [, rss]) => sum + (rss || 0), 0) / 1024);
    },
  };
}

/**
 * The process runner on Windows: a process tree per unit, with no window,
 * started by the kit's supervisor (supervisor.mjs), which holds the unit's
 * process, keeps the time limit, and removes the pid file when the unit
 * exits. The pid file holds the supervisor's pid and the unit's. A unit
 * counts as running only while its supervisor does: one written before the
 * computer last started is stale. Before its tree is stopped, tasklist must
 * say the supervisor's pid runs the kit's Node, and the process table that
 * the unit is its child. `w` is Windows' own tools
 * (windows.mjs) and the clock, which a test stands in for.
 */
export function windowsRunner(dir, w = { alive, killTree, processTable, runs, bootedAt: () => Date.now() - uptime() * 1000 }) {
  const files = unitFiles(dir);
  const node = path.win32.basename(process.execPath);
  // "<supervisor pid> <unit pid>", written since the computer started; anything else is no process.
  const read = (file) => {
    let text = "";
    try {
      if (statSync(file).mtimeMs < w.bootedAt()) return null;
      text = readFileSync(file, "utf8");
    } catch {
      return null;
    }
    const [supervisor, unit] = text.trim().split(" ").map(Number);
    return [supervisor, unit].every((pid) => Number.isInteger(pid) && pid > 4) ? { supervisor, unit } : null;
  };
  // tasklist and the process table take a while, so a supervisor they have
  // confirmed is then checked by a cheaper look while it lives: Windows hands
  // a pid on only once its process has gone, which that look sees first. A
  // stop asks them again.
  // The unit is the supervisor's own child, by the process table: a pid file left by Fast Startup, which keeps the
  // computer's uptime, may name a Node that took the supervisor's pid since.
  const childOf = (held) => w.processTable().some(([pid, parent]) => pid === held.unit && parent === held.supervisor);
  const confirmed = new Set();
  const ours = (held, { sure = false } = {}) => {
    if (!held) return false;
    const key = `${held.supervisor} ${held.unit}`;
    if (!w.alive(held.supervisor)) return (confirmed.delete(key), false);
    if (!sure && confirmed.has(key)) return true;
    const is = w.runs(held.supervisor, node) && childOf(held);
    if (is) confirmed.add(key);
    else confirmed.delete(key);
    return is;
  };
  const stop = (unit) => {
    const held = read(files.pid(unit));
    if (ours(held, { sure: true })) {
      // The supervisor's tree is the unit's and all it started.
      w.killTree(held.supervisor);
      // Wait for it to let go of its port and profile, as the other runners do, by the wall clock.
      const began = performance.now();
      while (performance.now() - began < 3000 && (w.alive(held.unit) || w.alive(held.supervisor))) sleepMs(100);
    }
    rmSync(files.pid(unit), { force: true });
  };
  return {
    kind: "process",
    active: (unit) => ours(read(files.pid(unit))),
    stop,
    /** `shown` keeps a headed browser's window: anything else runs with none. */
    run(unit, args, { env = {}, cwd, limits = [], shown = false } = {}) {
      stop(unit);
      // Its pid files and logs sit under the run's state folder, in the user's own temporary folder.
      ownFolder(dir);
      ownFolder(files.units);
      if (!launchable(args[0], cwd)) throw new Error(`could not start ${unit}: ${args[0]} was not found where sh looks`);
      const how = launch(args);
      const [file, ...rest] = how.args;
      const job = { pidFile: files.pid(unit), log: files.log(unit), file, args: rest, cwd, seconds: timeLimit(limits) ?? 0, shown };
      // Detached, so it outlives the wf that started it: Node stops a child that is not when it exits.
      const supervisor = spawn(process.execPath, [SUPERVISOR, Buffer.from(JSON.stringify(job)).toString("base64")], { cwd, env: { ...process.env, ...env, ...how.env }, detached: true, windowsHide: true, stdio: "ignore" });
      supervisor.on("error", () => {});
      supervisor.unref();
      // The supervisor writes the unit's pid once it runs, or why it did not.
      // This loop blocks, so Node never says the supervisor exited: its pid is looked at instead.
      for (const began = performance.now(); performance.now() - began < 10_000; sleepMs(50)) {
        const text = existsSync(files.pid(unit)) ? readFileSync(files.pid(unit), "utf8") : "";
        if (text.startsWith("error ")) throw new Error(`could not start ${unit}: ${text.slice(6)}`);
        const held = read(files.pid(unit));
        if (held) {
          // The supervisor this call just started, holding the unit it started: no table to read to know it is ours.
          if (held.supervisor === supervisor.pid) confirmed.add(`${held.supervisor} ${held.unit}`);
          return;
        }
        if (supervisor.pid && !w.alive(supervisor.pid)) throw new Error(`could not start ${unit}: its supervisor exited before it started; read ${files.log(unit)}`);
      }
      throw new Error(`could not start ${unit}: it did not start in 10 seconds`);
    },
    log: (unit, lines = 40) => lastLines(files.log(unit), lines),
    memoryMb(unit) {
      const held = read(files.pid(unit));
      return ours(held) ? treeMb(w.processTable(), held.unit) : 0;
    },
  };
}

/** The runner for this config and state folder. */
export function runnerFor(config, dir, probe) {
  return runnerKind(config, probe) === "systemd" ? systemdRunner() : processRunner(dir);
}

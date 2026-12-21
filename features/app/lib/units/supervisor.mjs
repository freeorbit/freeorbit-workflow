// What starts one unit for the Windows process runner (runner.mjs), and
// stays while it runs. Started detached by the kit's Node, it starts the unit
// as its own child and holds its process, so Windows never hands the unit's
// pid to another program while it runs. It writes the pid file the runner
// reads, stops the unit's tree after the time limit, and when the unit exits,
// removes the pid file and exits too, so no stale pid is left to stop.
//
//   node supervisor.mjs <job as base64 JSON>
//
// The job is { pidFile, log, file, args, cwd, seconds, shown }. The pid file
// holds "<supervisor pid> <unit pid>", or "error <why>" when the unit did not start.

import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { killTree } from "../../../../shared/windows.mjs";

/** The longest delay Node keeps; a longer one is waited in steps of it. */
const MAX_DELAY = 2_147_483_647;

/** Call `done` after `ms`, however long, in steps Node can wait. */
export function after(ms, done, wait = setTimeout) {
  if (ms > MAX_DELAY) wait(() => after(ms - MAX_DELAY, done, wait), MAX_DELAY);
  else wait(done, ms);
}

/** Run one job, as `node supervisor.mjs <job>` does. */
export function supervise(job) {
  const own = `${process.pid} `;
  const out = openSync(job.log, "w");
  const child = spawn(job.file, job.args, { cwd: job.cwd, env: process.env, windowsHide: !job.shown, stdio: ["ignore", out, out] });
  closeSync(out);
  const mine = () => {
    try {
      return readFileSync(job.pidFile, "utf8").startsWith(own);
    } catch {
      return false;
    }
  };
  child.on("error", (error) => {
    writeFileSync(job.pidFile, `error ${error.message}`);
    process.exit(1);
  });
  child.on("spawn", () => {
    writeFileSync(job.pidFile, `${own}${child.pid}`);
    if (job.seconds > 0) after(job.seconds * 1000, () => killTree(child.pid));
  });
  // A pid file a later start has written is that start's to keep.
  child.on("exit", () => {
    if (mine()) rmSync(job.pidFile, { force: true });
    process.exit(0);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) supervise(JSON.parse(Buffer.from(process.argv[2], "base64").toString("utf8")));

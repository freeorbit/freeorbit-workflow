// The app lock tests' holders: real processes that take a lock at short ages, the same order as the real ones.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Short ages, the same order as the real ones: a beat well inside the stale age.
export const TIMES = { staleMs: 700, beatMs: 100 };
export const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
export const place = () => join(mkdtempSync(join(tmpdir(), "wf-holder-")), "data.lock");

/** A process that takes the lock, says so, runs `work`, and says when it ends that. */
export async function holder(lock, work, before = "") {
  const start = new URL("../../lib/units/start.mjs", import.meta.url).href;
  const code = `
    import { spawnSync } from "node:child_process";
    import { acquireLock } from ${JSON.stringify(start)};
    ${before}
    const release = await acquireLock(process.argv[1], ${JSON.stringify(TIMES)});
    process.stdout.write("held\\n");
    ${work}`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", code, lock], { stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  child.stdout.on("data", (data) => (out += data));
  const exited = new Promise((ok) => child.on("exit", ok));
  while (!out.includes("held")) {
    assert.equal(child.exitCode, null, "the holder ended before it held");
    await sleep(10);
  }
  return { child, exited, said: () => out };
}

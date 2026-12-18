// Waiting on a lock's holders, and the beat that keeps a held lock fresh: its start, its flags, and its release.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs, { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { acquireLock, starter } from "../lib/start.mjs";
import { TIMES, sleep, place, holder } from "./fixtures/holder.mjs";

test("lockSeenData waits past two minutes for a holder still working, whatever the clock says", { timeout: 20_000 }, async (t) => {
  const { lockSeenData } = starter({ s: { seenData: join(mkdtempSync(join(tmpdir(), "wf-seen-")), "base", "data") } });
  const first = await lockSeenData();
  let got = false;
  const next = lockSeenData().then(
    (release) => ((got = true), release),
    (error) => ((got = error.message), () => {}),
  );
  await sleep(150);
  const now = Date.now;
  t.mock.method(Date, "now", () => now() + 31 * 60_000);
  await sleep(350);
  const early = got;
  t.mock.restoreAll();
  first();
  (await next)();
  assert.equal(early, false, "still waiting, though the clock moved on 31 minutes");
});

test("a wait says so once it is a while", { timeout: 20_000 }, async (t) => {
  const lock = place();
  const first = await acquireLock(lock);
  const said = t.mock.method(console, "error", () => {});
  await assert.rejects(acquireLock(lock, { waitMs: 400, sayMs: 100 }), /held by another start/);
  first();
  assert.equal(said.mock.callCount(), 1);
  assert.match(String(said.mock.calls[0].arguments[0]), /Waiting for .*data\.lock/);
});

test("a hook's NODE_OPTIONS does not stop the beat", { timeout: 20_000 }, async () => {
  const lock = place();
  const { exited } = await holder(lock, "for (const end = Date.now() + 1800; Date.now() < end;); release();", 'process.env.NODE_OPTIONS = "--input-type=module -r ./none.cjs";');
  await sleep(1300);
  const age = Date.now() - statSync(lock).mtimeMs;
  await exited;
  assert.ok(age < TIMES.staleMs, `the folder was ${Math.round(age)} ms old`);
});

test("a beat that cannot start gives no lock, and says why", { timeout: 20_000, skip: process.platform === "win32" && "Windows cannot remove a folder a process works in" }, async () => {
  const lock = place();
  const start = new URL("../lib/start.mjs", import.meta.url).href;
  const code = `import { mkdtempSync, rmdirSync } from "node:fs";
    const gone = mkdtempSync(process.argv[2]);
    const { acquireLock } = await import(${JSON.stringify(start)});
    process.chdir(gone);
    rmdirSync(gone);
    await acquireLock(process.argv[1], { beatStartMs: 500 });`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", code, lock, `${lock}-cwd-`], { stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  child.stderr.on("data", (data) => (err += data));
  assert.notEqual(await new Promise((ok) => child.on("close", ok)), 0);
  assert.match(err, /cannot be kept fresh/);
  assert.ok(!existsSync(lock), "let go");
});

test("the wait is for each holder, so a queue that moves is waited out", { timeout: 20_000 }, async () => {
  const lock = place();
  mkdirSync(lock);
  let n = 0;
  const next = () => {
    const was = join(lock, `held-${String(n).padStart(16, "0")}`);
    n += 1;
    writeFileSync(join(lock, `held-${String(n).padStart(16, "0")}`), String(process.pid));
    rmSync(was, { force: true });
  };
  next();
  const waiting = acquireLock(lock, { waitMs: 700 });
  const failed = waiting.then(() => null, (error) => error.message);
  for (let i = 0; i < 4; i++) {
    await sleep(350);
    next();
  }
  rmSync(lock, { recursive: true });
  assert.equal(await failed, null);
  (await waiting)();
});

test("a token that cannot be read is not called dead", { timeout: 20_000 }, async () => {
  const lock = place();
  mkdirSync(lock);
  const token = join(lock, "held-0123456789abcdef");
  writeFileSync(token, String(process.pid));
  const old = new Date(Date.now() - 300_000);
  utimesSync(token, old, old);
  const { deadHolder } = await import("../lib/holder.mjs");
  const real = fs.openSync;
  fs.openSync = () => {
    throw Object.assign(new Error("too many open files"), { code: "EMFILE" });
  };
  syncBuiltinESMExports();
  try {
    assert.equal(deadHolder(700, 100)(300_000, { path: token, mtimeMs: old.getTime() }), false);
  } finally {
    fs.openSync = real;
    syncBuiltinESMExports();
  }
});

test("a release says so when its lock was removed while it worked", { timeout: 20_000 }, async (t) => {
  const lock = place();
  const release = await acquireLock(lock, TIMES);
  rmSync(lock, { recursive: true });
  const said = t.mock.method(console, "error", () => {});
  release();
  release();
  assert.equal(said.mock.callCount(), 1);
});

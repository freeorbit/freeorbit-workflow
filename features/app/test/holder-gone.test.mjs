// A lock's holder killed, suspended, ended without letting go, or with a token that cannot be read, and how its lock is
// taken over or kept.
import assert from "node:assert/strict";
import fs, { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

import { acquireLock } from "../lib/units/start.mjs";
import { TIMES, sleep, place, holder } from "./fixtures/holder.mjs";

test("a killed holder's lock is still taken over once stale", { timeout: 20_000 }, async () => {
  const lock = place();
  const { child, exited } = await holder(lock, "setInterval(() => {}, 1000);");
  await sleep(300);
  child.kill("SIGKILL");
  await exited;
  const started = Date.now();
  (await acquireLock(lock, { ...TIMES, waitMs: 8000 }))();
  const took = Date.now() - started;
  assert.ok(took > 300 && took < 3000, `took ${took} ms`);
});

test("a holder suspended past the stale age, as by a computer's sleep, has its lock when it wakes", { timeout: 20_000, skip: process.platform === "win32" && "Windows has no SIGSTOP to suspend a process with" }, async () => {
  const lock = place();
  const { child, exited } = await holder(lock, "await new Promise((ok) => setTimeout(ok, 3000)); release();");
  try {
    child.kill("SIGSTOP");
    await sleep(1100);
    let got = false;
    const next = acquireLock(lock, { ...TIMES, waitMs: 10_000 }).then((release) => ((got = true), release));
    await sleep(50);
    child.kill("SIGCONT");
    await sleep(700);
    const taken = got;
    await exited;
    (await next)();
    assert.ok(!taken, "taken over as it woke");
  } finally {
    child.kill("SIGCONT");
  }
});

test("a dead holder whose pid another process has now is taken over after a few beats", { timeout: 20_000 }, async () => {
  const lock = place();
  mkdirSync(lock);
  const token = join(lock, "held-0123456789abcdef");
  writeFileSync(token, String(process.pid));
  const old = new Date(Date.now() - 60_000);
  utimesSync(token, old, old);
  const started = Date.now();
  (await acquireLock(lock, { ...TIMES, waitMs: 5000 }))();
  assert.ok(Date.now() - started < 2000);
});

test("a holder that ends without letting go ends at once, and its lock goes stale", { timeout: 20_000 }, async () => {
  const lock = place();
  const { exited } = await holder(lock, "");
  assert.equal(await Promise.race([exited, sleep(3000).then(() => "still running")]), 0);
  (await acquireLock(lock, { ...TIMES, waitMs: 5000 }))();
});

test("a token that cannot be read is not called dead", { timeout: 20_000 }, async () => {
  const lock = place();
  mkdirSync(lock);
  const token = join(lock, "held-0123456789abcdef");
  writeFileSync(token, String(process.pid));
  const old = new Date(Date.now() - 300_000);
  utimesSync(token, old, old);
  const { deadHolder } = await import("../lib/units/holder.mjs");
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

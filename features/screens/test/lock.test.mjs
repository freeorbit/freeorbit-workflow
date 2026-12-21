// The screen record's lock: where the record lives, and how a waiter takes over a stale lock but never a live one.

import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { recordDir } from "../lib/state.mjs";
import { withRecordLock } from "../lib/lock.mjs";

test("a project in a folder of its repository keeps its record in that folder of the main checkout; the lock serialises changes", () => {
  const main = realpathSync.native(mkdtempSync(join(tmpdir(), "wf-record-")));
  const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  git(main, "init", "-q", "-b", "main");
  mkdirSync(join(main, "packages/web"), { recursive: true });
  writeFileSync(join(main, "packages/web/x"), "x");
  git(main, "add", ".");
  git(main, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "one");
  const tree = join(mkdtempSync(join(tmpdir(), "wf-record-")), "wt");
  git(main, "worktree", "add", "-q", tree);
  const want = join(main, "packages/web/.cache/screens");
  assert.equal(recordDir(join(main, "packages/web")), want, "where it was before, in the project's folder");
  assert.equal(recordDir(join(tree, "packages/web")), want, "a worktree's project folder shares it");

  const dir = recordDir(main);
  const order = [];
  withRecordLock(dir, () => {
    order.push("outer");
    assert.ok(existsSync(join(dir, "record.lock")), "held while changing");
  });
  assert.ok(!existsSync(join(dir, "record.lock")), "let go after");
  mkdirSync(join(dir, "record.lock"));
  utimesSync(join(dir, "record.lock"), new Date(Date.now() - 120_000), new Date(Date.now() - 120_000));
  withRecordLock(dir, () => order.push("after a stale lock"));
  assert.deepEqual(order, ["outer", "after a stale lock"]);
});

test("a lock under a minute old is never taken over: the wait runs out, and says so", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-lock-"));
  mkdirSync(join(dir, "record.lock"));
  let ran = false;
  assert.throws(() => withRecordLock(dir, () => (ran = true), { wait: 300 }), /record\.lock.*Nothing was written/s);
  assert.ok(!ran, "nothing changed under another's lock");
  assert.ok(existsSync(join(dir, "record.lock")), "the holder still has it");
});

test("a lock over a minute old that cannot be removed ends the wait with the message, not a loop", { timeout: 10_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-lock-"));
  mkdirSync(join(dir, "record.lock", "inside"), { recursive: true });
  const old = new Date(Date.now() - 120_000);
  utimesSync(join(dir, "record.lock"), old, old);
  const state = new URL("../lib/lock.mjs", import.meta.url).href;
  const res = spawnSync(process.execPath, ["--input-type=module", "-e", `import { withRecordLock } from ${JSON.stringify(state)}; withRecordLock(process.argv[1], () => {}, { wait: 300 });`, dir], { encoding: "utf8", timeout: 5000 });
  assert.match(res.stderr, /Nothing was written/);
});

test("a holder whose lock was taken over does not remove the new holder's", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-lock-"));
  const lock = join(dir, "record.lock");
  withRecordLock(dir, () => {
    rmSync(lock, { recursive: true });
    mkdirSync(lock);
  });
  assert.ok(existsSync(lock), "the new holder's lock stays");
});

test("waiters that find one stale lock hold it one at a time", { timeout: 60_000 }, async () => {
  const state = new URL("../lib/lock.mjs", import.meta.url).href;
  const code = `
    import { appendFileSync } from "node:fs";
    import { withRecordLock } from ${JSON.stringify(state)};
    const [dir, go] = process.argv.slice(1);
    const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    while (Date.now() < Number(go));
    withRecordLock(dir, () => {
      appendFileSync(dir + "/order", "in\\n");
      pause(25);
      appendFileSync(dir + "/order", "out\\n");
    });`;
  for (let round = 0; round < 6; round++) {
    const dir = mkdtempSync(join(tmpdir(), "wf-lock-"));
    mkdirSync(join(dir, "record.lock"));
    const old = new Date(Date.now() - 120_000);
    // An older kit's empty lock, and a dead holder's with its token, in turn.
    const token = join(dir, "record.lock", "held-0123456789abcdef");
    if (round % 2) writeFileSync(token, "");
    if (round % 2) utimesSync(token, old, old);
    utimesSync(join(dir, "record.lock"), old, old);
    const go = String(Date.now() + 350);
    await Promise.all(Array.from({ length: 8 }, () => promisify(execFile)(process.execPath, ["--input-type=module", "-e", code, dir, go])));
    assert.equal(readFileSync(join(dir, "order"), "utf8"), "in\nout\n".repeat(8), `two held it at once, round ${round}`);
  }
});

test("a holder taken over writes nothing: its check throws", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-lock-"));
  let wrote = false;
  assert.throws(
    () =>
      withRecordLock(dir, (check) => {
        const token = join(dir, "record.lock", readdirSync(join(dir, "record.lock"))[0]);
        utimesSync(token, new Date(Date.now() - 120_000), new Date(Date.now() - 120_000));
        withRecordLock(dir, () => {}, { wait: 1000 });
        check();
        wrote = true;
      }),
    /taken over while this worked.*Nothing was written/,
  );
  assert.ok(!wrote);
});

test("what is inside the lock does not age it or change whose it is", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-lock-"));
  const lock = join(dir, "record.lock");
  withRecordLock(dir, (check) => {
    writeFileSync(join(lock, "stray"), "");
    rmSync(join(lock, "stray"));
    check();
  });
  assert.ok(!existsSync(lock), "let go");
});

test("a lock dated ahead of the clock by over a minute is taken over; a fresh file in its place ends the wait with the message", () => {
  const ahead = mkdtempSync(join(tmpdir(), "wf-lock-"));
  mkdirSync(join(ahead, "record.lock"));
  const later = new Date(Date.now() + 600_000);
  utimesSync(join(ahead, "record.lock"), later, later);
  assert.equal(withRecordLock(ahead, () => "held", { wait: 1000 }), "held");
  const file = mkdtempSync(join(tmpdir(), "wf-lock-"));
  writeFileSync(join(file, "record.lock"), "");
  assert.throws(() => withRecordLock(file, () => {}, { wait: 200 }), /Nothing was written/);
});

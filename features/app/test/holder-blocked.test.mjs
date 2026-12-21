// A lock's holder blocked past the stale age, its main thread in spawnSync or a busy loop, keeps its lock.
import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { test } from "node:test";

import { acquireLock } from "../lib/units/start.mjs";
import { TIMES, sleep, place, holder } from "./fixtures/holder.mjs";

const BLOCKS = {
  "in spawnSync, as a hook's build is": 'spawnSync(process.execPath, ["-e", "setTimeout(() => {}, 2500)"]);',
  "in a busy loop": "for (const end = Date.now() + 2500; Date.now() < end;);",
};
for (const [how, block] of Object.entries(BLOCKS)) {
  test(`a live holder blocked ${how} past the stale age keeps its lock`, { timeout: 20_000 }, async () => {
    const lock = place();
    const { exited, said } = await holder(lock, `${block} process.stdout.write("done\\n"); release();`);
    const release = await acquireLock(lock, { ...TIMES, waitMs: 10_000 });
    const overlapped = !said().includes("done") && (await sleep(150), !said().includes("done"));
    release();
    await exited;
    assert.ok(!overlapped, "taken over while it worked");
  });
}

test("an older kit, which judges by the folder's age alone, sees a blocked holder's lock as new", { timeout: 20_000 }, async () => {
  const lock = place();
  const { exited } = await holder(lock, "for (const end = Date.now() + 1800; Date.now() < end;); release();");
  await sleep(1300);
  const age = Date.now() - statSync(lock).mtimeMs;
  await exited;
  assert.ok(age < TIMES.staleMs, `the folder was ${Math.round(age)} ms old`);
});

// A run's requests to the team server, held to a pool.

import assert from "node:assert/strict";
import { test } from "node:test";

import { inPool } from "../lib/pool.mjs";

test("a pool runs a few at once, and gives the results in the list's order", async () => {
  let open = 0;
  let most = 0;
  const got = await inPool(Array.from({ length: 20 }, (_, i) => i), async (n) => {
    open++;
    most = Math.max(most, open);
    await new Promise((done) => setTimeout(done, 20 - n));
    open--;
    return n * 2;
  }, 4);
  assert.equal(most, 4);
  assert.deepEqual(got, Array.from({ length: 20 }, (_, i) => i * 2));
  assert.deepEqual(await inPool([], async () => 1), []);
  await assert.rejects(inPool([1, 2, 3], async (n) => { if (n === 2) throw new Error("no"); return n; }), /no/);
});

test("after a step fails, no other step starts", async () => {
  const started = [];
  await assert.rejects(inPool(Array.from({ length: 10 }, (_, i) => i), async (n) => {
    started.push(n);
    await new Promise((done) => setTimeout(done, 5));
    if (n === 0) throw new Error("no");
    return n;
  }, 2), /no/);
  await new Promise((done) => setTimeout(done, 50));
  assert.ok(started.length <= 3, `started ${started.join(", ")}`);
});

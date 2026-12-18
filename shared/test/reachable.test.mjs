import assert from "node:assert/strict";
import { createServer } from "node:net";
import { createServer as createHttp } from "node:http";
import { test } from "node:test";

import { reachable, waitUntilReachable } from "../process.mjs";

/** A server that accepts and, with no `answerAfter`, never answers; `busyMs` is a first compile it answers after. */
async function server(t, answerAfter = null, busyMs = 0) {
  const open = new Set();
  const up = Date.now() + busyMs;
  const made = answerAfter === null ? createServer(() => {}) : createHttp((req, res) => setTimeout(() => res.end("ok"), Math.max(answerAfter, up - Date.now())));
  made.on("connection", (socket) => {
    open.add(socket);
    socket.on("error", () => {});
  });
  await new Promise((ok) => made.listen(0, "127.0.0.1", ok));
  t.after(() => {
    for (const socket of open) socket.destroy();
    made.close();
  });
  return { port: made.address().port, url: `http://127.0.0.1:${made.address().port}/` };
}

test("a server that accepts and never answers is not reachable once the time is up", { timeout: 8000 }, async (t) => {
  const { url } = await server(t);
  const started = Date.now();
  assert.equal(await reachable(url, 300), false);
  assert.ok(Date.now() - started < 1500);
});

test("the whole wait for a server that never answers keeps to its time", { timeout: 8000 }, async (t) => {
  const { url } = await server(t);
  const started = Date.now();
  assert.equal(await waitUntilReachable(url, { silentMs: 900, every: 100 }), false);
  assert.ok(Date.now() - started < 1800);
});

test("a server that listens through a compile longer than the wait for one to appear is reached", { timeout: 8000 }, async (t) => {
  const { url } = await server(t, 50, 1500);
  assert.equal(await waitUntilReachable(url, { tries: 5, every: 100, silentMs: 5000 }), true);
});

test("a wait that is stopped ends within about a second", { timeout: 8000 }, async (t) => {
  const { url } = await server(t);
  const started = Date.now();
  assert.equal(await waitUntilReachable(url, { stop: () => Date.now() - started > 200 }), false);
  assert.ok(Date.now() - started < 2200);
});

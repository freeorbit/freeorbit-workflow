// `wf app console` on a web app, against a real Chromium: a page's own
// errors, the ones nobody logged, are what an agent debugging a blank page
// most needs to see (#208). Chromium is found as wf app finds it; without one
// the test fails, as a skipped test proves nothing.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { agentBase, appSettings, chromiumArgs } from "../lib/app/appsettings.mjs";
import { driver } from "../lib/app/driver.mjs";
import { merge } from "../lib/config/config.mjs";
import { DEFAULTS } from "../lib/config/defaults.mjs";
import { killTree } from "../lib/windows.mjs";

// One of each: a logged error, a throw nobody catches, a rejection nobody
// handles, a rejection handled a moment later, and a missing image the network
// log reports. The title says when all of it has happened.
const PAGE = `<!doctype html><title>console</title><img src="/missing.png">
<script>
console.error("logged-on-purpose");
setTimeout(() => { throw new Error("thrown-and-uncaught"); });
Promise.reject(new Error("rejected-and-unhandled"));
const late = Promise.reject(new Error("handled-later"));
setTimeout(() => late.catch(() => {}), 50);
setTimeout(() => { document.title = "settled"; }, 200);
</script>`;

const listen = (server) => new Promise((done) => server.listen(0, "127.0.0.1", () => done(server.address().port)));
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** A port free a moment ago, for Chromium's debugging port. */
async function freePort() {
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((done) => probe.close(done));
  return port;
}

async function said(run) {
  const lines = [];
  const was = console.log;
  console.log = (...args) => lines.push(args.join(" "));
  try {
    await run();
  } finally {
    console.log = was;
  }
  return lines;
}

/** Chromium stopped with its helpers: on Windows a kill stops the browser alone, and its helpers keep the profile open. */
async function stop(chromium) {
  if (chromium.exitCode !== null || chromium.signalCode !== null) return;
  const gone = new Promise((done) => chromium.once("exit", done));
  if (process.platform === "win32") killTree(chromium.pid);
  else chromium.kill();
  await Promise.race([gone, pause(10_000)]);
}

test("console on a web app shows uncaught errors and unhandled rejections, with what was logged", async (t) => {
  // Each thing is undone as soon as it exists, newest first: Chromium stops before its profile goes.
  const undo = [];
  t.after(async () => {
    for (const step of undo.reverse()) await step();
  });
  const dir = mkdtempSync(join(tmpdir(), "wf-console-"));
  const name = `wf-console-test-${process.pid}`;
  undo.push(async () => {
    // Chromium's helpers can still be writing as they exit; rmSync's retries leave the folder behind, rm's wait it out.
    await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    rmSync(agentBase(name), { recursive: true, force: true });
  });
  const site = createServer((req, res) => {
    if (req.url !== "/") return res.writeHead(404).end();
    res.writeHead(200, { "content-type": "text/html" }).end(PAGE);
  });
  const url = `http://127.0.0.1:${await listen(site)}/`;
  undo.push(() => site.close());

  const config = merge(DEFAULTS, { app: { kind: "web", name, web: { url, sandbox: false, debugPort: await freePort() } } });
  const s = { ...appSettings(dir, config, {}), profile: join(dir, "profile") };
  const args = chromiumArgs(s, [800, 600], true, false);
  const chromium = spawn(args[0], args.slice(1), { stdio: "ignore" });
  const failed = new Promise((_, fail) => chromium.once("error", fail));
  undo.push(() => stop(chromium));

  // Wait for the page to say it has thrown, rejected, and handled what it handles.
  const settled = (async () => {
    for (const end = Date.now() + 30_000; Date.now() < end; await pause(100)) {
      const targets = await fetch(`http://127.0.0.1:${s.debugPort}/json/list`).then((r) => r.json()).catch(() => []);
      if (targets.some((target) => target.type === "page" && target.url === url && target.title === "settled")) return;
    }
    assert.fail("the page did not settle in 30 seconds");
  })();
  await Promise.race([settled, failed]);

  const runner = { kind: "process", active: () => true, stop() {}, run() {}, log: () => "", memoryMb: () => 0 };
  const out = (await said(() => driver(s, {}, runner).console())).join("\n");
  assert.match(out, /logged-on-purpose/);
  assert.match(out, /missing\.png/);
  assert.match(out, /Uncaught Error: thrown-and-uncaught/);
  assert.match(out, /Uncaught \(in promise\) Error: rejected-and-unhandled/);
  assert.doesNotMatch(out, /handled-later/, "a rejection the page handled is taken back");
  // A network entry has no line, and none is made up for it.
  assert.doesNotMatch(out, /:undefined/);
});

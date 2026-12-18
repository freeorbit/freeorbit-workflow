// A web app for wf app's driver to work on, in tests: one page served on
// 127.0.0.1, a headless Chromium on it with wf app's own arguments, and the
// driver's commands, with a runner that starts nothing. Chromium is found as
// wf app finds it; without one the test fails, as a skipped test proves
// nothing.

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { agentBase, appSettings, chromiumArgs } from "../../lib/appsettings.mjs";
import { driver } from "../../lib/driver.mjs";
import { merge } from "../../../config/lib/config.mjs";
import { DEFAULTS } from "../../../config/lib/defaults.mjs";
import { killTree } from "../../../../shared/windows.mjs";

/** How long Chromium's first page may take to be ready: a busy CI runner has taken about 20 seconds, and 30 was too few. */
const READY_WAIT = 90_000;
/** What Chromium writes when its network service dies; on ubuntu-26.04 runners (2026-12-18) the page did not load after it. */
const NETWORK_CRASH = /Network service crashed/;

const listen = (server) => new Promise((done) => server.listen(0, "127.0.0.1", () => done(server.address().port)));
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** A port free a moment ago, for Chromium's debugging port. */
async function freePort() {
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((done) => probe.close(done));
  return port;
}

/** What `run` printed with console.log, as lines; process.exitCode is put back as it was, since a failed step sets it. */
export async function said(run) {
  const lines = [];
  const was = console.log;
  const code = process.exitCode;
  console.log = (...args) => lines.push(args.join(" "));
  try {
    await run();
  } finally {
    console.log = was;
    process.exitCode = code;
  }
  return lines;
}

/** Chromium stopped with its helpers: on Windows a kill stops the browser alone, and its helpers keep the profile open. */
async function stop(chromium) {
  if (chromium.exitCode !== null || chromium.signalCode !== null) return;
  const gone = new Promise((done) => chromium.once("exit", done));
  if (process.platform === "win32") killTree(chromium.pid);
  else chromium.kill();
  // The timer goes once Chromium has, so it does not hold the test process open after.
  let timer;
  await Promise.race([gone, new Promise((done) => (timer = setTimeout(done, 10_000)))]);
  clearTimeout(timer);
}

/**
 * Chromium with wf app's own arguments on `url`, waited for until the page's title reads `ready`; its stop goes on
 * `undo`. With failOnCrash, when Chromium says its network service crashed, it fails at once, marked networkCrash,
 * rather than at the wait's end: on a busy runner the page has not loaded after one, though Chromium restarts the
 * service.
 */
async function openOn(s, url, ready, undo, { failOnCrash = true } = {}) {
  const args = chromiumArgs(s, [800, 600], true, false);
  // Chromium's own output, kept so a start that fails says why rather than only that it timed out.
  const chromium = spawn(args[0], args.slice(1), { stdio: ["ignore", "ignore", "pipe"] });
  let output = "";
  let crashed = () => {};
  chromium.stderr.on("data", (chunk) => {
    output = (output + chunk).slice(-2000);
    if (failOnCrash && NETWORK_CRASH.test(output)) crashed();
  });
  const chromiumSaid = () => (output.trim() ? `; Chromium said:\n${output.trim()}` : "");
  let settled = false;
  const failed = new Promise((_, fail) => {
    chromium.once("error", fail);
    crashed = () => fail(Object.assign(new Error(`Chromium's network service crashed before the page's title read "${ready}"${chromiumSaid()}`), { networkCrash: true }));
    // A Chromium that exits before the page is ready never will be: fail now, not at the wait's end.
    chromium.once("exit", (code, signal) => fail(new Error(`Chromium exited (${signal ?? code}) before the page's title read "${ready}"${chromiumSaid()}`)));
  });
  failed.catch(() => {});
  undo.push(() => stop(chromium));
  const loaded = (async () => {
    // A fresh profile's first page takes about 20 seconds on a CI runner busy with other test files, so the wait is
    // generous; a page that loads returns at once.
    for (const end = Date.now() + READY_WAIT; Date.now() < end && !settled; await pause(100)) {
      const targets = await fetch(`http://127.0.0.1:${s.debugPort}/json/list`).then((r) => r.json()).catch(() => []);
      if (targets.some((target) => target.type === "page" && target.url === url && target.title === ready)) return;
    }
    if (!settled) throw new Error(`the page's title did not read "${ready}" in ${READY_WAIT / 1000} seconds${chromiumSaid()}`);
  })();
  loaded.catch(() => {});
  try {
    await Promise.race([loaded, failed]);
  } finally {
    settled = true;
  }
}

/**
 * Serve `page` and open it in Chromium, then wait for its title to read
 * `ready`, the page's own sign that it has done what it does on load. Gives
 * { s, commands, close }: close stops Chromium before its profile goes.
 */
export async function webApp(page, ready) {
  const undo = [];
  const close = async () => {
    for (const step of undo.reverse()) await step();
  };
  try {
    const dir = mkdtempSync(join(tmpdir(), "wf-web-app-"));
    const name = `wf-web-app-test-${process.pid}`;
    undo.push(async () => {
      // Chromium's helpers can still be writing as they exit; rmSync's retries leave the folder behind, rm's wait it out.
      await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
      rmSync(agentBase(name), { recursive: true, force: true });
    });
    const site = createServer((req, res) => {
      if (req.url !== "/") return res.writeHead(404).end();
      res.writeHead(200, { "content-type": "text/html" }).end(page);
    });
    const url = `http://127.0.0.1:${await listen(site)}/`;
    undo.push(() => site.close());
    const config = merge(DEFAULTS, { app: { kind: "web", name, web: { url, sandbox: false, debugPort: await freePort() } } });
    let s = { ...appSettings(dir, config, {}), profile: join(dir, "profile") };
    for (let attempt = 1; ; attempt++) {
      try {
        // The second start waits as before: Chromium restarts its network service, and the page may load after all.
        await openOn(s, url, ready, undo, { failOnCrash: attempt === 1 });
        break;
      } catch (err) {
        if (attempt > 1) err.message += ` (after one start of Chromium again, its network service having crashed)`;
        // A network service that crashed under a busy runner is Chromium's, not the page's: one fresh start, then the error.
        if (!err.networkCrash) throw err;
        await undo.pop()();
        s = { ...s, profile: join(dir, `profile-${attempt + 1}`), debugPort: await freePort() };
      }
    }
    const runner = { kind: "process", active: () => true, stop() {}, run() {}, log: () => "", memoryMb: () => 0 };
    return { s, commands: driver(s, {}, runner), close };
  } catch (err) {
    await close();
    throw err;
  }
}

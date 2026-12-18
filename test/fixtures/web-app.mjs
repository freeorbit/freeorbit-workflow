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

import { agentBase, appSettings, chromiumArgs } from "../../lib/app/appsettings.mjs";
import { driver } from "../../lib/app/driver.mjs";
import { merge } from "../../lib/config/config.mjs";
import { DEFAULTS } from "../../lib/config/defaults.mjs";
import { killTree } from "../../shared/windows.mjs";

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
    const s = { ...appSettings(dir, config, {}), profile: join(dir, "profile") };
    const args = chromiumArgs(s, [800, 600], true, false);
    const chromium = spawn(args[0], args.slice(1), { stdio: "ignore" });
    const failed = new Promise((_, fail) => chromium.once("error", fail));
    undo.push(() => stop(chromium));
    const loaded = (async () => {
      for (const end = Date.now() + 30_000; Date.now() < end; await pause(100)) {
        const targets = await fetch(`http://127.0.0.1:${s.debugPort}/json/list`).then((r) => r.json()).catch(() => []);
        if (targets.some((target) => target.type === "page" && target.url === url && target.title === ready)) return;
      }
      throw new Error(`the page's title did not read "${ready}" in 30 seconds`);
    })();
    await Promise.race([loaded, failed]);
    const runner = { kind: "process", active: () => true, stop() {}, run() {}, log: () => "", memoryMb: () => 0 };
    return { s, commands: driver(s, {}, runner), close };
  } catch (err) {
    await close();
    throw err;
  }
}

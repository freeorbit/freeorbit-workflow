// Headless Chromium over its debugging protocol, with no dependency. The frame
// renderer, the frame checker, and the annotator open frames through it.
//
//   const browser = await openChromium(root);
//   try { await browser.open(url, 1280, 800); await browser.evaluate("1 + 1"); }
//   finally { await browser.close(); }

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { channel, evaluate, openSocket } from "./cdp.mjs";
import { profileFlags, REDUCED_MOTION } from "./flags.mjs";
import { sleep } from "../process.mjs";
import { killTree } from "../windows.mjs";

/** Start Chromium with a throwaway profile under the project's .cache, and one page to drive, with reduced motion so a frame is pictured still. */
export async function openChromium(root, program = "chromium") {
  mkdirSync(join(root, ".cache"), { recursive: true });
  const profile = mkdtempSync(join(root, ".cache", "chromium-check-"));
  const chrome = spawn(
    program,
    ["--headless", "--disable-gpu", ...profileFlags(profile, { sandbox: false }), "--hide-scrollbars", REDUCED_MOTION, "--remote-debugging-port=0", "about:blank"],
    { stdio: "ignore", windowsHide: true },
  );
  // A browser that is not there fails to spawn: kept, so the wait below stops at once and says why.
  let spawnError = null;
  chrome.on("error", (err) => {
    spawnError = err;
  });
  let ws;
  const close = async () => {
    ws?.close();
    // Chromium can still be writing to its profile as it exits. Wait for it,
    // and retry the removal.
    const exited = new Promise((r) => chrome.once("exit", r));
    // On Windows a kill stops the browser alone, and its helpers keep the profile's files open, so its tree is stopped.
    if (process.platform === "win32" && chrome.exitCode === null && chrome.pid) killTree(chrome.pid);
    else chrome.kill();
    await Promise.race([exited, sleep(3000)]);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  try {
    // Chromium writes the port on the first line once it listens. Wait for a
    // whole line: a file read too early can be empty.
    const portFile = join(profile, "DevToolsActivePort");
    let port = "";
    for (let i = 0; i < 300 && !/^\d+\n/.test(port); i++) {
      if (spawnError) throw new Error(`${program} did not start: ${spawnError.message}`);
      await sleep(100);
      // On Windows the file cannot be read while Chromium writes it: the next look reads it.
      try {
        if (existsSync(portFile)) port = readFileSync(portFile, "utf8");
      } catch (error) {
        if (error.code !== "EBUSY" && error.code !== "EPERM") throw error;
      }
    }
    port = port.split("\n")[0];
    if (!port) throw new Error("Chromium did not start its debugging port within 30 seconds.");
    const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    ws = await openSocket(version.webSocketDebuggerUrl, { failed: "Chromium's debugging connection failed", silent: "Chromium's debugging connection did not open in 5 seconds" });
    const events = [];
    const page = channel((msg) => ws.send(JSON.stringify(msg)));
    page.on((msg) => events.push(msg));
    ws.addEventListener("message", (e) => page.receive(JSON.parse(e.data)));
    const call = (method, params, sessionId) => page.call(method, params, { sessionId });
    const { targetId } = await call("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
    await call("Page.enable", {}, sessionId);
    return {
      /** Load `url` in a window of this size, and wait for it to load. */
      async open(url, width, height) {
        await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
        events.length = 0;
        await call("Page.navigate", { url }, sessionId);
        const loaded = () => events.some((e) => e.method === "Page.loadEventFired");
        for (let i = 0; i < 300 && !loaded(); i++) await sleep(30);
        // A page measured or shot before it loaded gives a wrong answer later, so this says so now.
        if (!loaded()) throw new Error(`${url} did not load in 9 seconds`);
      },
      /** The value of an expression in the page, a promise's once it settles; throws what the page threw. */
      async evaluate(expression) {
        return evaluate(page.call, expression, { sessionId, awaitPromise: true });
      },
      /** One protocol command to the page, such as Page.captureScreenshot; resolves to its result. */
      command(method, params = {}) {
        return call(method, params, sessionId);
      },
      close,
    };
  } catch (err) {
    await close();
    throw err;
  }
}

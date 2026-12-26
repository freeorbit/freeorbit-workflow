// Headless Chromium over its debugging protocol, with no dependency. The frame
// renderer, the frame checker, and the annotator open frames through it.
//
//   const browser = await openChromium(root);
//   try { await browser.open(url, 1280, 800); await browser.evaluate("1 + 1"); }
//   finally { await browser.close(); }

import { spawn } from "node:child_process";
import { once } from "node:events";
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
    { stdio: ["ignore", "ignore", "pipe"], windowsHide: true },
  );
  // The end of what it prints, for a start that fails. Read all along, so the browser never waits on a full pipe, and
  // unref'd, so a helper that still holds the pipe does not keep this process alive.
  let printed = "";
  chrome.stderr.setEncoding("utf8").on("data", (text) => {
    printed = (printed + text).slice(-2000);
  });
  chrome.stderr.unref();
  const why = () => {
    const ended = chrome.signalCode ?? (chrome.exitCode === null ? "" : `exit code ${chrome.exitCode}`);
    const lines = printed.trim().split("\n").slice(-5).join("\n");
    return `${ended && `: ${ended}`}${lines && `. It printed:\n${lines}`}`;
  };
  // A browser that is not there fails to spawn: kept, so the wait below stops at once and says why.
  let spawnError = null;
  chrome.on("error", (err) => {
    spawnError = err;
  });
  const running = () => chrome.pid !== undefined && chrome.exitCode === null && chrome.signalCode === null;
  let ws;
  const close = async () => {
    // A launcher that handed over and exited cannot be signalled for its browser, so the browser itself is asked to close.
    if (ws && !running()) {
      ws.send(JSON.stringify({ id: 0, method: "Browser.close" }));
      await once(ws, "close", { signal: AbortSignal.timeout(3000) }).catch(() => {});
    }
    ws?.close();
    // Asked to stop, then killed: a stuck browser can ignore the first, and would keep this process alive.
    for (const signal of ["SIGTERM", "SIGKILL"]) {
      if (!running()) break;
      // On Windows a kill stops the browser alone, and its helpers keep the profile's files open, so its tree is stopped.
      if (process.platform === "win32" && signal === "SIGTERM") killTree(chrome.pid);
      else chrome.kill(signal);
      // Chromium can still be writing to its profile as it exits, so wait for it, 3 seconds at most.
      await once(chrome, "exit", { signal: AbortSignal.timeout(3000) }).catch(() => {});
    }
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  try {
    // Chromium writes the port on the first line once it listens. Wait for a
    // whole line: a file read too early can be empty.
    const portFile = join(profile, "DevToolsActivePort");
    let port = "";
    for (let i = 0; i < 300 && !/^\d+\n/.test(port); i++) {
      if (spawnError) throw new Error(`${program} did not start: ${spawnError.message}`);
      // One that exits with 0 can be a launcher whose browser is still starting, so only a failure ends the wait.
      if (chrome.exitCode || chrome.signalCode) throw new Error(`${program} stopped before its debugging port opened${why()}`);
      await sleep(100);
      // On Windows the file cannot be read while Chromium writes it: the next look reads it.
      try {
        if (existsSync(portFile)) port = readFileSync(portFile, "utf8");
      } catch (error) {
        if (error.code !== "EBUSY" && error.code !== "EPERM") throw error;
      }
    }
    port = port.split("\n")[0];
    if (!port) throw new Error(`${program} did not open its debugging port within 30 seconds${why()}`);
    const version = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(5000) })
      .then((res) => res.json())
      .catch((error) => {
        throw new Error(`${program}'s debugging port did not answer (${error.cause?.message ?? error.message})${why()}`, { cause: error });
      });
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
    // Why it did not start is what to say, also when its profile cannot be removed.
    await close().catch(() => {});
    throw err;
  }
}

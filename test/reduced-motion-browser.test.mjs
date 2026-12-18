// Pictures are taken with reduced motion: a page the kit's Chromium shows
// reads prefers-reduced-motion: reduce, both in wf app's window (started from
// chromiumArgs, as wf screens starts it) and in the design tools' renders
// (openChromium). Chromium is found as the design tools find it; without one
// the tests fail, as a skipped test proves nothing.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { appSettings, chromiumArgs } from "../features/app/lib/appsettings.mjs";
import { openChromium } from "../shared/browser/headless.mjs";
import { merge } from "../features/config/lib/config.mjs";
import { DEFAULTS } from "../features/config/lib/defaults.mjs";
import { browserFor } from "../shared/platform.mjs";

const PAGE = `data:text/html,${encodeURIComponent("<!doctype html><title>m</title><p id=m></p><script>document.getElementById('m').textContent = 'reduce=' + matchMedia('(prefers-reduced-motion: reduce)').matches</script>")}`;

// wf app's Chromium with --dump-dom in place of the debugging port: it prints
// the page once loaded and exits, so the test reads what the page saw.
const appSees = (reduced) =>
  new Promise((done, fail) => {
    const dir = mkdtempSync(join(tmpdir(), "wf-motion-"));
    const s = appSettings(dir, merge(DEFAULTS, { app: { kind: "web", name: "motion", web: { url: PAGE, sandbox: false } } }), {});
    const args = chromiumArgs({ ...s, profile: join(dir, "profile") }, [800, 600], true, reduced).filter((a) => !a.startsWith("--remote-debugging"));
    const child = spawn(args[0], [...args.slice(1, -1), "--dump-dom", args.at(-1)], { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    const timer = setTimeout(() => child.kill(), 30_000);
    child.on("error", fail);
    // close, not exit: it waits for the page's output to be read whole.
    child.on("close", () => {
      clearTimeout(timer);
      rmSync(dir, { recursive: true, force: true });
      done(out.match(/reduce=(true|false)/)?.[1] ?? out);
    });
  });

test("a screen run's Chromium reports prefers-reduced-motion: reduce", async () => {
  assert.equal(await appSees(true), "true");
});

// A computer that itself asks for reduced motion, as macOS CI runners do,
// gives true here with no flag, so only one that does not can show it.
test("a person's wf app window keeps motion unless asked", async (t) => {
  const seen = await appSees(false);
  if (seen === "true") return t.skip("this computer itself asks for reduced motion");
  assert.equal(seen, "false");
});

test("the design tools' renders report prefers-reduced-motion: reduce", async (t) => {
  const scratch = mkdtempSync(join(tmpdir(), "wf-motion-"));
  const browser = await openChromium(scratch, browserFor(DEFAULTS));
  t.after(async () => {
    await browser.close();
    rmSync(scratch, { recursive: true, force: true });
  });
  await browser.open(PAGE, 400, 300);
  assert.equal(await browser.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches"), true);
});

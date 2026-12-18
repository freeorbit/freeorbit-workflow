import assert from "node:assert/strict";
import { test } from "node:test";

import { merge } from "../lib/config/config.mjs";
import { DEFAULTS } from "../lib/config/defaults.mjs";
import { browserFor, fontArgs, fontFor } from "../lib/config/platform.mjs";

const config = (extra = {}) => merge(DEFAULTS, extra);

test("the browser is design.browser, else one on the PATH, else a macOS app bundle, else a clear error", () => {
  // Linux's and macOS's lookups; windows.test.mjs has Windows'.
  assert.equal(browserFor(config({ design: { browser: "/opt/chrome" } }), { platform: "linux" }), "/opt/chrome");
  assert.equal(browserFor(config(), { platform: "linux", which: (name) => name === "google-chrome", exists: () => false }), "google-chrome");
  assert.equal(browserFor(config(), { platform: "darwin", which: () => false, exists: (p) => p.includes("Google Chrome.app") }), "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
  assert.throws(() => browserFor(config(), { platform: "darwin", which: () => false, exists: () => false }), /no Chromium or Chrome found.*design.browser/);
});

test("the font is design.font when it is here, else a bold font found here, else none", () => {
  assert.equal(fontFor(config(), (p) => p === DEFAULTS.design.font), DEFAULTS.design.font);
  assert.equal(fontFor(config(), (p) => p.includes("Arial Bold"), { platform: "darwin" }), "/System/Library/Fonts/Supplemental/Arial Bold.ttf");
  assert.equal(fontFor(config(), () => false), "");
  assert.deepEqual(fontArgs(""), []);
  assert.deepEqual(fontArgs("/f.ttf"), ["-font", "/f.ttf"]);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { browserFor, fontArgs, fontFor } from "../platform.mjs";

// The settings these read, as the config gives them: design.browser and design.font.
const FONT = "/usr/share/fonts/noto/NotoSans-Bold.ttf";
const config = (design = {}) => ({ design: { browser: "", font: FONT, ...design } });

test("the browser is design.browser, else one on the PATH, else a macOS app bundle, else a clear error", () => {
  // Linux's and macOS's lookups; test/windows.test.mjs has Windows'.
  assert.equal(browserFor(config({ browser: "/opt/chrome" }), { platform: "linux" }), "/opt/chrome");
  assert.equal(browserFor(config(), { platform: "linux", which: (name) => name === "google-chrome", exists: () => false }), "google-chrome");
  assert.equal(browserFor(config(), { platform: "darwin", which: () => false, exists: (p) => p.includes("Google Chrome.app") }), "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
  assert.throws(() => browserFor(config(), { platform: "darwin", which: () => false, exists: () => false }), /no Chromium or Chrome found.*design.browser/);
});

test("the font is design.font when it is here, else a bold font found here, else none", () => {
  assert.equal(fontFor(config(), (p) => p === FONT), FONT);
  assert.equal(fontFor(config(), (p) => p.includes("Arial Bold"), { platform: "darwin" }), "/System/Library/Fonts/Supplemental/Arial Bold.ttf");
  assert.equal(fontFor(config(), () => false), "");
  assert.deepEqual(fontArgs(""), []);
  assert.deepEqual(fontArgs("/f.ttf"), ["-font", "/f.ttf"]);
});

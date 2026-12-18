// The screen review's pictures: the frame's top paired with the app's window shot,
// and the built pictures it keeps when a run's are the same.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";
import { pngSize } from "../../design/lib/index.mjs";
import { keepBuilt, keepsBuilt } from "../lib/built.mjs";
import { frameInWindow } from "../lib/run.mjs";
import { canvas, encode, paint, screen, smoothed } from "../../../test/fixtures/png.mjs";

const root = mkdtempSync(join(tmpdir(), "wf-screens-pictures-"));
const config = merge(DEFAULTS, { design: { size: [1440, 900] } });
after(() => rmSync(root, { recursive: true, force: true }));

const BASE = encode(screen());

const SCREENS = `# app screens

## Home

| Frame | Stories | Reach | What it shows |
| --- | --- | --- | --- |
| \`home\` | APP-01 | \`fresh › go /\` | Home. |
| \`list\` | APP-01 | \`fresh › go /list\` | The list. |
| \`new\` | APP-01 | \`fresh › go /new\` | A screen with no built picture yet. |
`;

const magick = spawnSync("magick", ["-version"]).status === 0;
test("the screen review pairs the app's window shot with the frame's top, and the same frame always hashes the same", { skip: !magick && "needs ImageMagick" }, async () => {
  const latest = join(root, "latest");
  mkdirSync(latest, { recursive: true });
  const ctx = { latest, config };
  const tall = join(latest, "tall.png");
  // A frame drawn taller than the window, as the renderer draws a long page.
  writeFileSync(tall, encode(paint(canvas(1440, 1720), 0, 1440 * 1720, [255, 0, 0])));
  const app = join(latest, "app.png");
  spawnSync("magick", ["-size", "1440x800", "xc:white", app]);
  const hash = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
  const top = frameInWindow(ctx, "tall", tall, app);
  assert.deepEqual(pngSize(readFileSync(top)), [1440, 800], "as tall as the app's own picture");
  const first = hash(top);
  await new Promise((r) => setTimeout(r, 1100));
  writeFileSync(tall, readFileSync(tall));
  assert.equal(hash(frameInWindow(ctx, "tall", tall, app)), first, "no date in the crop, so it hashes the same");
  assert.deepEqual(pngSize(readFileSync(frameInWindow(ctx, "tall", tall, null))), [1440, 900], "with no app picture, design.size's height");
  const short = join(latest, "short.png");
  spawnSync("magick", ["-size", "1440x600", "xc:white", short]);
  assert.equal(frameInWindow(ctx, "short", short, app), short, "a frame no taller is used as it is");
});

test("design.built keeps its picture when the run's is the same, and copies a change or a new one", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-built-same-"));
  const latest = join(root, ".cache/screens/latest");
  const built = join(root, "docs/design/built/app");
  mkdirSync(latest, { recursive: true });
  mkdirSync(built, { recursive: true });
  mkdirSync(join(root, "docs/app/design"), { recursive: true });
  writeFileSync(join(root, "docs/app/design/screens.md"), SCREENS);
  writeFileSync(join(built, "home.png"), BASE);
  writeFileSync(join(built, "list.png"), BASE);
  writeFileSync(join(latest, "home-wide-default.png"), encode(smoothed()));
  writeFileSync(join(latest, "list-wide-default.png"), encode(paint(screen(), 500 * 1440, 3000, [255, 0, 0])));
  writeFileSync(join(latest, "new-wide-default.png"), BASE);
  const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], board: { boardId: "42" } });
  const shot = { "wide-default": "h" };
  const kept = keepBuilt(root, config, { home: shot, list: shot, new: shot }, latest);
  assert.deepEqual(kept.copied, ["docs/design/built/app/list.png", "docs/design/built/app/new.png"], "home is the same, so not copied");
  assert.ok(readFileSync(join(built, "home.png")).equals(BASE), "home's file is as it was");
  assert.ok(!readFileSync(join(built, "list.png")).equals(BASE));
  const strict = merge(config, { design: { samePicture: { built: { hardMax: 0, softMax: 0 } } } });
  assert.deepEqual(keepBuilt(root, strict, { home: shot }, latest).copied.slice(0, 1), ["docs/design/built/app/home.png"], "design.samePicture.built holds the copy to its own limits");
  rmSync(root, { recursive: true, force: true });
});

/** A screen list of framed screens and one with no frame, and a config with a board, which design.built keeps pictures for. */
const SIGN_IN_SCREENS = `# app screens

## Sign in

| Frame | Stories | Reach | What it shows |
| --- | --- | --- | --- |
| \`sign-in\` | APP-01 | \`fresh › go /sign-in\` | The empty form. |
| \`sign-in-wait\` | APP-01 | \`locked › go /sign-in\` | After 5 tries. |
| \`sign-in-gone\` | APP-01 | \`fresh › go /x\` | A frame with no picture. |

## Home

| Frame | Stories | Reach | What it shows |
| --- | --- | --- | --- |
| \`home\` | APP-01, APP-02 | \`signed-in › go /\` | Signed in. |

## Screens with no frame

| Screen | Stories | Reach | What it shows |
| --- | --- | --- | --- |
| \`deep-link\` | APP-01 | \`deep › go /r\` | No picture, by design. |
`;
const withBoard = (board = {}) => merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], stories: { files: ["docs/app/user-stories.md"] }, board: { boardId: "42", ...board } });

test("--accept copies each screen shot this run to design.built, and removes a screen no longer listed", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-built-"));
  const latest = join(root, ".cache/screens/latest");
  mkdirSync(latest, { recursive: true });
  mkdirSync(join(root, "docs/app/design"), { recursive: true });
  mkdirSync(join(root, "docs/design/built/app"), { recursive: true });
  writeFileSync(join(root, "docs/app/design/screens.md"), SIGN_IN_SCREENS);
  for (const name of ["sign-in", "home", "deep-link"]) writeFileSync(join(latest, `${name}-wide-default.png`), `now-${name}`);
  writeFileSync(join(root, "docs/design/built/app/home.png"), "old-home");
  writeFileSync(join(root, "docs/design/built/app/gone.png"), "old-gone");
  const cfg = withBoard();
  assert.equal(keepsBuilt(cfg), true);
  assert.equal(keepsBuilt(withBoard({ boardId: "" })), false, "no board, nothing kept");
  // home was not shot this run, and deep-link only narrow, so neither is copied.
  const kept = keepBuilt(root, cfg, { "sign-in": { "wide-default": "h1" }, "deep-link": { "narrow-stress": "h2" } }, latest);
  assert.deepEqual(kept, { copied: ["docs/design/built/app/sign-in.png"], removed: ["docs/design/built/app/gone.png"] });
  assert.equal(readFileSync(join(root, "docs/design/built/app/sign-in.png"), "utf8"), "now-sign-in");
  assert.equal(readFileSync(join(root, "docs/design/built/app/home.png"), "utf8"), "old-home");
  writeFileSync(join(root, "docs/design/built/app/deep-link.png"), "old-deep");
  const framed = keepBuilt(root, withBoard({ screenshots: { rows: "framed" } }), {}, latest);
  assert.deepEqual(framed.removed, ["docs/design/built/app/deep-link.png"], "framed keeps no Screen row's picture");
});

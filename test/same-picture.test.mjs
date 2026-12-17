// Whether a picture drawn again is the one kept: letters drawn a little
// differently on another machine are the same picture, and a real change, a recolour, a new
// size, or a PNG the decoder does not read is not. Render keeps a frame's PNG
// only when its HTML has not changed since; design.built keeps its copy.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge, valueProblems } from "../lib/config/config.mjs";
import { DEFAULTS } from "../lib/config/defaults.mjs";
import { pictureKeeper } from "../lib/design/render.mjs";
import { BLOCK, decodePng, keptPicture, LIMITS, samePicture } from "../lib/design/same-picture.mjs";
import { deflateSync } from "node:zlib";
import { keepBuilt } from "../lib/screens/built.mjs";
import { canvas, chunk, encode, paint } from "./fixtures/png.mjs";

/** A 1440x900 screen: white, with a band of dark "text". */
const screen = () => paint(canvas(1440, 900), 200 * 1440, 40 * 1440, [20, 20, 20]);
/** The screen drawn on another machine: 400 edge pixels off by 135, and 900 more off by 20. */
const smoothed = () => paint(paint(screen(), 240 * 1440, 400, [120, 120, 120]), 241 * 1440, 900, [235, 235, 235]);
const BASE = encode(screen());

/** `count` whole blocks of a picture set to `rgb`, left to right and then down, from its top left. */
function blocks(picture, count, rgb) {
  const across = Math.floor(picture.width / BLOCK);
  for (let at = 0; at < count; at += 1) {
    const left = (at % across) * BLOCK;
    const top = Math.floor(at / across) * BLOCK;
    for (let y = top; y < top + BLOCK; y += 1) paint(picture, y * picture.width + left, BLOCK, rgb);
  }
  return picture;
}

/** A few lines of grey text, its ink moved by `spread` between each pair of neighbouring pixels, as another machine draws letters. */
function inked(picture, rows, spread) {
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < picture.width; x += 1) {
      const shade = 110 + (x % 2 ? -spread : spread);
      picture.pixels.set([shade, shade, shade], (y * picture.width + x) * 4);
    }
  }
  return picture;
}

test("each of PNG's five filters is undone, in RGB and RGBA", () => {
  const picture = paint(paint(canvas(7, 11), 3, 20, [10, 200, 90]), 40, 9, [250, 1, 128]);
  for (const channels of [3, 4]) {
    const read = decodePng(encode(picture, { channels }));
    assert.ok(read, `${channels} channels`);
    assert.deepEqual([read.width, read.height, read.channels], [7, 11, channels]);
    for (let p = 0; p < 77; p += 1) {
      const at = Math.floor(p / 7) * read.stride + 1 + (p % 7) * channels;
      assert.deepEqual([...read.rows.subarray(at, at + 3)], [...picture.pixels.subarray(p * 4, p * 4 + 3)], `pixel ${p}`);
    }
  }
  assert.equal(samePicture(encode(picture, { channels: 3 }), encode(picture)), true, "opaque RGBA is its RGB");
});

test("letters drawn a little differently on another machine are the same picture", () => {
  assert.equal(samePicture(BASE, encode(smoothed())), true, "smoothed edges");
  assert.equal(samePicture(BASE, BASE), true);
  // 40 rows of text, every pixel of them off by 90: 57,600 pixels the old per-pixel count saw as a change.
  assert.equal(samePicture(encode(inked(canvas(1440, 900), 40, 0)), encode(inked(canvas(1440, 900), 40, 90))), true, "ink moved in every letter");
});

test("a real change of a few thousand pixels, a quiet recolour, or a new size is not the same", () => {
  assert.equal(samePicture(BASE, encode(paint(screen(), 500 * 1440, 3000, [255, 0, 0]))), false, "a real change");
  assert.equal(samePicture(BASE, encode(paint(screen(), 600 * 1440, 1440 * 40, [225, 225, 225]))), false, "a card's 30-step tint never passes HARD");
  assert.equal(samePicture(BASE, encode(paint(screen(), 700 * 1440, 1440, [130, 130, 130]))), false, "a 1px divider drawn across, which a block's mean thins to a quarter");
  assert.equal(samePicture(BASE, encode(paint(screen(), 700 * 1440, 1440, [230, 230, 230]))), true, "a divider of 25 steps is too faint to see as a line");
  assert.equal(samePicture(BASE, encode(paint(canvas(1440, 901), 200 * 1440, 40 * 1440, [20, 20, 20]))), false, "a new size");
});

test("the limits are counts of blocks, so a tall frame allows no more than a short one, and a project sets its own", () => {
  const tall = () => canvas(300, 6000);
  const empty = encode(tall());
  const { hardMax, softMax } = LIMITS;
  assert.equal(samePicture(empty, encode(blocks(tall(), hardMax + 1, [0, 0, 0]))), false);
  assert.equal(samePicture(empty, encode(blocks(tall(), hardMax, [0, 0, 0]))), true);
  assert.equal(samePicture(empty, encode(blocks(tall(), softMax + 1, [230, 230, 230]))), false, "a 25-step tint");
  assert.equal(samePicture(empty, encode(blocks(tall(), softMax, [230, 230, 230]))), true);
  const moved = encode(blocks(tall(), 300, [0, 0, 0]));
  assert.equal(samePicture(empty, moved), false);
  assert.equal(samePicture(empty, moved, { hardMax: 300, softMax: 300 }), true, "a project's own limits");
  assert.equal(samePicture(empty, moved, { hardMax: 299, softMax: 1500 }), false);
});

test("a block at the right or bottom edge is as big as the picture leaves it", () => {
  // 7x5: blocks of 4x4, 3x4, 4x1, and 3x1. One pixel off in the 3x1 corner is a mean off by 255/3.
  const small = () => canvas(7, 5);
  assert.equal(samePicture(encode(small()), encode(paint(small(), 4 * 7 + 6, 1, [0, 0, 0])), { hardMax: 0, softMax: 0 }), false);
  assert.equal(samePicture(encode(small()), encode(paint(small(), 0, 1, [240, 240, 240])), { hardMax: 0, softMax: 0 }), true, "a 15-step pixel in a 16-pixel block is under SOFT");
});

test("a PNG the decoder does not read, or no old picture, is not the same", () => {
  const near = encode(smoothed());
  const truncated = BASE.subarray(0, BASE.length - 20);
  const badCrc = Buffer.from(BASE);
  badCrc[30] ^= 1;
  const strange = [
    encode(screen(), { header: { depth: 16 } }),
    encode(screen(), { header: { colour: 3 } }),
    encode(screen(), { header: { interlace: 1 } }),
    truncated,
    badCrc,
    Buffer.from("not a picture"),
    Buffer.concat([BASE.subarray(0, 8), chunk("IHDR", Buffer.alloc(13)), chunk("IEND", Buffer.alloc(0))]),
  ];
  for (const [at, bytes] of strange.entries()) {
    assert.equal(decodePng(bytes), null, `strange ${at}`);
    assert.equal(samePicture(bytes, near), false, `strange ${at} as the old`);
    assert.equal(samePicture(near, bytes), false, `strange ${at} as the new`);
  }
  assert.equal(samePicture(strange[0], Buffer.from(strange[0])), true, "the same bytes need no decode");
  assert.equal(samePicture(BASE, encode(paint(canvas(1440, 901), 0, 1, [0, 0, 0]))), false, "a new size is told from the headers");
  assert.equal(samePicture(null, BASE), false, "no old picture");
});

test("the decoder's limits hold against a PNG made to fill memory", () => {
  const ihdr = (width, height) => {
    const body = Buffer.alloc(13);
    body.writeUInt32BE(width, 0);
    body.writeUInt32BE(height, 4);
    body.set([8, 6, 0, 0, 0], 8);
    return chunk("IHDR", body);
  };
  const png = (header, raw) => Buffer.concat([BASE.subarray(0, 8), header, chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
  // A 10x10 header over 50 MB of rows: inflate stops at what the header allows.
  assert.equal(decodePng(png(ihdr(10, 10), Buffer.alloc(50 * 1024 * 1024))), null, "more rows than the header gives");
  assert.equal(decodePng(png(ihdr(70000, 70000), Buffer.alloc(10))), null, "over MAX_PIXELS");
  assert.equal(decodePng(png(ihdr(0xffffffff, 0xffffffff), Buffer.alloc(10))), null, "the largest header");
  const rows = Buffer.alloc(2 * (1 + 2 * 4));
  rows[0] = 9;
  assert.equal(decodePng(png(ihdr(2, 2), rows)), null, "a filter type PNG has not got");
  rows[0] = 0;
  assert.ok(decodePng(png(ihdr(2, 2), rows)), "the same rows with filter 0 read");
});

test("a kept picture is read only from a regular file", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-same-"));
  writeFileSync(join(dir, "a.png"), BASE);
  symlinkSync(join(dir, "a.png"), join(dir, "link.png"));
  assert.ok(keptPicture(join(dir, "a.png")).equals(BASE));
  assert.equal(keptPicture(join(dir, "link.png")), null, "a link is not followed");
  assert.equal(keptPicture(join(dir, "none.png")), null);
  assert.equal(keptPicture(dir), null, "a folder");
  rmSync(dir, { recursive: true, force: true });
});

const ID = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };

/**
 * A repo with one frame, its HTML and PNG committed together beside a shared
 * stylesheet, a shared shell, and another frame, and a git runner in it.
 * `project` puts the project in a folder of the repo; `review` is the review
 * folder, under the project.
 */
function frameRepo({ project = "", review = "review" } = {}) {
  const top = mkdtempSync(join(tmpdir(), "wf-keep-"));
  const root = join(top, project);
  const git = (...args) => {
    const res = spawnSync("git", args, { cwd: top, encoding: "utf8", env: { ...process.env, ...ID } });
    assert.equal(res.status, 0, `git ${args.join(" ")}: ${res.stderr}`);
    return res.stdout.trim();
  };
  const paths = { root, frames: join(root, "frames"), review: join(root, review), shared: "shared" };
  const frame = { area: "app", html: join(paths.frames, "app/s/home.html"), png: join(paths.review, "app/s/home.png") };
  const files = { [frame.html]: "<p>Save</p>", [join(paths.frames, "shared/base.css")]: "p { color: #111; }", [join(paths.frames, "shared/x/shell.html")]: "<nav>Menu</nav>", [join(paths.frames, "app/s/other.html")]: "<p>Other</p>", [frame.png]: BASE };
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, body);
  }
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "frame");
  return { root, paths, git, frame, keeps: (png) => pictureKeeper(paths)(frame, png), done: () => rmSync(top, { recursive: true, force: true }) };
}

const REAL = encode(paint(screen(), 500 * 1440, 3000, [255, 0, 0]));

test("render keeps a frame's PNG redrawn the same from sources unchanged since it was committed", () => {
  const { keeps, done } = frameRepo();
  assert.equal(keeps(encode(smoothed())), true, "smoothing only");
  assert.equal(keeps(Buffer.from(BASE)), true, "the same bytes");
  assert.equal(keeps(REAL), false, "a real change is drawn");
  done();
});

test("render and design.built take the project's limits from design.samePicture", () => {
  const { paths, frame, done } = frameRepo();
  const strict = merge(DEFAULTS, { design: { samePicture: { frames: { hardMax: 0, softMax: 0 } } } });
  assert.equal(pictureKeeper({ ...paths, config: strict })(frame, encode(smoothed())), false, "no block may differ");
  assert.equal(pictureKeeper({ ...paths, config: DEFAULTS })(frame, encode(smoothed())), true);
  done();
  const wrong = merge(DEFAULTS, { design: { samePicture: { frames: { hardMax: -1, softMax: 1.5 }, built: { hardMax: "100", softMax: 2_000_000 } } } });
  assert.deepEqual(valueProblems(wrong).filter((line) => line.startsWith("design.samePicture")), [
    "design.samePicture.frames.hardMax is a whole number of blocks from 0 to 1000000, not -1",
    "design.samePicture.frames.softMax is a whole number of blocks from 0 to 1000000, not 1.5",
    'design.samePicture.built.hardMax is a whole number of blocks from 0 to 1000000, not "100"',
    "design.samePicture.built.softMax is a whole number of blocks from 0 to 1000000, not 2000000",
  ]);
  assert.deepEqual(valueProblems(DEFAULTS).filter((line) => line.startsWith("design.samePicture")), []);
});

test("render draws a frame whose HTML or shared file changed, however little the picture moved", () => {
  const { paths, git, frame, keeps, done } = frameRepo();
  const glyph = encode(smoothed());
  writeFileSync(frame.html, "<p>Saved</p>");
  assert.equal(keeps(glyph), false, "an edit not yet committed");
  git("commit", "-q", "-am", "one letter");
  assert.equal(keeps(glyph), false, "an edit committed after the PNG");
  writeFileSync(frame.png, glyph);
  git("commit", "-q", "-am", "drawn");
  assert.equal(keeps(BASE), true, "drawn since: smoothing is kept again");
  writeFileSync(join(paths.frames, "app/s/other.html"), "<p>Another</p>");
  assert.equal(keeps(BASE), true, "another frame's edit is not this one's");
  git("commit", "-q", "-am", "another frame");
  assert.equal(keeps(BASE), true, "nor once committed");
  writeFileSync(frame.png, BASE);
  git("commit", "-q", "-am", "drawn again");
  for (const shared of ["shared/base.css", "shared/x/shell.html"]) {
    writeFileSync(join(paths.frames, shared), "changed");
    assert.equal(keeps(glyph), false, `${shared} edited`);
    git("commit", "-q", "-am", shared);
    assert.equal(keeps(glyph), false, `${shared} committed after the PNG`);
    writeFileSync(frame.png, glyph);
    git("commit", "-q", "-am", "drawn");
    writeFileSync(frame.png, BASE);
    git("commit", "-q", "-am", "drawn again");
  }
  done();
});

test("render draws a frame whose PNG is not as committed, as after an edit to its HTML was undone", () => {
  const { git, frame, keeps, done } = frameRepo();
  writeFileSync(frame.html, "<p>Saved</p>");
  writeFileSync(frame.png, encode(paint(screen(), 500 * 1440, 600, [0, 0, 0])));
  git("checkout", "--", frame.html);
  assert.equal(keeps(BASE), false, "the PNG still shows the undone edit");
  done();
});

test("render keeps a frame in a project inside a repo's folder, and with its review folder under the frames", () => {
  const inner = frameRepo({ project: "app" });
  assert.equal(inner.keeps(encode(smoothed())), true);
  writeFileSync(inner.frame.html, "<p>Saved</p>");
  assert.equal(inner.keeps(encode(smoothed())), false, "an edit is found from the repo's top");
  inner.done();
  const nested = frameRepo({ review: "frames/review" });
  writeFileSync(join(nested.paths.review, "app/s/drawn.png"), REAL);
  assert.equal(nested.keeps(encode(smoothed())), true, "another frame's new picture is no source");
  nested.done();
});

test("render draws a frame whose PNG git has no commit of, or outside git, or with no PNG", () => {
  const { root, paths, frame, keeps, done } = frameRepo();
  const fresh = { ...frame, png: join(paths.review, "app/s/new.png") };
  writeFileSync(fresh.png, BASE);
  assert.equal(pictureKeeper(paths)(fresh, encode(smoothed())), false, "a PNG never committed");
  assert.equal(pictureKeeper(paths)({ ...frame, png: join(paths.review, "app/s/none.png") }, BASE), false, "no PNG yet");
  rmSync(join(fresh.png));
  rmSync(join(root, ".git"), { recursive: true, force: true });
  assert.equal(keeps(encode(smoothed())), false, "no git");
  assert.equal(keeps(Buffer.from(BASE)), true, "the same bytes need no git");
  done();
});

const SCREENS = `# app screens

## Home

| Frame | Stories | Reach | What it shows |
| --- | --- | --- | --- |
| \`home\` | APP-01 | \`fresh › go /\` | Home. |
| \`list\` | APP-01 | \`fresh › go /list\` | The list. |
| \`new\` | APP-01 | \`fresh › go /new\` | A screen with no built picture yet. |
`;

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

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path, { join } from "node:path";
import { test } from "node:test";

import { below, changeInside, realWithin, realWithinOf, relativeInside, within } from "../files.mjs";

// [folder, path, within, below]: one row for each edge the kit's checks once disagreed on.
const POSIX = [
  ["/p", "/p", true, false],
  ["/p", "/p/", true, false],
  ["/p", "/p/a.md", true, true],
  ["/p", "/p/a/b/c.md", true, true],
  ["/p", "/p/..x.mjs", true, true],
  ["/p", "/p/..x/y", true, true],
  ["/p", "/p/...", true, true],
  ["/p", "/p/.. ", true, true],
  ["/p", "/p/a/../b", true, true],
  ["/p", "/p/..", false, false],
  ["/p", "/p/../x", false, false],
  ["/p", "/p/a/../../x", false, false],
  ["/p", "/px/a", false, false],
  ["/p", "/", false, false],
  ["/p", "/q/p/a", false, false],
  ["/p", "/P/a", false, false],
  ["/", "/a", true, true],
];

const WINDOWS = [
  ["C:\\p", "C:\\p", true, false],
  ["C:\\p", "C:\\p\\a.md", true, true],
  ["C:\\p", "C:/p/a/b.md", true, true],
  ["C:\\p", "C:\\p\\..x.mjs", true, true],
  ["C:\\p", "C:\\p\\..x\\y", true, true],
  ["C:\\p", "C:\\p\\..x:s", true, true],
  // The case of the letters is not compared, as Windows' disks find a file whatever the case.
  ["C:\\p", "c:\\P\\a.md", true, true],
  ["C:\\Users\\Me\\p", "C:\\USERS\\me\\P\\a", true, true],
  // Another drive, or a share, is outside, though relative gives back its whole path.
  ["C:\\p", "D:\\p\\a.md", false, false],
  ["C:\\p", "\\\\host\\share\\p\\a", false, false],
  ["\\\\host\\share\\p", "\\\\host\\share\\p\\a", true, true],
  ["\\\\host\\share\\p", "\\\\other\\share\\p\\a", false, false],
  ["C:\\p", "C:\\p\\..", false, false],
  ["C:\\p", "C:\\p\\..\\x", false, false],
  ["C:\\p", "C:\\px\\a", false, false],
  // Names Windows may open as .., its trailing dots and spaces trimmed, or the part before a stream.
  ["C:\\p", "C:\\p\\...", false, false],
  ["C:\\p", "C:\\p\\.. ", false, false],
  ["C:\\p", "C:\\p\\... \\x", false, false],
  ["C:\\p", "C:\\p\\..:s", false, false],
  ["C:\\p", "C:\\p\\a\\...", true, true],
];

test("within and below judge a path by its path alone, on Linux and macOS", () => {
  for (const [dir, file, inside, under] of POSIX) {
    assert.equal(within(dir, file, path.posix), inside, `within(${dir}, ${file})`);
    assert.equal(below(dir, file, path.posix), under, `below(${dir}, ${file})`);
  }
});

test("within and below judge a path by its path alone, on Windows: another drive, a share, case, and names Windows trims", () => {
  for (const [dir, file, inside, under] of WINDOWS) {
    assert.equal(within(dir, file, path.win32), inside, `within(${dir}, ${file})`);
    assert.equal(below(dir, file, path.win32), under, `below(${dir}, ${file})`);
  }
});

// [text, inside]: a path written in a config, judged alike on every platform.
const TEXT = [
  ["docs/app", true],
  ["docs/app/", true],
  ["a.md", true],
  ["./a.md", true],
  ["..x.mjs", true],
  ["docs/..x/plan.md", true],
  ["docs\\app", true],
  ["a..", true],
  ["..", false],
  ["../x", false],
  ["docs/../../x", false],
  ["docs/../app", false],
  ["docs\\..\\x", false],
  ["/etc/x", false],
  ["\\etc\\x", false],
  ["\\\\host\\share\\x", false],
  ["C:\\x", false],
  ["C:x", false],
  ["c:/x", false],
  // Windows reads any one character before a colon as a drive, which can be defined, not only a letter.
  ["1:x", false],
  ["+:\\x", false],
  ["ab:c", true],
  ["...", false],
  ["docs/.. /x", false],
  ["docs/../", false],
  ["..:s", false],
  ["docs/..:$DATA", false],
  ["", false],
  [null, false],
  [3, false],
];

test("relativeInside takes a config's path text as inside only when it is relative and never climbs, on every platform", () => {
  for (const [text, inside] of TEXT) assert.equal(relativeInside(text), inside, JSON.stringify(text));
});

const links = { skip: process.platform === "win32" && "Windows makes no symbolic link without the right to" };

/** A project with a file, a ..x file, a folder, and a folder outside it, both by their real paths. */
function project() {
  // The native form, as realWithin gives: on Windows the long name of a short one, such as RUNNER~1.
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), "wf-within-")));
  const root = join(base, "p");
  const away = join(base, "away");
  mkdirSync(join(root, "docs"), { recursive: true });
  mkdirSync(away);
  writeFileSync(join(root, "docs", "a.md"), "a");
  writeFileSync(join(root, "..x.mjs"), "x");
  writeFileSync(join(away, "secret.md"), "s");
  return { root, away };
}

test("realWithin gives the real path of a file inside the folder, a ..x name included, and null for one outside", () => {
  const { root, away } = project();
  assert.equal(realWithin(root, join(root, "docs", "a.md")), join(root, "docs", "a.md"));
  assert.equal(realWithin(root, join(root, "..x.mjs")), join(root, "..x.mjs"));
  assert.equal(realWithin(root, join(root, "..", "away", "secret.md")), null);
  assert.equal(realWithin(root, join(away, "secret.md")), null);
  assert.equal(realWithin(root, root), root);
  assert.equal(realWithin(root, root, { below: true }), null);
  assert.equal(realWithin(root, join(root, "docs"), { below: true }), join(root, "docs"));
  // The folder followed once, for many paths, judges each as realWithin does.
  const inRoot = realWithinOf(root);
  assert.deepEqual([inRoot(join(root, "docs", "a.md")), inRoot(join(away, "secret.md")), inRoot(root, { below: true })], [join(root, "docs", "a.md"), null, null]);
});

test("realWithin follows the folder as given to the system's own names: a short 8.3 name on Windows, /var on macOS", () => {
  // The temporary folder as the system hands it out, not followed: on a Windows runner it holds RUNNER~1.
  const raw = mkdtempSync(join(tmpdir(), "wf-within-raw-"));
  mkdirSync(join(raw, "p", "docs"), { recursive: true });
  writeFileSync(join(raw, "p", "docs", "a.md"), "a");
  const real = realpathSync.native(raw);
  assert.equal(realWithin(join(raw, "p"), join(raw, "p", "docs", "a.md")), join(real, "p", "docs", "a.md"));
  assert.equal(realWithin(join(raw, "p"), join(real, "p", "docs", "a.md")), join(real, "p", "docs", "a.md"));
  assert.equal(realWithin(join(real, "p"), join(raw, "p", "docs", "new.md"), { missing: true }), join(real, "p", "docs", "new.md"));
  assert.equal(realWithin(join(raw, "p"), join(raw, "p-other", "a.md"), { missing: true }), null);
});

test("realWithin refuses a path that is not there, unless missing, when the deepest part there is judged", () => {
  const { root } = project();
  assert.equal(realWithin(root, join(root, "docs", "new.md")), null);
  assert.equal(realWithin(root, join(root, "docs", "new.md"), { missing: true }), join(root, "docs", "new.md"));
  assert.equal(realWithin(root, join(root, "new", "deep", "b.md"), { missing: true }), join(root, "new", "deep", "b.md"));
  assert.equal(realWithin(root, join(root, "..", "new.md"), { missing: true }), null);
  assert.throws(() => realWithin(join(root, "nowhere"), join(root, "docs", "a.md")), /ENOENT/);
});

test("realWithin follows links: one that stays inside is the file it leads to, one that leads out or nowhere is null", links, () => {
  const { root, away } = project();
  symlinkSync(join(root, "docs", "a.md"), join(root, "in.md"));
  symlinkSync(join(away, "secret.md"), join(root, "out.md"));
  symlinkSync(away, join(root, "outdir"));
  symlinkSync(join(root, "gone.md"), join(root, "dangling.md"));
  symlinkSync(root, join(root, "self"));
  assert.equal(realWithin(root, join(root, "in.md")), join(root, "docs", "a.md"));
  assert.equal(realWithin(root, join(root, "out.md")), null);
  assert.equal(realWithin(root, join(root, "outdir", "secret.md")), null);
  assert.equal(realWithin(root, join(root, "outdir", "new.md"), { missing: true }), null);
  assert.equal(realWithin(root, join(root, "dangling.md")), null);
  assert.equal(realWithin(root, join(root, "dangling.md"), { missing: true }), null);
  symlinkSync(join(root, "gone"), join(root, "dangling-dir"));
  assert.equal(realWithin(root, join(root, "dangling-dir", "new.md"), { missing: true }), null);
  assert.equal(realWithin(root, join(root, "self"), { below: true }), null);
  // The folder is followed too, so a link to the project is the project.
  symlinkSync(root, join(away, "link-to-p"));
  assert.equal(realWithin(join(away, "link-to-p"), join(root, "docs", "a.md")), join(root, "docs", "a.md"));
});

test("changeInside gives a file its new text, makes one that is not there, and leaves one alone when told to", () => {
  const { root } = project();
  assert.equal(changeInside(root, "docs/a.md", (text) => `${text}b`), true);
  assert.equal(changeInside(root, "docs/log/new.md", (text) => `[${text}]`), true);
  assert.equal(changeInside(root, "docs/gone.md", () => null), false);
  assert.deepEqual([readFileSync(join(root, "docs/a.md"), "utf8"), readFileSync(join(root, "docs/log/new.md"), "utf8"), existsSync(join(root, "docs/gone.md"))], ["ab", "[]", false]);
});

test("changeInside neither reads nor writes through a link that leads out or nowhere, and follows one that stays inside", links, () => {
  const { root, away } = project();
  symlinkSync(join(root, "docs", "a.md"), join(root, "in.md"));
  symlinkSync(join(away, "secret.md"), join(root, "out.md"));
  symlinkSync(away, join(root, "outdir"));
  symlinkSync(join(away, "gone.md"), join(root, "dangling.md"));
  const seen = [];
  for (const path of ["out.md", "outdir/secret.md", "outdir/new.md", "dangling.md"]) assert.throws(() => changeInside(root, path, (text) => (seen.push(text), "x")), /leads out of the project, or to nothing, by a link/, path);
  assert.deepEqual([seen, readFileSync(join(away, "secret.md"), "utf8"), existsSync(join(away, "new.md")), existsSync(join(away, "gone.md"))], [[], "s", false, false]);
  changeInside(root, "in.md", () => "c");
  assert.equal(readFileSync(join(root, "docs/a.md"), "utf8"), "c");
});

// Writing a file so no reader sees half of it, through a temporary file and a
// rename; whether a path is inside a folder, as written or where its links
// lead; and a project's paths as the kit shows them, with /.

import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { rename, rm, writeFile } from "node:fs/promises";
import nodePath, { relative, sep } from "node:path";

/** Windows' word for a file another program, such as an indexer or a reader, has open a moment. */
const BUSY = ["EPERM", "EBUSY", "EACCES"];

/**
 * Move a file over another, as rename does: on Windows, a file that a reader
 * or a virus scanner has open a moment cannot be replaced, so it tries again,
 * for up to about a second, before it fails. The part is removed if it does.
 */
export function replaceFile(part, file, platform = process.platform, rename = renameSync) {
  for (let tries = 0; ; tries++) {
    try {
      rename(part, file);
      return;
    } catch (error) {
      if (platform !== "win32" || !BUSY.includes(error.code) || tries >= 20) {
        rmSync(part, { force: true });
        throw error;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

/**
 * Whether relative's answer leads out of the folder: .. or a path under it, or a path on another drive, which relative
 * gives back whole on Windows. A name that only starts with two dots, such as ..x, is inside. On Windows a first part of
 * two dots and then only dots or spaces, or a stream, such as ... or ..:s, is out too, as Windows may open it as ..
 */
function leadsOut(rel, p) {
  if (rel === ".." || rel.startsWith(`..${p.sep}`) || p.isAbsolute(rel)) return true;
  return p.sep === "\\" && climbsPart(rel.split("\\")[0]);
}

/** Whether one part of a path is .., or one Windows may open as ..: two dots, then only dots or spaces, up to a stream. */
const climbsPart = (part) => /^\.\.[. ]*(?::.*)?$/s.test(part);

/**
 * Whether a path is inside a folder, or is it, by its path alone: links are not followed, and on Windows the case of
 * the letters is not compared, as relative compares there. `p` is node:path, or path.win32 in a test.
 */
export function within(dir, path, p = nodePath) {
  return !leadsOut(p.relative(dir, path), p);
}

/** Whether a path is inside a folder and is not the folder itself, by its path alone, as within judges it. */
export function below(dir, path, p = nodePath) {
  const rel = p.relative(dir, path);
  return rel !== "" && !leadsOut(rel, p);
}

/**
 * Whether a path written as text, such as a config value, is relative and stays inside the folder it is read from.
 * One config serves every platform, so it is judged alike on each: nothing that starts with / or \ or a drive, any
 * one character and a colon such as C:, and no .. part, nor a part Windows may open as .. (two dots and then only dots,
 * spaces, or a stream). Stricter than below on purpose: a value that climbs and comes back, such as a/../b, is not plain.
 */
export function relativeInside(text) {
  if (typeof text !== "string" || !text || /^[\\/]/.test(text) || /^[^\\/]:/.test(text)) return false;
  return !text.split(/[\\/]/).some(climbsPart);
}

/** A path as the system names it, links followed, and on Windows each part's long name and case; null when it cannot be followed. */
function realOrNull(path) {
  try {
    return realpathSync.native(path);
  } catch {
    return null;
  }
}

/** Whether something is at a path as itself, a link to nothing included. */
function there(path) {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * The path a path really leads to, when that is inside a folder, both followed through their links to the names the
 * system gives them; else null. A link to nothing is null, since it could be made to point anywhere before the path is
 * used. `below` leaves the folder itself out. A path that is not there is null, unless `missing`: then the deepest part
 * of it that is there is followed, and the rest kept as written after it, as for a file about to be written. Throws when
 * the folder is not there.
 */
export function realWithin(dir, path, options) {
  return realWithinOf(dir)(path, options);
}

/** realWithin for many paths in one folder: the folder is followed once, when this is called, and each path after. */
export function realWithinOf(dir) {
  const top = realpathSync.native(dir);
  return (path, options) => realIn(top, path, options);
}

/**
 * realWithin's work, in a folder already followed to its real path. Both paths are the system's own names, so they are
 * compared exactly: on Windows, ignoring case would only add a folder whose name differs in case on a disk that tells them apart.
 */
function realIn(top, path, { below: onlyBelow = false, missing = false } = {}) {
  const head = top.endsWith(nodePath.sep) ? top : top + nodePath.sep;
  const inside = (real) => ((real === top ? !onlyBelow : real.startsWith(head)) ? real : null);
  const full = nodePath.resolve(path);
  const real = realOrNull(full);
  if (real !== null) return inside(real);
  if (!missing) return null;
  const rest = [];
  for (let at = full; ; ) {
    if (there(at)) return null;
    const up = nodePath.dirname(at);
    if (up === at) return null;
    rest.unshift(nodePath.basename(at));
    at = up;
    const head = realOrNull(at);
    if (head !== null) return inside(nodePath.join(head, ...rest));
  }
}

/** A file's path from the project root with / on every platform, as the kit shows and stores a project's paths. */
export const projectPath = (root, file) => relative(root, file).split(sep).join("/");

/**
 * replaceFile for a server, which must not block while it waits: the same
 * tries, with the event loop free between them, so other requests are served.
 */
export async function replaceFileAsync(part, file, platform = process.platform) {
  for (let tries = 0; ; tries++) {
    try {
      await rename(part, file);
      return;
    } catch (error) {
      if (platform !== "win32" || !BUSY.includes(error.code) || tries >= 20) {
        await rm(part, { force: true });
        throw error;
      }
      await new Promise((done) => setTimeout(done, 50));
    }
  }
}

/** writeWhole for a server: the file whole or not at all, with no wait that blocks. */
export async function writeWholeAsync(file, text, mode = 0o600) {
  const part = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.part`;
  await writeFile(part, text, { mode });
  await replaceFileAsync(part, file);
}

/** Write a file whole or not at all, readable by this user alone. */
export function writeWhole(file, text, mode = 0o600) {
  const part = `${file}.${process.pid}.part`;
  writeFileSync(part, text, { mode });
  replaceFile(part, file);
}

/**
 * Write a page the kit builds, such as one under .cache, at `path` from the project's root, its folders made. A branch can
 * commit .cache, or the page itself, as a link: a folder that leads out is refused, and a linked page is replaced.
 */
export function writeInside(root, path, text) {
  const file = nodePath.join(root, path);
  const dir = nodePath.dirname(file);
  if (realWithin(root, dir, { below: true, missing: true }) === null) throw new Error(`${projectPath(root, dir)} leads out of the project, so ${nodePath.basename(file)} is not written there`);
  mkdirSync(dir, { recursive: true });
  writeWhole(file, text);
}

/**
 * Change a text file the project keeps, at `path` from its root, its folders made: `change` gets its text, "" when there is
 * none, and gives the new one, or null to leave it as it is. A branch can commit the file, or a folder above it, as a link:
 * one that leads out of the project is refused, before what it leads to is read. Whether it was written.
 */
export function changeInside(root, path, change) {
  const file = realWithin(root, nodePath.join(root, path), { below: true, missing: true });
  if (file === null) throw new Error(`${path} leads out of the project, or to nothing, by a link, so it is neither read nor written; take the link out, then run this again`);
  const text = change(there(file) ? readFileSync(file, "utf8") : "");
  if (text === null) return false;
  mkdirSync(nodePath.dirname(file), { recursive: true });
  writeFileSync(file, text);
  return true;
}

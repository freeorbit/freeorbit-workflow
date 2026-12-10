// Writing a file so no reader sees half of it: the ask pages' answers and
// records, the ask-pages server's registry, and the screen review's record
// share this. And a project's paths as the kit shows them, with /.

import { renameSync, rmSync, writeFileSync } from "node:fs";
import { rename, rm, writeFile } from "node:fs/promises";
import { isAbsolute, relative, sep } from "node:path";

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

/** Whether a path is inside a folder, or is it: not above it, and not on another drive, which relative gives back whole on Windows. */
export function within(dir, path) {
  const rel = relative(dir, path);
  return !rel.startsWith("..") && !isAbsolute(rel);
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

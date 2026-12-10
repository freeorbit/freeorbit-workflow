// Writing a file so no reader sees half of it: the ask pages' answers and
// records, the ask-pages server's registry, and the screen review's record
// share this. And a project's paths as the kit shows them, with /.

import { renameSync, rmSync, writeFileSync } from "node:fs";
import { relative, sep } from "node:path";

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

/** A file's path from the project root with / on every platform, as the kit shows and stores a project's paths. */
export const projectPath = (root, file) => relative(root, file).split(sep).join("/");

/** Write a file whole or not at all, readable by this user alone. */
export function writeWhole(file, text, mode = 0o600) {
  const part = `${file}.${process.pid}.part`;
  writeFileSync(part, text, { mode });
  replaceFile(part, file);
}

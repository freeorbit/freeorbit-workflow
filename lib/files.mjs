// Writing a file so no reader sees half of it: the ask pages' answers and
// records, the ask-pages server's registry, and the screen review's record
// share this. And a project's paths as the kit shows them, with /.

import { renameSync, writeFileSync } from "node:fs";
import { relative, sep } from "node:path";

/** A file's path from the project root with / on every platform, as the kit shows and stores a project's paths. */
export const projectPath = (root, file) => relative(root, file).split(sep).join("/");

/** Write a file whole or not at all, readable by this user alone. */
export function writeWhole(file, text, mode = 0o600) {
  const part = `${file}.${process.pid}.part`;
  writeFileSync(part, text, { mode });
  renameSync(part, file);
}

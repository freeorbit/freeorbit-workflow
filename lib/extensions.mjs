// A project's own checks and facts, loaded from the modules its config lists
// under `extensions`, as paths from the project root. A module may export:
//   checks(context)  -> string[]   problems, after the story check
//   status(context)  -> string[]   status lines, after "Last done"
// `context` is { root, config, tracked, files }.

import { existsSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { within } from "../shared/files.mjs";

/**
 * An extension's file, held inside the project: a path that climbs out, an absolute one, a missing file, anything but
 * a file, or a link that leads out is refused, never imported and run. It is judged by the path the system opens, links
 * followed and case made the system's own, and that path is the one imported. Throws, naming the entry.
 */
export function extensionFile(root, path) {
  const outside = `.workflow/config.json: extensions names ${path}, which is not a file inside the project; a project's own module goes under its root`;
  if (isAbsolute(path)) throw new Error(`.workflow/config.json: extensions names ${path}, an absolute path; write it as a path from the project root, such as tools/checks.mjs`);
  const top = realpathSync.native(root);
  const file = resolve(top, path);
  // A missing file, or a link to one, is refused here, so the import never follows a link this check did not.
  if (!existsSync(file)) throw new Error(`.workflow/config.json: extensions names ${path}, which is not there`);
  const real = realpathSync.native(file);
  if (!statSync(real).isFile() || relative(top, real) === "" || !within(top, real)) throw new Error(outside);
  return real;
}

/** The project's extension modules, from `extensions` in its config, each held inside the project, loaded in the order listed. */
export async function loadExtensions({ root, config }) {
  const files = config.extensions.map((path) => extensionFile(root, path));
  return Promise.all(files.map((file) => import(pathToFileURL(file).href)));
}

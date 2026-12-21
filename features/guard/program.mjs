// How the guard, and the kit's shell helpers, find git and any program on
// Windows: on PATH alone, by its full path. It imports only Node, so
// shared/shell.mjs takes it without loading the whole guard on every wf start,
// and the guard hook still runs from the installed plugin alone.

import { existsSync } from "node:fs";
import nodePath from "node:path";

/**
 * A program's full path on Windows from PATH alone: only absolute folders,
 * never the current one, with each PATHEXT ending. Null when it is not there.
 * Windows looks for a bare name in the folder it runs it in first, the
 * project's.
 */
export function onWindowsPath(name, env = process.env, exists = existsSync) {
  const folders = (env.PATH ?? env.Path ?? "").split(";").filter((folder) => /^[A-Za-z]:[\\/]/.test(folder));
  const endings = (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean);
  for (const folder of folders) for (const ending of endings) {
    const file = nodePath.win32.join(folder, `${name}${ending}`);
    if (exists(file)) return file;
  }
  return null;
}

/** git as a program: git on Linux and macOS; on Windows the git on PATH by its full path, and none stops rather than run the bare name. */
export function gitProgram({ platform = process.platform, env = process.env, exists = existsSync } = {}) {
  if (platform !== "win32") return "git";
  const git = onWindowsPath("git", env, exists);
  if (!git) throw new Error("no git found on PATH: install Git for Windows");
  return git;
}

// The programs the kit's core runs a project's commands and its own scripts
// with, the same on every machine: a POSIX shell, and Python 3. On Linux and
// macOS they are sh and python3. On Windows the shell is Git for Windows' own,
// which every clone there already has, so a command in .workflow/config.json
// means what it means elsewhere, and Python is the py launcher's Python 3.
// WF_SH and WF_PYTHON name others (docs/design/existing-repos.md, Windows).
//
// On Windows a bare program name is looked for in the current folder before
// PATH, so a py.exe committed in a project would run in the launcher's place.
// Each is found here on PATH alone, by its full path.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

/** Windows' program endings, from PATHEXT. */
const endings = (env) => (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean);

/**
 * A program's full path on Windows from PATH alone: only absolute folders,
 * never the current one, with each PATHEXT ending. Null when it is not there.
 */
export function onWindowsPath(name, env = process.env, exists = existsSync) {
  const folders = (env.PATH ?? env.Path ?? "").split(";").filter((folder) => path.win32.isAbsolute(folder) && /^[A-Za-z]:[\\/]/.test(folder));
  for (const folder of folders) for (const ending of endings(env)) {
    const file = path.win32.join(folder, `${name}${ending}`);
    if (exists(file)) return file;
  }
  return null;
}

/**
 * Git for Windows' sh beside its git: git's exec path is
 * <install>/mingw64/libexec/git-core (or mingw32, clangarm64, ucrt64), and sh
 * is <install>/bin/sh.exe, or usr/bin/sh.exe in a slimmer install. Any other
 * exec path, such as MSYS2's /usr/lib/git-core, which has no drive and would
 * resolve to the drive's root, where any account may make a folder, gives null.
 */
export function gitSh(execPath, exists = existsSync) {
  const exec = String(execPath ?? "").trim();
  if (!/^[A-Za-z]:[\\/]/.test(exec) || !/[\\/](?:mingw64|mingw32|clangarm64|ucrt64)[\\/]libexec[\\/]git-core[\\/]?$/i.test(exec)) return null;
  const install = path.win32.resolve(exec, "..", "..", "..");
  return [path.win32.join(install, "bin", "sh.exe"), path.win32.join(install, "usr", "bin", "sh.exe")].find((file) => exists(file)) ?? null;
}

/** git's exec path, from the git on PATH, or "" when there is none. */
function gitExecPath(env) {
  const git = onWindowsPath("git", env);
  if (!git) return "";
  try {
    return execFileSync(git, ["--exec-path"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 });
  } catch {
    return "";
  }
}

const found = new Map();

/** Look a program up once a run, since PATH and the installs do not move during one. */
function once(key, look) {
  if (!found.has(key)) found.set(key, look());
  return found.get(key);
}

/**
 * The shell a project's command runs in: WF_SH; sh on Linux and macOS; on
 * Windows Git for Windows' sh, else an sh on PATH. Throws on Windows with
 * neither, since cmd.exe would read the project's commands differently.
 */
export function shell({ platform = process.platform, env = process.env, execPath = null, exists = existsSync } = {}) {
  if (env.WF_SH) return env.WF_SH;
  if (platform !== "win32") return "sh";
  const look = () => gitSh(execPath ?? gitExecPath(env), exists) ?? onWindowsPath("sh", env, exists);
  const sh = execPath === null && exists === existsSync ? once("sh", look) : look();
  if (!sh) throw new Error("no sh found: install Git for Windows, whose sh runs the project's commands, or set WF_SH");
  return sh;
}

/** Python 3 as a program and the arguments before a script's: WF_PYTHON; python3; on Windows the py launcher's -3, found on PATH. */
export function python({ platform = process.platform, env = process.env, exists = existsSync } = {}) {
  if (env.WF_PYTHON) return [env.WF_PYTHON, []];
  if (platform !== "win32") return ["python3", []];
  const py = exists === existsSync ? once("py", () => onWindowsPath("py", env)) : onWindowsPath("py", env, exists);
  if (!py) throw new Error("no py launcher found on PATH: install Python 3.10 or later from python.org, with the launcher, or set WF_PYTHON");
  return [py, ["-3"]];
}

// The programs the kit's core runs a project's commands and its own scripts
// with, the same on every machine: a POSIX shell, and Python 3. On Linux and
// macOS they are sh and python3. On Windows the shell is Git for Windows' own,
// which every clone there already has, so a command in .workflow/config.json
// means what it means elsewhere, and Python is the py launcher's Python 3.
// WF_SH and WF_PYTHON name others (docs/adoption/existing-repos.md, Windows).
//
// On Windows a bare program name is looked for in the current folder before
// PATH, so a py.exe committed in a project would run in the launcher's place.
// Each, and git, gh, and any other program the kit runs (`program`), is found
// on PATH alone, by its full path, with the guard hook's lookup; `spawnProgram`
// runs one the kit can do without, and none on PATH reads as not installed.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { gitProgram as findGit, onWindowsPath } from "../features/guard/program.mjs";
import { driveAbsolute } from "./windows.mjs";

// The guard hook runs from the installed plugin alone, so the one PATH lookup lives beside it, in a file of its own.
export { onWindowsPath };

/**
 * Git for Windows' sh beside its git: git's exec path is
 * <install>/mingw64/libexec/git-core (or mingw32, clangarm64, ucrt64), and sh
 * is <install>/bin/sh.exe, or usr/bin/sh.exe in a slimmer install. Any other
 * exec path, such as MSYS2's /usr/lib/git-core, which has no drive and would
 * resolve to the drive's root, where any account may make a folder, gives null.
 */
export function gitSh(execPath, exists = existsSync) {
  const exec = String(execPath ?? "").trim();
  if (!driveAbsolute(exec) || !/[\\/](?:mingw64|mingw32|clangarm64|ucrt64)[\\/]libexec[\\/]git-core[\\/]?$/i.test(exec)) return null;
  const install = path.win32.resolve(exec, "..", "..", "..");
  return [path.win32.join(install, "bin", "sh.exe"), path.win32.join(install, "usr", "bin", "sh.exe")].find((file) => exists(file)) ?? null;
}

/** git's exec path, from the git on PATH, or "" when there is none. */
function gitExecPath(env) {
  try {
    return execFileSync(gitProgram({ platform: "win32", env }), ["--exec-path"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 });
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

/** Whether a lookup reads this machine as it is, the one kind kept for the run; a test's PATH or files are looked up each time. */
const real = (env, exists) => env === process.env && exists === existsSync;

/**
 * A program to run: its name on Linux and macOS; on Windows its full path on
 * PATH, so one committed in a project never runs in its place, or null when
 * PATH has none, never the bare name.
 */
export function program(name, { platform = process.platform, env = process.env, exists = existsSync } = {}) {
  if (platform !== "win32") return name;
  return real(env, exists) ? once(`path:${name}`, () => onWindowsPath(name, env)) : onWindowsPath(name, env, exists);
}

/** git as a program, as the guard finds it, once a run; throws on Windows with none, since the kit cannot work without it. */
export function gitProgram({ platform = process.platform, env = process.env, exists = existsSync } = {}) {
  return real(env, exists) ? once(`git:${platform}`, () => findGit({ platform })) : findGit({ platform, env, exists });
}

/**
 * spawnSync for a program the kit can do without, such as gh: on Windows with
 * none on PATH, the result spawnSync gives for a program it cannot find, so a
 * caller's "not installed" holds there too.
 */
export function spawnProgram(name, args, options) {
  const file = program(name);
  if (file) return spawnSync(file, args, options);
  const error = Object.assign(new Error(`spawnSync ${name} ENOENT`), { code: "ENOENT" });
  return { status: null, signal: null, stdout: "", stderr: "", output: null, pid: 0, error };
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

/** What separates a command's arguments in WF_LAUNCH_ARGS: the unit separator, which no argument holds, and not \001, which bash keeps for itself. */
const APART = "\u001f";

/**
 * The script launch's sh runs: it reads the command from WF_LAUNCH_ARGS, split
 * at APART with no globbing, and runs it. Git for Windows' sh would expand a
 * *, ?, or [, and read quotes its own way, in an argument on its command line.
 */
const LAUNCH_SCRIPT = "set -f; IFS=$(printf '\\037'); set -- $WF_LAUNCH_ARGS; unset WF_LAUNCH_ARGS; exec \"$@\"";

/**
 * How a program a project names runs, such as a server's command, as
 * { args, env }: as it is on Linux and macOS. On Windows a program named by
 * its full path, such as the browser, runs as it is, and anything else, such
 * as npm, whose program there is npm.cmd, runs in the kit's sh, as a project's
 * check steps do, so it is found on PATH alone, and no cmd.exe reads its
 * arguments. They reach sh in its environment, so each arrives as written:
 * sh would also turn one that starts with / into a Windows path.
 */
export function launch(args, { platform = process.platform, sh = shell } = {}) {
  if (platform !== "win32" || (driveAbsolute(args[0]) && /\.(?:exe|com)$/i.test(args[0]))) return { args, env: {} };
  if (args.some((arg) => arg.includes(APART))) throw new Error(`a command's argument holds a control character, U+001F: ${JSON.stringify(args)}`);
  return { args: [sh(), "-c", LAUNCH_SCRIPT], env: { WF_LAUNCH_ARGS: args.join(APART), MSYS_NO_PATHCONV: "1", MSYS2_ARG_CONV_EXCL: "*" } };
}

/**
 * Whether launchArgs's sh would find the program a command names: by its path
 * from `cwd`, or on PATH, as it is or ending .exe, as sh looks for it; a
 * .cmd alone is not one sh runs. On Windows a missing program otherwise starts
 * sh, which only then says so, so a caller asks first and says what is missing
 * at once, as a spawn does elsewhere.
 */
export function launchable(name, cwd, { env = process.env, exists = existsSync } = {}) {
  const endings = ["", ".exe"];
  const folders = /[\\/]/.test(name) ? [cwd] : (env.PATH ?? env.Path ?? "").split(";").filter(driveAbsolute);
  return folders.some((folder) => endings.some((ending) => exists(path.win32.resolve(folder, `${name}${ending}`))));
}

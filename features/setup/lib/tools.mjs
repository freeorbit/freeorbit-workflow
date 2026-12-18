// `wf tools`: what this computer has of the list in the project's tools.md,
// the kit's table and the project's own. It fails only for a required tool,
// and says when this clone does not run the branch hooks.

import { existsSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";

import { browserFor, magickProgram } from "../../../lib/config/platform.mjs";
import { hooksLine, hooksPathOf } from "../../git/lib/hooks.mjs";

const ROW = /^\| `([\w.+-]+)` \| (.+?) \| (required|review|optional) \| (all|unix|linux) \|/gm;

/** The tools in every table of the list, each once. */
export function toolRows(text) {
  const rows = [...text.matchAll(ROW)].map(([, name, use, need, runsOn]) => ({ name, use, need, runsOn }));
  return rows.filter((row, i) => rows.findIndex((other) => other.name === row.name) === i);
}

/** The endings a program has on this platform's PATH: none, or Windows' PATHEXT, such as .exe and .cmd. */
export function pathExtensions(platform = process.platform, env = process.env) {
  return platform === "win32" ? ["", ...(env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)] : [""];
}

/** True when a command is on this path. */
export function onPath(name, path, extensions = [""]) {
  const folders = path.split(delimiter).filter(Boolean);
  return folders.some((folder) => extensions.some((ending) => existsSync(join(folder, name + ending))));
}

/**
 * Whether a tool in tools.md is here: on the PATH by its name, or, for the browser row, any program the kit would
 * run (design.browser, Chromium or Chrome under another name, macOS's app, or Windows' Chrome or Edge), as browserFor finds it.
 */
export function toolFinder(config, onPathHere, platform = process.platform) {
  return (name) => {
    if (onPathHere(name)) return true;
    // Windows has Python 3 as the py launcher, which the kit runs, and no python3.
    if (name === "python3" && platform === "win32") return onPathHere("py");
    // ImageMagick on Windows may sit in its own folder under Program Files, off the PATH, where the kit finds it too.
    if (name === "magick" && platform === "win32") {
      try {
        return Boolean(magickProgram({ platform }));
      } catch {
        return false;
      }
    }
    if (name !== "chromium") return false;
    // The browser the config names counts only when it is there: a path that exists, or a program on the PATH.
    const named = config.design?.browser;
    if (named) return named.includes("/") || named.includes("\\") ? existsSync(named) : onPathHere(named);
    try {
      return Boolean(browserFor(config, { platform, which: onPathHere }));
    } catch {
      return false;
    }
  };
}

/** True when a row's Runs on takes this platform: all, unix for Linux and macOS, or linux. */
export const runsHere = (runsOn, platform) => runsOn === "all" || runsOn === platform || (runsOn === "unix" && platform !== "win32");

/** The lines to print for each missing tool, and whether a required one is. */
export function report(rows, has, platform) {
  const missing = rows.filter((row) => runsHere(row.runsOn, platform) && !has(row.name));
  const lines = missing.map((row) => `missing ${row.need}: ${row.name}. ${row.use}`);
  return { lines, failed: missing.some((row) => row.need === "required") };
}

/** Run the check; returns its exit code. */
export function runTools(root, config, log = console.log) {
  const list = `${config.docs.workflow}/tools.md`;
  const path = join(root, list);
  if (!existsSync(path)) {
    log(`${list} is missing; run npx wf docs sync.`);
    return 1;
  }
  const rows = toolRows(readFileSync(path, "utf8"));
  // No rows means the table's format drifted, so the required tools would go unchecked.
  if (rows.length === 0) {
    log(`no tools found in ${list}; each row is | \`name\` | use | required, review, or optional | all, unix, or linux | without it |`);
    return 1;
  }
  const { lines, failed } = report(rows, toolFinder(config, (name) => onPath(name, process.env.PATH ?? "", pathExtensions())), process.platform);
  const hooks = hooksLine(hooksPathOf(root));
  for (const line of hooks ? [...lines, hooks] : lines) log(line);
  log(lines.length === 0 ? `All ${rows.length} tools found.` : `How to install them is in ${list}.`);
  return failed ? 1 : 0;
}

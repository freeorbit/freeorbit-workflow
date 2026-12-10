// Where the kit finds programs and files that sit in different places on
// Linux, macOS, and Windows: the browser the design tools and the web driver
// run, ImageMagick, and the font an annotated sheet's labels use. A path in
// the config wins; else the first that exists here (docs/design/windows.md).

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import { onWindowsPath } from "../shell.mjs";
import { system32, windowsFont } from "../windows.mjs";

const BROWSERS = {
  // On the PATH under these names, as a Linux package or a link puts them.
  path: ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"],
  // macOS keeps an app's program inside its bundle.
  darwin: [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  ],
};

// Windows: on the PATH under these names, then where each installer puts it,
// under a folder an environment variable names, then the registry's App Paths.
// Chrome comes before Edge, since Chrome is what Linux and macOS run.
const WINDOWS_PATH = ["chrome", "msedge", "chromium"];
const WINDOWS_INSTALLS = [
  ["ProgramFiles", "Google\\Chrome\\Application\\chrome.exe"],
  ["ProgramFiles(x86)", "Google\\Chrome\\Application\\chrome.exe"],
  ["LOCALAPPDATA", "Google\\Chrome\\Application\\chrome.exe"],
  ["LOCALAPPDATA", "Chromium\\Application\\chrome.exe"],
  ["ProgramFiles(x86)", "Microsoft\\Edge\\Application\\msedge.exe"],
  ["ProgramFiles", "Microsoft\\Edge\\Application\\msedge.exe"],
  ["LOCALAPPDATA", "Microsoft\\Edge\\Application\\msedge.exe"],
];
const APP_PATHS = ["chrome.exe", "msedge.exe"].flatMap((exe) => ["HKCU", "HKLM"].map((hive) => `${hive}\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exe}`));

const FONTS = [
  "/usr/share/fonts/noto/NotoSans-Bold.ttf",
  "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
  "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
  "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
  "/Library/Fonts/Arial Bold.ttf",
];
// On Windows a path such as /usr/share would be on the drive's root, where any account may make a folder, so only Windows' own fonts.
const WINDOWS_FONTS = ["arialbd.ttf", "segoeuib.ttf"];

const onPath = (name) => spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" }).status === 0;

/** A drive's absolute path, such as C:\Program Files: the only kind an environment variable or the registry may give. */
const driveAbsolute = (file) => /^[A-Za-z]:[\\/]/.test(file ?? "");

/** The default of a registry key, its %VARIABLES% filled in, from reg.exe; null when it has none. */
export function registryDefault(key, { env = process.env, run = spawnSync } = {}) {
  const res = run(system32("reg.exe", env), ["query", key, "/ve"], { encoding: "utf8", windowsHide: true, timeout: 10_000 });
  if (res.status !== 0) return null;
  const value = String(res.stdout ?? "").match(/REG_(?:EXPAND_)?SZ[ \t]+([^\r\n]*?)[ \t\r]*$/m)?.[1];
  if (!value) return null;
  return value.replace(/^"(.*)"$/, "$1").replace(/%([^%]+)%/g, (all, name) => env[name] ?? all);
}

/** The browser to run on Windows, by its full path: design.browser, else on the PATH, else where installers put it, else the registry. */
function windowsBrowser(config, { env, exists, registry }) {
  const named = config.design.browser;
  if (named) {
    if (named.includes("/") || named.includes("\\")) return named;
    // A bare name is found on the PATH alone, never in the project's folder.
    const found = onWindowsPath(named, env, exists);
    if (found) return found;
    throw new Error(`design.browser is ${named}, which is not on the PATH; set it to the program's full path`);
  }
  for (const name of WINDOWS_PATH) {
    const found = onWindowsPath(name, env, exists);
    if (found) return found;
  }
  for (const [variable, rest] of WINDOWS_INSTALLS) {
    const file = driveAbsolute(env[variable]) ? path.win32.join(env[variable], rest) : null;
    if (file && exists(file)) return file;
  }
  for (const key of APP_PATHS) {
    const file = registry(key);
    if (driveAbsolute(file) && /\.exe$/i.test(file) && exists(file)) return file;
  }
  throw new Error("no Chrome, Chromium, or Edge found: install one, or set design.browser in .workflow/config.json to its program's full path");
}

/** The browser to run: design.browser when set, else the first Chromium or Chrome found here, or on Windows Chrome, Chromium, or Edge. */
export function browserFor(config, { platform = process.platform, exists = existsSync, which = onPath, env = process.env, registry = (key) => registryDefault(key, { env }) } = {}) {
  if (platform === "win32") return windowsBrowser(config, { env, exists, registry });
  if (config.design.browser) return config.design.browser;
  const named = BROWSERS.path.find((name) => which(name));
  if (named) return named;
  const app = (BROWSERS[platform] ?? []).find((path) => exists(path));
  if (app) return app;
  throw new Error("no Chromium or Chrome found: install one, or set design.browser in .workflow/config.json to its program's path");
}

/** ImageMagick 7's version from its folder's name, such as ImageMagick-7.1.1-Q16-HDRI, as numbers to sort by. */
const magickVersion = (name) => (name.match(/^ImageMagick-(\d+)\.(\d+)\.(\d+)(?:-(\d+))?/i) ?? []).slice(1).map((n) => Number(n ?? 0));

let magickFound;

/**
 * ImageMagick 7's program: magick on Linux and macOS. On Windows the
 * magick.exe on the PATH, by its full path, else the newest under
 * %ProgramFiles%\ImageMagick-*, and never convert, which there is Windows'
 * own disk converter. Throws on Windows with none.
 */
export function magickProgram({ platform = process.platform, env = process.env, exists = existsSync, list = readdirSync } = {}) {
  if (platform !== "win32") return "magick";
  const real = env === process.env && exists === existsSync && list === readdirSync;
  if (real && magickFound) return magickFound;
  let found = onWindowsPath("magick", { ...env, PATHEXT: ".EXE" }, exists);
  if (!found) {
    for (const variable of ["ProgramFiles", "ProgramW6432"]) {
      if (found || !driveAbsolute(env[variable])) continue;
      let names = [];
      try {
        names = list(env[variable]).filter((name) => magickVersion(name).length);
      } catch {}
      names.sort((a, b) => {
        const [x, y] = [magickVersion(a), magickVersion(b)];
        return x.reduce((order, n, i) => order || y[i] - n, 0);
      });
      found = names.map((name) => path.win32.join(env[variable], name, "magick.exe")).find((file) => exists(file)) ?? null;
    }
  }
  if (!found) throw new Error("no ImageMagick found: install ImageMagick 7, whose magick.exe the kit runs");
  if (real) magickFound = found;
  return found;
}

/** The font for a sheet's labels: design.font when it exists, else one found here, else none, so ImageMagick uses its own. */
export function fontFor(config, exists = existsSync, { platform = process.platform, env = process.env } = {}) {
  if (config.design.font && exists(config.design.font)) return config.design.font;
  const fonts = platform === "win32" ? WINDOWS_FONTS.map((name) => windowsFont(name, env)) : FONTS;
  return fonts.find((path) => exists(path)) ?? "";
}

/** ImageMagick's font arguments, none when there is no font. */
export const fontArgs = (font) => (font ? ["-font", font] : []);

// Windows' own programs, for the parts of the kit that start, stop, and show
// things there (docs/platforms/windows.md): tasklist and taskkill for a unit's
// process tree, PowerShell for the tree's memory and a desktop notice, reg for
// where a browser is installed, and rundll32 to open an address. Each runs
// from System32 by its full path, never found by name, so nothing in a
// project's folder runs in its place.

import { spawnSync } from "node:child_process";
import path from "node:path";

/** The longest one of these may take; tasklist on a busy machine takes a second or two. */
const TIMEOUT = 20_000;

/** Whether a path is a drive's own, such as C:\Program Files: the only kind the kit takes from an environment variable, the registry, or PATH. */
export const driveAbsolute = (file) => /^[A-Za-z]:[\\/]/.test(file ?? "");

/**
 * The newest of folders named with a version, such as ImageMagick-7.1.1-Q16
 * or app-1.0.10, first: `version` reads a name's numbers, or [] for a name
 * that is not one of them, which is left out.
 */
export function newestFirst(names, version) {
  const versioned = names.map((name) => [name, version(name)]).filter(([, numbers]) => numbers.length);
  versioned.sort(([, a], [, b]) => a.reduce((order, n, i) => order || (b[i] ?? 0) - n, 0));
  return versioned.map(([name]) => name);
}

/** Windows' own folder: SystemRoot when it is a drive's folder, else C:\Windows. */
function windowsRoot(env) {
  const root = env.SystemRoot ?? env.SYSTEMROOT ?? env.windir ?? "";
  return driveAbsolute(root) ? root : "C:\\Windows";
}

/** A program in System32, by its full path, such as tasklist.exe. */
export const system32 = (name, env = process.env) => path.win32.join(windowsRoot(env), "System32", name);

/** Windows PowerShell 5.1, which every Windows 10 and 11 has. */
export const powershellProgram = (env = process.env) => system32("WindowsPowerShell\\v1.0\\powershell.exe", env);

/** A Windows font file's path, such as arialbd.ttf. */
export const windowsFont = (name, env = process.env) => path.win32.join(windowsRoot(env), "Fonts", name);

/** PowerShell's arguments for a script, encoded, so no quote in it is read by the command line. */
export const powershellArgs = (script) => ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")];

/** Text as a single-quoted PowerShell string: PowerShell reads each of ' ‘ ’ ‚ ‛ as a single quote, so each is doubled. */
export const powershellText = (text) => `'${String(text).replace(/['\u2018\u2019\u201a\u201b]/g, "$&$&")}'`;

/** The fields of one CSV line as tasklist writes it: each quoted, with "" for a quote. */
export function csvFields(line) {
  return [...String(line).matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1].replaceAll('""', '"'));
}

/** The program a pid runs, such as "sh.exe", from tasklist; null when no process has it. */
export function imageOf(pid, { run = spawnSync, env = process.env } = {}) {
  if (!Number.isInteger(pid) || pid <= 4) return null;
  const res = run(system32("tasklist.exe", env), ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { encoding: "utf8", windowsHide: true, timeout: TIMEOUT });
  if (res.status !== 0) return null;
  // With no match tasklist prints a line of its own, not a row.
  for (const line of String(res.stdout ?? "").split(/\r?\n/)) {
    const [image, id] = csvFields(line);
    if (image && Number(id) === pid) return image;
  }
  return null;
}

/** Whether any process runs this program, such as cargo.exe. */
export function imageRunning(image, { run = spawnSync, env = process.env } = {}) {
  const res = run(system32("tasklist.exe", env), ["/FI", `IMAGENAME eq ${image}`, "/FO", "CSV", "/NH"], { encoding: "utf8", windowsHide: true, timeout: TIMEOUT });
  return res.status === 0 && String(res.stdout ?? "").split(/\r?\n/).some((line) => csvFields(line)[0]?.toLowerCase() === image.toLowerCase());
}

/** Whether pid still runs `image` (case aside, as Windows names are): a pid handed to another program is not the one started. */
export function runs(pid, image, options) {
  if (!image) return false;
  return imageOf(pid, options)?.toLowerCase() === String(image).toLowerCase();
}

/** Stop a process and everything it started, at once. Whether taskkill found it. */
export function killTree(pid, { run = spawnSync, env = process.env } = {}) {
  if (!Number.isInteger(pid) || pid <= 4) return false;
  return run(system32("taskkill.exe", env), ["/PID", String(pid), "/T", "/F"], { encoding: "utf8", windowsHide: true, timeout: TIMEOUT }).status === 0;
}

/** Every process as [pid, parent, bytes in memory], from PowerShell, or [] when it cannot be read. */
export function processTable({ run = spawnSync, env = process.env } = {}) {
  const script = 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.WorkingSetSize)" }';
  const res = run(powershellProgram(env), powershellArgs(script), { encoding: "utf8", windowsHide: true, timeout: TIMEOUT });
  if (res.status !== 0) return [];
  return String(res.stdout ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/).map(Number))
    .filter((row) => row.length === 3 && row.every(Number.isFinite));
}

/** The memory of a process and every process under it, in MB, from a process table. */
export function treeMb(rows, pid) {
  const tree = new Set([pid]);
  // A child is added once its parent is in, however the table is ordered.
  for (let grew = true; grew; ) {
    grew = false;
    for (const [id, parent] of rows) if (!tree.has(id) && tree.has(parent) && id !== parent) (tree.add(id), (grew = true));
  }
  return Math.round(rows.filter(([id]) => tree.has(id)).reduce((sum, [, , bytes]) => sum + bytes, 0) / 1048576);
}

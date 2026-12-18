// A step's pass, remembered: when a step with `paths` passes on this computer,
// wf check keeps a hash of what it read, and the next run does not run it again
// while that hash holds. The hash covers the step's command and paths, the
// kit's version, Node's version and the platform, and the path and bytes of
// each project file its paths match or that sets every step, tracked or not
// ignored. A file git ignores, a database, and the environment are not in it,
// so a step's paths must name every file it reads; one that reads others is
// run with --fresh. A file changed during a step and changed back before it
// ends is not seen.
// Never in CI. With --fresh or WF_CHECK_FRESH=1 each step runs, and what it
// shows is still kept. A step with no paths always runs, since nothing says
// what it reads.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, lstatSync, openSync, readFileSync, readlinkSync, readSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { SETS_EVERY_STEP } from "./checkgroups.mjs";
import { matcher } from "../../../lib/config/config.mjs";
import { gitProgram } from "../../../shared/shell.mjs";
import { replaceFile } from "../../../shared/files.mjs";

/** The file in check.logs that holds each remembered pass, by step name. */
export const PASSES_FILE = "passed.json";

/** The project's files, tracked or not ignored, as paths from its root; null when git cannot list them, and a throw on Windows with no git on PATH. */
export function projectFiles(root) {
  const result = spawnSync(gitProgram(), ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
  if (result.status !== 0) return null;
  return [...new Set(result.stdout.split("\0").filter(Boolean))];
}

/** What every hash starts from: the kit's version, Node's, and the platform, so a change to any of them runs each step again. */
export function salt() {
  let version = "unknown";
  try {
    version = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")).version;
  } catch {
    // An unreadable version still salts the hash the same way each run.
  }
  return `freeorbit-workflow ${version}; node ${process.version}; ${process.platform} ${process.arch}`;
}

const PIECE = 1 << 20;
const piece = Buffer.alloc(PIECE);

/** A file's bytes as one hash, read a piece at a time, so a file of any size is read whole without being held whole. */
function bytesHash(path) {
  const hash = createHash("sha256");
  const fd = openSync(path, "r");
  try {
    for (let read = readSync(fd, piece, 0, PIECE, null); read > 0; read = readSync(fd, piece, 0, PIECE, null)) hash.update(piece.subarray(0, read));
  } finally {
    closeSync(fd);
  }
  return hash.digest("hex");
}

/**
 * A file's hash, with whether it can be run and, for a link, where it leads;
 * "gone" when it is not there, such as one deleted but still in the index. Null
 * when it is there but cannot be hashed, such as a submodule or a link to a
 * folder, whose files git does not list, so no pass is kept or reused for it.
 * `seen` keeps each file's hash for one run, by its size, times, and inode, so
 * a file several steps match, or hashed before and after a step, is read once.
 */
export function fileHash(path, seen = new Map()) {
  let link = "";
  let stat;
  try {
    if (lstatSync(path).isSymbolicLink()) link = `link ${readlinkSync(path)} `;
    stat = statSync(path);
  } catch (error) {
    return ["ENOENT", "ENOTDIR"].includes(error.code) && !link ? "gone" : null;
  }
  if (!stat.isFile()) return null;
  const key = `${path}\0${stat.size}\0${stat.mtimeMs}\0${stat.ctimeMs}\0${stat.ino}`;
  if (!seen.has(key)) {
    try {
      seen.set(key, bytesHash(path));
    } catch {
      return null;
    }
  }
  return `${link}${stat.mode & 0o111 ? "x " : ""}${seen.get(key)}`;
}

/**
 * A step's inputs as one hash: the salt, its command and paths, and each file
 * its paths match or that sets every step, by path and by a hash of its bytes.
 * Null when a file cannot be read, so the step runs.
 */
export function inputsHash(root, step, files, base = salt(), seen = new Map()) {
  const match = matcher(step.paths);
  const hash = createHash("sha256");
  hash.update(`${base}\0${step.command}\0${JSON.stringify(step.paths)}\0`);
  for (const file of files.filter((each) => match(each) || SETS_EVERY_STEP.includes(each)).sort()) {
    const bytes = fileHash(join(root, file), seen);
    if (bytes === null) return null;
    hash.update(`${file}\0${bytes}\n`);
  }
  return hash.digest("hex");
}

/** The remembered passes in the logs folder, by step name; empty when none are kept or the file is not one this wrote. */
export function readPasses(logs) {
  try {
    const passes = JSON.parse(readFileSync(join(logs, PASSES_FILE), "utf8"));
    if (!passes || typeof passes !== "object" || Array.isArray(passes)) return {};
    return Object.fromEntries(Object.entries(passes).filter(([, hash]) => typeof hash === "string" && /^[0-9a-f]{64}$/.test(hash)));
  } catch {
    return {};
  }
}

/**
 * Keep one step's pass, or forget it with a null hash. The file is read again
 * first, so a run beside this one keeps what it wrote, and is written whole and
 * then moved into place, so a run stopped part way never leaves half a file.
 */
export function keepPass(logs, name, hash) {
  const passes = readPasses(logs);
  if (hash) passes[name] = hash;
  else delete passes[name];
  const file = join(logs, PASSES_FILE);
  const part = `${file}.${process.pid}.part`;
  writeFileSync(part, `${JSON.stringify(passes, null, 2)}\n`);
  replaceFile(part, file);
}

// A sample: a short list of screens from the deep list, picked by the agent
// to look at something soon, and written to a file a person can read. The
// kit checks the file and shoots it; it picks nothing itself, and calls no
// model. The design is docs/features/screen-runs.md.
//
//   # The list and detail pages, which use the changed ListDetail styles
//   uplink-move
//   downlink-requests
//   # Settings, whose two pages import the changed module
//   settings-general
//
// A line that starts with # says why the names under it were picked; any
// other line is a screen's name. A sample shows that a change moved
// something, never that it moved nothing: the screens it leaves stay due.

import { closeSync, existsSync, constants as fsConstants, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";

import { realWithin, relativeInside } from "../../../shared/files.mjs";

/** A sample file's path: inside the project, of plain characters, so it can sit in a command as it is. */
const FILE = /^[A-Za-z0-9_.][A-Za-z0-9_./-]{0,199}$/;
/** The most a sample file holds; a pick of a few dozen names is far under it. */
const FILE_MAX = 64 * 1024;
/** The most a group's reason says. */
const WHY_MAX = 200;
const USAGE = "usage: --sample @<file>, a file in the project with one screen a line under # lines that say why";

/** The file `--sample` names, given as `@<file>`, or null without --sample. Throws on a path that is not a plain one inside the project. */
export function sampleFile(args) {
  const at = args.indexOf("--sample");
  if (at < 0) return null;
  const given = args[at + 1] ?? "";
  const file = given.startsWith("@") ? given.slice(1) : "";
  if (!FILE.test(file) || !relativeInside(file)) throw new Error(USAGE);
  return file;
}

/**
 * A file's text, read once from one open handle: reached through no link
 * that leads out of the project, a regular file, and no more than FILE_MAX.
 * What is checked is the handle that is read, and a pipe or a folder at the
 * path is refused before any read could wait on it.
 */
function readWithin(root, path) {
  const real = realWithin(root, path, { below: true });
  if (!real) throw new Error(existsSync(path) ? "outside" : "not there");
  // Opened without waiting, so a pipe with no writer does not hold the command; the handle's own stat says what it is.
  const fd = openSync(real, fsConstants.O_RDONLY | fsConstants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Error("not a file");
    if (stat.size > FILE_MAX) throw new Error("large");
    const bytes = Buffer.alloc(FILE_MAX + 1);
    const read = readSync(fd, bytes, 0, FILE_MAX + 1, 0);
    if (read > FILE_MAX) throw new Error("large");
    return bytes.subarray(0, read).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

/** A sample file read: `{ file, groups: [{ why, names }], names }`, each name once. Throws when it cannot be read as one. */
export function readSample(root, file) {
  let text;
  try {
    text = readWithin(root, join(root, file));
  } catch (err) {
    const why = { large: ": it is over 64 KB", outside: ": it is outside the project", "not a file": ": it is not a file" }[err.message] ?? "";
    throw new Error(`the sample ${file} cannot be read${why}; ${USAGE}`, { cause: err });
  }
  const groups = [];
  const seen = new Set();
  for (const line of text.split("\n").map((each) => each.trim()).filter(Boolean)) {
    if (line.startsWith("#")) groups.push({ why: line.replace(/^#+\s*/, "").slice(0, WHY_MAX), names: [] });
    else if (!seen.has(line)) {
      seen.add(line);
      if (!groups.length) groups.push({ why: "", names: [] });
      groups.at(-1).names.push(line);
    }
  }
  const picked = groups.filter((group) => group.names.length);
  return { file, groups: picked, names: picked.flatMap((group) => group.names) };
}

/**
 * What is wrong with a sample, as lines, [] when it can be shot: it names a
 * screen, no more than `cap` (screens.sample), and each is on the `deep`
 * list, so a sample never shoots a screen that is not due.
 *
 * Only a name in `known`, the project's screens, is said back. A line that
 * is no screen is counted and not shown: a file named by mistake, such as
 * one that holds a secret, is not printed by the check that refuses it.
 */
export function sampleProblems(sample, deep, cap, known) {
  const problems = [];
  if (!sample.names.length) problems.push("it names no screen");
  if (sample.names.length > cap) problems.push(`it names ${sample.names.length} screens, over screens.sample, ${cap}`);
  const strange = sample.names.filter((name) => !known.has(name)).length;
  if (strange) problems.push(`${strange} of its lines ${strange === 1 ? "is" : "are"} no screen of this project (a line is a screen's name, or starts with # and says why)`);
  const off = sample.names.filter((name) => known.has(name) && !deep.has(name));
  if (off.length) problems.push(`not on the deep list: ${off.slice(0, 5).join(", ")}${off.length > 5 ? `, and ${off.length - 5} more` : ""} (npx wf screens scope --names deep lists it)`);
  return problems;
}

/** A sample checked against the deep list and the project's screens, or thrown with every problem, so a wrong one shoots and offers nothing. */
export function checkedSample(root, file, deep, cap, known) {
  const sample = readSample(root, file);
  const problems = sampleProblems(sample, deep, cap, new Set(known));
  if (problems.length) throw new Error(`the sample ${file} is not right: ${problems.join("; ")}`);
  return sample;
}

/**
 * What a sample run says when its pictures are in. `picked` screens were
 * named, `shot` of them have pictures, and `changed` of those differ from
 * what was accepted; `left` screens of the deep list were not shot.
 * `targeted` says there is a targeted run, the next look; only a deep run
 * takes every screen left. A sample with a screen that was not shot, failed
 * or not reached, is not whole, and says nothing about the change.
 */
export function sampleWords({ picked, shot, changed, left, targeted }) {
  const next = targeted ? "--targeted" : "--deep";
  if (shot < picked) return `The sample is not whole: ${picked - shot} of its ${picked} screens ${picked - shot === 1 ? "was" : "were"} not shot, so it says nothing yet. Mend what failed and run it again, or run npx wf screens ${next}.`;
  if (changed) return `${changed} of the ${shot} sampled screens changed, so the change moves screens: run npx wf screens ${next} before accepting anything, and read its list. The ${left} screens the sample left are still due.`;
  return `None of the ${shot} sampled screens changed. That is a look, not a list: the other ${left} screens on the deep list were not shot, and are still due until npx wf screens --deep takes them${targeted ? "; npx wf screens --targeted is the next look, at the screens the change was traced to" : ""}.`;
}

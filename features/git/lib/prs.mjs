// Each chunk's pull requests, from git history: the squash commit that added a chunk's row to the done list, whose
// subject ends with "(#N)", as GitHub writes it, or a merge commit's "Merge pull request #N"; and each squash commit on
// the first-parent history whose body says `Track: chunk <id>` (track.mjs), in one pass. The board and the evidence page
// both read them here, with nothing asked of GitHub.

import { execFileSync } from "node:child_process";

import { gitProgram } from "../../../shared/shell.mjs";
import { parseTrack, trackLine } from "./track.mjs";

/** A commit's whole hash, and nothing git could read as an option. */
const HASH = /^[0-9a-f]{40,64}$/;

// A long history's log with its bodies runs past Node's default megabyte.
const GIT_OUTPUT = 64 * 1024 * 1024;

/** git in the project, resolving to its output, or "" when git fails. */
export const runGit = (root) => (args) => {
  try {
    return execFileSync(gitProgram(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: GIT_OUTPUT });
  } catch {
    return "";
  }
};

/** The pull request number in a commit subject, or null. */
export function prNumber(subject) {
  const match = String(subject).match(/\(#(\d+)\)\s*$/) ?? String(subject).match(/^Merge pull request #(\d+)\b/);
  return match ? Number(match[1]) : null;
}

/** Each chunk's pull request, as Map of chunk id to { number, at }: the first commit that added its done row. */
export function chunkPrs(git, doneFile, chunks) {
  const out = new Map();
  for (const chunk of chunks) {
    const line = git(["log", "--reverse", "--format=%ct %s", "-S", `| ${chunk} |`, "--", doneFile]).split("\n").find(Boolean);
    if (!line) continue;
    const [at, ...subject] = line.split(" ");
    const number = prNumber(subject.join(" "));
    if (number) out.set(chunk, { number, at: Number(at) });
  }
  return out;
}

/** One more pull request number of a chunk, in a Map of chunk id to Set of numbers. */
export const addPull = (map, chunk, number) => {
  if (!map.has(chunk)) map.set(chunk, new Set());
  map.get(chunk).add(number);
};

/**
 * Every pull request a squash commit names a chunk for, from its Track: line, in
 * one log of `ref`'s first-parent history, where the squash commits are, so a merged
 * branch's own commits never count: { byChunk: Map of chunk id to Set of numbers,
 * commits: Map of chunk id to its commits, the newest first, each { hash, at, number, subject, body, followUp },
 * since }, `since` the oldest Track: commit's date, in UTC, or null while none has one.
 */
export function trackedPrs(git, ref = "HEAD") {
  const byChunk = new Map();
  const commits = new Map();
  let since = null;
  // git's grep only picks the commits to read; trackLine decides, as the track check does.
  // A message may hold any byte but NUL, so only NUL parts the records, with git's own words, each a line, before the message's.
  for (const record of git(["log", "-z", "--first-parent", "-i", "-E", "--grep=^[[:blank:]]*track:", "--format=%H%n%cI%n%s%n%b", "--end-of-options", ref]).split("\0")) {
    const [hash, at = "", subject = "", ...rest] = record.split("\n");
    if (!HASH.test(hash)) continue;
    const body = rest.join("\n");
    const words = trackLine(body);
    if (words === null) continue;
    const track = parseTrack(words);
    if (track.problem) continue;
    const when = new Date(at.trim());
    if (!Number.isNaN(when.getTime()) && (!since || when < since)) since = when;
    const number = prNumber(subject.trim());
    if (track.kind !== "chunk") continue;
    for (const id of track.ids) {
      if (number) addPull(byChunk, id, number);
      if (!commits.has(id)) commits.set(id, []);
      commits.get(id).push({ hash, at: at.trim(), number, subject: subject.trim(), body, followUp: track.followUps.includes(id) });
    }
  }
  return { byChunk, commits, since: since ? since.toISOString() : null };
}

/**
 * The names a branch may give a chunk, as one pattern: `chunk-<id>` and the id itself, in lowercase,
 * and for a CH- chunk `chunk-<number>`, at the name's start or after a slash, then a hyphen or its end.
 * A bare number, such as 36, is read only as `chunk-36`, so `release/2` names no chunk.
 */
export function branchPattern(chunk) {
  const id = chunk.toLowerCase();
  const forms = [`chunk-${id}`, ...(/^[a-z]+-/.test(id) ? [id] : []), ...(id.startsWith("ch-") ? [`chunk-${id.slice(3)}`] : [])];
  const escaped = forms.map((form) => form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`(?:^|/)(?:${escaped.join("|")})(?:-|$)`);
}

/** Whether a branch's name names a chunk, as branchPattern reads it. */
export const branchNames = (branch, chunk) => branchPattern(chunk).test(String(branch).toLowerCase());

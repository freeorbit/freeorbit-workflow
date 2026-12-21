// A pull request's track, from the `Track:` line of its body: `quick`, `area <id>`, or `chunk <id>`, several chunks
// with commas, and `(follow-up)` after each chunk already done. The body is anyone's text, so it is only matched, never
// run: `wf github track` checks it in CI from the pull request's event, and `wf signoffs` before a merge. A squash that
// keeps the body keeps the line on the base branch, so a chunk's pull requests can be read from its history.

import { CHUNK_ID, chunkId } from "../../docs/lib/lanes.mjs";
import { chunkRows } from "../../docs/lib/shape.mjs";

const LINE = /^[ \t]*Track:[ \t]*(.*)$/im;
const FORMS = "Track: chunk CH-12, Track: chunk CH-12 (follow-up) once CH-12 is done, Track: quick, or Track: area GM";
// A body longer than GitHub's own limit is cut there, and a track's line is short, so neither regex can run long.
const BODY_MAX = 65536;
const LINE_MAX = 200;

/**
 * A piece of the body as it may be printed: cut short, in quotes, with every character but letters, digits, and
 * plain punctuation as "?", so no workflow command (`::`, `##[`), escape sequence, or line break reaches a log.
 */
export const shown = (text) => `"${String(text).slice(0, 40).replace(/[^A-Za-z0-9 _.,()-]/g, "?")}${String(text).length > 40 ? "…" : ""}"`;

/**
 * A text without its HTML comments, each `<!--` to the first `-->` after it, in one pass: a regular expression's lazy
 * match tried again from each `<!--` with no end reads the rest of the body each time, as its length squared. A
 * `<!--` that nothing closes, and the text after it, are kept, as that expression kept them.
 */
export function withoutComments(text) {
  let out = "";
  let at = 0;
  for (;;) {
    const open = text.indexOf("<!--", at);
    const close = open < 0 ? -1 : text.indexOf("-->", open + 4);
    if (close < 0) return out + text.slice(at);
    out += text.slice(at, open);
    at = close + 3;
  }
}

/** What the body's `Track:` line says, its comments left out, or null with no such line. */
export function trackLine(body) {
  const match = withoutComments(String(body ?? "").slice(0, BODY_MAX)).match(LINE);
  return match ? match[1].trim() : null;
}

/**
 * A track's words as { kind, ids, followUps }, followUps the chunks marked `(follow-up)`, each
 * marked on its own, or { problem } when they are none of its forms.
 */
export function parseTrack(words) {
  const text = String(words ?? "").trim();
  if (text.length > LINE_MAX) return { problem: `it is longer than ${LINE_MAX} characters; a track names a few chunks at most` };
  if (/^quick$/i.test(text)) return { kind: "quick", ids: [], followUps: [] };
  const area = text.match(/^area\s+(\S+)$/i);
  if (area) return { kind: "area", ids: [area[1]], followUps: [] };
  const chunk = text.match(/^chunks?\s+(.+)$/i);
  if (chunk) {
    const parts = chunk[1].split(",").map((part) => part.trim());
    if (parts.some((part) => !part)) return { problem: `${shown(chunk[1])} has an empty part between its commas` };
    const read = parts.map((part) => part.match(/^(\S+?)(?:\s+\(follow-up\))?$/) && { id: part.split(/\s/)[0], followUp: /\(follow-up\)$/.test(part) });
    const bad = parts.filter((part, i) => !read[i] || !CHUNK_ID.test(read[i].id));
    if (bad.length) return { problem: `${bad.map(shown).join(", ")} ${bad.length === 1 ? "is not a chunk's id" : "are not chunks' ids"}, such as CH-12, CH-12-fe, or CH-12 (follow-up)` };
    return { kind: "chunk", ids: read.map((part) => part.id), followUps: read.filter((part) => part.followUp).map((part) => part.id) };
  }
  return { problem: text ? `${shown(text)} is not a track; write ${FORMS}` : `it names no track; write ${FORMS}` };
}

/**
 * Why a pull request body's track does not hold, or null when it does: the line
 * is there, in one of its forms, and names an area of the config, or chunks the
 * build order or done list has, each marked follow-up done. `read` gives a
 * file's text, "" when there is none.
 */
export function trackProblem(config, body, read) {
  const words = trackLine(body);
  if (words === null) return `the body has no Track: line; add one, such as ${FORMS}`;
  const track = parseTrack(words);
  if (track.problem) return `its Track: line: ${track.problem}`;
  if (track.kind === "area") {
    const [name] = track.ids;
    const known = config.areas.some((area) => area.id === name || (area.prefix && area.prefix.toLowerCase() === name.toLowerCase()));
    return known ? null : `its Track: line names ${shown(name)}, which is no area's id or prefix in the config`;
  }
  if (track.kind !== "chunk") return null;
  const ids = (file) => new Set(chunkRows(read(file)).map((row) => chunkId(row.chunk)));
  const done = ids(config.buildOrder.done);
  const known = new Set([...ids(config.buildOrder.file), ...done]);
  const unknown = track.ids.filter((id) => !known.has(id));
  if (unknown.length) return `its Track: line names ${unknown.join(", ")}, which neither ${config.buildOrder.file} nor ${config.buildOrder.done} has`;
  const open = track.followUps.filter((id) => !done.has(id));
  return open.length ? `its Track: line marks ${open.join(", ")} a follow-up, but ${open.length === 1 ? "it is" : "they are"} not in ${config.buildOrder.done}; leave out (follow-up) while a chunk is open` : null;
}

/**
 * The body to check, as { body } or { none } with why there is nothing to check: the file
 * `--body-file` names; in CI, the pull request's event, where a bot's pull request, such
 * as Dependabot's, has no template to follow; else the branch's pull request, through gh.
 */
export function bodyToCheck(args, env, io) {
  const at = args.indexOf("--body-file");
  if (at !== -1) return { body: io.readFile(args[at + 1]) };
  if (env.GITHUB_EVENT_PATH) {
    if (!String(env.GITHUB_EVENT_NAME ?? "").startsWith("pull_request")) return { none: `a ${env.GITHUB_EVENT_NAME || "workflow"} run, not a pull request` };
    const pr = JSON.parse(io.readFile(env.GITHUB_EVENT_PATH)).pull_request ?? {};
    if (pr.user?.type === "Bot") return { none: `a pull request by ${pr.user.login ?? "a bot"}, which has no template to follow` };
    return { body: String(pr.body ?? "") };
  }
  const view = io.gh(["pr", "view", "--json", "body"]);
  if (view.error) return { none: "no gh to read the branch's pull request; pass --body-file <file>" };
  if (view.status !== 0) return { none: "no pull request for this branch" };
  return { body: String(JSON.parse(view.stdout).body ?? "") };
}

/** `wf github track [--body-file <file>]`: whether the pull request says its track. Returns the exit code. */
export function runTrackCheck(config, args, env, io, log = console.log) {
  if (args.length && (args[0] !== "--body-file" || args.length !== 2)) {
    log("Usage: wf github track [--body-file <file>]");
    return 2;
  }
  const { body, none } = bodyToCheck(args, env, io);
  if (none !== undefined) {
    log(`SKIP nothing to check: ${none}.`);
    return 0;
  }
  const problem = trackProblem(config, body, io.read);
  log(problem ? `FAIL the pull request's track: ${problem}.` : `OK   Track: ${trackLine(body)}`);
  return problem ? 1 : 0;
}

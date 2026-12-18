// `wf signoffs`: the questions this branch still waits on, so no merge is
// proposed past one (W-12). In the open questions log, each row under the
// branch's chunk's heading waits on the role in its Needs cell until it is
// resolved and moved out. A row under another chunk waits on that chunk's
// merge, so it is listed and holds none here; a row under "Not tied to a chunk
// yet" blocks no chunk, so no merge. The branch's chunk is the one named with
// --chunk, as `wf done chunk <id>` does, or the one whose Ref the pull
// request's title or the branch carries; with none known, every chunk's rows
// count, and the output says why. In the pull request's body, a question is a line
// `- [ ] needs <role>: <question>`, ticked `- [x]` once it is answered. In a
// solo project the driver holds every role, so nothing is ever waiting.
//
// A repository admin may merge past open questions with
// `wf signoffs --bypass "<reason>"`, which writes a line into the pull
// request's body:
//
//   - [x] bypassed by @handle on 2026-11-10: <reason> (Q-012, Q-013)
//
// Anyone can edit a body, so a line counts only while its handle is one of
// `people` and gh says that person is an admin of the repository now. With no
// gh, or no sign-in, no line counts. A line covers only the Q-IDs it names, so
// a question raised after it blocks again.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { words } from "../../docs/lib/table.mjs";
import { CHUNK_ID, laneOf } from "../../docs/lib/lanes.mjs";
import { blockingRows } from "../../docs/lib/logs/questions.mjs";
import { chosenChunk, chunkRow } from "./tracks.mjs";
import { lf, readText } from "../../config/lib/config.mjs";
import { spawnProgram } from "../../../shared/shell.mjs";

export const PR_BODY = "the pull request";

const NEEDS = /^\s*[-*]\s+\[( |x|X)\]\s+needs\s+([a-z][a-z-]*(?::[a-z-]+)?)\s*:\s*(.+)$/;
const BYPASS = /^\s*[-*]\s+\[[xX]\]\s+bypassed by @([A-Za-z0-9-]+) on (\d{4}-\d{2}-\d{2}): (.+) \((Q-\d{3,}(?:, Q-\d{3,})*)\)\s*$/;

/** gh run in the project, as { status, stdout, error }. */
export const runGh = (root) => (args) => spawnProgram("gh", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

/** The chunk a question log heading names, such as CH-03 for "CH-03: Risk register". */
const headingChunk = (heading) => String(heading).split(":")[0].trim();

/** Whether a row under chunk `a` waits on branch chunk `b`: the same chunk, or a lane of it, either way. */
const sameChunk = (a, b) => a.toLowerCase() === b.toLowerCase() || [laneOf(a)?.base, laneOf(b)?.base].some((base, i) => base && base.toLowerCase() === [b, a][i].toLowerCase());

/** The chunk question rows in a text, each with its role, question, Q-ID, and chunk. */
const chunkRows = (text, source) => blockingRows(text).map((row) => ({ id: row.id, role: row.role, question: `${row.id} ${row.question} (${row.heading})`, chunk: headingChunk(row.heading), source }));

/**
 * The open `needs` lines and chunk question rows in a text, each with its
 * role, question, and Q-ID when it is a row: with `chunk`, only the rows
 * under that chunk; with none, every chunk's.
 */
export function openNeeds(text, source, chunk = null) {
  // A body edited on github.com comes back with \r\n, which would hide every needs line.
  const lines = lf(String(text ?? ""))
    .split("\n")
    .map((line) => line.match(NEEDS))
    .filter((match) => match && match[1] === " ")
    .map((match) => ({ id: null, role: match[2], question: match[3].trim(), source }));
  const rows = chunkRows(text, source).filter((row) => !chunk || sameChunk(row.chunk, chunk));
  return [...lines, ...rows];
}

/** The chunk question rows under another chunk than `chunk`: they wait on that chunk's merge, not this branch's. */
export function otherChunks(text, source, chunk) {
  return chunk ? chunkRows(text, source).filter((row) => !sameChunk(row.chunk, chunk)) : [];
}

/** The bypass lines in a pull request's body, each { handle, date, reason, ids }. */
export function bypassLines(body) {
  return String(body ?? "")
    .split("\n")
    .map((line) => line.match(BYPASS))
    .filter(Boolean)
    .map((match) => ({ handle: match[1], date: match[2], reason: match[3].trim(), ids: match[4].split(", ") }));
}

/** Whether gh says `handle` is an admin of this repository now; false with no gh, no sign-in, or no answer. */
export function isAdmin(gh, handle) {
  const out = gh(["api", `repos/{owner}/{repo}/collaborators/${handle}/permission`, "-q", ".permission"]);
  return !out.error && out.status === 0 && out.stdout.trim() === "admin";
}

/** Whether `handle` is one of the project's people, ignoring case as GitHub does. */
const knownHandle = (config, handle) => (config.people ?? []).some((person) => person.handle && person.handle.toLowerCase() === handle.toLowerCase());

/** Why a bypass line does not count, or null when it does. */
export function bypassProblem(config, gh, line) {
  if (!knownHandle(config, line.handle)) return `@${line.handle} is not one of the project's people`;
  if (!isAdmin(gh, line.handle)) return `gh does not confirm @${line.handle} is a repository admin now (no gh, no sign-in, or not an admin)`;
  return null;
}

const holderNames = (config, role) =>
  (config.people ?? []).filter((person) => (person.roles ?? []).some((held) => held === role || role.startsWith(`${held}:`) || held.startsWith(`${role}:`))).map((person) => person.name);

/**
 * The lines to print and the exit code, for the texts that may hold needs.
 * Bypass lines are read only from the pull request's body, and each is
 * checked with gh when there is an open question it could cover.
 */
export function signoffs(config, texts, io = {}) {
  if (config.team === "solo") return { lines: ["Solo: the one person holds every role, so nothing waits on a sign-off."], code: 0 };
  const chunk = io.chunk ?? null;
  const open = texts.flatMap(([source, text]) => openNeeds(text, source, chunk));
  // The other chunks' questions are said, so no one takes them for answered, and hold no merge here.
  const later = texts.flatMap(([source, text]) => otherChunks(text, source, chunk)).map((row) => `${row.source}: waits on ${row.chunk}, not ${chunk}: needs ${row.role}: ${row.question}`);
  // With the branch's chunk unknown, every chunk's question holds the merge, and the reason is said once there is one.
  const unknown = !chunk && io.why && open.some((need) => need.id) ? [`Every chunk's questions count: ${io.why}.`] : [];
  if (open.length === 0) return { lines: [...later, "No open sign-offs."], code: 0 };
  const body = texts.find(([source]) => source === PR_BODY)?.[1] ?? "";
  const bypasses = bypassLines(body);
  const out = [];
  const covered = new Map();
  const openIds = new Set(open.map((need) => need.id).filter(Boolean));
  if (bypasses.length) {
    const gh = io.gh ?? runGh(io.root ?? process.cwd());
    for (const line of bypasses) {
      const problem = bypassProblem(config, gh, line);
      if (problem) {
        out.push(`${PR_BODY}: a bypass for ${line.ids.join(", ")} does not count: ${problem}`);
        continue;
      }
      for (const id of line.ids) if (openIds.has(id)) covered.set(id, line);
      const stale = line.ids.filter((id) => !openIds.has(id));
      if (stale.length) out.push(`${PR_BODY}: the bypass by @${line.handle} names ${stale.join(", ")}, which no chunk waits on`);
    }
  }
  const blocking = [];
  for (const need of open) {
    const by = need.id && covered.get(need.id);
    const line = `${need.source}: needs ${need.role} (${holderNames(config, need.role).join(", ") || "nobody holds it"}): ${need.question}`;
    if (by) out.push(`BYPASSED by @${by.handle} on ${by.date} (${by.reason}): ${line.replace(/^[^:]+: /, "")}`);
    else blocking.push(line);
  }
  if (!blocking.length) return { lines: [...later, ...out, `No open sign-offs; ${covered.size} bypassed.`], code: 0 };
  return { lines: [...unknown, ...blocking, ...out, ...later, `${blocking.length} open: no merge until each is answered, and resolved or ticked.`], code: 1 };
}

/**
 * `wf signoffs --bypass "<reason>"`: the line to add to the pull request's
 * body for every open chunk question, after checking the signed-in gh user is
 * one of the people and a repository admin. Throws with the reason when not.
 */
export function bypassLine(config, texts, reason, date, gh, chunk = null) {
  const count = words(reason);
  if (!count) throw new Error("a bypass needs a reason");
  if (count > config.docs.cellWords) throw new Error(`the reason has ${count} words; keep it to ${config.docs.cellWords}`);
  if (/[()\n]/.test(reason)) throw new Error("the reason has no brackets or line breaks");
  const ids = [...new Set(texts.flatMap(([source, text]) => openNeeds(text, source, chunk)).map((need) => need.id).filter(Boolean))];
  if (!ids.length) throw new Error("no open chunk question to bypass; a `- [ ] needs` line in the body is ticked, not bypassed");
  const who = gh(["api", "user", "-q", ".login"]);
  if (who.error || who.status !== 0 || !who.stdout.trim()) throw new Error("gh is not installed or not signed in, so no admin can be confirmed");
  const handle = who.stdout.trim();
  const problem = bypassProblem(config, gh, { handle });
  if (problem) throw new Error(problem);
  return `- [x] bypassed by @${handle} on ${date}: ${reason.trim()} (${ids.join(", ")})`;
}

/**
 * The branch's chunk for its sign-offs: { chunk } from --chunk or the Ref in
 * the pull request's title or the branch, or { chunk: null, why } when none
 * is known, or { problem } for a --chunk that names no chunk of the build
 * order, or another chunk than the branch carries: a name that matched no
 * heading would let every question through.
 */
export function branchChunk(root, config, named, title, io = {}) {
  const read = io.read ?? ((path) => (existsSync(join(root, path)) ? lf(readFileSync(join(root, path), "utf8")) : ""));
  let own;
  try {
    own = chosenChunk(root, config, "chunk", undefined, { prTitle: () => title ?? "", read, ...io });
  } catch (err) {
    own = { problem: err.message };
  }
  if (named) {
    let found;
    try {
      found = chosenChunk(root, config, "chunk", named, { read, ...io });
    } catch (err) {
      found = { problem: err.message };
    }
    if (found.problem) return { problem: found.problem };
    const chunk = found.chunk;
    if (!CHUNK_ID.test(chunk) || !chunkRow([read(config.buildOrder.file), read(config.buildOrder.done)], chunk)) return { problem: `no chunk ${chunk} in ${config.buildOrder.file} or ${config.buildOrder.done}; name a chunk by its id, such as CH-05, as its row has it` };
    if (own.chunk && own.chunk !== chunk) return { problem: `the branch carries ${own.chunk}, not ${chunk}; run it without --chunk, or name ${own.chunk}` };
    return { chunk };
  }
  if (own.chunk) return { chunk: own.chunk };
  return { chunk: null, why: own.problem ?? (config.buildOrder?.ref ? "neither the pull request's title nor the branch carries a chunk's Ref; name it with --chunk <id>" : "buildOrder.ref is not set, so no branch names its chunk; name it with --chunk <id>") };
}

/**
 * `wf signoffs [--chunk <id>] [--bypass "<reason>"]`: read the open
 * questions log and the branch's pull request body, add an admin's bypass
 * line to the body when asked, then print what still waits on the branch's
 * chunk. Returns the exit code.
 */
export function runSignoffs(root, config, argv, today) {
  const at = argv.indexOf("--chunk");
  if (at !== -1 && !argv[at + 1]) {
    console.log('Usage: wf signoffs [--chunk <id>] [--bypass "<reason>"]');
    return 2;
  }
  const named = at === -1 ? null : argv[at + 1];
  const args = at === -1 ? argv : argv.filter((_, i) => i !== at && i !== at + 1);
  const texts = [];
  const log = join(root, config.logs.openQuestions);
  // No open questions log yet is no question.
  if (existsSync(log)) texts.push([config.logs.openQuestions, readText(log)]);
  // The branch's pull request, its body and its title, when there is one and gh can read it.
  const gh = runGh(root);
  const read = gh(["pr", "view", "--json", "body,title"]);
  // No pull request for this branch, or no gh, is no body.
  let pr = null;
  try {
    pr = read.status === 0 ? JSON.parse(read.stdout) : null;
  } catch {
    pr = null;
  }
  const body = pr ? String(pr.body ?? "") : null;
  if (body !== null) texts.push([PR_BODY, body]);
  const { chunk = null, why, problem } = branchChunk(root, config, named, pr?.title);
  if (problem) {
    console.log(`wf signoffs: ${problem}`);
    return 2;
  }
  if (args[0] === "--bypass") {
    if (args.length !== 2) {
      console.log('Usage: wf signoffs [--chunk <id>] --bypass "<reason>"   (a repository admin only)');
      return 2;
    }
    if (body === null) throw new Error("no pull request for this branch, or no gh; open the pull request first");
    const line = bypassLine(config, texts, args[1], today, gh, chunk);
    const fresh = `${body.replace(/\s+$/, "")}\n\n${line}\n`;
    const edit = spawnProgram("gh", ["pr", "edit", "--body-file", "-"], { cwd: root, input: fresh, encoding: "utf8" });
    if (edit.status !== 0) throw new Error(`gh pr edit failed: ${(edit.stderr || edit.error?.message || "").trim()}`);
    console.log(`Added to the pull request's body: ${line}`);
    texts.splice(texts.findIndex(([source]) => source === PR_BODY), 1, [PR_BODY, fresh]);
  }
  const { lines, code } = signoffs(config, texts, { gh, chunk, why });
  for (const line of lines) console.log(line);
  return code;
}

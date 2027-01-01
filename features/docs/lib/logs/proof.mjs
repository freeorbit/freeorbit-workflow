// A chunk's proof file, `<logs.proof>/<chunk>.md`: how each acceptance line of its stories was proven, which `wf done
// chunk` writes once every gate passed, and the walks the owner signed off on the sign-off page, which `wf ask record`
// keeps in their own part so a rewrite of the rest never loses them; and, in a part of its own too, the full check's
// bypass, when an admin gave one; the sentence the client reads for each line a test proved, written by hand; the day
// `wf proof` wrote it, for a chunk already done; and the
// live checks, each a dated try of the real thing with the doc that records it, written by hand too. A lane
// has a file of its own, so lanes built in parallel never write the same file. This file owns the shape; features/proof
// writes the sentences' rows and the live checks' stamps, the tracks the bypass, and the ask pages the walks. The proof is
// testdata's while an area has a test-data spec; with none, or with testdata off, features/proof writes it, and the lines
// no test shows have their By in a part here, written by hand, where a spec has a table for them.

import { createHash } from "node:crypto";
import { posix } from "node:path";

import { ACCEPTANCE_ID } from "../ids/ids.mjs";
import { CHUNK_ID } from "../lanes.mjs";

const WALKS = "Walks";
const BYPASSED = "Bypassed";
/** The part that says the proof was written by `wf proof`, once the chunk was done, and not by its chunk end. */
const LATER = "Written later";
const SENTENCES = "Client sentences";
const SENTENCE_HEAD = "| Line | Sentence | Stamp |";
const LIVE = "Live checks";
/** The part for what shows a line no test does, where no test-data spec has a table for it: `| Line | By |`, typed by hand. */
export const BY_HAND = "Lines no test shows";
export const LIVE_HEAD = "| Line | What happened | Where | Date | Source | Stamp |\n| --- | --- | --- | --- | --- | --- |";
const WALK_HEAD = "| Line | Chunk | Verdict | Who | Date | Note |";

/** The proof file of a chunk or a lane, under logs.proof; a name that is no chunk's id is refused, so no path can leave the folder. */
export function proofPath(config, chunk) {
  if (!CHUNK_ID.test(String(chunk ?? ""))) throw new Error(`${JSON.stringify(String(chunk ?? "").slice(0, 40))} is not a chunk's id, such as CH-12 or CH-12-fe`);
  return `${config.logs.proof}/${chunk}.md`;
}

/**
 * A cell's text: one line, cut to `max` characters, its pipes escaped, and the Markdown that would render
 * as something else made plain, so a note shows as written wherever the file is read: < and > as entities,
 * brackets as parentheses, backticks as quotes. Plain the same way twice, so a rewrite changes nothing.
 */
export const cell = (text, max = 200) => {
  const flat = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\[/g, "(")
    .replace(/\]/g, ")")
    .replace(/`/g, "'");
  return (flat.length > max ? `${flat.slice(0, max - 1)}…` : flat).replace(/(?<!\\)\|/g, "\\|");
};

const unescape = (text) => text.replace(/\\\|/g, "|");

/** The file's parts, by their `## ` heading, in order: [heading, body] each, the text before the first as heading "". */
function parts(text) {
  const out = [["", ""]];
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const heading = line.match(/^## (.+)$/)?.[1];
    if (heading) out.push([heading.trim(), ""]);
    else out[out.length - 1][1] += `${line}\n`;
  }
  return out;
}

/** The file's opening words; `bypassed` when the full check was, so they never say every gate passed over a bypass, `later` when no chunk end wrote it as it is, `written` false while the chunk's own part is still to come, as with sentences or walks kept first, and `sentences` when it holds the client's. */
const intro = (chunk, { written, bypassed, later, sentences }) => `# Proof of ${chunk}

${written ? "How each acceptance line of the chunk's stories was proven." : "How each acceptance line of the chunk's stories was proven is not written here yet."} ${later ? "It was last written once the chunk was done, as below, and not by its chunk end" : `\`wf done chunk\` writes it once every gate ${bypassed ? "but the project's full check passed, which was bypassed as below" : "passed"}`}; the squash that adds it is its commit. The walks are the owner's, from the sign-off page, kept by \`wf ask record\`.${sentences ? "\n\nThe sentences are written by hand from the tests named here, in plain words for whoever did not read them: read each beside its tests before the merge." : ""}
`;

/**
 * The file put back together: its title, the proof, when it was written later, the lines no test shows, the client's sentences, the full check's
 * bypass, the walks, the live checks, then any part this version does not know, so a newer kit's part is never lost to a
 * rewrite.
 */
function joined(chunk, list) {
  const known = [chunk, LATER, BY_HAND, SENTENCES, BYPASSED, WALKS, LIVE];
  // A part there twice, as a merge that kept both sides leaves it, keeps both its texts under one heading.
  const whole = (name) => list.filter(([heading]) => heading === name).map(([, text]) => text.trim());
  const body = [...known.filter((name) => whole(name).length).map((name) => [name, whole(name).join("\n\n")]), ...list.filter(([heading]) => heading && !known.includes(heading))];
  const has = (name) => body.some(([heading]) => heading === name);
  return [intro(chunk, { written: has(chunk), bypassed: has(BYPASSED), later: has(LATER), sentences: has(SENTENCES) }), ...body.map(([heading, text]) => `## ${heading}\n\n${text.trim()}\n`)].join("\n");
}

/**
 * The text with `chunk`'s proof as `markdown`, its other parts kept. `later` is the day `wf proof` writes it for a chunk
 * already done; null, as at a chunk end, takes that note out; and undefined leaves it as it is.
 */
export function withPart(text, chunk, markdown, { later } = {}) {
  const rest = parts(text).filter(([heading]) => heading !== chunk && (later === undefined || heading !== LATER));
  const note = later ? [[LATER, `On ${later}, by \`wf proof\`, from the tests and the sign-offs as they were that day. No gate was run for it.`]] : [];
  return joined(chunk, [...rest, [chunk, markdown], ...note]);
}

/** The day the proof was written later, as its note says, words for none when a note typed by hand names none, or "" when a chunk end wrote it. */
function laterOn(list) {
  const note = list.find(([heading]) => heading === LATER)?.[1];
  return note === undefined ? "" : (note.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] ?? "a day it does not say");
}

/** Whether a file still holds a merge conflict's markers, so nothing is written over either side. */
export const conflicted = (text) => /^(<{7}|>{7}) /m.test(text);

/** What the file has under `chunk`'s own heading, as written. */
export const partOf = (text, chunk) => parts(text).find(([heading]) => heading === chunk)?.[1] ?? "";

/**
 * A proof file's text for doc:check to read, line for line, with the By of each row of `chunk`'s own part left out: a command
 * wrote it there from a test's name, a path, or a note, so a date or an ID in it is no claim of the doc's.
 */
export function withoutBys(text, chunk) {
  let own = false;
  return String(text ?? "").split("\n").map((line) => {
    if (/^## /.test(line)) own = line.slice(3).trim() === chunk;
    return own && line.startsWith("|") ? `${line.split(/(?<!\\)\|/).slice(0, 3).join("|")}|` : line;
  }).join("\n");
}

/** A table row's cells, its escaped pipes put back. */
const cellsOf = (line) => line.slice(1, line.endsWith("|") ? -1 : undefined).split(/(?<!\\)\|/).map((each) => unescape(each.trim()));

/** The rows of the part `chunk` heads, from parts(): Map of line ID to { how, by }. */
function proofRows(list, chunk) {
  const proof = new Map();
  for (const line of (list.find(([heading]) => heading === chunk)?.[1] ?? "").split("\n").filter((each) => /^\|/.test(each))) {
    const [id, how = "", by = ""] = cellsOf(line);
    if (ACCEPTANCE_ID.test(id)) proof.set(id, { how, by });
  }
  return proof;
}

/** The walks part's rows, from parts(): Map of line ID to { chunk, verdict, who, date, note }. */
function walkRows(list) {
  const walks = new Map();
  for (const line of (list.find(([heading]) => heading === WALKS)?.[1] ?? "").split("\n").filter((each) => /^\|/.test(each) && !/^\|\s*(Line|-+)\s*\|/.test(each))) {
    const cells = cellsOf(line);
    if (cells[0]) walks.set(cells[0], { chunk: cells[1] ?? "", verdict: cells[2] ?? "", who: cells[3] ?? "", date: cells[4] ?? "", note: cells[5] ?? "" });
  }
  return walks;
}

/** How `chunk`'s part says each acceptance line was proven: Map of line ID to { how, by }, as `wf done chunk` wrote them. */
export const readProof = (text, chunk) => proofRows(parts(text), chunk);

/** The walks the file holds: Map of line ID to { chunk, verdict, who, date, note }. */
export const readWalks = (text) => walkRows(parts(text));

/**
 * The By typed for each line no test shows, a later open chunk or `walk`: Map of line ID to it. Read with care, as any
 * part typed by hand: an indented row, backticks round a cell, and a line's row twice, where a blank By never hides one.
 */
export function readByHand(text) {
  const byHand = new Map();
  const typed = (cell = "") => cell.replace(/^`(.*)`$/, "$1").trim();
  const lines = parts(text).filter(([heading]) => heading === BY_HAND).flatMap(([, body]) => body.split("\n").map((line) => line.trim()));
  for (const [id, by] of lines.filter((line) => line.startsWith("|")).map((line) => cellsOf(line).map(typed))) if (ACCEPTANCE_ID.test(id) && by) byHand.set(id, by);
  return byHand;
}

/** The sentences part's rows, from parts(): Map of line ID to { sentence, stamp }, `sentence` as its cell holds it. */
function sentenceRows(list) {
  const sentences = new Map();
  // The part is typed in by hand, so it is read with care: every part of that name, an indented row, a pipe in the
  // sentence, a stamp left out, and a line's row twice, where a blank one never hides one with its words.
  const lines = list.filter(([heading]) => heading === SENTENCES).flatMap(([, text]) => text.split("\n").map((line) => line.trim()));
  for (const line of lines.filter((each) => each.startsWith("|"))) {
    const [id, ...rest] = cellsOf(line);
    if (!ACCEPTANCE_ID.test(id)) continue;
    const stamp = STAMP.test(rest.at(-1)) ? rest.pop() : "";
    if (!stamp && rest.length > 1 && !rest.at(-1)) rest.pop();
    const sentence = rest.join(" | ").trim();
    if (sentence || !sentences.has(id)) sentences.set(id, { sentence, stamp });
  }
  return sentences;
}

/** The client's sentences the file holds, one blank while it is still to write: Map of line ID to { sentence, stamp }. */
export const readSentences = (text) => sentenceRows(parts(text));

const hash = (text) => createHash("sha256").update(text).digest("hex").slice(0, 8);
const STAMP = /^[0-9a-f]{8}-[0-9a-f]{8}$/;

/** A sentence's stamp: a hash of its line's words, then one of `tests`, the text of what proves it (features/proof/lib/sentences.mjs). */
export const stampOf = (words, tests) => `${wordsStamp(words)}-${hash(tests)}`;

/** The first half of the stamp, which says whether a line still reads as it did when its sentence was written. */
export const wordsStamp = (words) => hash(String(words).replace(/\s+/g, " ").trim());

/** What a sentence starts with once its tests or its line changed, until a person or an agent reads it again. */
export const REREAD = "REREAD:";

/** A cell's text as it was written: the file keeps < and > as entities. */
export const asWritten = (text) => String(text ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

/** The text with `sentences`, Map of line ID to { sentence, stamp }, as its sentences part, in order of the line's ID; none takes the part out. */
export function withSentences(text, chunk, sentences) {
  const rest = parts(text).filter(([heading]) => heading !== SENTENCES);
  if (!sentences.size) return joined(chunk, rest);
  const rows = [...sentences].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })).map(([id, each]) => `| ${cell(id, 40)} | ${cell(each.sentence, 2000)} | ${cell(each.stamp, 20)} |`);
  return joined(chunk, [...rest, [SENTENCES, `${SENTENCE_HEAD}\n| --- | --- | --- |\n${rows.join("\n")}`]]);
}

/**
 * The live checks part's rows, from parts(), in order: [{ id, said, where, date, source, stamp, typed }], `source` a path
 * from the project's root with its heading's anchor. Typed by hand, so any line there but the table's head is a row,
 * `typed` as it stands: one with too few cells has `said` null, for the caller to name. A line may have several.
 */
function liveRows(list) {
  const lines = list.filter(([heading]) => heading === LIVE).flatMap(([, text]) => text.split("\n").map((line) => line.trim()));
  return lines.filter((line) => line && !/^[\s|:-]*$/.test(line) && !/^\|\s*Line\s*\|/.test(line)).map((typed) => {
    const [id, ...rest] = cellsOf(typed.startsWith("|") ? typed : `|${typed}`);
    // A stamp left out, or a dash for none, leaves the source last; a pipe in the words is part of them.
    const stamp = STAMP.test(rest.at(-1)) ? rest.pop() : "";
    if (!stamp && /^[-–—]*$/.test(rest.at(-1) ?? "x")) rest.pop();
    if (rest.length < 4) return { id, said: null, where: "", date: "", source: "", stamp, typed };
    const [where, date, source] = rest.splice(rest.length - 3);
    return { id, said: rest.join(" | "), where, date, source: source.replace(/^\[([^\]]*)\]\(.*\)$/, "$1").replace(/^`(.*)`$/, "$1"), stamp, typed };
  });
}

/** The live checks the file holds, in order. */
export const readLive = (text) => liveRows(parts(text));

/**
 * A live check's stamp: its line's words, then the row's own, so either changed is seen. Not its source: a doc may move,
 * and doc:check's links hold it then, so a Source typed over is the reviewer's to see. */
export const liveStamp = (words, { said, where, date }) => stampOf(words, [cell(said, 2000), where, date].join("\n"));

/**
 * The text with `live`, rows as readLive gives them, as its live checks part: each by its line and then its day, its
 * source a link, then those with `typed` still set, which are not right yet, word for word. None takes the part out.
 */
export function withLive(text, chunk, live, folder) {
  const rest = parts(text).filter(([heading]) => heading !== LIVE);
  if (!live.length) return joined(chunk, rest);
  const link = (source) => {
    const [path, at] = source.split("#");
    // Built here from a path alone, so nothing typed in the cell renders as a link of its own.
    const target = encodeURI(`${posix.relative(folder, path)}${at ? `#${at}` : ""}`).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29"));
    return `[${cell(source, 300)}](${target})`;
  };
  const order = (a, b) => a.id.localeCompare(b.id, "en", { numeric: true }) || a.date.localeCompare(b.date);
  const right = live.filter((each) => !each.typed).sort(order).map((each) => `| ${cell(each.id, 40)} | ${cell(each.said, 2000)} | ${cell(each.where, 20)} | ${cell(each.date, 20)} | ${link(each.source)} | ${cell(each.stamp, 20)} |`);
  const rows = [...right, ...live.filter((each) => each.typed).map((each) => each.typed)];
  return joined(chunk, [...rest, [LIVE, `${LIVE_HEAD}\n${rows.join("\n")}`]]);
}

/** All at once, the file split once, with whether the full check was bypassed, and by whom, and the day it was written later, if it was: { rows, walks, sentences, live, bypassed, bypasses, later }. */
export function readProofFile(text, chunk) {
  const list = parts(text);
  return { rows: proofRows(list, chunk), walks: walkRows(list), sentences: sentenceRows(list), live: liveRows(list), bypassed: bypassRows(list).length > 0, bypasses: bypassRows(list), later: laterOn(list) };
}

/** The bypassed part's rows, from parts(), in order: [{ who, date, reason }]. */
function bypassRows(list) {
  const lines = (list.find(([heading]) => heading === BYPASSED)?.[1] ?? "").split("\n").filter((each) => /^\| *full check *\|/.test(each));
  return lines.map(cellsOf).map(([, who = "", date = "", reason = ""]) => ({ who, date, reason }));
}

/**
 * The text with the full check's bypass, { who, date, reason }, or null when it passed, in place of any it had. With
 * `keep`, as in a follow-up to a chunk already merged, the earlier ones stay, and this one follows them. The same
 * person's same reason again keeps its first date, so a rerun changes nothing.
 */
export function withBypass(text, chunk, bypass, { keep = false } = {}) {
  const list = parts(text);
  const had = bypassRows(list);
  const same = bypass && had.find((each) => cell(each.who, 80) === cell(bypass.who, 80) && cell(each.reason, 600) === cell(bypass.reason, 600));
  const added = bypass ? [same ?? bypass] : [];
  const rows = keep ? [...had, ...(same ? [] : added)] : added;
  const rest = list.filter(([heading]) => heading !== BYPASSED);
  if (!rows.length) return joined(chunk, rest);
  const lines = rows.map((each) => `| full check | ${cell(each.who, 80)} | ${cell(each.date, 10)} | ${cell(each.reason, 600)} |`);
  return joined(chunk, [...rest, [BYPASSED, `| Check | Who | Date | Why |\n| --- | --- | --- | --- |\n${lines.join("\n")}`]]);
}

/** The text with `walks` added to its walks, each line's latest kept, in order of its ID. */
export function withWalks(text, chunk, walks) {
  const all = readWalks(text);
  for (const [id, walk] of walks) all.set(id, walk);
  const rows = [...all].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })).map(([id, w]) => `| ${cell(id, 40)} | ${cell(w.chunk, 40)} | ${cell(w.verdict, 20)} | ${cell(w.who, 80)} | ${cell(w.date, 10)} | ${cell(w.note)} |`);
  return joined(chunk, [...parts(text).filter(([heading]) => heading !== WALKS), [WALKS, `${WALK_HEAD}\n| --- | --- | --- | --- | --- | --- |\n${rows.join("\n")}`]]);
}

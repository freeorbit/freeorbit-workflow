// What the proof files of a project's chunks say of its acceptance lines, read together by the plain rules (rule.mjs): which
// file speaks for a line, each line's latest sign-off, the row that stands for it, and the lines one chunk left to another.
// The chunk end, doc:check, the evidence page, and the board all read them here, so each says the same of one line.

import { latestToday } from "../../../shared/dates.mjs";
import { listed } from "../../../shared/markdown.mjs";
import { CHUNK_ID, chunkId, laneOf } from "../../docs/lib/lanes.mjs";
import { isDay } from "../../docs/lib/logs/live.mjs";
import { proofPath, readByHand, readProofFile } from "../../docs/lib/logs/proof.mjs";
import { chunkRows, storiesIn } from "../../docs/lib/shape.mjs";

const storyOf = (line) => line.replace(/\.\d+$/, "");
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

/** Whether a proof row says a test proves the line, its own or a rule's. */
export const byTest = (row) => /^test(?: of |$)/i.test(row?.how ?? "");

/** The rule a proof row names, whose test shows its line, or "" when it names none. */
export const ruleOf = (row) => /^test of (\S+)$/i.exec(row?.how ?? "")?.[1] ?? "";

const KINDS = { walked: "person", walk: "walk", later: "later", objected: "objected", disputed: "disputed", "not checked": "low" };

/**
 * What a proof row says of its line, in one word: a `test` or a `person` shows it, it is left to a `walk` or to a `later`
 * chunk, it is `objected` to or `disputed`, it is `low` risk and was not checked, or `nothing` shows it. A row is taken at
 * its word, as the record of its chunk's end: no reader goes back to the test, or the sign-off, it was written from.
 */
export const rowKind = (row) => (byTest(row) ? "test" : (KINDS[String(row?.how ?? "").toLowerCase()] ?? "nothing"));

/** Whether a row says that its line is shown, by a test or by a person. */
export const showsIt = (row) => ["test", "person"].includes(rowKind(row));

/**
 * How a line stands, from its row and its latest sign-off as latestWalks gives it, in rowKind's words, or `misread` while a
 * sign-off of it cannot be read. An objection stands over any row, and a sign-off over any but a test's, an objection's
 * too, since it is the later word.
 */
export function standsAs(row, walk) {
  if (walk?.bad) return "misread";
  if (walk?.verdict === "object") return "objected";
  return walk?.verdict === "done" && !byTest(row) ? "person" : rowKind(row);
}

/**
 * The proof file of every chunk and lane in `texts`, the done list's and then the build order's, in order: [{ chunk,
 * stories, left, rows, walks, ... }], as readProofFile reads one. `left` is the lines it leaves to another chunk, a Map of
 * line ID to By: each row typed by hand, else its row of the proof that says `later`. A chunk only its lanes have rows for
 * comes before them, with its sign-offs alone, since a page for the whole chunk keeps them in the chunk's own file.
 */
export function proofFiles(config, texts, read) {
  const chunks = new Map();
  const add = (chunk, row, own) => {
    const each = chunks.get(chunk) ?? { stories: new Set(), own: false };
    for (const id of storiesIn(row.stories)) each.stories.add(id);
    chunks.set(chunk, { ...each, own: each.own || own });
  };
  for (const row of texts.flatMap(chunkRows)) {
    const chunk = chunkId(row.chunk);
    if (!CHUNK_ID.test(chunk)) continue;
    const base = laneOf(chunk)?.base;
    if (base) add(base, row, false);
    add(chunk, row, true);
  }
  return [...chunks].map(([chunk, { stories, own }]) => {
    const text = read(proofPath(config, chunk));
    const file = readProofFile(text, chunk);
    if (!own) return { ...file, chunk, stories, rows: new Map(), left: new Map() };
    const later = [...file.rows].filter(([, { how }]) => how.toLowerCase() === "later").map(([id, { by }]) => [id, by]);
    return { ...file, chunk, stories, left: new Map([...later, ...readByHand(text)]) };
  });
}

/** Whether a file speaks for a line, as a function of the two: its chunk builds the line's story, or the line was left to it, or to the chunk it is a lane of. */
export function speaking(files) {
  const left = new Set(files.flatMap((file) => [...file.left].map(([id, by]) => `${id} ${by.toLowerCase()}`)));
  // Once for each file: a board asks of every chunk's.
  const names = new Map(files.map(({ chunk }) => [chunk, namesOf(chunk)]));
  return ({ chunk, stories }, id) => stories.has(storyOf(id)) || names.get(chunk).some((each) => left.has(`${id} ${each}`));
}

/** The names a line is left to a chunk by, in lower case: its own, and for a lane its whole chunk's. */
const namesOf = (chunk) => [chunk, laneOf(chunk)?.base].filter(Boolean).map((each) => each.toLowerCase());

/** A kept walk with its verdict as `done` or `object`, or with `bad`, why it says neither, as one typed by hand, or merged badly, may not. */
function signOff(walk, today) {
  const verdict = { done: "done", object: "object", objected: "object" }[walk.verdict.toLowerCase()] ?? "";
  const bad = !verdict ? `has Verdict "${walk.verdict}", not done or object` : !isDay(walk.date) ? `has Date "${walk.date}", not a day such as 2026-12-31` : walk.date > today ? `is dated ${walk.date}, a day to come` : "";
  return bad ? { ...walk, verdict: "", bad } : { ...walk, verdict };
}

/**
 * The latest sign-off of each line, from every file that speaks for it, so a line signed off in one chunk is not asked
 * again in another: Map of line ID to { chunk, verdict, who, date, note }, `chunk` the one whose file holds it. The order of
 * two on one day, in two files, is not known, so an objection stands over a sign-off. One that cannot be read may be an
 * objection too, so it stands over any sign-off, with `bad` saying why and no verdict, and never over an objection.
 */
export function latestWalks(files) {
  const speaks = speaking(files);
  const today = latestToday();
  const latest = new Map();
  const misread = new Map();
  for (const file of files) for (const [id, kept] of file.walks) {
    if (!speaks(file, id)) continue;
    const walk = signOff(kept, today);
    if (walk.bad) {
      misread.set(id, { ...walk, chunk: file.chunk });
      continue;
    }
    const had = latest.get(id);
    if (!had || walk.date > had.date || (walk.date === had.date && (walk.verdict === "object" || had.verdict !== "object"))) latest.set(id, { ...walk, chunk: file.chunk });
  }
  for (const [id, walk] of misread) if (latest.get(id)?.verdict !== "object") latest.set(id, walk);
  return latest;
}

// How strongly a row leaves its line waiting: a walk the owner was asked for outlasts one left to a later chunk.
const WAITS = { walk: 2, later: 1 };

/** The row a line waits by once `at`, a file's row of it as { row, file }, is read after `had`: `at` itself, `had`, or none once the chunk it was left to shows nothing for it. */
function waitsBy(had, at) {
  const kind = rowKind(at.row);
  if (WAITS[kind]) return WAITS[kind] >= (WAITS[rowKind(had?.row)] ?? 0) ? at : had;
  const answered = had && !showsIt(at.row) && kind !== "objected" && rowKind(had.row) === "later" && namesOf(at.file.chunk).includes(had.row.by.toLowerCase());
  return answered ? undefined : had;
}

/**
 * The row that speaks for each line, `last`, and the last that names a test, `test`: Map of line ID to the two, each
 * { row, file }. It is the last file's, but one that shows nothing takes back no walk, nor a line left to another chunk:
 * the line still waits there.
 */
export function lineRows(files) {
  const speaks = speaking(files);
  const rows = new Map();
  for (const file of files) for (const [id, row] of file.rows) {
    if (!speaks(file, id)) continue;
    const had = rows.get(id);
    const at = { row, file };
    const waits = waitsBy(had?.waits, at);
    rows.set(id, { ...had, waits, last: showsIt(row) || rowKind(row) === "objected" ? at : (waits ?? at), ...(byTest(row) ? { test: at } : {}) });
  }
  return rows;
}

/**
 * The row that stands for a line no one signed off, from its entry in lineRows, as { row, file }, or undefined with none:
 * the one lineRows gives, unless that shows nothing while a test in the code now names the line, `named` in words or "". Lanes are built
 * side by side, so the one merged first may have closed before the other's test was there, and nothing has it run again.
 */
export function standing({ last, test } = {}, named) {
  if (!named || ["test", "person", "objected"].includes(rowKind(last?.row))) return last;
  return { row: { how: "test", by: named }, file: (test ?? last)?.file };
}

/**
 * The lines other chunks left to `chunk`, which its end is asked about whichever stories it builds: Map of line ID to the
 * chunks that left it. `open` holds the other chunks still open, and the chunk of each lane. One left to the chunk that
 * `chunk` is a lane of is its to answer once no other lane is open, unless another lane's file shows it, or left it to a walk
 * or to a chunk still open, which is asked about it then.
 */
export function leftTo(files, chunk, open) {
  const base = laneOf(chunk)?.base;
  const others = files.filter((file) => file.chunk !== chunk);
  const lanes = base ? others.filter((file) => laneOf(file.chunk)?.base === base) : [];
  const passedOn = (by = "") => [...open].some((each) => same(each, by));
  const answered = (id) => lanes.some(({ rows, left }) => showsIt(rows.get(id)) || rowKind(rows.get(id)) === "walk" || passedOn(left.get(id)));
  const left = new Map();
  for (const file of others) for (const [id, by] of file.left) {
    if (same(by, chunk) || (base && same(by, base) && !open.has(base) && !answered(id))) left.set(id, [...(left.get(id) ?? []), file.chunk]);
  }
  return left;
}

/** Why a chunk is asked about a line of a story it does not build, from the chunks leftTo names. */
export const leftBy = (chunks) => `left to this chunk by ${listed(chunks)}`;

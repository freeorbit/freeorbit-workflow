// What the chunk end, the evidence page, and wf testdata say of a chunk's acceptance lines by the plain rules, which hold
// while testdata is off or no area has a test-data spec (rule.mjs): the gate, by tracks.proof; the proof file written; how
// each line stands as the code is now; and the lines wf testdata trace --chunk prints.

import { fail, ok, skip, warn } from "../../../shared/checkresult.mjs";
import { CHUNK_ID } from "../../docs/lib/lanes.mjs";
import { BY_HAND, proofPath, readByHand, readProof } from "../../docs/lib/logs/proof.mjs";
import { testsCiting } from "./cites.mjs";
import { byTest, lineRows, rowKind, showsIt, standing } from "./files.mjs";
import { NO_LINES, proofPart, testsWords, writePart } from "./part.mjs";
import { chunkTrace } from "./trace.mjs";

const BEFORE = "it closed before its proof was written down";
const noRowOf = (chunk) => `no row in the build order or the done list names ${chunk}, so its stories are not known`;

/** The lines nothing shows, `gaps`, those someone objected to, and those with a sign-off that cannot be read, `misread`, apart, so each is named once. */
const apart = (unproven) => ({ gaps: unproven.filter((at) => !at.walk), objected: unproven.filter((at) => at.walk && !at.walk.bad), misread: unproven.filter((at) => at.walk?.bad) });

/** What is wrong with a line's sign-off that cannot be read, `walk` as latestWalks gives it. */
export const misreadOn = ({ id, walk }) => `the sign-off of ${id} in ${walk.chunk}'s file, which ${walk.bad}`;

/** Lines someone objected to, each { id, walk }, by the page that holds the objection: [{ ids, page }], `page` such as "CH-02's sign-off page", since signing off there is what settles one on the same day. */
export function objectedOn(objected) {
  const pages = new Map();
  for (const { id, walk } of objected) {
    const page = `${walk?.chunk ? `${walk.chunk}'s` : "the"} sign-off page`;
    pages.set(page, [...(pages.get(page) ?? []), id]);
  }
  return [...pages].map(([page, ids]) => ({ page, ids: ids.join(", ") }));
}

/** What a test must hold to show a line, for one or `many`: a list or a range that shortens its IDs holds only the first, so nobody takes one for the rest. */
const named = (id, many) => `write ${many ? "each" : "its"} ID whole in the name of the test that shows it, or in a comment there (of "${id} to ${Number(id.split(".").pop()) + 2}" only ${id} is read)`;

/** What is wrong with the lines still open, each { id, bad, walk } as the trace gives them, and what puts each right, in one sentence. Every line is named, however many, since this may be all a person sees of them. */
export function stillOpen(unproven, path, { followUp = false } = {}) {
  const { gaps, objected, misread } = apart(unproven);
  return [
    gaps.length && `nothing shows ${gaps.map((at) => (at.bad ? `${at.id} (${at.bad})` : at.id)).join(", ")}${followUp ? " any more" : ""}: ${named(gaps[0].id, gaps.length > 1)}, have the owner sign it off, or give it a row under "## ${BY_HAND}" in ${path}, with walk or a later open chunk`,
    objected.length && `someone objected to ${objectedOn(objected).map(({ ids, page }) => `${ids} on ${page}`).join(", and to ")}: settle it, then have it signed off again there, or for any chunk of its story on a later day`,
    misread.length && `put right ${misread.map(misreadOn).join(", and ")}: it may be an objection, so the line is not shown until then`,
  ].filter(Boolean).join("; ");
}

/**
 * The chunk end's gate, by tracks.proof: `warn` names each line nothing shows and holds nothing up, `fail` holds the
 * chunk, and `off` says nothing. A chunk with no acceptance line is skipped. So is a follow-up to a chunk whose file has
 * no rows. One with rows is held only for the lines the file says were shown and nothing shows any more; the others still
 * open are named, so it never passes as if they were shown, and hold nothing up. Those rows count there as the trace
 * says, so one written by a spec that is gone since still stands. `ctx` is the
 * project, `read` gives a file's text or "", and `traced` is the chunk's trace when the caller has it.
 */
export function gate(ctx, chunk, { read, followUp = false, traced = null }) {
  const mode = ctx.config.tracks.proof ?? "warn";
  if (mode === "off") return skip("tracks.proof is off");
  if (!chunk) return skip("no chunk named");
  const { found, noRow } = traced ?? chunkTrace(ctx, chunk, read, { followUp });
  // What cannot be told never passes a gate that holds.
  if (noRow) return (mode === "fail" ? fail : skip)(noRowOf(chunk));
  const path = proofPath(ctx.config, chunk);
  const had = readProof(read(path), chunk);
  if (followUp && !had.size) return skip(BEFORE);
  const lost = followUp ? lostOf(found, had) : found.unproven;
  const known = found.unproven.filter((at) => !lost.includes(at));
  const before = known.length ? `holding nothing up in a follow-up, ${stillOpen(known, path)}` : "";
  if (lost.length) return (mode === "fail" ? fail : warn)([stillOpen(lost, path, { followUp }), before].filter(Boolean).join("; "));
  if (before) return warn(before);
  return everyOf(found).length ? ok() : skip(NO_LINES);
}

/** The lines a chunk was closed with as shown, by its rows `had`, that nothing shows now, as the trace gives them. */
const lostOf = (found, had) => found.unproven.filter((at) => showsIt(had.get(at.id)));

/** Of a chunk closed on the base: the IDs its file says were shown, and nothing in the code or the sign-offs shows any more, as its follow-up's gate finds them, less those a sign-off speaks against. */
export function lostSince(ctx, chunk, read) {
  const had = readProof(read(proofPath(ctx.config, chunk)), chunk);
  const { found } = had.size ? chunkTrace(ctx, chunk, read, { followUp: true }) : {};
  return found ? lostOf(found, had).filter((at) => !at.walk).map((at) => at.id) : [];
}

/** Whether a line of the chunk still waits for the owner to try it by hand. The code is looked through only when a row leaves one to a walk, and not for a follow-up to a chunk whose file has no rows, as in gate. */
export function walksLeft(ctx, chunk, { read, followUp = false }) {
  const text = CHUNK_ID.test(chunk ?? "") ? read(proofPath(ctx.config, chunk)) : "";
  if (![...readByHand(text).values()].some((by) => /^walk$/i.test(by)) || (followUp && !readProof(text, chunk).size)) return false;
  return Boolean(chunkTrace(ctx, chunk, read, { followUp }).found?.walk.length);
}

/** Every acceptance line the trace sorted. */
const everyOf = (found) => [found.proven, found.walk, found.later, found.unproven].flat();

/**
 * Write the chunk's part of its proof file, once every gate passed, as a gate's result with `wrote`. Nothing is written
 * for a chunk with no acceptance line, nor for a follow-up to one whose file has no rows: what it was closed with is not known.
 * One with rows keeps those it was closed with that still stand. A chunk end passed its gates, a
 * follow-up's too, so a note that the proof was written later, with none run, goes.
 */
export function writeProof(ctx, chunk, { read, followUp = false }) {
  if (followUp && !readProof(read(proofPath(ctx.config, chunk)), chunk).size) return skip(BEFORE);
  const { markdown, noRow, none } = proofPart(ctx, chunk, read, { followUp });
  if (noRow) return skip(noRowOf(chunk));
  if (none) return skip(NO_LINES);
  try {
    const { wrote, note } = writePart(ctx.root, ctx.config, chunk, markdown, { later: null });
    return { ...ok(note), wrote };
  } catch (error) {
    return fail(`${chunk}'s proof is not written: ${error.message}`);
  }
}

/** How each acceptance line stands as the code and the sign-offs are now, whatever its file says: { rows, found }, as proofPart gives them, or null when no row names the chunk. */
export function liveRows(ctx, chunk, read) {
  const { rows, found } = proofPart(ctx, chunk, read);
  return rows ? { rows, found } : null;
}

/**
 * How each of `ids` stands for a chunk closed on the base, as its file says, Map of line ID to { how, by, file }: but for a line
 * the file says nothing shows, or leaves to a walk or to another chunk, which the test that names it now, or the file of
 * another chunk of its story, may show since (lineRows in files.mjs).
 * One signed off, in `walks`, needs neither. `files` are every chunk's (files.mjs). A chunk with no rows stays unknown. A
 * row from another chunk's file has it as `file`, for what that one says beside the row, such as a bypass.
 */
export function closedRows(ctx, chunk, { files, walks, ids }) {
  const rows = new Map(files.find((file) => file.chunk === chunk)?.rows);
  const wanting = ids.filter((id) => !walks.has(id) && !["test", "person", "objected"].includes(rowKind(rows.get(id))));
  if (!rows.size || !wanting.length) return rows;
  const told = lineRows(files);
  const cites = testsCiting(ctx, wanting, { any: true });
  for (const id of wanting) {
    const named = testsWords(cites.get(id));
    const found = standing(told.get(id), named);
    // A line that still waits for a walk does so in this file's own words.
    if (!found || (rowKind(found.row) === "walk" && rowKind(rows.get(id)) === "walk")) continue;
    const { how, by } = found.row;
    // The tests of now are said where there are any, else whose file it is from; a `later` By is an ID alone, to look up.
    const elsewhere = found.file?.chunk !== chunk && rowKind(found.row) !== "later";
    rows.set(id, { how, by: named && byTest(found.row) ? named : elsewhere ? `${by}, as ${found.file.chunk}'s file says` : by, ...(found.file && found.file.chunk !== chunk ? { file: found.file } : {}) });
  }
  return rows;
}

/** The chunk's acceptance lines as `wf testdata trace --chunk` prints them by the plain rules. `path` is its proof file. */
export function plainLines(found, path) {
  const ids = (list) => list.map((at) => at.id).join(", ");
  const { gaps, objected, misread } = apart(found.unproven);
  const walked = found.proven.filter((at) => at.walk);
  const kept = found.proven.filter((at) => at.kept);
  const left = everyOf(found).filter((at) => at.left).map((at) => at.id);
  const lines = [
    `${found.chunk}: ${everyOf(found).length} acceptance lines for its stories (${found.stories.join(", ") || "none"})${left.length ? ` and those left to it by another chunk (${left.join(", ")})` : ""}. No area has a test-data spec, so each counts the same, whatever its risk.`,
    `  shown by a test: ${found.proven.length - walked.length - kept.length}`,
  ];
  if (walked.length) lines.push(`  signed off by hand: ${walked.map((at) => `${at.id} (in ${at.walk.chunk})`).join(", ")}`);
  if (kept.length) lines.push(`  checked by hand, as its file says from when it was closed: ${ids(kept)}`);
  if (found.walk.length) lines.push(`  for the sign-off page, a walk by hand each: ${ids(found.walk)}`);
  if (found.later.length) lines.push(`  left to a later chunk: ${found.later.map((at) => `${at.id} (${at.by})`).join(", ")}`);
  if (objected.length) lines.push(`  objected to on the sign-off page, to settle and sign off again: ${objected.map((at) => `${at.id} (in ${at.walk.chunk})`).join(", ")}`);
  for (const at of misread) lines.push(`  to put right: ${misreadOn(at)}`);
  if (gaps.length) {
    lines.push(`  shown by nothing: ${gaps.length}`);
    for (const at of gaps) lines.push(`    ${at.id}  ${at.text.slice(0, 70)}${at.bad ? `  (${at.bad})` : ""}`);
    lines.push(`  For each: ${named(gaps[0].id, false)}; a new test only where none does, never one just to name it (CS-TEST).`);
    lines.push(`  Else have the owner sign it off, or give it a row under "## ${BY_HAND}" in ${path}, | Line | By |, with walk or a later open chunk.`);
  }
  return lines;
}

// `wf proof --chunk <id>` and `wf proof sentences --chunk <id>`, for every project, whatever features are on. Testdata's
// `wf testdata proof` and `wf testdata sentences` run the same code here, by the spec they read themselves.

import { localToday } from "../../../shared/dates.mjs";
import { insideReader } from "../../config/lib/config.mjs";
import { featuresOn } from "../../config/lib/switches.mjs";
import { CHUNK_ID } from "../../docs/lib/lanes.mjs";
import { partOf, proofPath } from "../../docs/lib/logs/proof.mjs";
import { findChunk } from "../../docs/lib/shape.mjs";
import { latestWalks, proofFiles, rowKind } from "./files.mjs";
import { NO_LINES, proofPart, writePart } from "./part.mjs";
import { closedRows } from "./plain.mjs";
import { chunkSentencesNow, noRowSaid, runSentences } from "./sentences.mjs";
import { specFor } from "./spec.mjs";

const USAGE = [
  "Usage: wf proof --chunk <id>             write down how each acceptance line of a chunk already done was shown",
  "       wf proof sentences --chunk <id>   the plain sentence for each line a test shows, kept in the chunk's proof file",
];

/** The chunk `args` name with --chunk, or null when they say anything else. */
export function chunkIn(args) {
  const [flag, chunk, ...more] = args;
  return flag === "--chunk" && !more.length && CHUNK_ID.test(chunk ?? "") ? chunk : null;
}

/**
 * Write a chunk's part of its proof file, outside its chunk end or, with `closing`, as its last step: { code, lines }, what
 * to print. Outside it, rows written or changed for a chunk already done have `today` in the file, and that no gate was
 * run, so nobody takes them for what its chunk end saw. `spec` is as the chunk trace takes it.
 */
export function writeChunkProof(ctx, chunk, { read, spec = null, closing = false }) {
  const path = proofPath(ctx.config, chunk);
  const done = Boolean(findChunk([read(ctx.config.buildOrder.done)], chunk));
  // A chunk already done keeps what it was closed with, as in a follow-up.
  const { markdown, noRow, none, found } = proofPart(ctx, chunk, read, { spec, followUp: done });
  if (noRow) return { code: 2, lines: [noRowSaid(chunk)] };
  if (none) return { code: 0, lines: [`${chunk}: ${NO_LINES}, so there is no proof to write.`] };
  const changed = partOf(read(path), chunk).trim() !== markdown.trim();
  const later = closing ? null : done && changed ? localToday() : undefined;
  try {
    return { code: 0, lines: [writePart(ctx.root, ctx.config, chunk, markdown, { later }).note], found };
  } catch (error) {
    return { code: 1, lines: [error.message] };
  }
}

/** The lines of a chunk's stories that nothing shows, and no other chunk's file answers for, as its evidence page has them. */
function openLines(ctx, chunk, found, read) {
  const ids = found.unproven.filter((at) => at.kind === "line").map((at) => at.id);
  if (!found.plain || !ids.length) return ids;
  const { file, done } = ctx.config.buildOrder;
  const files = proofFiles(ctx.config, [read(done), read(file)], read);
  const rows = closedRows(ctx, chunk, { files, walks: latestWalks(files), ids });
  return ids.filter((id) => ["nothing", "objected"].includes(rowKind(rows.get(id))));
}

/** `wf proof --chunk <id>`: only for a chunk already done, since the proof of an open one is its chunk end's to write. */
function runProof(ctx, args, { spec, read }, log) {
  const chunk = chunkIn(args);
  if (!chunk) {
    log(USAGE.join("\n"));
    return 2;
  }
  const { done, file } = ctx.config.buildOrder;
  if (!findChunk([read(done)], chunk) && findChunk([read(file)], chunk)) {
    log(`${chunk} is not done yet: npx wf done chunk ${chunk} writes its proof once every gate passes. How its lines stand now: npx wf evidence --chunk ${chunk}`);
    return 1;
  }
  const { code, lines, found } = writeChunkProof(ctx, chunk, { read, spec });
  for (const line of lines) log(line);
  if (!found) return code;
  const open = openLines(ctx, chunk, found, read);
  if (open.length) log(`Nothing shows ${open.join(", ")}, and the file says so. npx wf evidence --chunk ${chunk} says what would.`);
  if (chunkSentencesNow(ctx, chunk, { read, spec, closed: true })?.wanting.length) log(`Next, the plain sentence for each line a test shows: npx wf proof sentences --chunk ${chunk}`);
  return code;
}

/** `wf proof ...` for a project, `ctx`. */
export function runProofCommand(ctx, args) {
  const read = insideReader(ctx.root);
  const on = featuresOn(ctx.config, ctx.root);
  const { spec } = specFor(ctx.config, on, read);
  return args[0] === "sentences" ? runSentences(ctx, args.slice(1), { on, spec }) : runProof(ctx, args, { spec, read }, console.log);
}

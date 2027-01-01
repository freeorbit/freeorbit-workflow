// `wf testdata proof --chunk <id>`: the chunk's part of its proof file, how each acceptance line and accepted rule of
// its stories was proven, by its areas' specs, or by the plain rules while no area has one. `wf done chunk` runs it once
// every gate passed, through the feature's gates.mjs, and it can run alone. The part is made in features/proof/lib/part.mjs;
// the file's shape is docs/lib/logs/proof.mjs, which also keeps the walks `wf ask record` adds.

import { insideReader } from "../../config/lib/config.mjs";
import { CHUNK_ID } from "../../docs/lib/lanes.mjs";
import { findChunk } from "../../docs/lib/shape.mjs";
import * as part from "../../proof/lib/part.mjs";
import { specOf } from "./trace.mjs";

/** proofPart (features/proof/lib/part.mjs), by the areas' specs, or plainly when no area has one, which alone reads `followUp`. */
export const proofPart = (ctx, chunk, read, { followUp = false } = {}) => part.proofPart(ctx, chunk, read, { ...specOf(ctx.config, read), followUp });

/** `wf testdata proof --chunk <id>`: write the chunk's part of its proof file; 2 when no row names the chunk. */
export function runProof(root, ctx, args, log = console.log) {
  const at = args.indexOf("--chunk");
  const chunk = at === -1 ? null : args[at + 1];
  if (!chunk || args.length !== 2 || !CHUNK_ID.test(chunk)) {
    log("Usage: wf testdata proof --chunk <id>");
    return 2;
  }
  const read = insideReader(root);
  // A chunk already done keeps what it was closed with, as in a follow-up.
  const followUp = Boolean(findChunk([read(ctx.config.buildOrder.done)], chunk));
  const { markdown, noRow, none } = proofPart(ctx, chunk, read, { followUp });
  if (noRow) {
    log(`No row for ${chunk} in the build order or the done list; name it as the row does, such as CH-12 or 37d.`);
    return 2;
  }
  log(none ? `${chunk}: ${part.NO_LINES}, so there is no proof to write.` : part.writePart(root, ctx.config, chunk, markdown).note);
  return 0;
}

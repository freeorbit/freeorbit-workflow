// `wf testdata proof --chunk <id>`: the chunk's part of its proof file, how each acceptance line and accepted rule of
// its stories was proven, by its areas' specs, or by the plain rules while no area has one. `wf done chunk` runs it once
// every gate passed, through the feature's gates.mjs, and it can run alone. The part is made in features/proof/lib/part.mjs
// and written as `wf proof` writes it; the file's shape is docs/lib/logs/proof.mjs, which also keeps the walks
// `wf ask record` adds.

import { insideReader } from "../../config/lib/config.mjs";
import { chunkIn, writeChunkProof } from "../../proof/lib/cli.mjs";
import { specOf } from "./trace.mjs";

/** `wf testdata proof --chunk <id>`: write the chunk's part of its proof file; 2 when no row names the chunk. `wf done chunk` sets WF_CLOSING for it. */
export function runProof(root, ctx, args, log = console.log) {
  const chunk = chunkIn(args);
  if (!chunk) {
    log("Usage: wf testdata proof --chunk <id>");
    return 2;
  }
  const read = insideReader(root);
  const { code, lines } = writeChunkProof({ ...ctx, root }, chunk, { read, ...specOf(ctx.config, read), closing: process.env.WF_CLOSING === chunk });
  for (const line of lines) log(line);
  return code;
}

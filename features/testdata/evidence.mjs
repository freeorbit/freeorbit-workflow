// Test data's word on a chunk's evidence page, beside what its proof file says: the lines and rules the chunk end still holds
// as the code is now, and the sentences for the client still to write.

import { listed } from "../../shared/markdown.mjs";
import { sentenceLines } from "./lib/sentences.mjs";
import { chunkTrace } from "./lib/trace.mjs";

/** What is still held, as { none, todo }: `none` when the project has no test-data spec, so nothing is traced. */
export function evidence(ctx) {
  const { config, chunk, read, proofFile } = ctx;
  if (!config.areas.some((area) => area.docs && read(`${area.docs}/test-data/README.md`))) return { none: true, todo: [] };
  if (config.testdata.chunkChecks === "off") return { none: false, todo: [] };
  const { found, noRow } = chunkTrace(ctx, chunk, read);
  if (noRow) return { none: false, todo: [] };
  const { held } = sentenceLines(ctx, found, read(proofFile), { followUp: ctx.closed });
  // Of a done chunk, only what its proof file says was shown, and the code shows no more: a rule added since is another's.
  const shown = (id) => /^(?:test|walked)/.test(ctx.proof.rows.get(id)?.how ?? "");
  const unproven = found.unproven.map((each) => each.id).filter((id) => !ctx.closed || shown(id));
  return {
    none: false,
    todo: [
      ...(unproven.length ? [`Prove ${listed(unproven)}, which nothing in the code shows ${ctx.closed ? "any more" : "yet"}: npx wf testdata trace --chunk ${chunk}`] : []),
      ...(held ? [`Write or put right the client's sentences: npx wf testdata sentences --chunk ${chunk}`] : []),
    ],
  };
}

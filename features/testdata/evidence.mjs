// Test data's word on a chunk's evidence page, beside what its proof file says: the lines and rules the chunk end still holds
// as the code is now, and the sentences for the client still to write.

import { listed } from "../../shared/markdown.mjs";
import { hasSpec } from "../proof/lib/rule.mjs";
import { sentenceLines } from "../proof/lib/sentences.mjs";
import { chunkTrace } from "./lib/trace.mjs";

/** What is still held, as { todo }: nothing while the project has no test-data spec, since the page then reads each line itself. */
export function evidence(ctx) {
  const { config, chunk, read, proofFile } = ctx;
  if (!hasSpec(config, read)) return { todo: [] };
  if (config.testdata.chunkChecks === "off") return { todo: [] };
  const { found, noRow } = chunkTrace(ctx, chunk, read);
  if (noRow) return { todo: [] };
  const { held } = sentenceLines(ctx, found, read(proofFile), { followUp: ctx.closed });
  // Of a done chunk, only what its proof file says was shown, and the code shows no more: a rule added since is another's.
  const shown = (id) => /^(?:test|walked)/.test(ctx.proof.rows.get(id)?.how ?? "");
  const unproven = found.unproven.map((each) => each.id).filter((id) => !ctx.closed || shown(id));
  return {
    todo: [
      ...(unproven.length ? [`Prove ${listed(unproven)}, which nothing in the code shows ${ctx.closed ? "any more" : "yet"}: npx wf testdata trace --chunk ${chunk}`] : []),
      ...(held ? [`Write or put right the client's sentences: npx wf proof sentences --chunk ${chunk}`] : []),
    ],
  };
}

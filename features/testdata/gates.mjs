// The track gate test data adds: every acceptance line the chunk end holds is proven, with the
// sentence the client reads of it while the board shows one; and once every gate of
// `wf done chunk` passed, the chunk's proof file is written. The tracks find this file through the registry's hook(),
// while testdata is on.

import { fail, ok, passes, skip } from "../../shared/checkresult.mjs";
import { LOW_NOTE, SENTENCE_NOTE, UNPROVEN_NOTE } from "./lib/trace.mjs";


/** After `wf done chunk` passed: write the chunk's proof file, as { status, note, wrote }. */
export function afterDone(ctx) {
  if (ctx.track !== "chunk" || !ctx.chunk) return skip("not a chunk");
  if (!ctx.config.areas.some((area) => area.docs && ctx.read(`${area.docs}/test-data/README.md`))) return skip("no test-data spec in this project");
  const run = ctx.wf(["testdata", "proof", "--chunk", ctx.chunk]);
  const said = String(run.stdout ?? "").trim().split("\n").pop();
  return passes(run) ? { ...ok(said), wrote: /: wrote /.test(said) } : fail(`\`wf testdata proof --chunk ${ctx.chunk}\` could not write it: ${said || String(run.stderr ?? "").trim() || `exit ${run.status}`}`);
}

/** Each gate, by its name in a track's list: its label and its check of the tracks' context. */
export const gates = {
  checksProven: ["every acceptance line the chunk end holds (the high-risk ones, or all by testdata.chunkScope), and each product or safety rule, is proven, walked, left to a later chunk, or disputed, with its sentence for the client while the board shows one", (ctx) => {
    const mode = ctx.config.testdata?.chunkChecks ?? "fail";
    if (mode === "off") return skip("testdata.chunkChecks is off");
    if (!ctx.chunk) return skip("no chunk named");
    if (!ctx.config.areas.some((area) => area.docs && ctx.read(`${area.docs}/test-data/README.md`))) return skip("no test-data spec in this project");
    const run = ctx.wf(["testdata", "trace", "--chunk", ctx.chunk, ...(ctx.flags?.includes("--follow-up") ? ["--follow-up"] : [])]);
    // Low-risk lines no test cites pass, with their count carried into wf done for the sign-off page.
    const at = String(run.stdout ?? "").indexOf(LOW_NOTE);
    const low = at < 0 ? 0 : Number.parseInt(String(run.stdout).slice(at + LOW_NOTE.length), 10) || 0;
    const lowNote = low ? `${low} low-risk ${low === 1 ? "line has" : "lines have"} no test, not gated` : "";
    if (passes(run)) return ok(lowNote);
    // 1 is the answer, lines or rules proven by nothing; anything else means the trace could not say, which never passes.
    if (run.status !== 1) return fail(`\`wf testdata trace --chunk ${ctx.chunk}\` could not run: ${String(run.stdout || run.stderr || `exit ${run.status}`).trim().split("\n")[0]}`);
    const said = String(run.stdout ?? "");
    const sentences = said.includes(SENTENCE_NOTE);
    // The trace says which of the two it is, or both.
    const unproven = !sentences || said.includes(UNPROVEN_NOTE);
    const waits = [
      ...(unproven ? [`\`wf testdata trace --chunk ${ctx.chunk}\` lists acceptance lines or rules proven by nothing`] : []),
      ...(sentences ? [`\`wf testdata sentences --chunk ${ctx.chunk}\` lists sentences for the client still to write or read again, or live checks to put right`] : []),
    ].join("; ");
    if (mode === "warn") return ok(`testdata.chunkChecks is warn: ${waits}${lowNote ? `; ${lowNote}` : ""}`);
    return fail(`${waits}${unproven ? ": a test that cites each, a proof-table row with walk or a later chunk, or a dispute row" : ""}`);
  }],
};

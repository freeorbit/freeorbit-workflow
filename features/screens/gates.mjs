// The track gate the screens add: the chunk's frames pass the screen gate for this end of the chunk. The tracks find
// this file through the registry's hook().

import { fail, ok, passes, skip } from "../../shared/checkresult.mjs";

/** Each gate, by its name in a track's list: its label and its check of the tracks' context. */
export const gates = {
  screenGate: ["the chunk's frames pass the screen gate for this end of the chunk", (ctx) => {
    if (!ctx.config.screens.scope) return skip("no screen list in this project");
    if (!ctx.chunk) return skip("no chunk named");
    const args = ["screens", "--gate", ctx.chunk, ...(ctx.phase === "ready" ? ["--start"] : [])];
    return passes(ctx.wf(args)) ? ok() : fail(`\`wf ${args.join(" ")}\` lists frames`);
  }],
};

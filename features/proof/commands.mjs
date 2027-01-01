// The wf commands of the proof, always on: `wf proof --chunk <id>`, how each acceptance line of a chunk already done was
// shown, written down when its chunk end did not, and `wf proof sentences --chunk <id>`, the plain sentence for each line a
// test shows. bin/wf.mjs takes them in; each loads its code only when run.

import { project } from "../config/lib/config.mjs";

export const commands = {
  async proof(args) {
    const { runProofCommand } = await import("./lib/cli.mjs");
    return runProofCommand(project(), args);
  },
};

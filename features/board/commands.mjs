// The wf commands the board feature adds: `wf board <setup | plan | sync | feedback | drafts | reply>`,
// the client's board on monday.com. bin/wf.mjs takes them in; each loads its code only when run.

import { project } from "../../lib/config/config.mjs";

export const commands = {
  async board(args) {
    const { runBoard } = await import("./lib/index.mjs");
    const { switchedOff } = await import("../../lib/features.mjs");
    const current = project();
    // The refusal before every command answers first; this holds too, so nothing goes to the board whatever else fails.
    if (switchedOff(current.config, "board")) {
      console.log("wf board: features.board is off, so nothing goes to the board. Run npx wf github sync to remove the board-sync workflow.");
      return 1;
    }
    return runBoard(current, args);
  },
};

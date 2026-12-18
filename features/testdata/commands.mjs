// The wf commands the testdata feature adds: `wf testdata <step> <area> ...`, the
// project's test-data steps. bin/wf.mjs takes them in; each loads its code only when run.

import { projectRoot } from "../../lib/config/config.mjs";

export const commands = {
  async testdata(args) {
    const { runTestdataCommand } = await import("./lib/cli.mjs");
    return runTestdataCommand(projectRoot(), args);
  },
};

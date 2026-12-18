// The wf commands the release feature adds: `wf release <step> ...`, the project's
// release commands. bin/wf.mjs takes them in; each loads its code only when run.

import { loadConfig, projectRoot } from "../../lib/config/config.mjs";

export const commands = {
  async release([name, ...args]) {
    const { runRelease, STEPS } = await import("./lib/release.mjs");
    if (!name) {
      console.log(`Usage: wf release <${Object.keys(STEPS).join("|")}> [arguments]`);
      return 2;
    }
    const root = projectRoot();
    return runRelease(root, loadConfig(root), name, args);
  },
};

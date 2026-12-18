// The wf commands the screens feature adds: `wf screens <step> ...`, the screen check
// against the design frames. bin/wf.mjs takes them in; each loads its code only when run.

import { loadConfig, projectRoot } from "../../lib/config/config.mjs";

export const commands = {
  async screens(args) {
    const { screens } = await import("./lib/run.mjs");
    const root = projectRoot();
    return screens(root, loadConfig(root), args);
  },
};

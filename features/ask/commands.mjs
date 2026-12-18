// The wf commands of ask pages, always on: `wf ask`, an ask page built and its answers read;
// `wf view`, the ask-pages server; and `wf choose`, a choice page's spec for wf ask. bin/wf.mjs
// takes them in; each loads its code only when run.

import { loadConfig, projectRoot } from "../../lib/config/config.mjs";

export const commands = {
  async ask(args) {
    const { runAsk } = await import("./lib/index.mjs");
    return runAsk(args);
  },

  async view(args) {
    const { runView } = await import("./lib/view/command.mjs");
    return runView(args);
  },

  async choose(args) {
    const { choose } = await import("./lib/choose/index.mjs");
    const root = projectRoot();
    return choose(root, loadConfig(root), args);
  },
};

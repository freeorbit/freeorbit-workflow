// The wf command of the checks, always on: `wf check [--all | --slow] [--fresh] [--group <name>] [--list-groups]
// [--stream]`, the project's check steps, in groups, with each step's pass remembered. bin/wf.mjs takes it in, and it
// loads its code only when run.

import { loadConfig, projectRoot } from "../../lib/config/config.mjs";

export const commands = {
  async check(args) {
    const { runChecks, usageFor, withCI } = await import("./lib/checks.mjs");
    // Usage needs no project, so --help, or a flag wf check does not take, is answered anywhere.
    const usage = usageFor(args);
    if (usage) {
      console.log(usage.text);
      return usage.code;
    }
    const root = projectRoot();
    return runChecks(root, loadConfig(root), withCI(args));
  },
};

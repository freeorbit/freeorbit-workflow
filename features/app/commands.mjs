// The wf commands the app feature adds: `wf app`, the app driver; `wf try`, a branch's app
// opened to try by hand; and `wf disk`, the disk check before a build. bin/wf.mjs takes them
// in; each loads its code only when run.

import { loadConfig, projectRoot } from "../../lib/config/config.mjs";
import { strayArgs } from "../../shared/process.mjs";

export const commands = {
  async app(args) {
    const { runApp } = await import("./lib/driver.mjs");
    const root = projectRoot();
    return runApp(root, loadConfig(root), args);
  },

  async try(args) {
    const { runTry } = await import("./lib/try/index.mjs");
    const root = projectRoot();
    return runTry(root, loadConfig(root), args);
  },

  async disk(args) {
    const stray = strayArgs(args, (arg) => arg === "--dry-run" || /^\d+$/.test(arg), "wf disk [--dry-run] [GB]");
    if (stray) return stray;
    const { diskCheck } = await import("./lib/disk.mjs");
    const root = projectRoot();
    const dryRun = args.includes("--dry-run");
    const number = args.find((arg) => /^\d+$/.test(arg));
    const config = loadConfig(root);
    return diskCheck(root, config, { dryRun, minimum: number ? Number(number) : config.disk.minimumGb });
  },
};

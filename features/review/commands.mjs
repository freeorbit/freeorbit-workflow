// The wf commands the review feature adds: `wf scan`, the scans a code review reads, and
// `wf ledger`, its findings ledger. bin/wf.mjs takes them in; each loads its code only when run.

import { loadConfig, projectRoot } from "../config/lib/config.mjs";

export const commands = {
  async scan(args) {
    const { didNotRun, performanceLine, scan } = await import("./lib/review.mjs");
    const { languageLine } = await import("../docs/lib/languages.mjs");
    const [mode, since] = args;
    const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
    const performance = value("--performance");
    if (!["full", "diff"].includes(mode) || (mode === "diff" && (!since || since.startsWith("--"))) || (args.includes("--performance") && !["on", "off"].includes(performance))) {
      console.log("Usage: wf scan full | wf scan diff <since> [--light] [--performance on|off] [--verify | --no-verify]");
      return 2;
    }
    const root = projectRoot();
    const config = loadConfig(root);
    const result = await scan(root, config, { mode, since: mode === "diff" ? since : undefined, light: args.includes("--light"), performance });
    if (mode === "diff") console.log(`Scope: ${result.scope.length} files, in .cache/review-scan/scope.txt.${result.deps ? " A dependency file changed, so the deps scans ran." : ""}`);
    console.log(performanceLine(performance ? { ...config.review, performance: performance === "on" ? "always" : "off" } : config.review, result.performance));
    console.log(languageLine(config, result.languages));
    // The verify pass runs in the skill; the scan says whether this run asked for it, so the skill reads one line.
    const verify = args.includes("--verify") ? true : args.includes("--no-verify") ? false : config.review.verify;
    console.log(`Verify pass: ${verify ? "on" : "off"}${args.includes("--verify") || args.includes("--no-verify") ? ", asked for this run" : ", from review.verify"}.`);
    for (const [name, code] of result.ran) {
      const note = didNotRun(code) ? " DID NOT RUN: install or fix it before reviewing" : code ? " (read its output: non-zero often means found something)" : "";
      console.log(`  ${name}: exit ${code}${note}`);
    }
    return result.ran.some(([, code]) => didNotRun(code)) ? 1 : 0;
  },

  async ledger(args) {
    const { ledger } = await import("./lib/review.mjs");
    const root = projectRoot();
    return ledger(root, loadConfig(root), args);
  },
};

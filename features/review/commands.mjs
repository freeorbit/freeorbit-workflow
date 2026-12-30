// The wf commands the review feature adds: `wf scan`, the scans a code review reads,
// `wf ledger`, its findings ledger, and `wf review`, the pull request's review gate and comment and the ledger's summary
// page on GitHub. bin/wf.mjs takes them in; each loads its code only when run.

import { loadConfig, projectRoot } from "../config/lib/config.mjs";

const USAGE = "Usage: wf review check [--depth light|deep] [--base <commit>] | wf review comment --base <commit> [--post --pr <number>] | wf review summary [--post]";

/** `wf review comment`: the pull request's review comment, printed, or posted with --post. */
async function reviewCommentCommand(args) {
  const at = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const base = at("--base");
  const post = args.includes("--post");
  const pr = at("--pr");
  const expected = 2 + (post ? 3 : 0);
  if (!/^[0-9a-f]{7,40}$/.test(base ?? "") || args.length !== expected || (post && !/^[1-9]\d{0,9}$/.test(pr ?? ""))) {
    console.log(USAGE);
    return 2;
  }
  const { DEFAULTS } = await import("../config/lib/defaults.mjs");
  const { baseSettings } = await import("./lib/gate.mjs");
  const { runReviewComment } = await import("./lib/comment.mjs");
  const root = projectRoot();
  // Never the pull request's own config, whose ledger paths it could choose; the comment then says the gate fails.
  return runReviewComment(root, baseSettings(root, base) ?? DEFAULTS, { base, post, pr });
}

export const commands = {
  async scan(args) {
    const { depsLine, didNotRun, performanceLine, scan, scanFile, SCAN_DIR } = await import("./lib/scan.mjs");
    const { languageLine } = await import("./lib/languages.mjs");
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
    // The page the reviewer reads the ledger from, every file of it in one.
    const { writeSummary } = await import("./lib/summary.mjs");
    writeSummary(root, config);
    if (mode === "diff") console.log(`Scope: ${result.scope.length} files, in .cache/review-scan/scope.txt.${depsLine(result.deps, config.review.scans.deps, result.depsDiff)}`);
    console.log(performanceLine(performance ? { ...config.review, performance: performance === "on" ? "always" : "off" } : config.review, result.performance));
    console.log(languageLine(config, result.languages));
    // The verify pass runs in the skill; the scan says whether this run asked for it, so the skill reads one line.
    const verify = args.includes("--verify") ? true : args.includes("--no-verify") ? false : config.review.verify;
    console.log(`Verify pass: ${verify ? "on" : "off"}${args.includes("--verify") || args.includes("--no-verify") ? ", asked for this run" : ", from review.verify"}.`);
    for (const [name, code, last] of result.ran) {
      // A scan that failed with no file named for it may have crashed, or written under another name: its last error says which.
      const said = last ? `; its last error, with the rest in ${SCAN_DIR}/${scanFile(name)}.err: ${last}` : "";
      const found = " (read its output: non-zero often means found something)";
      const note = didNotRun(code) ? ` DID NOT RUN: install or fix it before reviewing${said}` : code ? (last ? `${found}. It left no file named for it, so it may have crashed${said}` : found) : "";
      console.log(`  ${name}: exit ${code}${note}`);
    }
    return result.ran.some(([, code]) => didNotRun(code)) ? 1 : 0;
  },

  async review(args) {
    if (args[0] === "comment") return reviewCommentCommand(args.slice(1));
    if (args[0] === "summary") {
      if (args.length > 2 || (args.length === 2 && args[1] !== "--post")) {
        console.log(USAGE);
        return 2;
      }
      const { runReviewSummary } = await import("./lib/summary.mjs");
      const root = projectRoot();
      return runReviewSummary(root, loadConfig(root), { post: args.includes("--post") });
    }
    // CI gives the pull request's base commit, whose config the gate's settings are read from.
    const flags = new Map();
    for (let at = 1; at < args.length; at += 2) flags.set(args[at], args[at + 1]);
    const bad = [...flags].some(([flag, value]) => !(flag === "--depth" ? ["light", "deep"].includes(value) : flag === "--base" && /^[0-9a-f]{7,40}$/.test(value ?? "")));
    if (args[0] !== "check" || args.length % 2 !== 1 || bad) {
      console.log(USAGE);
      return 2;
    }
    const { runReviewCheck } = await import("./lib/gate.mjs");
    const root = projectRoot();
    return runReviewCheck(root, loadConfig(root), console.log, { depth: flags.get("--depth"), base: flags.get("--base") });
  },

  async ledger(args) {
    const { ledger } = await import("./lib/ledgerrun.mjs");
    const root = projectRoot();
    return ledger(root, loadConfig(root), args);
  },
};

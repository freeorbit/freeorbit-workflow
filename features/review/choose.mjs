// The code review's choice page: light, deep, full, or defer, from the
// ledger's state and the changes since, with the performance and verify
// passes as options. The answer is the `wf scan` command the
// code-review-ledger skill starts from, or the deferral.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { git } from "../../shared/process.mjs";
import { plural } from "../../shared/words.mjs";
import { wholeState } from "./lib/ledger.mjs";
import { ledgerFiles, ownFiles } from "./lib/ledgerfiles.mjs";
import { filesFrom, hotPaths, inScope, performancePass } from "./lib/scan.mjs";
import { runStart } from "./lib/start.mjs";
import { unreadOnBase } from "./lib/unread.mjs";

const gitText = (root, args) => git(root, args, { quiet: true }).trim();
// The chunk-end depths that need a run, so the page offers no deferral.
const GATED = new Set(["light", "deep"]);

/** The ledger's state, one text's or all its files': the commit each line names, or null for none; the deferrals; and the light runs waiting. */
export function ledgerState(ledger, own) {
  const { last, deep, deferred, lightRuns } = wholeState(ledger, own);
  return { last: last?.commit ?? null, deep: deep?.commit ?? null, deferred, lightRuns };
}

/**
 * The run to recommend and why, by the skill's rule: full with no review yet,
 * deep when two or more light runs wait or the deep backlog has changes the
 * light one does not, else light.
 */
export function reviewAdvice({ last, lightRuns }) {
  if (!last) return { run: "full", why: "Nothing has been reviewed yet, so the first review reads every file." };
  if (lightRuns >= 2) return { run: "deep", why: `${lightRuns} light runs are waiting; a deep run reads whole files since the last deep run and clears them.` };
  return { run: "light", why: "A light run reads the diff since the last review, which is enough for one chunk's changes." };
}


/** This feature's `wf choose` point, which ask's choose command finds by the feature's id. */
export const point = { use: "The code review: light, deep, full, or defer, with the performance and verify passes.", spec: (root, config) => reviewSpec(root, config) };

/** The review's launch spec, from the project at `root`. */
export function reviewSpec(root, config) {
  const state = ledgerState(ledgerFiles(root, config), ownFiles(root, config));
  const head = gitText(root, ["rev-parse", "--short", "HEAD"]);
  const count = (since) => (since ? Number(gitText(root, ["rev-list", "--count", `${since}..HEAD`]) || 0) : Number(gitText(root, ["rev-list", "--count", "HEAD"]) || 0));
  const files = (start) => (start ? inScope(filesFrom(root, start), start.review.diffExclude, (p) => existsSync(join(root, p))) : []);
  // Where each run starts, which `wf scan diff` works out again when it runs.
  const starts = [true, false].map((light) => runStart(root, config, { light }));
  const problem = starts.find((start) => start?.problem)?.problem;
  const [lightFrom, deepFrom] = starts.map((start) => (start?.problem ? null : start));
  const lightFiles = files(lightFrom);
  const deepFiles = files(deepFrom);
  const unread = lightFrom ? (unreadOnBase(root, config, lightFrom)?.commits.length ?? 0) : 0;
  const hot = config.review.hotPaths && existsSync(join(root, config.review.hotPaths)) ? hotPaths(readFileSync(join(root, config.review.hotPaths), "utf8")) : [];
  const touched = performancePass("always", { mode: "diff", light: true, scope: lightFiles, paths: hot }).touched;
  const lightPerf = performancePass(config.review.performance, { mode: "diff", light: true, scope: lightFiles, paths: hot }).runs;
  const runs = [];
  if (lightFrom) {
    runs.push({ id: "light", label: "Light", why: `The diff since ${lightFrom.words}: ${plural(count(lightFrom.since), "commit")}, ${plural(lightFiles.length, "file")}`, cost: lightPerf ? "security, structure, and performance passes" : "security and structure passes", command: "npx wf scan diff --light" });
  }
  if (deepFrom) {
    runs.push({ id: "deep", label: "Deep", why: `Whole files changed since ${deepFrom.words}: ${plural(count(deepFrom.since), "commit")}, ${plural(deepFiles.length, "file")}${state.lightRuns ? `; clears ${plural(state.lightRuns, "light run")}` : ""}${unread ? `; reads ${plural(unread, "commit")} on ${config.design.base} no run has` : ""}`, cost: "every pass, on whole files", command: "npx wf scan diff" });
  }
  runs.push({ id: "full", label: "Full", why: "Every file in the project, with the full scans such as fuzzing", cost: "the longest", command: "npx wf scan full" });
  if (state.last && !GATED.has(config.review.gates?.chunk)) runs.push({ id: "defer", label: "Defer", why: `Reviews nothing now; the backlog keeps growing${state.deferred ? `, deferred ${plural(state.deferred, "time")} already` : ""}`, command: `npx wf ledger defer --at ${head}` });
  // review.gates.chunk "light" or "deep": the page offers that run and deeper ones, and no deferral.
  const light = runs.findIndex((run) => run.id === "light");
  if (config.review.gates?.chunk === "deep" && light !== -1) runs.splice(light, 1);
  const offered = new Set(runs.map((run) => run.id));
  const advised = reviewAdvice(state);
  const advice = offered.has(advised.run) ? advised : { run: (["light", "deep"].includes(advised.run) && config.review.gates?.chunk !== "deep" && offered.has("light")) ? "light" : offered.has("deep") ? "deep" : "full", why: config.review.gates?.chunk === "deep" ? "review.gates.chunk is deep, so the chunk end needs a deep or full run." : `A ${advised.run} run cannot start here: ${problem}` };
  const reviewing = runs.filter((run) => run.id !== "defer").map((run) => run.id);
  return {
    id: "review-run",
    title: "Code review: which run?",
    template: "launch",
    intro: "Pick a run for the code review. The command above Send is what the review starts from.",
    from: "developer",
    blocks: [
      { type: "questions" },
      {
        type: "stats",
        title: "Since the last review",
        items: [
          { label: "Last reviewed", value: state.last ?? "none", tone: state.last ? "info" : "warn" },
          { label: "Backlog", value: state.last && !lightFrom ? "unknown" : plural(count(lightFrom?.since), "commit"), tone: "info", note: state.last && !lightFrom ? "see why below" : plural(lightFiles.length, "file") },
          { label: "Light runs waiting", value: String(state.lightRuns), tone: state.lightRuns >= 2 ? "warn" : "info" },
          { label: "Deferred", value: String(state.deferred), tone: state.deferred ? "warn" : "ok" },
          { label: "Hot paths touched", value: String(touched.length), tone: touched.length ? "warn" : "ok", note: touched.slice(0, 3).join(", ") || (hot.length ? "none" : "no hot-paths doc") },
        ],
      },
    ],
    runs,
    recommended: advice.run,
    why: advice.why,
    modifiers: [
      {
        id: "performance",
        text: "The performance pass?",
        kind: "choice",
        runs: reviewing,
        options: [
          { id: "set", label: `As set (${config.review.performance})`, why: config.review.performance === "deep" ? "Deep and full runs, and a light run that touches a hot path" : config.review.performance === "always" ? "Every run" : "Never" },
          { id: "on", label: "Run it", why: "One more reviewer pass on the hot paths", flag: "--performance on" },
          { id: "off", label: "Skip it", why: "Security and structure only", flag: "--performance off" },
        ],
        recommended: "set",
        why: "The setting already runs it where a change can slow a hot path.",
      },
      {
        id: "verify",
        text: "A verify pass that tries to disprove each finding?",
        kind: "choice",
        runs: reviewing,
        options: [
          { id: "set", label: `As set (${config.review.verify ? "on" : "off"})`, why: "review.verify" },
          { id: "on", label: "On", why: "Another model reads every draft finding first", flag: "--verify" },
          { id: "off", label: "Off", why: "The drafts go to you as written", flag: "--no-verify" },
        ],
        recommended: "set",
        why: "Each finding already cites its evidence, and you decide each one.",
      },
    ],
  };
}

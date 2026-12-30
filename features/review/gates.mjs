// The track gates review adds, and the one question the screen review asks of it: whether the code review covers
// HEAD. The tracks and the screens find this file through the registry's hook(), while review is on.

import { existsSync } from "node:fs";
import path from "node:path";

import { fail, ok } from "../../shared/checkresult.mjs";
import { gateTexts, reviewCovers, reviewCoversHead, reviewedAfter, runCovers } from "./lib/gate.mjs";

/** Whether the code review covers HEAD in the project at `root`, as { covers, head }. */
export const coversHead = reviewCoversHead;

// What may follow the run's commit, as `wf review check` words it.
const AFTER = "or at a commit followed only by the ledger and what review.diffExclude leaves out, but no review.depFiles file, or, off this history, one whose tree differs from HEAD only there";

/** Each gate, by its name in a track's list: its label and its check of the tracks' context. */
export const gates = {
  // review.gates.chunk "choose" passes a run or a deferral; "light" a run of any depth; "deep" a deep or full run.
  // What may follow the run is what `wf review check` allows, by `reviewedAfter`; ctx.io.reviewedAfter stands in for it in a test.
  reviewed: ["the code review covers HEAD", (ctx) => {
    const depth = ctx.config.review?.gates?.chunk ?? "choose";
    const after = ctx.io.reviewedAfter ?? reviewedAfter(ctx.root, ctx.config);
    // Each branch's own file beside the shared ledger; a project with none yet has the shared one alone.
    const ledger = existsSync(path.join(ctx.root, ctx.config.logs.ledgerReviews)) ? gateTexts(ctx.root, ctx.config) : [ctx.read(ctx.config.logs.ledger)];
    if (depth === "light" || depth === "deep") {
      return runCovers(ledger, ctx.head(), depth, after).covers ? ok() : fail(`review.gates.chunk is ${depth}: run the code review${depth === "deep" ? ", a deep or full run," : ""} at HEAD, ${AFTER}; a deferral does not pass`);
    }
    return reviewCovers(ledger, ctx.head(), after) ? ok() : fail(`run or defer the code review at HEAD, ${AFTER}`);
  }],
};

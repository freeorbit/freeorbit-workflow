// The track gates review adds, and the one question the screen review asks of it: whether the code review covers
// HEAD. The tracks and the screens find this file through the registry's hook(), while review is on.

import { fail, ok } from "../../shared/checkresult.mjs";
import { ledgerFiles, ledgerOnlyAfter, reviewCovers, reviewCoversHead, runCovers } from "./lib/review.mjs";


/** Whether the code review covers HEAD in the project at `root`, as { covers, head }. */
export const coversHead = reviewCoversHead;

/** Each gate, by its name in a track's list: its label and its check of the tracks' context. */
export const gates = {
  // review.gates.chunk "choose" passes a run or a deferral; "light" a run of any depth; "deep" a deep or full run.
  reviewed: ["the code review covers HEAD", (ctx) => {
    const depth = ctx.config.review?.gates?.chunk ?? "choose";
    const after = ctx.io.ledgerOnlyAfter ?? ledgerOnlyAfter(ctx.root, ledgerFiles(ctx.config));
    const ledger = ctx.read(ctx.config.logs.ledger);
    if (depth === "light" || depth === "deep") {
      return runCovers(ledger, ctx.head(), depth, after).covers ? ok() : fail(`review.gates.chunk is ${depth}: run the code review${depth === "deep" ? ", a deep or full run," : ""} at HEAD, or at a commit followed only by ledger edits, or, off this history, one whose tree differs from HEAD only in the ledger; a deferral does not pass`);
    }
    return reviewCovers(ledger, ctx.head(), after) ? ok() : fail("run or defer the code review at HEAD, or at a commit followed only by ledger edits, or, off this history, one whose tree differs from HEAD only in the ledger");
  }],
};

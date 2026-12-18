// The track gates review adds, and the one question the screen review asks of it: whether the code review covers
// HEAD. The tracks and the screens find this file through the registry's hook(), while review is on.

import { ledgerFiles, ledgerOnlyAfter, reviewCovers, reviewCoversHead } from "./lib/review.mjs";

const ok = (note = "") => ({ status: "OK", note });
const fail = (note) => ({ status: "FAIL", note });

/** Whether the code review covers HEAD in the project at `root`, as { covers, head }. */
export const coversHead = reviewCoversHead;

/** Each gate, by its name in a track's list: its label and its check of the tracks' context. */
export const gates = {
  reviewed: ["the code review covers HEAD", (ctx) => (reviewCovers(ctx.read(ctx.config.logs.ledger), ctx.head(), ctx.ledgerOnlyAfter ?? ledgerOnlyAfter(ctx.root, ledgerFiles(ctx.config))) ? ok() : fail("run or defer the code review at HEAD, or at a commit followed only by ledger edits"))],
};

// What review adds to wf doctor: whether the review ledger is in its folder. The doctor finds this file through the
// registry's hook(), while review is on.

import { ledgerMoveLine, ledgerToMove } from "./lib/ledgerrun.mjs";

/** What to do to move the ledger files `wf ledger migrate` would move, or "" when they are in place. */
export const ledgerLine = (root, config) => ledgerMoveLine(ledgerToMove(root, config), config) ?? "";

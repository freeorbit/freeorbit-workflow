// What review adds to wf doctor: whether the review ledger is in its folder, which the doctor asks through the
// registry's hook() while review is on, and how many findings it holds open, which it asks through everyHook() while
// review is off, so a feature switched off does not leave findings behind unseen.

import { openFindings } from "./lib/ledger.mjs";
import { ledgerFiles } from "./lib/ledgerfiles.mjs";
import { ledgerMoveLine } from "./lib/ledgerrun.mjs";

/** What `wf ledger migrate` would do for a ledger in an older layout, or "" when it is in this one. */
export const ledgerLine = (root, config) => ledgerMoveLine(root, config);

/**
 * How many findings the ledger holds open, by the statuses ledger.py counts open: 0 with no ledger, or with one outside
 * the project, by its path or through a link, which is not read (SECURITY.md).
 */
export const openCount = (root, config) => openFindings(ledgerFiles(root, config)).length;

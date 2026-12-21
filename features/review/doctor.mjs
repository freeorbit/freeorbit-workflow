// What review adds to wf doctor: whether the review ledger is in its folder, which the doctor asks through the
// registry's hook() while review is on, and how many findings it holds open, which it asks through everyHook() while
// review is off, so a feature switched off does not leave findings behind unseen.

import { readFileSync } from "node:fs";
import path from "node:path";

import { below, realWithin } from "../../shared/files.mjs";
import { openFindings } from "./lib/ledger.mjs";
import { ledgerMoveLine, ledgerToMove } from "./lib/ledgerrun.mjs";

/** What to do to move the ledger files `wf ledger migrate` would move, or "" when they are in place. */
export const ledgerLine = (root, config) => ledgerMoveLine(ledgerToMove(root, config), config) ?? "";

/**
 * How many findings the ledger holds open, by the statuses ledger.py counts open: 0 with no ledger, or with one outside
 * the project, by its path or through a link, which is not read (SECURITY.md).
 */
export function openCount(root, config) {
  const file = path.resolve(root, String(config.logs.ledger ?? ""));
  const real = below(path.resolve(root), file) ? realWithin(root, file, { below: true }) : null;
  return real ? openFindings(readFileSync(real, "utf8")).length : 0;
}

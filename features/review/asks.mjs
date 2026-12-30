// What review gives ask pages: the review ledger's open findings, for a table
// block's ledger source, which finds this file through the registry's hook(),
// so it is empty while review is off.

import { openFindings as openIn } from "./lib/ledger.mjs";
import { ledgerFiles } from "./lib/ledgerfiles.mjs";

/** The open findings of every ledger file in the project at `root`, or null when it has none. */
export function openFindings(root, config) {
  const files = ledgerFiles(root, config);
  return files.length ? openIn(files) : null;
}

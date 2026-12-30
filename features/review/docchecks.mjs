// What review adds to doc:check and doc:facts: its threat model and hot-paths doc, drafted once an area is past Step 3,
// and where the review ledger stands. Both find this file through the registry's hook() while review is on.

import path from "node:path";

import { findingsOf, OPEN_STATUSES, stateLine, wholeState } from "./lib/ledger.mjs";
import { ownFiles } from "./lib/ledgerfiles.mjs";

export { threatModelProblems as problems } from "./lib/threatmodel.mjs";

/** The ledger's lines in doc:facts' status: its last runs, over every file of it, and how many findings wait for what. */
export function status({ config, root, tracked, files }) {
  const { ledger, ledgerReviews, ledgerClosed } = config.logs;
  const open = tracked.filter((file) => file === ledger || (path.posix.dirname(file) === ledgerReviews && file.endsWith(".md"))).map((file) => ({ path: file, text: files(file) }));
  const state = wholeState(open, root ? ownFiles(root, config) : undefined);
  const line = (found, name) => `  ${name}: ${open.length ? (found ? stateLine(found.text, name) : "none.") : "missing"}`;
  const statuses = findingsOf(open, tracked.includes(ledgerClosed) ? { path: ledgerClosed, text: files(ledgerClosed) } : null).map((row) => row.status);
  const count = (test) => statuses.filter(test).length;
  const proposed = count((each) => each === "proposed");
  const owner = config.people[0]?.name;
  return [
    line(state.last, "Last reviewed"),
    line(state.deep, "Deep reviewed"),
    `  Deferred: ${open.length ? (state.deferred ? `${state.deferred} times since` : "none.") : "missing"}`,
    `  Findings: ${count((each) => OPEN_STATUSES.has(each))} open, ${count((each) => each === "fixed")} fixed waiting for review, ${count((each) => !OPEN_STATUSES.has(each) && each !== "fixed")} closed`,
    ...(proposed ? [`  Findings waiting for ${owner ? `${owner}'s` : "a"} verdict: ${proposed}`] : []),
  ];
}

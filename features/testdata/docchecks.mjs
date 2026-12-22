// What test data adds to doc:check: each area's test-data folder's problems, which fail it, and its warnings, which it
// prints; and a chunk the branch finished with no proof of its acceptance lines. doc:check finds this file through the
// registry's hook() while testdata is on.

import { testdataProblems, testdataWarnings } from "./lib/checks.mjs";
import { proofGaps } from "./lib/proofcheck.mjs";

/** One run's proof check, which doc:check asks for twice, for its problems and its warnings: worked out once for a context. */
const kept = new WeakMap();
function gapsOf(context) {
  if (!kept.has(context)) kept.set(context, proofGaps(context));
  return kept.get(context);
}

export const problems = (context) => [...testdataProblems(context), ...gapsOf(context).problems];
export const warnings = (context) => [...testdataWarnings(context), ...gapsOf(context).warnings];

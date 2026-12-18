// What test data adds to doc:check: each area's test-data folder's problems, which fail it, and its warnings, which it
// prints. doc:check finds this file through the registry's hook() while testdata is on.

export { testdataProblems as problems, testdataWarnings as warnings } from "./lib/checks.mjs";

import assert from "node:assert/strict";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { branchParts, refProblems } from "../lib/refs.mjs";

test("a branch's parts come from the project's pattern, or <scope>/<slug>", () => {
  assert.deepEqual(branchParts("app/home-page", merge(DEFAULTS, {})), { scope: "app", slug: "home-page" });
  assert.equal(branchParts("app/home/page", merge(DEFAULTS, {})), null);
  const own = merge(DEFAULTS, { branches: { pattern: "(?<user>[a-z]+)/(?<ref>RUM-\\d+)-(?<slug>[a-z-]+)" } });
  assert.deepEqual({ ...branchParts("tom/RUM-699-board-sync", own) }, { user: "tom", ref: "RUM-699", slug: "board-sync" });
});

test("a commit subject leads with {scope} once; a tracker's ref no longer leads one", () => {
  assert.deepEqual(refProblems(merge(DEFAULTS, {})), []);
  assert.match(refProblems(merge(DEFAULTS, { commits: { subject: "{ref}: " } })).join(), /commits\.subject names \{scope\} once/);
});

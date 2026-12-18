// wf scan's words, run in a scratch project as a person would.

import assert from "node:assert/strict";
import { test } from "node:test";

import { scratchProject as scratch } from "../../../test/fixtures/kit.mjs";

test("wf scan takes full, or diff with a base, and on or off for --performance; anything else is its usage", () => {
  const { wf } = scratch();
  for (const args of [[], ["half"], ["diff"], ["diff", "--light"], ["full", "--performance", "maybe"], ["full", "--performance"]]) {
    const run = wf("scan", ...args);
    assert.equal(run.status, 2, args.join(" "));
    assert.match(run.stdout, /^Usage: wf scan full \| wf scan diff <since>/, args.join(" "));
  }
});

// wf github's words, run in a scratch project as a person would.

import assert from "node:assert/strict";
import { test } from "node:test";

import { scratchProject as scratch } from "../../../test/fixtures/kit.mjs";

test("wf github says its usage for a word it does not know, and ruleset says why a free private repository has none", () => {
  const { wf } = scratch();
  const github = wf("github", "push");
  assert.equal(github.status, 2);
  assert.match(github.stdout, /Usage: wf github <sync \| check \| track \[--body-file <file>\] \| ruleset \| labels \[--write\]>/);
  const ruleset = wf("github", "ruleset");
  assert.equal(ruleset.status, 0);
  assert.match(ruleset.stdout, /^No ruleset: a private repository on the free plan/);
});

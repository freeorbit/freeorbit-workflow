// The words of wf decision, wf id, and wf docs, run in a scratch project as a person would.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { scratchProject as scratch } from "../../../test/fixtures/kit.mjs";

test("wf decision add takes a file, the decision, and why; supersede takes IDs and the one that replaces them", () => {
  const { root, wf } = scratch();
  const added = wf("decision", "add", "workflow", "Keep logs short", "They are read often");
  assert.equal(added.status, 0, added.stderr);
  assert.equal(added.stdout.trim(), "D-WF-001");
  assert.match(readFileSync(join(root, "docs/log/decisions/workflow.md"), "utf8"), /\| D-WF-001 \| \d{4}-\d{2}-\d{2} \| Keep logs short \| They are read often \| active \|/);
  for (const args of [["add", "workflow", "only the decision"], ["supersede", "D-WF-001"], ["drop", "D-WF-001"], []]) {
    const run = wf("decision", ...args);
    assert.equal(run.status, 2, args.join(" "));
    assert.match(run.stdout, /^Usage: wf decision add/);
  }
});

test("wf id names what an ID is, exits 1 for one defined nowhere, and 2 with no ID", () => {
  const { wf } = scratch();
  const found = wf("id", "APP-01");
  assert.equal(found.status, 1);
  assert.match(found.stdout, /^APP-01: story\./);
  assert.match(found.stdout, /Defined nowhere/);
  const none = wf("id", "--all");
  assert.equal(none.status, 2);
  assert.match(none.stdout, /^Usage: wf id <ID> \[--all\]/);
});

test("wf docs says its usage for a word it does not know", () => {
  const { wf } = scratch();
  const docs = wf("docs", "write");
  assert.equal(docs.status, 2);
  assert.match(docs.stdout, /Usage: wf docs sync \| wf docs languages/);
});

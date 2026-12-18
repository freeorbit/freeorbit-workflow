import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { test } from "node:test";

import { measure, project, reads } from "../dev/guard-timing.mjs";

/**
 * A loose hold on the guard hook's guarded branch, against Node's own start on the same computer, so a slow CI runner
 * moves both alike. The budgets in docs/performance/hot-paths.md are far tighter; this catches only a cost of another kind,
 * such as a read or a process start per feature or per file, not a few milliseconds.
 */
test("the guard's guarded branch costs little more than Node's start, and reads a few small files", (t) => {
  const root = project();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const [start, unguarded, read, grep] = measure(root, { runs: 15, warm: 2 });
  const above = (row) => row.median - start.median;
  const slack = Math.max(50, start.median);
  assert.ok(above(unguarded) < slack, `an unguarded call takes ${above(unguarded).toFixed(1)} ms above Node's start ${start.median.toFixed(1)} ms`);
  assert.ok(above(read) < slack * 2, `a guarded Read takes ${above(read).toFixed(1)} ms above Node's start ${start.median.toFixed(1)} ms`);
  assert.ok(above(grep) < slack * 4, `a guarded Grep over 300 files takes ${above(grep).toFixed(1)} ms above Node's start ${start.median.toFixed(1)} ms`);
  const size = reads(root);
  assert.ok(size.policyBytes < 16 * 1024, `the guard.json files are ${size.policyBytes} bytes; the hot-paths doc budgets 16 KB`);
});

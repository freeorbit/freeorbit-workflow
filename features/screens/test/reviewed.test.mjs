import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { reviewCoversHead } from "../lib/reviewed.mjs";

test("with review off a chunk-end screen review waits for no code review; on, it asks review's own gates", (t) => {
  const root = mkdtempSync(join(tmpdir(), "wf-reviewed-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(reviewCoversHead(root, merge(DEFAULTS, { features: { review: "off" } })), { covers: true, head: "", off: true });
  // On, in a repository with one commit and no ledger: review's own answer, which covers nothing.
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init"], { cwd: root });
  assert.equal(reviewCoversHead(root, merge(DEFAULTS, { features: { review: "on" } })).covers, false);
});

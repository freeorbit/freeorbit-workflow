import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { normalize } from "../../../lib/ask/spec.mjs";
import { merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";
import { e2eSpec } from "../choose.mjs";

test("wf choose e2e offers each area with its journeys counted, and builds as it is", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-choose-e2e-"));
  // The page reads the project's tracked files, as wf does.
  execFileSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, "docs/app/test-data"), { recursive: true });
  writeFileSync(join(root, "docs/app/test-data/core.md"), "### DS-APP-1. Sign in\n\n### DS-APP-2. Sign out\n");
  execFileSync("git", ["add", "."], { cwd: root });
  const app = { id: "app", prefix: "APP", docs: "docs/app" };
  const two = e2eSpec(root, merge(DEFAULTS, { areas: [app, { id: "web", prefix: "WEB", docs: "docs/web" }] }));
  assert.deepEqual(normalize(two).problems, [], "two areas");
  const one = e2eSpec(root, merge(DEFAULTS, { areas: [app] }));
  assert.equal(one.runs.length, 1, "one area is one run");
  assert.equal(one.runs[0].why, "2 journeys");
});

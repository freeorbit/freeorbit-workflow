// wf config's words, run in a scratch project as a person would.

import assert from "node:assert/strict";
import { test } from "node:test";

import { scratchProject as scratch } from "../../../test/fixtures/kit.mjs";

test("wf config prints the settings over the defaults as JSON, and stops on a key it does not know", () => {
  const { wf } = scratch();
  const run = wf("config");
  assert.equal(run.status, 0);
  const json = run.stdout.slice(0, run.stdout.lastIndexOf("\n\nWhat each setting does"));
  const config = JSON.parse(json);
  assert.equal(config.project, "P");
  assert.equal(config.docs.workflow, "docs/workflow", "a default the project does not set");
  const { wf: bad } = scratch({ project: "P", tema: "solo" });
  const refused = bad("config");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /wf config: .*unknown key tema/);
});

test("wf config <key> prints one setting, text as it is and the rest as JSON, and fails on a path it does not have", () => {
  const { wf } = scratch({ project: "P", areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], commits: { subject: "{ref}: " }, buildOrder: { ref: "\\d{10}" } });
  assert.equal(wf("config", "commits.subject").stdout, "{ref}: \n");
  assert.deepEqual(JSON.parse(wf("config", "branches.protected").stdout), ["main", "release/\\d+\\.\\d+"]);
  const missing = wf("config", "commits.nothing");
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /no setting commits\.nothing/);
  // A pattern that cannot compile is refused when the config loads, before any command reads it.
  const { wf: broken } = scratch({ project: "P", branches: { pattern: "^(?<slug>[a-z" } });
  assert.match(broken("config").stderr, /branches\.pattern is not a valid pattern/);
});

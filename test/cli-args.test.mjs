// The CLI's own argument handling in bin/wf.mjs, for the commands that parse
// their words there: scan, decision, id, docs, github, and config. Each runs
// in a scratch project, as a person would run it.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WF = fileURLToPath(new URL("../bin/wf.mjs", import.meta.url));

function scratch(config = { project: "P", areas: [{ id: "app", prefix: "APP", docs: "docs/app" }] }) {
  const root = mkdtempSync(join(tmpdir(), "wf-cli-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify(config));
  const wf = (...args) => spawnSync(process.execPath, [WF, ...args], { cwd: root, encoding: "utf8" });
  return { root, wf };
}

test("wf scan takes full, or diff with a base, and on or off for --performance; anything else is its usage", () => {
  const { wf } = scratch();
  for (const args of [[], ["half"], ["diff"], ["diff", "--light"], ["full", "--performance", "maybe"], ["full", "--performance"]]) {
    const run = wf("scan", ...args);
    assert.equal(run.status, 2, args.join(" "));
    assert.match(run.stdout, /^Usage: wf scan full \| wf scan diff <since>/, args.join(" "));
  }
});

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

test("wf docs and wf github say their usage for a word they do not know", () => {
  const { wf } = scratch();
  const docs = wf("docs", "write");
  assert.equal(docs.status, 2);
  assert.match(docs.stdout, /Usage: wf docs sync \| wf docs languages/);
  const github = wf("github", "push");
  assert.equal(github.status, 2);
  assert.match(github.stdout, /Usage: wf github <sync \| check \| ruleset \| labels \[--write\]>/);
  const ruleset = wf("github", "ruleset");
  assert.equal(ruleset.status, 0);
  assert.match(ruleset.stdout, /^No ruleset: a private repository on the free plan/);
});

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

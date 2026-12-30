// wf scan's words, run in a scratch project as a person would.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { merge, valueProblems } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { scratchProject as scratch } from "../../../test/fixtures/kit.mjs";

test("wf scan takes full, or diff with a base, and on or off for --performance; anything else is its usage", () => {
  const { wf } = scratch();
  for (const args of [[], ["half"], ["full", "--performance", "maybe"], ["full", "--performance"]]) {
    const run = wf("scan", ...args);
    assert.equal(run.status, 2, args.join(" "));
    assert.match(run.stdout, /^Usage: wf scan full \| wf scan diff \[<since>\]/, args.join(" "));
  }
  for (const args of [["diff"], ["diff", "--light"]]) {
    const run = wf("scan", ...args);
    assert.equal(run.status, 2);
    assert.match(run.stdout, /^Nothing to start from: no review is recorded yet.*Run npx wf scan full/, "it finds its own start, once there is one");
  }
});

test("wf ledger hands logs.ledgerKeep and logs.ledgerKeepFor to the ledger, and the config check names a wrong one", () => {
  const { root, wf } = scratch({ project: "P", areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], logs: { ledgerKeep: "archive", ledgerKeepFor: "30d" } });
  mkdirSync(join(root, "docs/log/review"), { recursive: true });
  const row = "| [MOD-001](#mod-001) | Low | fixed | One | `a.rs:1` |";
  const block = "### MOD-001\n\n**One**\n\n| Field | Value |\n| --- | --- |\n| Status | fixed |\n| Severity | Low |\n| Confidence | High |\n| Rule | CS-MOD |\n| Found | 2026-01-01 at abc |\n| Evidence | E. |\n| Why it matters | W. |\n| Suggestion | S. |\n| Decision |  |\n";
  const head = "| ID | Severity | Status | Title | Where |\n| --- | --- | --- | --- | --- |\n";
  writeFileSync(join(root, "docs/log/review/findings.md"), `# Review findings\n\nLast reviewed: abc on 2026-01-01, diff.\nDeep reviewed: none.\nDeferred: none.\n\n## Summary\n\n### Open\n\nNone.\n\n### Fixed, waiting for review\n\n${head}${row}\n\n## Open\n\nNone.\n\n## Fixed, waiting for review\n\n${block}`);
  writeFileSync(join(root, "docs/log/review/closed.md"), "# Closed review findings\n\nIntro.\n\n## Summary\n\nNone.\n");
  assert.equal(wf("ledger", "migrate").status, 0);
  const run = wf("ledger", "set", "MOD-001", "--status", "verified");
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const kept = readFileSync(join(root, "docs/log/review/findings.md"), "utf8");
  assert.match(kept, /### MOD-001[^]*\| Status \| verified \|/, "it stays where it closed");
  writeFileSync(join(root, "docs/log/review/findings.md"), kept.replace(/\| Closed \| [\d-]+ \|/, "| Closed | 2026-01-05 |"));
  const pruned = wf("ledger", "prune");
  assert.match(pruned.stdout, /Filed 1 finding closed over 7 days ago in the closed files\.\r?\nDropped 1 verified and superseded findings closed more than 30d ago\./, pruned.stderr);
  const config = (logs) => merge(DEFAULTS, { logs });
  assert.deepEqual(valueProblems(config({})).filter((each) => each.startsWith("logs.ledgerKeep")), []);
  assert.match(valueProblems(config({ ledgerKeep: "keep" })).join("\n"), /logs\.ledgerKeep is drop, archive, not "keep"/);
  assert.match(valueProblems(config({ ledgerKeepFor: "3 months" })).join("\n"), /logs\.ledgerKeepFor is "" for no limit, or a number of days or weeks/);
  assert.match(valueProblems(config({ ledgerKeepFor: "30d" })).join("\n"), /logs\.ledgerKeep is "drop", which keeps nothing to age/);
  assert.deepEqual(valueProblems(config({ ledgerKeep: "archive", ledgerKeepFor: "30d" })).filter((each) => each.startsWith("logs.")), []);
  const gates = (more) => valueProblems(merge(DEFAULTS, { review: { gates: more } })).filter((each) => each.startsWith("review.gates"));
  assert.deepEqual(gates({}), []);
  assert.match(gates({ commit: "maybe", chunk: "defer" }).join("\n"), /review\.gates\.commit is off, light, deep, not "maybe"[\s\S]*review\.gates\.chunk is choose, light, deep, not "defer"/);
});

test("wf review takes check, with --depth light or deep and --base a commit; anything else is its usage", () => {
  const { wf } = scratch();
  for (const args of [[], ["run"], ["check", "--depth"], ["check", "--depth", "full"], ["check", "--base", "main"], ["check", "--base", "abc"], ["check", "--head", "abc1234"]]) {
    const run = wf("review", ...args);
    assert.equal(run.status, 2, args.join(" "));
    assert.match(run.stdout, /^Usage: wf review check \[--depth light\|deep\] \[--base <commit>\]/, args.join(" "));
  }
  assert.match(wf("review", "check").stdout, /review\.gates\.pr is off: no review is checked here\./);
  for (const args of [["comment"], ["comment", "--base", "main"], ["comment", "--base", "abc1234", "--post"], ["comment", "--base", "abc1234", "--post", "--pr", "x"], ["comment", "--base", "abc1234", "--pr", "1"]]) {
    const run = wf("review", ...args);
    assert.equal(run.status, 2, args.join(" "));
    assert.match(run.stdout, /\| wf review comment --base <commit> \[--post --pr <number>\]/, args.join(" "));
  }
});

test("wf review check --base passes a branch that changes no code, whatever its ledger names, and fails one that does", () => {
  const { root, wf } = scratch({ project: "P", areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], review: { gates: { pr: "light" } } });
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8" }).trim();
  mkdirSync(join(root, "docs/log/review"), { recursive: true });
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/a.js"), "1\n");
  writeFileSync(join(root, "docs/log/review/findings.md"), "# Review findings\n\nLast reviewed: 1234567 on 2026-12-21, diff.\nDeep reviewed: none.\nDeferred: none.\n");
  git("add", "-A");
  git("commit", "-q", "-m", "main, its ledger naming a commit squashed away");
  const base = git("rev-parse", "HEAD");
  writeFileSync(join(root, "docs/guide.md"), "# Guide\n");
  git("add", "-A");
  git("commit", "-q", "-m", "docs");
  const docs = wf("review", "check", "--base", base);
  assert.equal(docs.status, 0, docs.stdout + docs.stderr);
  assert.match(docs.stdout, /^ok   the branch changes only the ledger and what the review leaves out since [0-9a-f]{7}: no review is needed\.$/m);
  writeFileSync(join(root, "src/a.js"), "2\n");
  git("commit", "-q", "-am", "code");
  const code = wf("review", "check", "--base", base);
  assert.equal(code.status, 1);
  assert.match(code.stdout, /the ledger's Last reviewed is 1234567, which is not on this history, perhaps after a squash merge or a rebase, and git here does not hold it/);
});

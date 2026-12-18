import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { normalize } from "../../../lib/ask/spec.mjs";
import { merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";
import { ledgerState, reviewAdvice, reviewSpec } from "../choose.mjs";

test("the ledger's state, and the run the code review's page recommends", () => {
  const ledger = "# Review findings\n\nLast reviewed: cf7b336d on 2026-11-17, diff.\nDeep reviewed: c318b08e on 2026-11-17.\nDeferred: 2 times, last at abc1234 on 2026-11-17.\n\n## Light runs\n\n| Range | Date | Mode |\n| --- | --- | --- |\n| `a..b` | 2026-11-17 | diff |\n| `b..c` | 2026-11-17 | diff |\n\nRubric: x\n\n## Open\n\n| `x` | y |\n";
  assert.deepEqual(ledgerState(ledger), { last: "cf7b336d", deep: "c318b08e", deferred: 2, lightRuns: 2 });
  assert.deepEqual(ledgerState("Last reviewed: none.\nDeep reviewed: none.\nDeferred: none.\n"), { last: null, deep: null, deferred: 0, lightRuns: 0 });
  const review = [[{ last: null, lightRuns: 0 }, "full"], [{ last: "a", lightRuns: 2 }, "deep"], [{ last: "a", lightRuns: 1 }, "light"]];
  for (const [state, run] of review) assert.equal(reviewAdvice(state).run, run);
});

test("wf choose review writes a launch spec from the project that builds as it is", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-choose-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q");
  git("config", "user.email", "t@example.test");
  git("config", "user.name", "t");
  mkdirSync(join(root, "docs/log/review"), { recursive: true });
  writeFileSync(join(root, "a.ts"), "a\n");
  git("add", ".");
  git("commit", "-qm", "one");
  const first = git("rev-parse", "--short", "HEAD");
  writeFileSync(join(root, "docs/log/review/findings.md"), `Last reviewed: ${first} on 2026-11-17, diff.\nDeep reviewed: ${first} on 2026-11-17.\nDeferred: none.\n`);
  writeFileSync(join(root, "a.ts"), "b\n");
  const spec = reviewSpec(root, merge(DEFAULTS, {}));
  assert.deepEqual(spec.runs.map((r) => r.id), ["light", "deep", "full", "defer"]);
  assert.equal(spec.runs[0].command, `npx wf scan diff ${first} --light`);
  assert.equal(spec.recommended, "light");
  assert.deepEqual(normalize(spec).problems, []);
});

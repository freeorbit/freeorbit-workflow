import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { normalize } from "../../ask/lib/spec.mjs";
import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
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
  assert.equal(spec.runs[0].command, "npx wf scan diff --light");
  assert.match(spec.runs[0].why, new RegExp(`^The diff since the last run, at ${first}: 0 commits, 1 file$`));
  assert.equal(spec.recommended, "light");
  assert.deepEqual(normalize(spec).problems, []);
});

test("review.gates.chunk light offers no deferral, and deep offers only deep and full, recommending deep", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-choose-gate-"));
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
  const light = reviewSpec(root, merge(DEFAULTS, { review: { gates: { chunk: "light" } } }));
  assert.deepEqual(light.runs.map((r) => r.id), ["light", "deep", "full"]);
  assert.equal(light.recommended, "light");
  const deep = reviewSpec(root, merge(DEFAULTS, { review: { gates: { chunk: "deep" } } }));
  assert.deepEqual(deep.runs.map((r) => r.id), ["deep", "full"]);
  assert.equal(deep.recommended, "deep");
  assert.match(deep.why, /review\.gates\.chunk is deep/);
  assert.deepEqual(normalize(deep).problems, []);
  writeFileSync(join(root, "docs/log/review/findings.md"), "Last reviewed: none.\nDeep reviewed: none.\nDeferred: none.\n");
  const unreviewed = reviewSpec(root, merge(DEFAULTS, { review: { gates: { chunk: "deep" } } }));
  assert.deepEqual(unreviewed.runs.map((r) => r.id), ["full"], "nothing reviewed yet: a full run");
  assert.equal(unreviewed.recommended, "full");
});

test("the reviewed gate holds a chunk end to review.gates.chunk's depth, and choose still passes a deferral", async () => {
  const { gates } = await import("../gates.mjs");
  const ledger = (last, deep, deferred = "none.") => `Last reviewed: ${last}\nDeep reviewed: ${deep}\nDeferred: ${deferred}\n`;
  const gate = (chunk, text, head = "abc1234") => gates.reviewed[1]({ config: merge(DEFAULTS, { review: { gates: { chunk } } }), read: () => text, head: () => head, io: { reviewedAfter: () => false }, root: "/nowhere" }).status;
  const deferred = ledger("1111111 on 2026-12-01, diff.", "none.", "1 times, last at abc1234 on 2026-12-21.");
  assert.equal(gate("choose", deferred), "OK");
  assert.equal(gate("light", deferred), "FAIL", "a deferral does not pass");
  const light = ledger("abc12345 on 2026-12-21, diff.", "none.");
  assert.equal(gate("light", light), "OK", "the ledger's longer hash names the short head");
  assert.equal(gate("deep", light), "FAIL");
  assert.equal(gate("deep", ledger("abc1234 on 2026-12-21, full.", "abc1234 on 2026-12-21.")), "OK");
  const after = gates.reviewed[1]({ config: merge(DEFAULTS, { review: { gates: { chunk: "deep" } } }), read: () => ledger("1111111 on 2026-12-21, full.", "1111111 on 2026-12-21."), head: () => "abc1234", io: { reviewedAfter: (commit) => commit === "1111111" }, root: "/nowhere" });
  assert.equal(after.status, "OK", "ledger edits after the deep run");
});

// The lane gates of wf ready and wf done: a lane waits for the rows it names to be done, and its contract's checks run
// at its end. The build order's chunk IDs and lane rules are tested beside them, in features/docs/test/lanes.test.mjs.

import assert from "node:assert/strict";
import { test } from "node:test";

import { merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";
import { runTrack } from "../lib/tracks.mjs";

const config = merge(DEFAULTS, {});
const HEAD = "| Chunk | Stories | Area | What it builds | Likely new libraries | Status | Waits on | Detail |\n| --- | --- | --- | --- | --- | --- | --- | --- |";
const order = (rows) => `# Build order\n\n### In progress\n\n${HEAD}\n${rows.inProgress ?? ""}\n\n### Waiting\n\nNone.\n\n### Not started\n\n${HEAD}\n${rows.notStarted ?? ""}\n`;
const done = (rows) => `# Done\n\n${HEAD}\n${rows}\n`;
const row = (id, status, waits) => `| ${id}. Sign-in | APP-01 | app | x | None | ${status} | ${waits} | x |`;

function io(texts, failing = []) {
  const ran = [];
  const result = (cmd) => {
    ran.push(cmd);
    return { status: failing.some((part) => cmd.includes(part)) ? 1 : 0 };
  };
  return { ran, sh: result, wf: (args) => result(`npx wf ${args.join(" ")}`), read: (path) => texts[path] ?? "", branch: () => "app/1-fe", head: () => "abc1234", files: () => [] };
}

test("wf ready for a lane fails until what it waits on is merged, and adds the lane's questions", () => {
  const texts = { [config.buildOrder.file]: order({ notStarted: row("1-fe", "Not started", "1-contract") }), [config.buildOrder.done]: done("") };
  const out = [];
  assert.equal(runTrack("/p", config, "ready", ["chunk", "1-fe"], io(texts), (line) => out.push(line)), 1);
  assert.ok(out.includes("FAIL every row it waits on is done: 1-contract must be merged first"));
  assert.ok(out.some((line) => line.startsWith("ASK  Does the front end run against the contract's mock")));
  texts[config.buildOrder.done] = done(row("1-contract", "Done", "None"));
  const again = [];
  assert.equal(runTrack("/p", config, "ready", ["chunk", "1-fe"], io(texts), (line) => again.push(line)), 0);
  assert.ok(again.includes("OK   every row it waits on is done: 1-contract"));
});

test("wf done for a lane runs the contract's check and breaking check, and --agreed accepts a breaking change", () => {
  const lanes = merge(DEFAULTS, { lanes: { contract: { check: "pnpm contract:check", breaking: "pnpm contract:breaking" } } });
  const texts = { [lanes.logs.ledger]: "Last reviewed: abc1234 on 2026-11-10\n" };
  const stub = io(texts, ["contract:breaking"]);
  const out = [];
  assert.equal(runTrack("/p", lanes, "done", ["chunk", "1-be"], stub, (line) => out.push(line)), 1);
  assert.ok(stub.ran.includes("pnpm contract:check"));
  assert.ok(out.some((line) => line.startsWith("FAIL the contract has no breaking change from the base: a breaking change")));
  const agreed = [];
  assert.equal(runTrack("/p", lanes, "done", ["chunk", "1-be", "--agreed"], io(texts, ["contract:breaking"]), (line) => agreed.push(line)), 0);
  assert.ok(agreed.includes("OK   the contract has no breaking change from the base: breaking, agreed by both lanes"));
  const whole = [];
  runTrack("/p", lanes, "done", ["chunk", "35i"], io(texts), (line) => whole.push(line));
  assert.ok(whole.includes("SKIP the contract passes its check: not a lane"));
  assert.equal(runTrack("/p", lanes, "done", ["chunk", "1-be", "--force"], io(texts), () => {}), 2);
});

test("an unknown lane or a misplaced --agreed prints usage, never crashes", () => {
  for (const args of [["chunk", "1-constructor"], ["chunk", "1-toString"], ["chunk", "1-fe", "--agreed"]]) {
    assert.equal(runTrack("/p", config, "ready", args, io({}), () => {}), 2, args.join(" "));
  }
  assert.equal(runTrack("/p", config, "done", ["chunk", "35i", "--agreed"], io({}), () => {}), 2);
});

test("waitsDone skips a chunk that waits on nothing", () => {
  const texts = { [config.buildOrder.file]: order({ notStarted: row("35i", "Not started", "") }) };
  const out = [];
  runTrack("/p", config, "ready", ["chunk", "35i"], io(texts), (line) => out.push(line));
  assert.ok(out.includes("SKIP every row it waits on is done: it waits on nothing"));
});

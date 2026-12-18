import assert from "node:assert/strict";
import { test } from "node:test";

import { merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";
import { chunkRows } from "../lib/shape.mjs";
import { CHUNK_ID as CHUNK, chunkId, expectedWaits, laneOf, laneProblems, waitsOn } from "../lib/lanes.mjs";

const config = merge(DEFAULTS, {});
const HEAD = "| Chunk | Stories | Area | What it builds | Likely new libraries | Status | Waits on | Detail |\n| --- | --- | --- | --- | --- | --- | --- | --- |";
const order = (rows) => `# Build order\n\n### In progress\n\n${HEAD}\n${rows.inProgress ?? ""}\n\n### Waiting\n\nNone.\n\n### Not started\n\n${HEAD}\n${rows.notStarted ?? ""}\n`;
const done = (rows) => `# Done\n\n${HEAD}\n${rows}\n`;
const row = (id, status, waits) => `| ${id}. Sign-in | APP-01 | app | x | None | ${status} | ${waits} | x |`;

test("a lane id names its chunk and lane, and a Waits on cell lists ids", () => {
  assert.deepEqual(laneOf("1-fe"), { base: "1", lane: "fe" });
  assert.deepEqual(laneOf("35i-integration"), { base: "35i", lane: "integration" });
  assert.equal(laneOf("35i"), null);
  assert.deepEqual(laneOf("CH-01-fe"), { base: "CH-01", lane: "fe" });
  assert.deepEqual(laneOf("CH-01b-integration"), { base: "CH-01b", lane: "integration" });
  assert.equal(laneOf("CH-01"), null);
  assert.equal(chunkId("CH-01-fe"), "CH-01-fe");
  assert.ok(CHUNK.test("CH-01") && CHUNK.test("CH-01b-fe") && !CHUNK.test("CH-01; id") && !CHUNK.test("ch-01"));
  assert.deepEqual(expectedWaits("CH-01-integration", ["CH-01-contract", "CH-01-fe", "CH-01-be"]), ["CH-01-fe", "CH-01-be"]);
  assert.equal(chunkId("1-fe. Sign-in screen"), "1-fe");
  assert.deepEqual(waitsOn("1-fe, 1-be"), ["1-fe", "1-be"]);
  assert.deepEqual(waitsOn("1-fe and 1-be"), ["1-fe", "1-be"]);
  assert.deepEqual(waitsOn("None"), []);
  assert.ok(CHUNK.test("1-fe") && CHUNK.test("35i") && !CHUNK.test("1-fe; id"));
  const ids = ["1-contract", "1-fe", "1-be", "1-integration"];
  assert.deepEqual(expectedWaits("1-fe", ids), ["1-contract"]);
  assert.deepEqual(expectedWaits("1-integration", ids), ["1-fe", "1-be"]);
  assert.deepEqual(expectedWaits("1-contract", ids), []);
});

test("doc:check holds the lanes: known lanes, the waits each must name, and no start before its waits are done", () => {
  const open = chunkRows(order({
    inProgress: row("1-fe", "In progress", "1-contract"),
    notStarted: [row("1-contract", "Not started", "None"), row("1-be", "Not started", ""), row("1-integration", "Not started", "1-fe"), row("2-ux", "Not started", "9-x")].join("\n"),
  }));
  const problems = laneProblems(config, open, [], "docs/log/build-order.md");
  assert.deepEqual(problems, [
    "docs/log/build-order.md: 1-fe is In progress, but 1-contract is not done",
    "docs/log/build-order.md: 1-be must wait on 1-contract",
    "docs/log/build-order.md: 1-integration must wait on 1-be",
    "docs/log/build-order.md: 2-ux is lane ux, not one of contract, fe, be, integration",
    "docs/log/build-order.md: 2-ux waits on 9-x, which no row has",
  ]);
  const fine = chunkRows(order({ inProgress: [row("1-fe", "In progress", "1-contract"), row("1-be", "In progress", "1-contract")].join("\n"), notStarted: row("1-integration", "Not started", "1-fe, 1-be") }));
  assert.deepEqual(laneProblems(config, fine, chunkRows(done(row("1-contract", "Done", "None"))), "f"), []);
});

test("an empty Waits on in words or a dash, a lane waiting on itself, and Waiting counted as started", () => {
  for (const cell of ["None.", "n/a", "—", "-", ""]) assert.deepEqual(waitsOn(cell), [], cell);
  const open = chunkRows(order({ notStarted: [row("1-contract", "Not started", "1-contract"), row("1-fe", "Not started", "1-contract")].join("\n") }));
  assert.ok(laneProblems(config, open, [], "f").includes("f: 1-contract waits on itself"));
  const waiting = chunkRows(`### Waiting\n\n${HEAD}\n${row("1-be", "Waiting", "1-contract")}\n\n### Not started\n\n${HEAD}\n${row("1-contract", "Not started", "None.")}\n`);
  assert.deepEqual(laneProblems(config, waiting, [], "f"), ["f: 1-be is Waiting, but 1-contract is not done"]);
  assert.deepEqual(expectedWaits("1-fe", ["1-fe"]), []);
  const both = chunkRows(order({ inProgress: row("1-fe", "In progress", "1-contract") }));
  assert.deepEqual(laneProblems(config, both, chunkRows(done(row("1-contract", "Done", "None"))), "f"), []);
});

test("doc:check runs the lane checks", async () => {
  const { problems } = await import("../lib/check.mjs");
  const files = { "docs/log/build-order.md": order({ inProgress: row("1-fe", "In progress", "1-contract"), notStarted: row("1-contract", "Not started", "None") }) };
  const context = { root: "/p", config: merge(DEFAULTS, { docs: { index: "none.md" } }), tracked: Object.keys(files), files: (path) => files[path] };
  assert.ok((await problems(context, "2026-11-10")).includes("docs/log/build-order.md: 1-fe is In progress, but 1-contract is not done"));
});

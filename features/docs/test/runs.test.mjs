import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { namedAfter } from "../lib/logs/records.mjs";
import { RUNS_HEAD, readRuns, runWarnings } from "../lib/logs/runs.mjs";
import { readPlan } from "../lib/plan.mjs";

const RUN = "| 2026-12-31 | test | Restored the backup | Back in 14 minutes | nothing |";

test("a run's row is read from any table with the five columns, and one with a blank or a wrong cell says what is wrong", () => {
  const { runs, own } = readRuns(`# X: runbook\n\n## Runs\n\nOne row each.\n\n${RUNS_HEAD}\n${RUN}\n| 2026-12-30 | Live | It | | <what> |\n| 31 Dec | test | a | b | c |\n| 2026-12-31 | prod | a | b | c |\n| 2027-01-09 | live | a | b | c |\n| 2026-12-31 | test | a |\n\nAfter it.\n`, "2026-12-31");
  assert.deepEqual(runs.map((run) => run.problem), [
    null,
    'says nothing under What happened, Differed; when all went as written, Differed is "nothing"',
    'has Date "31 Dec", not a day such as 2026-12-31',
    'has Where "prod", not live, test, or drill',
    "is dated 2027-01-09, a day to come",
    "has 3 cells, not 5",
  ]);
  assert.deepEqual([runs[0].happened, runs[0].line], ["Back in 14 minutes", 9]);
  assert.deepEqual(own, [], "the words around a table are no record of their own");
});

test("a record in a doc's own shape is named by its heading, and an example in a code block is none", () => {
  const { runs, own } = readRuns(`# X\n\n## Run order\n\n1. Do it.\n\n## Run on 2026-12-11\n\nIt worked.\n\n## Results\n\n| Date | Night |\n| --- | --- |\n| 2026-12-01 | 1 |\n\n## Runs\n\n\`\`\`\n${RUNS_HEAD}\n${RUN}\n\`\`\`\n`);
  assert.deepEqual(runs, []);
  assert.deepEqual(own.map((each) => each.heading), ["Run on 2026-12-11", "Results"]);
});

test("doc:check warns of a run with a blank cell, by its line, and leaves another table alone", () => {
  const docs = { "docs/a.md": `## Runs\n\n${RUNS_HEAD}\n${RUN}\n| 2026-12-31 | test | a | b | |\n`, "docs/b.md": "## Results\n\n| Date | Time |\n| --- | --- |\n| | |\n" };
  assert.deepEqual(runWarnings(Object.keys(docs), (path) => docs[path], "2026-12-31"), ['docs/a.md:6: the run says nothing under Differed; when all went as written, Differed is "nothing"']);
});

test("a file named after a chunk is found, one named after two for both, and never a day or a longer ID", () => {
  const names = ["ch-12-restore.md", "ch-12-13-move.md", "2026-12-30-ch-12-x.md", "ch-12b-x.md", "ch-120-x.md", "ch-11-2026-12-31.md"];
  const of = (chunk) => names.filter((name) => namedAfter(chunk)(`docs/${name}`));
  assert.deepEqual(of("CH-12"), names.slice(0, 3));
  assert.deepEqual(of("CH-12-fe"), names.slice(0, 3), "a lane has its chunk's");
  assert.deepEqual(of("CH-13"), ["ch-12-13-move.md"]);
  assert.deepEqual(of("12"), [], "a bare number says nothing in a name");
});

test("the templates hold a table of runs with no row yet, and the plan's reads in its shape once filled in", () => {
  const template = (name) => readFileSync(new URL(`../templates/${name}.md`, import.meta.url), "utf8");
  for (const name of ["plan", "runbook"]) {
    const read = readRuns(template(name));
    assert.deepEqual([read.tables, read.runs, read.own], [1, [], []], name);
  }
  const filled = template("plan").replaceAll("<PREFIX>", "GM").replace(/Waiting on <name>: <[^>]*>/g, "Waiting on Sam: asked").replace(/<[^>]*>/g, "Words");
  assert.deepEqual(readPlan(filled, { prefix: "GM", prefixes: ["GM"], stories: new Set(["GM-01"]) }).problems, []);
});

test("only a day makes a heading a run's, each day under Runs is one, and a doc may say nobody followed it", () => {
  assert.deepEqual(readRuns("### Run migration 0042\n\nDo it.\n\n## Run the 3 Checks\n\nThem.\n").own, []);
  assert.deepEqual(readRuns("## Runs\n\n### 2026-12-11\n\nIt worked in 4 minutes.\n\n### 12 Dec\n\nAgain.\n\n## Else\n\nNo.\n").own, [{ heading: "Runs", line: 5 }]);
  const unused = readRuns("## Runs\n\nNot followed yet: the move was dropped.\n");
  assert.deepEqual([unused.unused, unused.own], [true, []]);
});

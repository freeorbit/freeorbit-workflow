// The screen list: each area's screens.md read into its screens, their stories and Reach,
// and the chunk gate it holds design frames to.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { test } from "node:test";

import { merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";
import { allScreens, chunkStatus, coverage, gateProblems, parseReach, parseScreens, reachCounts, reachLine, screensFiles, unreached } from "../lib/screens.mjs";

const SCREENS = `# Screens

| Frame | Stories | Reach | What it shows |
| --- | --- | --- | --- |
| \`dr-overview\` | DR-01 | \`downlink-wait-mixed › go #/plugins/downlink\` | The overview. |
| \`dr-requests-wait\` | DR-09, DR-10 | \`downlink-wait-mixed › go #/plugins/downlink/requests › click "Lumen Ferry"\` | Waiting, a \\| b. |
| \`dr-requests-reply-ai\` | DR-11 | none, 35i: needs a model | The AI reply. |

| Frame | Stories | What it shows |
| --- | --- | --- |
| \`gm-old\` | GM-01 | An older table with no Reach. |

## Screens with no frame

| Screen | Reach | Why no frame |
| --- | --- | --- |
| \`downlink-fresh\` | \`downlink-fresh › go #/catalog\` | Where a fresh install opens. |
`;

test("a screens.md gives each screen its stories, reach, and whether it has a frame", () => {
  const rows = parseScreens(SCREENS);
  assert.deepEqual(
    rows.map((row) => [row.name, row.framed]),
    [
      ["dr-overview", true],
      ["dr-requests-wait", true],
      ["dr-requests-reply-ai", true],
      ["gm-old", true],
      ["downlink-fresh", false],
    ],
  );
  assert.deepEqual(rows[1].stories, ["DR-09", "DR-10"]);
  assert.equal(rows[3].reach, undefined, "a table with no Reach column");
  assert.equal(rows[0].caption, "The overview.");
  assert.equal(rows[4].caption, "Where a fresh install opens.");
});

test("each area's screen list is found under its docs folder, in the config's order", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-screens-"));
  for (const path of ["docs/b/design/screens.md", "docs/a/design/screens.md"]) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), "");
  }
  const config = merge(DEFAULTS, { areas: [{ id: "b", prefix: "B", docs: "docs/b" }, { id: "a", prefix: "A", docs: "docs/a" }, { id: "c", prefix: "C", docs: "docs/c" }] });
  assert.deepEqual(screensFiles(root, config).map((path) => path.slice(root.length + 1).split(sep).join("/")), ["docs/b/design/screens.md", "docs/a/design/screens.md"]);
});

test("a reach is a scenario, then run steps", () => {
  const reach = parseReach(parseScreens(SCREENS)[1].reach);
  assert.deepEqual(reach, { scenario: "downlink-wait-mixed", steps: ["go #/plugins/downlink/requests", 'click "Lumen Ferry"'] });
  assert.equal(parseReach("none: needs a model"), null);
});

test("coverage names a row with no Reach, a Reach with no scenario, and a scenario on no row", () => {
  const problems = coverage(parseScreens(SCREENS), ["downlink-wait-mixed", "downlink-fresh", "gmail-fresh"]);
  assert.deepEqual(problems, [
    "gm-old has no Reach",
    'scenario gmail-fresh is on no screen row; add it under "Screens with no frame"',
  ]);
});

test("an unreached frame names its chunk, or says it cannot be reached", () => {
  assert.deepEqual(unreached("none, 35i: needs a sign-in"), { kind: "waiting", chunk: "35i", reason: "needs a sign-in" });
  assert.deepEqual(unreached("none, CH-35-fe: needs the screen"), { kind: "waiting", chunk: "CH-35-fe", reason: "needs the screen" });
  assert.deepEqual(unreached("cannot: a hover tip"), { kind: "cannot", reason: "a hover tip" });
  assert.deepEqual(unreached("none: old style"), { kind: "unowned" });
  assert.equal(unreached("gmail-fresh › go #/catalog"), null);
  assert.equal(parseReach("cannot: a hover tip"), null);
});

test("a chunk is open in the build order or done in the done list", () => {
  const buildOrder = "| Chunk | Title | Who | Stories | Status |\n| --- | --- | --- | --- | --- |\n| CH-35 | Live sign-ins | developer | APP-13 | Not started |";
  const done = "| Chunk | Title | Who | Stories | Status |\n| --- | --- | --- | --- | --- |\n| CH-34 | Missing | developer | APP-01 | Done |";
  assert.equal(chunkStatus("CH-35", buildOrder, done), "open");
  assert.equal(chunkStatus("CH-34", buildOrder, done), "done");
  assert.equal(chunkStatus("CH-99", buildOrder, done), null);
});

test("the list fails a none with no chunk, or one waiting on a done chunk", () => {
  const rows = [
    { name: "a", framed: true, stories: [], reach: "none: old" },
    { name: "b", framed: true, stories: [], reach: "none, 35g: done already" },
    { name: "c", framed: true, stories: [], reach: "none, 35i: later" },
  ];
  const problems = coverage(rows, [], { buildOrder: "| Chunk | Status |\n| --- | --- |\n| 35i. x | Not started |", done: "| Chunk | Status |\n| --- | --- |\n| 35g. y | Done |" });
  assert.equal(problems.length, 2);
  assert.match(problems[0], /a is not reached and names no chunk/);
  assert.match(problems[1], /b waits on chunk 35g, which is done/);
});

test("the counts and the gate see frames only, and a later chunk passes the gate", () => {
  const rows = [
    { name: "reached", framed: true, stories: ["GM-01"], reach: "s › go #/x" },
    { name: "mine", framed: true, stories: ["GM-01", "GM-09"], reach: "none, 35i: later here" },
    { name: "later", framed: true, stories: ["GM-02"], reach: "none, 35j: needs files" },
    { name: "hover", framed: true, stories: ["GM-01"], reach: "cannot: a hover" },
    { name: "state", framed: false, stories: [], reach: "s" },
  ];
  assert.equal(reachLine(reachCounts(rows)), "1 of 4 frames reached; waiting: 1 on 35i, 1 on 35j; 1 cannot be.");
  assert.deepEqual(gateProblems(rows, "35i", ["GM-01", "GM-02"]).length, 1);
  assert.deepEqual(gateProblems(rows, "35h", ["GM-01", "GM-02"]), []);
});

test("at chunk start a frame waiting on this chunk is the plan; a frame with no Reach, or none naming no chunk, fails at either end", () => {
  const rows = [
    { name: "mine", framed: true, stories: ["GM-01"], reach: "none, 35i: built here" },
    { name: "blank", framed: true, stories: ["GM-01"], reach: "" },
    { name: "unowned", framed: true, stories: ["GM-02"], reach: "none" },
    { name: "later", framed: true, stories: ["GM-02"], reach: "none, 35j: needs files" },
  ];
  const names = (problems) => problems.map((line) => line.split(" ")[0]);
  assert.deepEqual(names(gateProblems(rows, "35i", ["GM-01", "GM-02"], { start: true })), ["blank", "unowned"]);
  assert.deepEqual(names(gateProblems(rows, "35i", ["GM-01", "GM-02"])), ["mine", "blank", "unowned"]);
  assert.match(gateProblems(rows, "35i", ["GM-01"])[1], /blank shows GM-01 and has no Reach/);
});

test("a screen name that is a path or holds a control character is refused, and a long malformed Reach is read at once", () => {
  const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }] });
  for (const name of ["../../outside", "a\u001b]52;c;x\u0007", "a\u202eb", "__proto__"]) {
    const root = mkdtempSync(join(tmpdir(), "wf-screens-name-"));
    mkdirSync(join(root, "docs/app/design"), { recursive: true });
    writeFileSync(join(root, "docs/app/design/screens.md"), `| Screen | Stories | Reach | Shows |\n| --- | --- | --- | --- |\n| \`${name}\` | X-1 | none | it |\n`);
    assert.throws(() => allScreens(root, config), /a screen's name is a file's name/, JSON.stringify(name));
  }
  const started = Date.now();
  parseReach(`none, 1${"a".repeat(5000)}`);
  assert.ok(Date.now() - started < 500, `took ${Date.now() - started} ms`);
});

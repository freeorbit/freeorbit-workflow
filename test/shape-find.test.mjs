import assert from "node:assert/strict";
import { test } from "node:test";

import { chunkStories, entries, storiesIn } from "../lib/docs/shape.mjs";

const text = [
  "## GM-01 notes",
  "Body.",
  "### Under it",
  "More.",
  "## Other",
  "",
  "| Date | Decision |",
  "| --- | --- |",
  "| 2026-11-03 | Keep it. |",
  "| 2026-11-04 | Says 2026-11-03 later. |",
  "",
  "- **GM-01.** A bullet",
  "  with a second line.",
  "- Mentions GM-01 in passing.",
  "```",
  "## GM-01 in code",
  "```",
].join("\n");

test("a heading match prints its section down to the next heading at its level", () => {
  assert.deepEqual(entries(text, "gm-01")[0], { line: 1, text: "## GM-01 notes\nBody.\n### Under it\nMore." });
});

test("a row matches on its first cell and keeps its header", () => {
  assert.deepEqual(entries(text, "2026-11-03"), [
    { line: 9, text: "| Date | Decision |\n| --- | --- |\n| 2026-11-03 | Keep it. |" },
  ]);
});

test("a bullet matches on its start, keeps its lines, and code does not count", () => {
  assert.deepEqual(entries(text, "GM-01").slice(1), [{ line: 12, text: "- **GM-01.** A bullet\n  with a second line." }]);
});

test("a chunk's stories come from its row's Stories column, and CH-03 is not CH-30", () => {
  const order = "| Chunk | Title | Who | Stories | Status |\n| --- | --- | --- | --- | --- |\n| CH-30 | Wait | developer | DR-01, DR-09 | Not started |\n| CH-31 | Follow up | developer | DR-12 | Not started |";
  assert.deepEqual(chunkStories("CH-30", ["", order]), ["DR-01", "DR-09"]);
  assert.equal(chunkStories("CH-03", [order]), null);
  const older = "| Chunk | Stories | Status |\n| --- | --- | --- |\n| 30. Wait | DR-01, DR-09 | Not started |";
  assert.deepEqual(chunkStories("30", [older]), ["DR-01", "DR-09"]);
  assert.equal(chunkStories("3", [older]), null);
});

test("a story range in a chunk row is each story in it", () => {
  assert.deepEqual(storiesIn("GM-19 to GM-21"), ["GM-19", "GM-20", "GM-21"]);
  assert.deepEqual(storiesIn("APP-05"), ["APP-05"]);
  assert.deepEqual(storiesIn("DR-01–DR-03, APP-26, GM-08 to 10; C-GM-49"), ["DR-01", "DR-02", "DR-03", "APP-26", "GM-08", "GM-09", "GM-10"], "an en dash and a bare end make a range; a story inside another ID is none");
});

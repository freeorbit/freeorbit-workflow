import assert from "node:assert/strict";
import { test } from "node:test";

import { merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";
import { problems } from "../lib/check.mjs";
import { readStories, riskLines } from "../lib/stories.mjs";
import { findId } from "../lib/ids/find.mjs";
import { kindOf } from "../lib/ids/ids.mjs";

const DOCS = "docs/plugins/uplink";
const config = (more = {}) => merge(DEFAULTS, { areas: [{ id: "uplink", prefix: "GM", docs: DOCS }], stories: { files: ["docs/plugins/*/user-stories.md"] }, ...more });
const context = (cfg, texts) => ({ config: cfg, tracked: Object.keys(texts), files: (p) => texts[p] ?? "" });
const story = (id, lines, risk = "") => `### ${id}. A story\n\nAs a user, I want it.\n\n${risk ? `${risk}\n\n` : ""}Acceptance:\n\n${lines.map((l) => `- ${l}`).join("\n")}\n`;

test("an acceptance line has an ID by its place, a removed line keeps its place, and a line can be tagged high-risk on its own", () => {
  const [s] = readStories(story("GM-07", ["The letter is filled in.", "My details are kept for the next letter. Risk: high (privacy)", "Removed (2026-11-14).", "The step finishes\n  with AI off. Risk: high"]), ["GM"]);
  assert.deepEqual(s.acceptance.map((a) => [a.id, a.text, Boolean(a.risk), a.removed]), [["GM-07.1", "The letter is filled in.", false, false], ["GM-07.2", "My details are kept for the next letter.", true, false], ["GM-07.3", "Removed (2026-11-14).", false, true], ["GM-07.4", "The step finishes with AI off.", true, false]]);
  assert.deepEqual(s.acceptance[1].risk, { level: "high", reasons: ["privacy"] });
  const found = riskLines(s);
  assert.deepEqual([found.by, found.lines.length, found.high.map((a) => a.id)], ["line", 3, ["GM-07.2", "GM-07.4"]]);
  const [whole] = readStories(story("GM-08", ["One", "Two"], "Risk: high (money)"), ["GM"]);
  assert.deepEqual([riskLines(whole).by, riskLines(whole).high.length], ["story", 2], "a story's own Risk line makes every line high");
  assert.equal(riskLines(readStories(story("GM-09", ["One"]), ["GM"])[0]).by, "low");
});

test("a line's own words ending in risk: high are not a tag", () => {
  const [s] = readStories(story("GM-07", ["A late request shows its risk: high", "Kept. Risk: high (privacy)"]), ["GM"]);
  assert.deepEqual(s.acceptance.map((a) => [a.text, Boolean(a.risk)]), [["A late request shows its risk: high", false], ["Kept.", true]]);
});

test("wf id knows an acceptance line, and finds it in its story", () => {
  const cfg = config();
  assert.equal(kindOf("GM-07.2", cfg), "acceptance");
  assert.equal(kindOf("GM-07", cfg), "story");
  const texts = { [`${DOCS}/user-stories.md`]: story("GM-07", ["Shown", "Kept"]), "src/a.test.ts": "test('kept', () => {}) // GM-07.2\n" };
  const found = findId(context(cfg, texts), "GM-07.2");
  assert.deepEqual(found.defined.map((d) => d.text), ["GM-07. A story: Kept"]);
  assert.deepEqual(found.cited.map((c) => c.path), ["src/a.test.ts"]);
});

test("a story ID inside a fenced example is not a reference", async () => {
  const texts = { "docs/a.md": "# A\n\n```markdown\n### APP-01. Short name\n```\n\nSee APP-02.\n" };
  const context = { root: "/nowhere", config: merge(DEFAULTS, { docs: { index: "none.md" }, areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], stories: { files: ["docs/app/user-stories.md"] } }), tracked: Object.keys(texts), files: (path) => texts[path] };
  const found = (await problems(context, "2026-11-09")).filter((line) => line.includes("no story"));
  assert.deepEqual(found, ["docs/a.md: no story APP-02"]);
});

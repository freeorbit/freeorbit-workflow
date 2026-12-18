// Test-data IDs: doc:check's checks of the spec's IDs, and rename-ids, which qualifies
// an old ID with its area in docs, and in code's comments and strings only.

import assert from "node:assert/strict";
import { test } from "node:test";

import { merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";
import { testdataProblems, testdataWarnings } from "../lib/checks.mjs";
import { areaOfPath, renameIds, textSpans } from "../lib/rename.mjs";

const AREAS = [
  { id: "uplink", prefix: "GM", docs: "docs/plugins/uplink" },
  { id: "downlink", prefix: "DR", docs: "docs/plugins/downlink" },
];
const config = merge(DEFAULTS, { areas: AREAS });
const context = (texts) => ({ config, tracked: Object.keys(texts), files: (path) => texts[path] ?? "" });
const rules = (...ids) => ["| ID | Category | Rule |", "| --- | --- | --- |", ...ids.map((id) => `| ${id} | Time | A rule |`)].join("\n");

test("doc:check fails an ID defined twice in the app, or with another area's prefix", () => {
  const found = testdataProblems(context({
    "docs/plugins/uplink/test-data/rules.md": rules("R-GM-01", "R-DR-02"),
    "docs/plugins/uplink/test-data/move.md": rules("R-GM-01"),
  }));
  assert.ok(found.some((p) => /R-DR-02.*another area's prefix/.test(p)), found.join("\n"));
  assert.ok(found.some((p) => /R-GM-01 is defined already, at docs\/plugins\/uplink\/test-data\/move.md:3|R-GM-01 is defined already, at docs\/plugins\/uplink\/test-data\/rules.md:3/.test(p)), found.join("\n"));
  assert.equal(found.length, 2, found.join("\n"));
});

test("rename-ids qualifies an ID by the one area that defines it, or by the place, and leaves the rest for a person", () => {
  const texts = {
    "docs/plugins/uplink/test-data/rules.md": rules("R-01", "R-02"),
    "docs/plugins/downlink/test-data/rules.md": rules("R-01"),
    "plugins/uplink/src/move.rs": "// R-01 and R-02",
    "docs/log/decisions/downlink.md": "R-01",
    "docs/research/audit.md": "R-01 and R-02, not R-0123",
  };
  assert.equal(areaOfPath("plugins/uplink/src/move.rs", AREAS).id, "uplink");
  assert.equal(areaOfPath("docs/research/audit.md", AREAS), null);
  const found = renameIds(context(texts));
  assert.equal(found.texts.get("docs/plugins/uplink/test-data/rules.md"), rules("R-GM-01", "R-GM-02"));
  assert.equal(found.texts.get("plugins/uplink/src/move.rs"), "// R-GM-01 and R-GM-02");
  assert.equal(found.texts.get("docs/log/decisions/downlink.md"), "R-DR-01");
  assert.equal(found.texts.get("docs/research/audit.md"), "R-01 and R-GM-02, not R-0123");
  assert.deepEqual(found.ambiguous, [{ path: "docs/research/audit.md", line: 1, id: "R-01", areas: ["uplink", "downlink"] }]);
});

test("in an area's own docs an old ID is that area's, defined now or retired; in code only comments and strings change; product data and kit docs are left alone", () => {
  const texts = {
    "docs/plugins/uplink/test-data/rules.md": rules("R-01"),
    "docs/app/test-data/data.md": "### D10. Settings",
    "docs/plugins/uplink/test-data/README.md": "The old D10, and D16, became D23 to D26.",
    "tools/testdata/src/uplink/data.rs": 'const D10: u8 = 1; // D10 is the old set\nlet s = "R-01";\nfn f<\'a>() -> D10 { D10.iter() }',
    "plugins/uplink/data/companies.toml": 'runs = ["D10 Club"]',
    "tools/testdata/fixtures/uplink/a.json": '{ "dataset": "D10" }',
    "docs/workflow/test-data-formats.md": "| R-01 | x |",
  };
  const found = renameIds(context(texts));
  assert.equal(found.texts.get("docs/plugins/uplink/test-data/README.md"), "The old DS-GM-10, and DS-GM-16, became DS-GM-23 to DS-GM-26.");
  assert.equal(found.texts.get("tools/testdata/src/uplink/data.rs"), 'const D10: u8 = 1; // DS-GM-10 is the old set\nlet s = "R-GM-01";\nfn f<\'a>() -> D10 { D10.iter() }');
  assert.equal(found.texts.get("tools/testdata/fixtures/uplink/a.json"), '{ "dataset": "DS-GM-10" }');
  assert.ok(!found.texts.has("plugins/uplink/data/companies.toml") && found.skipped.includes("plugins/uplink/data/companies.toml"));
  assert.ok(!found.texts.has("docs/workflow/test-data-formats.md"));
});

test("an ID a place's area does not know, which another area defines, is left for a person; a story on the line can name the area", () => {
  const found = renameIds(context({
    "docs/plugins/uplink/test-data/rules.md": rules("R-07"),
    "docs/plugins/downlink/test-data/rules.md": rules("R-09"),
    "plugins/downlink/src/a.rs": "// R-07",
    "docs/log/chunks-done.md": "R-09 and R-07, for DR-03",
  }));
  assert.deepEqual(found.ambiguous, [{ path: "plugins/downlink/src/a.rs", line: 1, id: "R-07", areas: ["uplink", "downlink"] }]);
  assert.equal(found.texts.get("docs/log/chunks-done.md"), "R-DR-09 and R-GM-07, for DR-03");
});

test("doc:check warns for old IDs with an example, and for a name two areas define", () => {
  const found = testdataWarnings(context({
    "docs/plugins/uplink/test-data/rules.md": rules("R-12"),
    "docs/plugins/uplink/test-data/states.md": "| State |\n| --- |\n| `ready` |",
    "docs/plugins/downlink/test-data/states.md": "| State |\n| --- |\n| `ready` |",
  }));
  assert.ok(found.includes("docs/plugins/uplink/test-data/: 1 ID is not area-qualified (R-12); npx wf testdata rename-ids qualifies them, such as R-GM-12"), found.join("\n"));
  assert.ok(found.includes("docs/plugins/downlink/test-data/states.md:3: state ready is also defined at docs/plugins/uplink/test-data/states.md:3; a name is unique across the app"), found.join("\n"));
});

test("comments and strings are the text of code, in each language", () => {
  const spans = (text, path) => textSpans(text, path).map(([a, b]) => text.slice(a, b));
  const rows = [
    ["a.rs", "x /* a /* b */ c */ y", ["/* a /* b */ c */"]],
    ["a.rs", 'r#"D1 "q""# D2', ['r#"D1 "q""#']],
    ["a.rs", "let c = '\"'; // D1", ["// D1"]],
    ["a.ts", "`D1 ${D10} D2` + 'D3'", ["`D1 ", " D2`", "'D3'"]],
    ["a.py", "x = D1  # D2\n'''D3\nD4'''", ["# D2", "'''D3\nD4'''"]],
  ];
  for (const [path, text, want] of rows) assert.deepEqual(spans(text, path), want, text);
});

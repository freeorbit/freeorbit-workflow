// An ask page's blocks: text, diffs, sections, parts, named sources, charts, diagrams, timelines, and boards.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { EXAMPLES } from "../lib/command/build.mjs";
import { buildPage } from "../lib/page.mjs";
import { normalize } from "../lib/spec.mjs";
import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { KIT_KINDS } from "../../../shared/kinds.mjs";
import { example, project } from "./fixtures/ask.mjs";

const here = dirname(fileURLToPath(import.meta.url));

test("blocks: text is kept as Markdown, which the page parses", () => {
  const { spec } = normalize({ id: "a", title: "t", questions: [{ id: "q", text: "x" }], blocks: [{ type: "text", text: "## Hi" }] });
  assert.equal(spec.sections[0].blocks[0].source, "## Hi");
  assert.equal(spec.sections[0].blocks[0].nodes, undefined, "the page parses it (test/ask-markdown.test.mjs), so a better parser shows pages built before");
});

test("blocks: a diff works out what was removed and added, by line or word", async () => {
  const { diffOps } = await import("../lib/blocks.mjs");
  assert.deepEqual(diffOps("a\nb\nc", "a\nB\nc"), [{ op: "same", s: "a" }, { op: "del", s: "b" }, { op: "add", s: "B" }, { op: "same", s: "c" }]);
  const words = diffOps("Add account now", "Connect an account now", "word");
  assert.deepEqual(words.filter((o) => o.op === "del").map((o) => o.s.trim()), ["Add"]);
  assert.equal(words.filter((o) => o.op !== "del").map((o) => o.s).join(""), "Connect an account now", "the after side reads back whole");
  assert.equal(words.filter((o) => o.op !== "add").map((o) => o.s).join(""), "Add account now", "the before side reads back whole");
});

test("blocks: sections are checked, the questions go in one place, and a part is filled in", async () => {
  const sources = (name) => (name === "open-questions" ? { columns: [{ key: "id", label: "ID" }], rows: [{ id: "Q-001" }], empty: "" } : null);
  const parts = { checks: [{ type: "table", title: "Release {version}", columns: ["Check"], rows: [["ok"]] }] };
  const base = { id: "a", title: "t", questions: [{ id: "q", text: "x" }] };
  const run = (more, config = merge(DEFAULTS, {})) => normalize({ ...base, ...more }, {}, { config, parts, source: sources });
  const good = run({ sections: [{ title: "S", blocks: [{ type: "stats", items: [{ label: "L", value: "1", tone: "ok" }] }, { type: "table", source: "open-questions" }, { type: "part", name: "checks", with: { version: "0.3" } }, { type: "questions" }] }] });
  assert.deepEqual(good.problems, []);
  assert.deepEqual(good.spec.sections[0].blocks.map((b) => b.type), ["stats", "table", "table", "questions"]);
  assert.equal(good.spec.sections[0].blocks[2].title, "Release 0.3");
  assert.deepEqual(good.spec.sections[0].blocks[1].rows, [["Q-001"]]);
  const placed = run({ blocks: [{ type: "text", text: "hi" }] });
  assert.equal(placed.spec.sections.at(-1).blocks[0].type, "questions", "with no questions block, they come after");
  const bad = (more) => run(more).problems.join("\n");
  assert.match(bad({ blocks: [{ type: "html", html: "<b>" }] }), /type is one of text, code, stats, table, diff, chart, diagram, erd, timeline, board, pictures, questions, part/);
  assert.match(bad({ blocks: [{ type: "questions" }, { type: "questions" }] }), /one questions block at most/);
  assert.match(bad({ blocks: [{ type: "table", source: "/etc/passwd" }] }), /no source \/etc\/passwd/);
  assert.match(bad({ blocks: [{ type: "part", name: "missing" }] }), /no part missing/);
  assert.match(bad({ blocks: [{ type: "stats", items: [{ label: "L", value: "1", tone: "shiny" }] }] }), /tone is ok, warn, bad, or info/);
  assert.match(bad({ blocks: [{ type: "text", text: "x".repeat(4001) }] }), /at most 4000 characters/);
  assert.match(bad({ blocks: [{ type: "table", columns: ["a"], rows: Array.from({ length: 501 }, () => ["x"]) }] }), /at most 500 rows/);
  assert.match(bad({ blocks: [{ type: "text", text: "x" }], sections: [] }), /blocks or sections, not both/);
  const nested = normalize({ ...base, blocks: [{ type: "part", name: "outer" }] }, {}, { parts: { outer: [{ type: "part", name: "checks" }], checks: parts.checks } }).problems.join();
  assert.match(nested, /a part does not use a part/);
});

test("blocks: a page or a project turns block kinds and features off", () => {
  const base = { id: "a", title: "t", questions: [{ id: "q", text: "x" }], blocks: [{ type: "text", text: "hi" }, { type: "stats", items: [{ label: "L", value: "1" }] }] };
  const project = merge(DEFAULTS, { ask: { off: ["stats", "palette"] } });
  const { spec, problems } = normalize({ ...base, off: ["bulk"], on: ["palette"] }, {}, { config: project });
  assert.deepEqual(problems, []);
  assert.deepEqual(spec.sections[0].blocks.map((b) => b.type), ["text"], "stats is off for the project");
  assert.deepEqual(spec.off, ["bulk"], "palette came back on for this page");
  assert.match(normalize({ ...base, off: ["everything"] }, {}, {}).problems.join(), /"everything" is not a block kind, a question type, or a page feature/);
});

test("blocks: the named sources read the project's logs, and an absent one is an empty table", async () => {
  const { sourcesFor } = await import("../lib/sources.mjs");
  const root = mkdtempSync(join(tmpdir(), "wf-ask-src-"));
  const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }] });
  const source = sourcesFor(root, config);
  assert.match(source("open-questions").empty, /No docs\/log\/open-questions\.md/);
  for (const dir of ["docs/log/decisions", "docs/log/review"]) mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(join(root, config.logs.openQuestions), readFileSync(join(here, "../../docs/test/fixtures/questions/open.md"), "utf8"));
  assert.ok(source("open-questions").rows.length > 0);
  writeFileSync(join(root, config.logs.ledger), "# Findings\n\n| ID | Severity | Status | Title | Where |\n| --- | --- | --- | --- | --- |\n| [SEC-001](#sec-001) | Medium | proposed | A | `a.mjs:1` |\n| [SEC-002](#sec-002) | Low | verified | B | `b.mjs:2` |\n\n## Open\n\n| ID | x |\n| --- | --- |\n| SEC-009 | not summary |\n");
  assert.deepEqual(source("ledger").rows, [{ id: "SEC-001", severity: "Medium", status: "proposed", title: "A", where: "a.mjs:1" }]);
  // Open is proposed, accepted, or deferred, as ledger.py counts it; a fixed finding waits for review.
  writeFileSync(join(root, config.logs.ledger), "| ID | Severity | Status | Title | Where |\n| --- | --- | --- | --- | --- |\n| [A-1](#a-1) | Low | accepted | a \\| b | x |\n| [A-2](#a-2) | Low | deferred | b | x |\n| [A-3](#a-3) | Low | fixed | c | x |\n| [A-4](#a-4) | Low | accepted-risk | d | x |\n| [A-5](#a-5) | Low | superseded | e | x |\n");
  assert.deepEqual(source("ledger").rows.map((r) => r.id), ["A-1", "A-2"]);
  assert.equal(source("ledger").rows[0].title, "a | b", "an escaped pipe is part of its cell");
  // The ledger is review's: while review is off, the source is empty, whatever the file holds.
  const off = sourcesFor(root, { ...config, features: { review: "off" } })("ledger");
  assert.deepEqual([off.rows, off.empty], [[], "Review is off in this project."]);
  // A log path from the config is read only inside the project.
  const outside = mkdtempSync(join(tmpdir(), "wf-ask-out-"));
  writeFileSync(join(outside, "q.md"), "secret");
  for (const path of [join(outside, "q.md"), `../${outside.split("/").pop()}/q.md`]) {
    assert.equal(sourcesFor(root, { ...config, logs: { ...config.logs, openQuestions: path } })("open-questions").rows.length, 0);
  }
  symlinkSync(join(outside, "q.md"), join(root, "docs/log/link.md"));
  assert.match(sourcesFor(root, { ...config, logs: { ...config.logs, openQuestions: "docs/log/link.md" } })("open-questions").empty, /No docs\/log\/link\.md/, "a link that leads out is not followed");
  assert.equal(source("decisions").empty, "No decisions yet.");
  assert.equal(source("../secrets"), null);
});

test("the block example and its part build", async () => {
  const { projectParts } = await import("../lib/command/context.mjs");
  const dir = join(EXAMPLES, "../blocks");
  const root = mkdtempSync(join(tmpdir(), "wf-ask-parts-"));
  mkdirSync(join(root, ".workflow/ask-parts"), { recursive: true });
  writeFileSync(join(root, ".workflow/ask-parts/release-checks.json"), readFileSync(join(dir, "release-checks.json")));
  writeFileSync(join(root, ".workflow/ask-parts/bad.json"), "{}");
  const { parts, problems } = projectParts(root);
  assert.deepEqual(Object.keys(parts), ["release-checks"]);
  assert.match(problems.join(), /bad\.json: a part is a list of blocks/);
  const spec = JSON.parse(readFileSync(join(dir, "status.json"), "utf8"));
  const out = normalize(spec, {}, { parts, source: () => ({ columns: [{ key: "id", label: "ID" }], rows: [], empty: "None." }) });
  assert.deepEqual(out.problems, []);
  assert.deepEqual(out.spec.sections.map((s) => s.blocks.map((b) => b.type).join(",")), ["stats,text,table", "table,table", "diff,diff,questions"]);
});

// --- richer answers -----------------------------------------------------------

const oneBlock = (b, extra = {}) => {
  const { spec, problems } = normalize({ id: "viz", title: "Viz", questions: [{ id: "q", text: "Fine?" }], blocks: [b], ...extra });
  return { block: spec?.sections?.[0]?.blocks?.[0], problems: problems.join(" | ") };
};

test("charts: a bar or line chart is labels and series on one axis, and a tile's trend is a sparkline", () => {
  const chart = (extra) => oneBlock({ type: "chart", labels: ["a", "b"], series: [{ name: "One", values: [1, null] }], ...extra });
  const ok = chart({ kind: "line", unit: "ms" });
  assert.equal(ok.problems, "");
  assert.deepEqual({ kind: ok.block.kind, unit: ok.block.unit, values: ok.block.series[0].values }, { kind: "line", unit: "ms", values: [1, null] });
  assert.equal(chart({}).block.kind, "bar");
  assert.match(chart({ kind: "pie" }).problems, /a chart's kind is bar or line; a sparkline is a stats tile's trend/);
  assert.match(chart({ series: [{ values: [1] }] }).problems, /series 1 has one number, or null, for each label/);
  assert.match(chart({ series: [{ values: [1, "2"] }] }).problems, /one number, or null/);
  assert.match(chart({ series: Array.from({ length: 9 }, () => ({ values: [1, 2] })) }).problems, /at most 8 series; fold the rest into "Other"/);
  assert.match(chart({ kind: "line", stacked: true }).problems, /only a bar chart stacks/);
  assert.match(chart({ stacked: true, series: [{ values: [1, -2] }] }).problems, /a stacked chart has no values below 0/);
  assert.match(chart({ labels: [] , series: [] }).problems, /a chart has labels/);
  const tile = oneBlock({ type: "stats", items: [{ label: "Bugs", value: "23", trend: [41, 30, 23] }, { label: "Odd", value: "1", trend: ["x"] }] });
  assert.deepEqual(tile.block.items[0].trend, [41, 30, 23]);
  assert.match(tile.problems, /tile 2's trend is one to 60 numbers/);
});

test("diagrams: boxes are ranked by what points to them, and a loop's arrow is marked back", async () => {
  const { layout } = await import("../lib/blocks.mjs");
  const { nodes, links } = layout([{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }], [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }, { from: "a", to: "d" }, { from: "d", to: "c" }]);
  assert.deepEqual(nodes.map((n) => `${n.id}${n.rank}.${n.order}`), ["a0.0", "b1.0", "c2.0", "d1.1"]);
  assert.deepEqual(links.map((l) => l.back), [false, false, true, false, false]);
  const self = layout([{ id: "a" }], [{ from: "a", to: "a" }]);
  assert.equal(self.links[0].back, true, "an arrow to itself is a loop");
  const d = oneBlock({ type: "diagram", direction: "down", nodes: ["x", { id: "y", label: "Why", tone: "ok" }], links: [{ from: "x", to: "y", label: "then" }] });
  assert.equal(d.problems, "");
  assert.deepEqual({ dir: d.block.direction, label: d.block.nodes[1].label, rank: d.block.nodes[1].rank }, { dir: "down", label: "Why", rank: 1 });
  assert.match(oneBlock({ type: "diagram", nodes: ["x", "x"], links: [{ from: "x", to: "z" }] }).problems, /node ids repeat.*link 1 goes from a node to a node/);
  assert.match(oneBlock({ type: "diagram", nodes: Array.from({ length: 41 }, (_, i) => `n${i}`) }).problems, /at most 40 nodes/);
  assert.match(oneBlock({ type: "diagram", nodes: [{ id: "x", tone: "pink" }] }).problems, /node 1's tone is ok, warn, bad, or info/);
});

test("timelines and boards are checked", () => {
  const t = oneBlock({ type: "timeline", events: [{ date: "2026-11-02", title: "Cut", state: "done" }, { title: "Ship", state: "soon" }, { state: "next" }] });
  assert.equal(t.block.events[0].state, "done");
  assert.match(t.problems, /event 2's state is done, now, or next.*event 3 has a title/);
  assert.match(oneBlock({ type: "timeline", events: [] }).problems, /a timeline lists its events/);
  const b = oneBlock({ type: "board", columns: ["todo", { id: "done", title: "Done" }], cards: [{ title: "A", column: "todo", tags: ["x"], owner: "Ken" }, { title: "B", column: "later" }] });
  assert.deepEqual(b.block.lanes, [{ id: "todo", title: "todo" }, { id: "done", title: "Done" }]);
  assert.deepEqual(b.block.cards[0], { title: "A", column: "todo", note: "", tone: "", owner: "Ken", tags: ["x"] });
  assert.match(b.problems, /card 2's column is one of todo, done/);
  assert.match(oneBlock({ type: "board", columns: [] }).problems, /a board lists its columns/);
});

test("the chart example builds, and the new blocks turn off like the rest", () => {
  const raw = JSON.parse(readFileSync(join(EXAMPLES, "../blocks/charts.json"), "utf8"));
  const { spec, problems } = normalize(raw);
  assert.deepEqual(problems, []);
  assert.deepEqual(spec.sections.map((s) => s.blocks.map((b) => b.type).join(",")), ["stats,chart,chart,chart", "diagram,timeline,board,questions"]);
  const off = normalize({ ...raw, off: ["chart", "diagram", "board"] }).spec;
  assert.deepEqual(off.sections.map((s) => s.blocks.map((b) => b.type).join(",")), ["stats", "timeline,questions"]);
  const { root, view } = project(raw);
  assert.deepEqual(buildPage(root, view, raw, KIT_KINDS).problems ?? [], []);
});

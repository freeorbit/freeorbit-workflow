import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { cell, proofPath, readProof, readWalks, withBypass, withPart, withSentences, withWalks } from "../../docs/lib/logs/proof.mjs";
import * as part from "../../proof/lib/part.mjs";
import { specOf } from "../lib/trace.mjs";

/** A chunk's part by its areas' specs, as wf testdata proof makes it. */
const proofPart = (ctx, chunk, read) => part.proofPart(ctx, chunk, read, specOf(ctx.config, read));
import { testsCiting } from "../../proof/lib/cites.mjs";

const DIR = "docs/plugins/uplink/test-data";
const STORIES = "docs/plugins/uplink/user-stories.md";
const config = merge(DEFAULTS, { areas: [{ id: "uplink", prefix: "GM", docs: "docs/plugins/uplink" }], stories: { files: ["docs/plugins/*/user-stories.md"] }, testdata: { chunkScope: "all" } });
const story = (id, lines) => `### ${id}. A story\n\nAs a user, I want it.\n\nAcceptance:\n\n${lines.map((l) => `- ${l}`).join("\n")}\n`;
const HEAD = "| Chunk | Title | Who | Stories | Status |\n| --- | --- | --- | --- | --- |\n";

/** A chunk, 37d, with a line a named test proves, one a rule's test proves, a walk, one for later, and a low-risk one. */
const texts = () => ({
  [STORIES]: story("GM-06", ["Shown", "Kept on restart", "Looks right", "Needs CH-14", "Rarely matters"]),
  [`${DIR}/README.md`]: "# Test data\n",
  [`${DIR}/flow.md`]: [
    "| Line | By |", "| --- | --- |", "| GM-06.2 | R-GM-01 |", "| GM-06.3 | walk |", "| GM-06.4 | CH-14 |", "",
    "| ID | Category | Rule | Stories | Accepted | By |", "| --- | --- | --- | --- | --- | --- |", "| R-GM-01 | State | Kept on restart | GM-06 | 2026-11-14 | |",
  ].join("\n"),
  "crates/a/src/lib.rs": "#[test]\n// GM-06.1\nfn the_list_is_shown() {\n}\n#[test]\n// R-GM-01\nfn state_survives_a_restart() {\n}\n",
  "tests/e2e/flow.spec.ts": "// GM-06.1 again, as a whole file\n",
  "docs/log/build-order.md": `${HEAD}| 37d | Uplink | developer | GM-06 | In progress |\n| CH-14 | Later | developer | GM-06 | Not started |\n`,
  "docs/log/chunks-done.md": HEAD,
});
const ctxOf = (all) => ({ config, tracked: Object.keys(all), files: (p) => all[p] ?? "" });

test("tests that cite an ID are named, Rust's snake_case and all, and a whole test file is named by its path", () => {
  const all = texts();
  const cites = testsCiting(ctxOf(all), ["GM-06.1", "R-GM-01"]);
  assert.deepEqual(cites.get("GM-06.1").map(({ text: _, ...each }) => each), [{ path: "crates/a/src/lib.rs", line: 3, name: "the_list_is_shown" }, { path: "tests/e2e/flow.spec.ts", line: null, name: null }]);
  assert.deepEqual(cites.get("R-GM-01").map((each) => each.name), ["state_survives_a_restart"]);
});

test("a chunk's proof part says how each line was proven: a test by name, a rule's test, a walk, later, or not checked", () => {
  const all = texts();
  const { markdown } = proofPart(ctxOf(all), "37d", (p) => all[p] ?? "");
  assert.match(markdown, /^Stories: GM-06\.\n/, "no word of gates: it can run alone");
  assert.match(markdown, /### Story GM-06\n\n\| Line \| How it was proven \| By \|/);
  assert.match(markdown, /\| GM-06\.1 \| test \| "the list is shown" in crates\/a\/src\/lib\.rs:3; the test file tests\/e2e\/flow\.spec\.ts \|/);
  assert.match(markdown, /\| GM-06\.2 \| test of R-GM-01 \| "state survives a restart" in crates\/a\/src\/lib\.rs:7 \|/);
  assert.match(markdown, /\| GM-06\.3 \| walk \| on the sign-off page \|/);
  assert.match(markdown, /\| GM-06\.4 \| later \| CH-14 \|/);
  assert.match(markdown, /\| GM-06\.5 \| not proven \| nothing cites it \|/, "with every line held, as warn mode lets through");
  assert.match(markdown, /### Rules\n\n\| Rule \| How it was proven \| By \|\n\| --- \| --- \| --- \|\n\| R-GM-01 \| test \|/);
  // The board reads the lines back, by their IDs, and never the rules.
  const read = readProof(withPart("", "37d", markdown), "37d");
  assert.deepEqual([...read.keys()], ["GM-06.1", "GM-06.2", "GM-06.3", "GM-06.4", "GM-06.5"]);
  assert.deepEqual(read.get("GM-06.4"), { how: "later", by: "CH-14" });
  assert.equal(readProof(withPart("", "37d", markdown), "37e").size, 0, "only the chunk's own part");
  // A walk signed off, kept in the proof file, is named with who walked it and their note.
  const walked = { ...all, [proofPath(config, "37d")]: withWalks("", "37d", new Map([["GM-06.3", { chunk: "37d", verdict: "done", who: "Sam, owner", date: "2026-12-20", note: "tried | with two" }]])) };
  assert.match(proofPart(ctxOf(walked), "37d", (p) => walked[p] ?? "").markdown, /\| GM-06\.3 \| walked \| Sam, owner, 2026-12-20: "tried \\\| with two" \|/);
  // An objection is said; a line its By says was walked in this chunk is proven before the row moves, and said as walked.
  const objected = { ...all, [proofPath(config, "37d")]: withWalks("", "37d", new Map([["GM-06.3", { chunk: "37d", verdict: "object", who: "Sam, owner", date: "2026-12-20", note: "unclear" }]])) };
  assert.match(proofPart(ctxOf(objected), "37d", (p) => objected[p] ?? "").markdown, /\| GM-06\.3 \| objected \| Sam, owner, 2026-12-20: "unclear" \|/);
  const byWalked = { ...objected, [`${DIR}/flow.md`]: all[`${DIR}/flow.md`].replace("| GM-06.3 | walk |", "| GM-06.3 | walked 37d |") };
  assert.match(proofPart(ctxOf(byWalked), "37d", (p) => byWalked[p] ?? "").markdown, /\| GM-06\.3 \| objected \|/, "its By says walked, but the page objected");
  const clean = { ...all, [`${DIR}/flow.md`]: all[`${DIR}/flow.md`].replace("| GM-06.3 | walk |", "| GM-06.3 | walked 37d |") };
  assert.match(proofPart(ctxOf(clean), "37d", (p) => clean[p] ?? "").markdown, /\| GM-06\.3 \| walked \| walked 37d \|/);
  // A test that cites a line with underscores is named, never taken for a walk.
  const snake = { ...all, "crates/a/src/lib.rs": "#[test]\n// R_GM_01\nfn kept() {\n}\n" };
  assert.match(proofPart(ctxOf(snake), "37d", (p) => snake[p] ?? "").markdown, /\| R-GM-01 \| test \| "kept" in crates\/a\/src\/lib\.rs:3 \|/);
});

test("each chunk and lane has its own file, the walks survive every rewrite and Windows line ends, and a name that is no chunk is refused", () => {
  assert.equal(proofPath(config, "CH-01-fe"), "docs/log/proof/CH-01-fe.md", "a lane's own file, so parallel lanes never write one file");
  for (const bad of ["../../../CLAUDE", "CH-01/x", "CH-01\n## Walks", ""]) assert.throws(() => proofPath(config, bad), /is not a chunk's id/);
  const file = withWalks(withPart("", "CH-01-fe", "front"), "CH-01-fe", new Map([["GM-01.1", { chunk: "CH-01-fe", verdict: "object", who: "Bo", date: "2026-12-20", note: "a | pipe" }]]));
  assert.match(file, /^# Proof of CH-01-fe\n/);
  assert.ok(file.indexOf("## CH-01-fe") < file.indexOf("## Walks"), "the proof, then the walks");
  assert.deepEqual(readWalks(withPart(file, "CH-01-fe", "front again")).get("GM-01.1"), { chunk: "CH-01-fe", verdict: "object", who: "Bo", date: "2026-12-20", note: "a | pipe" });
  assert.equal(withPart(file, "CH-01-fe", "front"), file, "the same part again changes nothing");
  const crlf = file.replace(/\n/g, "\r\n");
  assert.equal(readWalks(crlf).size, 1, "a checkout with Windows line ends keeps its walks");
  assert.equal(withPart(crlf, "CH-01-fe", "front"), file);
});

test("a cell shows a note as written: no link, image, tag, or code renders, and it is plain the same way twice", () => {
  const note = "see [here](https://x) ![i](https://y) </td><b>x</b> `code` | ok\nnext";
  const once = cell(note);
  assert.equal(once, "see (here)(https://x) !(i)(https://y) &lt;/td&gt;&lt;b&gt;x&lt;/b&gt; 'code' \\| ok next");
  const back = readWalks(withWalks("", "37d", new Map([["GM-06.1", { chunk: "37d", verdict: "done", who: "Sam", date: "2026-12-20", note }]]))).get("GM-06.1").note;
  assert.equal(cell(back), once, "read back and written again, nothing changes");
});

test("doc:check asks no index row for a proof file, and holds none of its cells to a length; its opening words are within a block's", async () => {
  const { problems } = await import("../../docs/lib/check.mjs");
  const { project } = await import("../../config/lib/config.mjs");
  const { execFileSync } = await import("node:child_process");
  const root = mkdtempSync(join(tmpdir(), "wf-proof-index-"));
  const files = { ".workflow/config.json": '{"docs":{"synced":[],"notHeld":[]}}', "docs/README.md": "# Docs\n", "docs/log/proof/37d.md": withBypass(withSentences(withPart("", "37d", `| Line | By |\n| --- | --- |\n| GM-01.1 | ${"word ".repeat(60)}|`), "37d", new Map([["GM-01.1", { sentence: "x", stamp: "" }]])), "37d", { who: "@sam", date: "2026-12-20", reason: "CI" }), "docs/log/table.md": `# Table\n\n| Line | By |\n| --- | --- |\n| x | ${"word ".repeat(60)}|\n`, "docs/other.md": "# Other\n" };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "-A"], { cwd: root });
  const found = await problems(project(root), "2026-12-20");
  assert.ok(found.includes("docs/README.md: no row for docs/other.md"), "the index check runs");
  assert.ok(found.some((line) => line.startsWith("docs/log/table.md:5: column 2 has 60 words")), "the cell check runs");
  assert.ok(!found.some((line) => line.includes("proof/37d.md")), found.join("\n"));
});

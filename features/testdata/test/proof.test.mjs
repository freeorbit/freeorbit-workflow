import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { proofPath, readWalks, withPart, withWalks } from "../../docs/lib/logs/proof.mjs";
import { proofPart, runProof } from "../lib/proof.mjs";
import { testsCiting } from "../lib/trace.mjs";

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
  assert.deepEqual(cites.get("GM-06.1"), [{ path: "crates/a/src/lib.rs", line: 3, name: "the_list_is_shown" }, { path: "tests/e2e/flow.spec.ts", line: null, name: null }]);
  assert.deepEqual(cites.get("R-GM-01").map((each) => each.name), ["state_survives_a_restart"]);
});

test("a chunk's proof part says how each line was proven: a test by name, a rule's test, a walk, later, or not checked", () => {
  const all = texts();
  const { markdown } = proofPart(ctxOf(all), "37d", (p) => all[p] ?? "");
  assert.match(markdown, /^Stories: GM-06\. Every gate of `wf done chunk 37d` passed\./);
  assert.match(markdown, /### Story GM-06\n\n\| Line \| How it was proven \| By \|/);
  assert.match(markdown, /\| GM-06\.1 \| test \| "the list is shown" in crates\/a\/src\/lib\.rs:3; tests\/e2e\/flow\.spec\.ts \|/);
  assert.match(markdown, /\| GM-06\.2 \| test of R-GM-01 \| "state survives a restart" in crates\/a\/src\/lib\.rs:7 \|/);
  assert.match(markdown, /\| GM-06\.3 \| walk \| on the sign-off page \|/);
  assert.match(markdown, /\| GM-06\.4 \| later \| CH-14 \|/);
  assert.match(markdown, /\| GM-06\.5 \| not proven \| nothing cites it \|/, "with every line held, as warn mode lets through");
  assert.match(markdown, /### Rules\n\n\| Rule \| How it was proven \| By \|\n\| --- \| --- \| --- \|\n\| R-GM-01 \| test \|/);
  // A walk signed off, kept in the proof file, is named with who walked it and their note.
  const walked = { ...all, [proofPath(config, "37d")]: withWalks("", "37d", new Map([["GM-06.3", { chunk: "37d", verdict: "done", who: "Sam, owner", date: "2026-12-20", note: "tried | with two" }]])) };
  assert.match(proofPart(ctxOf(walked), "37d", (p) => walked[p] ?? "").markdown, /\| GM-06\.3 \| walked \| Sam, owner, 2026-12-20: "tried \\\| with two" \|/);
});

test("the proof file keeps each chunk's part, a lane's in its chunk's file, and the walks through every rewrite", () => {
  const one = withPart("", "CH-01-fe", "front");
  const two = withPart(withWalks(one, "CH-01", new Map([["GM-01.1", { chunk: "CH-01-fe", verdict: "object", who: "Bo", date: "2026-12-20", note: "a | pipe" }]])), "CH-01-be", "back");
  assert.equal(proofPath(config, "CH-01-fe"), "docs/log/proof/CH-01.md");
  assert.match(two, /^# Proof of CH-01\n/);
  assert.ok(two.indexOf("## CH-01-be") < two.indexOf("## CH-01-fe") && two.indexOf("## CH-01-fe") < two.indexOf("## Walks"), "parts by id, the walks last");
  assert.deepEqual(readWalks(withPart(two, "CH-01-fe", "front again")).get("GM-01.1"), { chunk: "CH-01-fe", verdict: "object", who: "Bo", date: "2026-12-20", note: "a | pipe" });
  assert.equal(withPart(two, "CH-01-be", "back"), two, "the same part again changes nothing");
});

test("wf testdata proof --chunk writes the part, says when it is as written, and refuses a chunk with no row", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-proof-"));
  for (const [path, text] of Object.entries(texts())) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const all = texts();
  const ctx = ctxOf(all);
  const out = [];
  assert.equal(runProof(root, ctx, ["--chunk", "37d"], (line) => out.push(line)), 0);
  assert.match(out[0], /docs\/log\/proof\/37d\.md: wrote 37d's proof/);
  assert.match(readFileSync(join(root, "docs/log/proof/37d.md"), "utf8"), /## 37d\n\nStories: GM-06/);
  assert.equal(runProof(root, ctx, ["--chunk", "37d"], (line) => out.push(line)), 0);
  assert.match(out[1], /as written/);
  assert.equal(runProof(root, ctx, ["--chunk", "CH-99"], (line) => out.push(line)), 2);
  assert.equal(runProof(root, ctx, ["--chunk"], (line) => out.push(line)), 2);
});

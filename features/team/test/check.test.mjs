// A team server takes a page only as the kit makes one (features/team/lib/check.mjs):
// every page the kit's own examples build passes, and a page past the kit's
// limits, which no kit made, is refused before any viewer draws it.

import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { buildPage } from "../../../lib/ask/page.mjs";
import { KIT_KINDS } from "../../../lib/design/annotate.mjs";
import { specProblem } from "../lib/check.mjs";

const EXAMPLES = fileURLToPath(new URL("../../../plugins/core/skills/ask-page/examples/", import.meta.url));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

/** The page an example builds, with a one-pixel stand-in for each picture it names. */
function built(file) {
  const root = mkdtempSync(join(tmpdir(), "wf-team-check-"));
  cpSync(EXAMPLES, join(root, "examples"), { recursive: true });
  const raw = JSON.parse(readFileSync(join(EXAMPLES, file), "utf8"));
  for (let tries = 0; ; tries += 1) {
    try {
      return buildPage(root, join(root, ".cache/view"), raw, KIT_KINDS).spec;
    } catch (error) {
      const missing = error.message.match(/^(\S+\.png) does not exist/);
      if (!missing || tries > 20) throw error;
      mkdirSync(join(root, dirname(missing[1])), { recursive: true });
      writeFileSync(join(root, missing[1]), PNG);
    }
  }
}

test("every page the kit's examples build is one a team server takes", () => {
  const files = readdirSync(EXAMPLES).filter((f) => f.endsWith(".json"));
  assert.ok(files.length >= 10);
  for (const file of files) {
    const spec = built(file);
    assert.equal(specProblem(spec, spec.id), "", file);
  }
});

test("a page past the kit's limits is refused: blocks a page, list and text sizes, and pictures that are not the page's", () => {
  const spec = built("status.json");
  const text = (n) => ({ type: "text", title: "", note: "", html: "x".repeat(n) });
  const page = (sections) => ({ ...spec, sections });
  assert.equal(specProblem(page([{ title: "", note: "", blocks: [{ type: "questions", title: "", note: "" }] }]), spec.id), "");
  const many = Array.from({ length: 31 }, () => text(10));
  assert.match(specProblem(page([{ title: "a", note: "", blocks: many }, { title: "b", note: "", blocks: many }]), spec.id), /at most 60 blocks/);
  assert.match(specProblem(page([{ title: "", note: "", blocks: [text(20_001)] }]), spec.id), /blocks the page draws/);
  const rows = { type: "table", title: "", note: "", columns: ["a"], rows: Array.from({ length: 10_001 }, () => ["1"]) };
  assert.match(specProblem(page([{ title: "", note: "", blocks: [rows] }]), spec.id), /blocks the page draws/);
  const away = { type: "pictures", title: "", note: "", items: [{ src: "https://example.test/x.png", label: "x" }] };
  assert.match(specProblem(page([{ title: "", note: "", blocks: [away] }]), spec.id), /blocks the page draws/);
  assert.match(specProblem({ ...spec, launch: { runs: [], details: { deep: [away] } } }, spec.id), /launch details/);
  // The kit counts the blocks a spec lists, 60 at most, and adds a questions block where none places them.
  const sixty = Array.from({ length: 60 }, () => text(10));
  assert.equal(specProblem(page([{ title: "", note: "", blocks: sixty.slice(0, 30) }, { title: "", note: "", blocks: [...sixty.slice(30), { type: "questions", title: "", note: "" }] }]), spec.id), "");
  let deep = "x";
  for (let i = 0; i < 12; i++) deep = [deep];
  assert.match(specProblem(page([{ title: "", note: "", blocks: [{ type: "table", title: "", note: "", columns: ["a"], rows: deep }] }]), spec.id), /blocks the page draws/, "nested past the kit's deepest shape");
  assert.match(specProblem(page([{ title: "t".repeat(401), note: "", blocks: [text(1)] }]), spec.id), /blocks the page draws/);
  const runs = Object.fromEntries(Array.from({ length: 301 }, (_, i) => [`run-${i}`, [text(1)]]));
  assert.match(specProblem({ ...spec, launch: { runs: [], details: runs } }, spec.id), /launch details/);
  assert.match(specProblem({ ...spec, launch: { runs: [], details: { deep: Array.from({ length: 21 }, () => text(1)) } } }, spec.id), /launch details/, "a run shows at most 20, as the kit's");
});

test("a page past 4 MB is refused, though each block is within its limits", async () => {
  const { SPEC_MAX } = await import("../lib/check.mjs");
  const spec = built("status.json");
  const q = (i) => ({ ...spec.questions[0], id: `q${i}`, text: "x".repeat(1999), more: Array.from({ length: 20 }, () => ({ type: "text", title: "", note: "", html: "m".repeat(19_000) })) });
  const wide = { ...spec, questions: Array.from({ length: 12 }, (_, i) => q(i)) };
  assert.ok(JSON.stringify(wide).length > SPEC_MAX);
  assert.match(specProblem(wide, spec.id), /at most 4 MB/);
});

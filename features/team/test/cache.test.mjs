// The team server's pages in memory: the inbox walk leaves out a page
// answered long ago, and a write brings it back.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { checkAnswers } from "../../ask/lib/life/answers.mjs";
import { buildPage } from "../../ask/lib/page.mjs";
import { answersPath, askDir } from "../../ask/lib/life/store.mjs";
import { KIT_KINDS } from "../../../shared/kinds.mjs";
import { pageCache } from "../lib/server/cache.mjs";

const opt = (id) => ({ id, label: id.toUpperCase(), why: `${id}, as it says.` });

test("the inbox walk leaves out a page answered long ago, and a write to it brings it back", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-team-perf-cache-"));
  const view = join(dir, "projects", "atlas");
  mkdirSync(view, { recursive: true });
  writeFileSync(join(view, "project.json"), JSON.stringify({ name: "Atlas", kinds: {} }));
  const asked = new Date(Date.now() - 41 * 86_400_000);
  const old = new Date(Date.now() - 40 * 86_400_000);
  for (const id of ["old-one", "new-one"]) {
    const { spec } = buildPage(dir, view, { id, title: id, questions: [{ id: "q1", text: "Pick?", type: "one", options: [opt("a"), opt("b")], recommended: "a", why: "w" }] }, KIT_KINDS);
    const { answers } = checkAnswers(spec, { id, hash: spec.hash, answers: { q1: { choice: "a" } } }, KIT_KINDS);
    mkdirSync(join(view, "answers"), { recursive: true });
    writeFileSync(answersPath(view, id), JSON.stringify(answers));
    // Answered after it was asked: an answers file older than the page is not its answers.
    if (id === "old-one") {
      utimesSync(join(askDir(view, id), "spec.json"), asked, asked);
      utimesSync(answersPath(view, id), old, old);
    }
  }
  const cache = pageCache(join(dir, "projects"), () => {});
  const who = { name: "sam", role: "member", client: false, projects: ["*"] };
  const brief = () => ({ assigned: [] });
  const ids = () => cache.inboxOf(who, brief).map((i) => i.id);
  assert.equal(cache.pages.get("atlas/old-one").line.state, "answered");
  assert.deepEqual(ids(), ["new-one"]);
  assert.deepEqual(ids(), ["new-one"], "and on the next poll");
  assert.ok(cache.pages.has("atlas/old-one"), "it is still served");
  // Answered again now: written, and refreshed.
  writeFileSync(answersPath(view, "old-one"), readFileSync(answersPath(view, "old-one")));
  cache.refresh("atlas", "old-one");
  assert.deepEqual(ids().sort(), ["new-one", "old-one"]);
});


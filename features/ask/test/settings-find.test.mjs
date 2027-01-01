// The search of a settings page: its rules (features/ask/lib/browser/find.js) on a few entries, and, in a browser, what
// a person's own words find on the real page.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { resolveConfig } from "../../config/lib/config.mjs";
import { settingsSpec, statesOf } from "../../config/lib/settingspage.mjs";
import { js, openPage, type } from "./fixtures/page-browser.mjs";

const sandbox = { window: {} };
runInNewContext(readFileSync(new URL("../lib/browser/find.js", import.meta.url), "utf8"), sandbox);
const { indexOf, find } = sandbox.window.wfAskFind;

const entry = (id, label, more = {}) => ({ id, label, key: id, help: "", options: "", place: "", value: "", ...more });
/** The ids a text finds among these entries, `also` being what people call them. */
const found = (text, entries, also = []) => [...find(indexOf(entries, also), text)];

const SOME = [
  entry("design.base", "Your main branch", { help: "New work starts from it.", place: "Branches Git and GitHub", value: "main" }),
  entry("ai.tools", "AI tools", { help: "Which assistants read the docs." }),
  entry("review.gates.pr", "Review on every pull request", { help: "The least review a pull request needs.", options: "None Light Deep", place: "When a review happens Code review" }),
  entry("disk.minimumGb", "Space to keep free", { help: "In GB, on your computer." }),
  entry("branches.slugMax", "Longest branch name", { help: "Counted after the slash." }),
];

test("a word is found whole, by its start, or with another ending", () => {
  assert.deepEqual(found("AI", SOME), ["ai.tools"], "no main, and no again");
  assert.deepEqual(found("reviews", SOME), ["review.gates.pr"]);
  assert.deepEqual(found("bran", SOME).sort(), ["branches.slugMax", "design.base"]);
});

test("a word inside another is not found, even where nothing else is: AI is not in main", () => {
  assert.deepEqual(found("AI", SOME.filter(({ id }) => id !== "ai.tools")), []);
});

test("the settings with every word come alone, and those with some only where none has them all", () => {
  assert.deepEqual(found("main branch", SOME), ["design.base"]);
  assert.deepEqual(found("branch zebra", SOME).sort(), ["branches.slugMax", "design.base"]);
  assert.deepEqual(found("zebra", SOME), []);
});

test("small words and capitals say nothing, and a number is a value to set", () => {
  assert.deepEqual(found("How do I change the MAIN branch?", SOME), ["design.base"]);
  assert.deepEqual(found("50 GB", SOME), ["disk.minimumGb"]);
  assert.deepEqual(found("", SOME), []);
  assert.deepEqual(found("  ?! ", SOME), []);
});

test("a name counts for more than a description, a whole key for most, and one of a long table for less", () => {
  const entries = [entry("a.one", "Something", { help: "The color of a label." }), entry("a.two", "Color"), entry("a.three", "Color", { less: true })];
  assert.deepEqual(found("color", entries), ["a.two", "a.three", "a.one"]);
  assert.equal(found("branches.slugMax", SOME)[0], "branches.slugMax");
  assert.equal(found("slug max", SOME)[0], "branches.slugMax", "a key is read by its words");
});

test("what people call a setting finds it, the likeliest first, though it holds no such word", () => {
  const also = [{ words: "cheaper price money", ids: ["review.gates.pr", "ai.tools"] }];
  assert.deepEqual(found("cheaper", SOME, also), ["review.gates.pr", "ai.tools"]);
  assert.deepEqual(found("cheaper", SOME), []);
});

test("a word in the plural finds the one thing, whatever its ending", () => {
  const entries = [entry("a", "Price"), entry("b", "Issue"), entry("c", "File"), entry("d", "Branch"), entry("e", "Policy"), entry("f", "Check")];
  const plural = { prices: "a", issues: "b", files: "c", branches: "d", policies: "e", checks: "f" };
  assert.deepEqual(Object.fromEntries(Object.keys(plural).map((word) => [word, found(word, entries)[0] ?? "nothing"])), plural);
});

/** What a person types, and the settings that would be right, a feature by its switch's name. */
const WORDS = {
  cheaper: ["review.models.light.review", "review.models.deep.review"],
  price: ["review.models.light.review", "review.models.deep.review"],
  "add person": ["people"],
  teammate: ["people"],
  "who approves": ["decisions.merge", "people"],
  lint: ["tracks.fullCheck", "tracks.check", "check.steps"],
  "50 GB": ["disk.minimumGb"],
  alert: ["ask.notify"],
  evidence: ["tracks.evidence.full", "tracks.evidence.leaveOut"],
  "commit message": ["commits.subject"],
  notify: ["ask.notify"],
  "main branch": ["design.base"],
  e2e: ["End-to-end tests", "e2e.testerModel"],
  "end-to-end testing": ["End-to-end tests", "e2e.testerModel"],
};
let opened = false;
/** What the real page shows for a text, in order: a setting by its path, a feature by its name. */
async function shown(text) {
  if (!opened) {
    const config = resolveConfig({});
    await openPage(settingsSpec(config, statesOf(config, null), { given: {} }));
    opened = true;
  }
  await type(".set-find", text);
  return js(`[...document.querySelectorAll(".set-hit")].map((el) => el.querySelector("[data-setting]")?.dataset.setting ?? el.querySelector("h3, .set-where + b").textContent)`);
}

for (const [text, right] of Object.entries(WORDS)) {
  test(`“${text}” finds a right setting among the first three`, async () => {
    const first = (await shown(text)).slice(0, 3);
    assert.ok(first.some((each) => right.includes(each)), `it finds ${first.join(", ") || "nothing"}`);
  });
}

test("“AI” finds the models and the tools, and not the main branch", async () => {
  const hits = await shown("AI");
  assert.ok(hits.slice(0, 4).includes("ai.tools"), hits.join(", "));
  assert.ok(!hits.includes("design.base"));
});

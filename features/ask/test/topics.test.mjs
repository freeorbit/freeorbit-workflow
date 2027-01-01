// The pages of a settings page: what its spec may lay out, every problem said of one that leaves a setting nowhere or in
// two places, the pages made from the rows of a spec with none, and what the overview and the search go by.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { EXAMPLES } from "../lib/command/build.mjs";
import { normalize } from "../lib/spec.mjs";

/** Two features and a part that is always on, with two settings each, laid out on two pages. */
const SPEC = {
  id: "settings", title: "Settings", template: "settings", local: true,
  features: [
    { id: "review", text: "Code review", detail: "Another agent reads the code.", group: "Features", switch: { id: "features.review", on: true }, fields: [{ id: "review.pr", label: "On pull requests" }, { id: "review.model", label: "Model", more: true }] },
    { id: "app", text: "App testing", switch: { id: "features.app", on: false }, fields: [{ id: "app.name", label: "Name" }] },
    { id: "git", text: "Git", group: "Always on", fields: [{ id: "git.base", label: "Main branch" }, { id: "git.scopes", label: "Scopes" }] },
  ],
  topics: [
    { id: "checks", name: "Checks", family: "The work", intro: "What has to pass.", word: "A chunk is a piece of work.", switch: "review", links: ["git.base"], groups: [
      { id: "main", title: "Reviews", line: "When.", note: "Read this.", open: true, fields: ["review.pr", "review.model"] },
      { id: "app", title: "The app", switch: "app", fields: ["app.name"] },
    ] },
    { id: "git", name: "Git", groups: [{ id: "names", title: "Names", fields: ["git.base", "git.scopes"], table: { heads: ["What", "Value"], rows: [{ label: "Branch", help: "Where work lands", ids: ["git.base"] }, { label: "Scopes", ids: ["git.scopes"] }] } }] },
  ],
};
/** The page with one change, checked. */
const laid = (change = () => {}) => {
  const raw = structuredClone(SPEC);
  change(raw);
  return normalize(raw);
};
const wrong = (change) => laid(change).problems;

test("pages right as they are come through whole, each setting and each switch on one of them", () => {
  const { spec, problems } = laid();
  assert.deepEqual(problems, []);
  assert.deepEqual(spec.topics, [
    { id: "checks", name: "Checks", family: "The work", intro: "What has to pass.", word: "A chunk is a piece of work.", switch: "review", links: ["git.base"], groups: [
      { id: "main", title: "Reviews", line: "When.", note: "Read this.", open: true, switch: "", fields: ["review.pr", "review.model"] },
      { id: "app", title: "The app", line: "", note: "", open: false, switch: "app", fields: ["app.name"] },
    ] },
    { id: "git", name: "Git", family: "", intro: "", word: "", switch: "", links: [], groups: [{ id: "names", title: "Names", line: "", note: "", open: false, switch: "", fields: ["git.base", "git.scopes"], table: { heads: ["What", "Value"], rows: [{ label: "Branch", help: "Where work lands", ids: ["git.base"] }, { label: "Scopes", help: "", ids: ["git.scopes"] }] } }] },
  ]);
});

test("a setting on no page, or in two places, is named, as it could be applied and not seen, or seen twice", () => {
  assert.deepEqual(wrong((raw) => { raw.topics[0].groups[0].fields = ["review.pr"]; }), ["settings on no page: review.model"]);
  assert.deepEqual(wrong((raw) => { raw.topics[1].groups.push({ id: "more", title: "More", fields: ["review.pr"] }); }), ["settings on two pages, or twice on one: review.pr"]);
  assert.deepEqual(wrong((raw) => { raw.topics[0].groups[0].fields.push("review.pr"); }), ["settings on two pages, or twice on one: review.pr"]);
  assert.match(wrong((raw) => { raw.topics = []; }).join("\n"), /settings on no page: review\.pr, review\.model, app\.name, git\.base, git\.scopes/);
});

test("a switch stands on one page, and is the switch of a row that has one", () => {
  assert.deepEqual(wrong((raw) => { delete raw.topics[0].switch; }), ["the switch of review stands on one page"], "on none");
  assert.deepEqual(wrong((raw) => { raw.topics[1].switch = "review"; }), ["the switch of review stands on one page"], "on two");
  assert.deepEqual(wrong((raw) => { raw.topics[1].switch = "git"; }), ["page 2: git is no row with a switch"]);
  assert.deepEqual(wrong((raw) => { raw.topics[1].groups[0].switch = "nope"; }), ["page 2 group 1: nope is no row with a switch"]);
});

test("a page, and a group, has an id and a name, each page its own, and holds only settings there are", () => {
  for (const change of [(page) => delete page.id, (page) => { page.id = "Git Page"; }, (page) => delete page.name]) assert.ok(wrong((raw) => change(raw.topics[1])).includes("page 2: a page of settings has an id, a name, and groups"));
  assert.ok(wrong((raw) => { raw.topics[1] = "git"; }).includes("page 2: a page of settings has an id, a name, and groups"));
  for (const change of [(group) => delete group.id, (group) => { group.id = "A b"; }, (group) => delete group.title]) assert.ok(wrong((raw) => change(raw.topics[0].groups[1])).includes("page 1 group 2: a group has an id, a title, and fields"));
  assert.deepEqual(wrong((raw) => { raw.topics[1].id = "checks"; }), ["two pages of settings have one id"]);
  assert.ok(wrong((raw) => { raw.topics[0].groups[1].fields.push("app.nope"); }).includes("page 1 group 2: app.nope is no setting of the page's rows"));
});

test("a table has a cell for each head, and holds each setting of its group once", () => {
  const table = (change) => wrong((raw) => change(raw.topics[1].groups[0].table));
  const heads = "page 2 group 1: a table has a head for each row's label and each of its settings";
  const held = "page 2 group 1: a table holds each of its group's settings once";
  assert.deepEqual(table((t) => { t.heads.push("More"); }), [heads]);
  assert.deepEqual(table((t) => { delete t.rows[0].label; }), [heads]);
  assert.deepEqual(table((t) => { t.rows.pop(); }), [held], "one left out");
  assert.deepEqual(table((t) => { t.rows[1].ids = ["review.pr"]; }), [held], "one of another group");
});

test("a table that holds one of its settings twice, in another's place, says so", () => {
  assert.deepEqual(wrong((raw) => { raw.topics[1].groups[0].table.rows[1].ids = ["git.base"]; }), ["page 2 group 1: a table holds each of its group's settings once"]);
});

test("a page opens on a page, a row, or a setting, and on nothing else", () => {
  for (const open of ["checks", "app", "git.scopes"]) {
    const { spec, problems } = laid((raw) => { raw.open = open; });
    assert.deepEqual([problems, spec.open], [[], open]);
  }
  assert.deepEqual(wrong((raw) => { raw.open = "nope"; }), ["open names nope, which is no page, row, or setting"]);
});

test("a spec with no pages gets one for each row, its less common settings in a folded group after", () => {
  const { spec, problems } = laid((raw) => { delete raw.topics; raw.open = "git"; });
  assert.deepEqual(problems, []);
  assert.deepEqual(spec.topics.map(({ id, name, family, intro, switch: turns }) => [id, name, family, intro, turns]), [["review", "Code review", "Features", "Another agent reads the code.", "review"], ["app", "App testing", "", "", "app"], ["git", "Git", "Always on", "", ""]]);
  assert.deepEqual(spec.topics.map(({ groups }) => groups.map(({ id, open, fields }) => [id, open, fields])), [[["main", true, ["review.pr"]], ["more", false, ["review.model"]]], [["main", true, ["app.name"]]], [["main", true, ["git.base", "git.scopes"]]]]);
  const few = laid((raw) => { delete raw.topics; raw.features[1].fields = []; raw.features[2].fields = [{ id: "git.base", more: true }]; });
  assert.deepEqual(few.problems, []);
  assert.deepEqual(few.spec.topics.map(({ groups }) => groups.map(({ id }) => id)), [["main", "more"], [], ["more"]], "a row that is only a switch has no group, and no group is empty");
  const shown = normalize(JSON.parse(readFileSync(join(EXAMPLES, "settings.json"), "utf8")));
  assert.deepEqual([shown.problems, shown.spec.topics.map(({ id }) => id)], [[], ["review", "app", "e2e", "git"]], "the example is such a page");
});

test("what the overview and the search go by keeps only what the page holds", () => {
  const { spec, problems } = laid((raw) => {
    raw.guide = {
      title: "Hello", intro: "Look around.",
      first: [{ any: ["app.name", "app.nope"], title: "Name it", why: "It cannot start.", upTo: 1 }, { any: ["app.nope"], title: "Gone", why: "x" }, { any: ["app.name"], why: "no title" }],
      often: [{ text: "Change your main branch", id: "git.base" }, { text: "Turn reviews off", id: "features.review" }, { text: "Gone", id: "nope" }, { id: "git.base" }],
      now: { review: "review.pr", app: "nope", git: "git.base" },
      find: [{ words: "trunk master", ids: ["git.base", "nope"] }, { words: "jira", ids: ["nope"] }],
    };
    raw.topics[0].links.push("nope");
  });
  assert.deepEqual(problems, []);
  assert.deepEqual(spec.guide, {
    title: "Hello", intro: "Look around.",
    first: [{ any: ["app.name"], title: "Name it", why: "It cannot start.", upTo: 1 }],
    often: [{ text: "Change your main branch", id: "git.base" }, { text: "Turn reviews off", id: "features.review" }],
    now: { review: "review.pr" },
    find: [{ words: "trunk master", ids: ["git.base"] }],
  });
  assert.deepEqual(spec.topics[0].links, ["git.base"]);
  assert.deepEqual(laid().spec.guide, { title: "", intro: "", first: [], often: [], now: {}, find: [] }, "a page with none has an empty one");
  for (const guide of ["hello", ["a"]]) assert.deepEqual(wrong((raw) => { raw.guide = guide; }), ["guide holds first, often, now, and find"]);
});

test("a page that sets a project up keeps what to check first and what happens next, and another has none", () => {
  const { spec, problems } = laid((raw) => { raw.setup = { first: ["app.name", "nope"], notes: ["Nothing is committed.", ""] }; });
  assert.deepEqual([problems, spec.setup], [[], { first: ["app.name"], notes: ["Nothing is committed."] }]);
  const rows = laid((raw) => { delete raw.topics; raw.setup = {}; }).spec;
  assert.deepEqual(rows.setup, { first: [], notes: [] }, "on pages made from rows too");
  assert.ok(!Object.hasOwn(laid().spec, "setup"));
});

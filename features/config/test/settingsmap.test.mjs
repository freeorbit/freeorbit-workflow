// Nothing the kit takes is missing from the settings page: every setting stands on one page, every one but a fact can be
// changed there, and a list's entries have a field for every key the code reads.

import assert from "node:assert/strict";
import { test } from "node:test";

import { RULES } from "../../ask/lib/rules.mjs";
import { normalize } from "../../ask/lib/spec.mjs";
import { CHOICES, resolveConfig } from "../lib/config.mjs";
import { DEFAULTS } from "../lib/defaults.mjs";
import { ENTRIES, fromRows, toRows } from "../lib/entries.mjs";
import { leaves } from "../lib/fresh.mjs";
import { DECISIONS, IDLE, placed, WANTED } from "../lib/settingsmap.mjs";
import { peopleColumns, settingsSpec, statesOf } from "../lib/settingspage.mjs";

const plain = (value) => JSON.parse(JSON.stringify(value));
const pageOf = (given = {}) => {
  const config = resolveConfig(given);
  const { spec, problems } = normalize(settingsSpec(config, statesOf(config, null), { given }));
  assert.deepEqual(problems, []);
  return spec;
};
const fieldsOf = (spec) => new Map(spec.questions.flatMap((q) => q.fields.map((field) => [field.id, field])));

/** Every field of every list and map the kit reads, each with a value the code takes: one more that the code comes to read goes here, and the page is held to it. */
const FULL = {
  areas: [{ id: "app", prefix: "APP", docs: "docs/app", kind: "data-pipeline", code: ["apps/app"] }],
  decisionTopics: [{ id: "stack", prefix: "ST" }],
  "check.steps": [{ name: "test", command: "npm test -- --x a,b", slow: true, paths: ["apps/{web,api}/**"], group: "web" }],
  "github.check.groups": { web: { setup: ["npm ci"], apt: ["jq"], aptCache: true, cache: ["cargo"], timeout: 30 } },
  "github.labels": [{ name: "data", color: "0e8a16", description: "Wrong data" }],
  ...Object.fromEntries(["every", "deps", "full", "structure", "perf"].map((when) => [`review.scans.${when}`, [{ name: "gitleaks", run: "gitleaks dir . > $SCAN/x.json" }]])),
  "review.languages": { typescript: ["**/*.ts"], cobol: ["**/*.cbl"] },
  "testdata.categories": [{ name: "Markers", use: "For a marked row" }],
  "testdata.commands": { route: "node x.mjs route", mine: "node x.mjs mine" },
  "testdata.limits.allow": { "APP-12": 9, "docs/app/flows": 4 },
  "release.commands": { next: "a", check: "b", set: "c", verify: "d", own: "e" },
  "design.kinds": { copy: { color: "#0ea5e9", word: "Wording", use: "For words" } },
  "design.check.sizes": [[1280, 800], [800, 560]],
  "app.web.sizes": { tablet: [768, 1024] },
  "app.web.servers": [{ name: "web", command: ["pnpm", "--filter", "my app", "dev"], cwd: "apps/web", url: "http://localhost:3000", env: { PORT: "3000", NOTE: "a=b" } }],
  "app.databases": { main: "postgres://localhost/acme", "*": "db/*.sqlite" },
  "e2e.evals": ["document.title", "a(1, 2)"],
  "screens.stress": { appearance: "light", dense: true, scale: 2 },
  "docs.words": { Ledger: "Where faults are kept" },
  "board.clients": { acme: ["12345678", "jo@acme.com", "@acme.com"] },
  "board.workItems.people": { Ana: "12345678", Bo: 87654321 },
  "board.workItems.plans": { app: "docs/app/plan.md" },
};

test("every setting stands in one group of one page, and none that is no setting", () => {
  const paths = placed().map(({ path }) => path);
  assert.deepEqual(paths.filter((path, i) => paths.indexOf(path) !== i), [], "none twice");
  const settings = leaves().filter((path) => !path.startsWith("features."));
  assert.deepEqual(settings.filter((path) => !paths.includes(path)), [], "give it a group in features/config/lib/settingsmap.mjs");
  assert.deepEqual(paths.filter((path) => !settings.includes(path) && !DECISIONS[path.replace("decisions.", "")]), []);
  assert.deepEqual(Object.keys(DEFAULTS.decisions).sort(), Object.keys(DECISIONS).sort());
  for (const path of [...Object.keys(IDLE), ...Object.values(IDLE).flat().map(({ field }) => field), ...Object.keys(WANTED)]) assert.ok(paths.includes(path), path);
});

test("every setting can be changed on the page, but the one with nothing to choose", () => {
  const fields = fieldsOf(pageOf());
  assert.deepEqual([...fields.values()].filter(({ kind }) => kind === "whole").map(({ id }) => id), ["board.provider"], "give it a control: a word list in limits.mjs, or its fields in entries.mjs");
  for (const [path, words] of Object.entries(CHOICES)) {
    const field = fields.get(path);
    if (!field || field.fixed) continue;
    for (const word of Object.keys(words)) assert.ok(field.options.some(({ id }) => id === word), `${path}: ${word} cannot be picked`);
  }
});

test("a list's entries have a field for every key the kit reads, and come back as they were, or changed in one place alone", () => {
  assert.deepEqual(Object.keys(ENTRIES).sort(), Object.keys(FULL).sort());
  const given = Object.entries(FULL).reduce((config, [path, value]) => { const keys = path.split("."); keys.slice(0, -1).reduce((node, key) => (node[key] ??= {}), config)[keys.at(-1)] = value; return config; }, {});
  const config = resolveConfig(given);
  for (const [path, value] of Object.entries(FULL)) {
    const rows = toRows(path, value, config);
    assert.ok(rows, `${path} is shown as entries`);
    assert.deepEqual(plain(fromRows(path, plain(rows), value, config)), value, path);
    const { columns } = ENTRIES[path](config);
    for (const key of Object.keys(rows[0])) assert.ok(columns.some(({ id }) => id === key), `${path}: ${key} has no field`);
    // Read by the page's own rules, every one is right as it stands.
    assert.deepEqual(plain(RULES.rowsProblems({ columns: columns.map((column) => ({ options: [], shape: "", ...column })), loose: true }, rows)), [], path);
  }
  const fields = fieldsOf(pageOf(given));
  assert.ok(fields.get("areas").columns.find(({ id }) => id === "kind").options.length === Object.keys(CHOICES.kind).length, "each part may have a kind of its own");
  assert.deepEqual(peopleColumns().map(({ id }) => id), ["name", "handle", "email", "roles", "special"]);
});

test("what an entry holds that the page does not know is kept, and a value it cannot give back is left whole", () => {
  const areas = [{ id: "app", prefix: "APP", mine: 1 }, { id: "api", prefix: "API" }];
  const config = resolveConfig({ areas });
  const rows = toRows("areas", areas, config);
  rows[1].kind = "integration";
  assert.deepEqual(plain(fromRows("areas", rows, areas, config)), [{ id: "app", prefix: "APP", mine: 1 }, { id: "api", prefix: "API", kind: "integration" }]);
  assert.equal(toRows("app.web.servers", [{ name: "x", command: "a string" }], config), null);
  // Several plans of one part are kept by their short names.
  const plans = { safe: { aws: "docs/a.md", move: "docs/b.md" }, app: "docs/c.md" };
  assert.deepEqual(plain(fromRows("board.workItems.plans", toRows("board.workItems.plans", plans, config), plans, config)), plans);
});

test("a role with a specialty, a role of the project's own, and a kind of choice it added are on the page", () => {
  const spec = pageOf({ project: "x", team: "team", roles: ["owner", "designer", "developer", "reviewer", "legal"], people: [{ name: "Ana", roles: ["owner", "designer", "reviewer", "legal"] }, { name: "Bo", roles: ["developer:backend"] }], decisions: { architecture: "developer:backend", pricing: ["owner", "legal"] } });
  const fields = fieldsOf(spec);
  assert.deepEqual(fields.get("decisions.architecture").value, ["developer:backend"]);
  assert.deepEqual(fields.get("decisions").value, [{ key: "pricing", roles: ["owner", "legal"] }]);
  assert.deepEqual(plain(RULES.rowsProblems(fields.get("people"), fields.get("people").value)), []);
  assert.deepEqual([plain(RULES.settingsState(spec.questions, {})).changes, plain(RULES.settingsState(spec.questions, {})).wrong], [[], []], "nothing is changed or wrong as it opens");
  // One role alone, and the settings page itself among the parts turned off, still give a page.
  pageOf({ roles: ["owner"] });
  assert.ok(!fields.get("ask.off").options.some(({ id }) => id === "settings"));
});

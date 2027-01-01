import assert from "node:assert/strict";
import { test } from "node:test";

import { OPEN } from "../lib/config.mjs";
import { DEFAULTS } from "../lib/defaults.mjs";
import { settingPaths } from "../lib/descriptions.mjs";
import { fits, MAPS, shapeOf, typeProblems } from "../lib/types.mjs";

const said = (given) => typeProblems(given).map(({ text }) => text);
const at = (path) => path.split(".").reduce((node, key) => node[key], DEFAULTS);
const given = (path, value) => path.split(".").reduceRight((inner, key) => ({ [key]: inner }), value);

test("every default is of its own shape", () => {
  assert.deepEqual(said(DEFAULTS), []);
  // An empty list or null shows no kind, so the table must say it, or say it is a list of text, as each of these is.
  const quiet = settingPaths(DEFAULTS, OPEN).filter((path) => Array.isArray(at(path)) && !at(path).length && shapeOf(path) === "list:text");
  assert.deepEqual(quiet, ["docs.loose", "docs.looseCells", "docs.longDecisions", "logs.looseQuestions", "testdata.reads", "testdata.limits.loose", "review.dataEngines", "review.reads", "review.webDomains", "ask.off", "app.sources", "e2e.reads", "disk.stale.dirs", "github.check.setup", "tracks.evidence.leaveOut", "extensions", "board.readFrom"], "a new empty list: say what it holds in SHAPES, or add it here as one of text");
});

test("a value of the wrong kind is named for every setting there is", () => {
  const wrong = { text: 5, number: "5", boolean: "yes", object: "x", list: "x" };
  for (const path of settingPaths(DEFAULTS, OPEN)) {
    const shape = OPEN.has(path) ? "object" : shapeOf(path);
    const bad = wrong[shape.split("|")[0].split(":")[0]];
    const problems = typeProblems(given(path, bad));
    assert.equal(problems.length, 1, path);
    assert.deepEqual(problems[0].path, path.split("."), path);
    assert.ok(problems[0].text.startsWith(`${path} is `), problems[0].text);
  }
});

test("a problem says the kind and the place, never the value, as a list may hold a person's email", () => {
  assert.deepEqual(said({ board: { readFrom: ["jo@acme.example", 5] } }), ["board.readFrom is a list of text; entry 1 (counted from 0) is a number"]);
  assert.deepEqual(said({ board: { clients: { acme: "jo@acme.example" } } }), ["board.clients.acme is a list of text, not text"]);
  assert.deepEqual(said({ people: [{ name: "Ana", roles: "owner" }] }), ["people: entry 0 (counted from 0) has roles that is not a list of text"]);
  assert.deepEqual(said({ review: null, app: { web: { size: null } }, e2e: { evals: null } }), ["review is a group of settings, { ... }, not null"], "null only where a setting takes it");
});

test("a shape of several kinds takes each of them", () => {
  assert.ok(fits("owner", MAPS.decisions) && fits(["owner"], MAPS.decisions) && !fits([1], MAPS.decisions));
  assert.deepEqual(said({ board: { workItems: { people: { Ana: 123, Bo: "456" }, plans: { app: "docs/a.md", safe: { aws: "docs/b.md" } } } } }), []);
});

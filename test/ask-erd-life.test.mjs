// The data model's phase 3 (docs/design/ask-blocks.md, "Data models"): how
// the app reads it, from each query's plan in SQLite; what a delete takes,
// which columns hold personal data, and how long a table is kept; and, at
// chunk end, whether the migrations build the model the person approved.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { buildPage } from "../lib/ask/page.mjs";
import { modelData, schemaOf } from "../lib/ask/erd.mjs";
import { manyStatements } from "../lib/ask/sqlite-read.mjs";
import { modelCheck } from "../lib/ask/model-check.mjs";
import { normalize } from "../lib/ask/spec.mjs";
import { answersPath } from "../lib/ask/store.mjs";
import { projectReaders } from "../lib/ask/sources.mjs";
import { KIT_KINDS } from "../lib/design/annotate.mjs";
import { specProblem } from "../features/team/lib/check.mjs";

const CORE = `
CREATE TABLE person (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT) STRICT;
CREATE TABLE thread (id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES person (id) ON DELETE CASCADE, title TEXT) STRICT;
CREATE INDEX thread_person ON thread (person_id);
CREATE TABLE note (id INTEGER PRIMARY KEY, thread_id INTEGER NOT NULL REFERENCES thread (id) ON DELETE CASCADE, body TEXT) STRICT;
CREATE INDEX note_thread ON note (thread_id);
`;
const NEXT = `
CREATE TABLE label (id INTEGER PRIMARY KEY, thread_id INTEGER REFERENCES thread (id) ON DELETE SET NULL, name TEXT NOT NULL) STRICT;
`;
function project() {
  const root = mkdtempSync(join(tmpdir(), "wf-erd3-"));
  mkdirSync(join(root, "db/migrations"), { recursive: true });
  writeFileSync(join(root, "db/migrations/0001-core.sql"), CORE);
  writeFileSync(join(root, "db/next.sql"), NEXT);
  return root;
}
const read = (root, model) => {
  const problems = [];
  return { model: modelData({ migrations: ["db/migrations"], proposed: ["db/next.sql"], ...model }, "model", problems, projectReaders(root)), problems };
};

test("how the app reads the model: each query's plan, from SQLite, and a query that reads a whole table is said", () => {
  const root = project();
  const { model, problems } = read(root, { queries: [
    { id: "threads", story: "SH-3", text: "A person's threads, newest first", sql: "SELECT * FROM thread WHERE person_id = ? ORDER BY id DESC" },
    { id: "labels", story: "SH-4", text: "A thread's labels", sql: "SELECT name FROM label WHERE thread_id = ?" },
  ] });
  assert.deepEqual(problems, []);
  const q = (id) => model.queries.find((x) => x.id === id);
  assert.match(q("threads").plan.join("\n"), /SEARCH thread USING INDEX thread_person/);
  assert.deepEqual(q("threads").scans, []);
  assert.deepEqual(q("labels").scans, ["label"]);
  assert.ok(model.checks.some((c) => c.level === "warn" && c.at === "query labels" && /reads the whole of label/.test(c.text)), JSON.stringify(model.checks));
  assert.deepEqual(q("threads").tables, ["thread"]);
  // A query that is not one, or names what is not there, is the spec's to fix.
  assert.match(read(root, { queries: [{ id: "bad", text: "x", sql: "SELECT * FROM nope" }] }).problems.join("\n"), /query bad: no such table: nope/);
  assert.match(read(root, { queries: [{ id: "two", text: "x", sql: "SELECT 1; SELECT 2" }] }).problems.join("\n"), /query two: one statement/);
  // Without migrations there is no database to ask: the query is shown as written, with no plan.
  const inline = modelData({ tables: [{ name: "a", columns: [{ name: "id", pk: true }] }], queries: [{ id: "q", text: "All of a", sql: "SELECT * FROM a" }] }, "m", [], {});
  assert.deepEqual([inline.queries[0].plan, inline.queries[0].sql], [null, "SELECT * FROM a"]);
});

test("what a delete takes: the rows each table's delete takes with it, unlinks, or is refused by, its personal data, and how long it is kept", () => {
  const root = project();
  const { model, problems } = read(root, { personal: ["person.email", "person.name", "note.body"], kept: { person: "Until the person deletes their account", note: "Until its thread goes" } });
  assert.deepEqual(problems, []);
  const life = (t) => model.lifecycle.find((x) => x.table === t);
  assert.deepEqual(life("person").deletes, ["thread", "note"], "a person's delete takes their threads, and those threads' notes");
  assert.deepEqual(life("thread").unlinks, ["label"]);
  assert.deepEqual([life("person").personal, life("person").kept], [["email", "name"], "Until the person deletes their account"]);
  assert.equal(model.tables.find((t) => t.name === "person").columns.find((c) => c.name === "email").personal, true);
  // Personal data with nothing said of how long it is kept is said.
  const { model: bare } = read(root, { personal: ["person.email"] });
  assert.ok(bare.checks.some((c) => c.at === "person" && /personal data, and nothing says how long it is kept/.test(c.text)));
  assert.match(read(root, { personal: ["person.phone"] }).problems.join("\n"), /personal names person\.phone, which is not a column/);
  assert.match(read(root, { kept: { ghost: "x" } }).problems.join("\n"), /kept names ghost, which is not a table/);
});

test("the datamodel template asks how each query reads it and whether each table's lifecycle is right", () => {
  const root = project();
  const { spec } = normalize({ id: "dm3", title: "DM", template: "datamodel", model: { migrations: ["db/migrations"], proposed: ["db/next.sql"], personal: ["person.email"], kept: { person: "Until deleted" }, queries: [{ id: "labels", story: "SH-4", text: "A thread's labels", sql: "SELECT name FROM label WHERE thread_id = ?" }] } }, {}, projectReaders(root));
  const q = (id) => spec.questions.find((x) => x.id === id);
  assert.deepEqual(spec.questions.map((x) => x.id), ["links", "deletes", "tables", "queries", "lifecycle", "model"]);
  assert.deepEqual(q("queries").rows.map((r) => [r.id, r.label]), [["labels", "SH-4: A thread's labels (reads the whole of label)"]]);
  assert.deepEqual(q("queries").recommended, { labels: "change" }, "a query that reads a whole table is recommended for a change");
  assert.ok(q("lifecycle").rows.some((r) => r.id === "person" && /Until deleted/.test(r.label)));
  assert.equal(specProblem({ ...spec, hash: "0123456789ab" }, "dm3"), "", "the team server takes it");
});

/** A datamodel page built and answered: the model approved, each delete as the model has it. */
function approved(root, answers = {}) {
  const view = join(root, ".cache/view");
  const { spec } = buildPage(root, view, { id: "labels-model", title: "Labels", template: "datamodel", chunk: "CH-09", model: { migrations: ["db/migrations"], proposed: ["db/next.sql"] } }, KIT_KINDS, {}, { ctx: projectReaders(root) });
  mkdirSync(join(view, "answers"), { recursive: true });
  writeFileSync(answersPath(view, spec.id), JSON.stringify({ id: spec.id, hash: spec.hash, submitted: new Date().toISOString(), answers: { model: { choice: "go" }, deletes: { rows: { "label.thread_id": "set-null" } }, links: { rows: { "label.thread_id": "many-one" } }, ...answers } }));
  return { view, spec };
}

test("at chunk end, the migrations build the model the person approved, with the deletes and links they chose, or each difference is said", () => {
  const root = project();
  const { view } = approved(root);
  // Not written yet: the approved table is missing.
  let out = modelCheck(root, view, "labels-model");
  assert.equal(out.ok, false);
  assert.match(out.lines.join("\n"), /FAIL label: approved, but the migrations do not make it/);
  // Written as approved: it matches.
  writeFileSync(join(root, "db/migrations/0002-labels.sql"), NEXT);
  out = modelCheck(root, view, "labels-model");
  assert.deepEqual([out.ok, out.lines.at(-1)], [true, "OK labels-model: the migrations build the model as approved"]);
  // Written another way: a column's shape, and the delete the person chose, are said.
  writeFileSync(join(root, "db/migrations/0002-labels.sql"), "CREATE TABLE label (id INTEGER PRIMARY KEY, thread_id INTEGER REFERENCES thread (id) ON DELETE CASCADE, name TEXT) STRICT;");
  out = modelCheck(root, view, "labels-model");
  assert.equal(out.ok, false);
  assert.match(out.lines.join("\n"), /FAIL label\.name: approved as TEXT not null, but the migrations make TEXT/);
  assert.match(out.lines.join("\n"), /FAIL label\.thread_id: on delete cascade, but the answer was Keep them, unlinked \(set null\)/);
});

test("a model not approved, or answered for another version of the page, is said; --chunk checks each of its pages", () => {
  const root = project();
  const { view } = approved(root, { model: { choice: "rework", note: "label.name: unique?" } });
  writeFileSync(join(root, "db/migrations/0002-labels.sql"), NEXT);
  const out = modelCheck(root, view, "labels-model");
  assert.equal(out.ok, false);
  assert.match(out.lines.join("\n"), /FAIL labels-model: the model was not approved \(Rework it first\): label\.name: unique\?/);
  assert.deepEqual(modelCheck(root, view, null, "CH-09").lines.filter((l) => l.startsWith("FAIL")).length, 1);
  assert.deepEqual(modelCheck(root, view, null, "CH-77"), { ok: true, lines: ["No data model page for CH-77."] });
});

test("a query's tables are found by their aliases, and a scan of a subquery is not a table's", () => {
  const root = project();
  const { model } = read(root, { queries: [
    { id: "joined", text: "A person's labels", sql: "SELECT l.name FROM thread t JOIN label AS l ON l.thread_id = t.id WHERE t.person_id = ?" },
    { id: "inner", text: "Counts", sql: "SELECT count(*) FROM (SELECT id FROM note WHERE thread_id = ?)" },
  ] });
  const q = (id) => model.queries.find((x) => x.id === id);
  assert.deepEqual([q("joined").tables.sort(), q("joined").scans], [["label", "thread"], ["label"]]);
  assert.deepEqual(q("inner").scans, [], "the subquery searches note by its index; its own scan is not a table");
  // With the tables listed, the query's tables still come from its SQL, so the page can show them.
  const inline = modelData({ tables: [{ name: "a", columns: [{ name: "id", pk: true }] }, { name: "b", columns: [{ name: "id", pk: true }] }], queries: [{ id: "q", text: "x", sql: "SELECT * FROM a x JOIN b ON b.id = x.id" }] }, "m", [], {});
  assert.deepEqual(inline.queries[0].tables.sort(), ["a", "b"]);
});

test("what a delete takes reaches through cascades: a row a cascade deletes, refused or unlinked by others, is said of the first table", () => {
  const root = project();
  writeFileSync(join(root, "db/next.sql"), "CREATE TABLE label (id INTEGER PRIMARY KEY, note_id INTEGER NOT NULL REFERENCES note (id) ON DELETE RESTRICT) STRICT; CREATE INDEX label_note ON label (note_id);");
  const { model } = read(root, {});
  const person = model.lifecycle.find((x) => x.table === "person");
  assert.deepEqual([person.deletes, person.refuses], [["thread", "note"], ["label"]]);
  assert.match(person.said, /is refused while label rows point at what it deletes/);
});

test("one statement a query, whatever its strings, names, and comments hold", () => {
  for (const [sql, many] of [["SELECT 1", false], ["SELECT 1;", false], ["SELECT 1; -- done", false], ["SELECT ';' FROM t", false], ['SELECT "a;b" FROM t', false], ["SELECT [a;b] FROM t", false], ["SELECT 1 /* ; */", false], ["SELECT 1; SELECT 2", true], ["SELECT 1; /* x */ DROP TABLE t", true]]) assert.equal(manyStatements(sql), many, sql);
});

test("migrations and queries cannot send SQLite to a folder: the temp-store pragmas are refused, and a query that is not a read is not explained", () => {
  assert.throws(() => schemaOf([{ path: "0005-pragma.sql", text: "PRAGMA temp_store_directory = '/tmp'; CREATE TABLE t (a);" }]), /0005-pragma\.sql: .*pragmas that reach a folder/);
  const r = schemaOf([{ path: "a.sql", text: "CREATE TABLE t (a INTEGER PRIMARY KEY);" }], null, { queries: [{ id: "p", sql: "PRAGMA temp_store_directory = '/tmp'" }] });
  assert.deepEqual(r.plans.p, { error: "only a query that reads is explained" });
});

test("the chunk-end check fails a table or a foreign key nobody approved, and an ON DELETE changed on a link nobody was asked about; a link's one or many follows the answer", () => {
  const root = project();
  const { view } = approved(root, { links: { rows: { "label.thread_id": "one-one" } } });
  // As approved, but with the one-to-one the person answered: it passes.
  writeFileSync(join(root, "db/migrations/0002-labels.sql"), NEXT.replace("REFERENCES thread (id)", "UNIQUE REFERENCES thread (id)"));
  assert.deepEqual(modelCheck(root, view, "labels-model").lines, ["OK labels-model: the migrations build the model as approved"]);
  // A table, a foreign key, and a cascade no one approved: each fails.
  writeFileSync(join(root, "db/migrations/0003-more.sql"), "CREATE TABLE extra (id INTEGER PRIMARY KEY); ALTER TABLE label ADD COLUMN owner INTEGER REFERENCES person (id) ON DELETE CASCADE;");
  const out = modelCheck(root, view, "labels-model").lines.join("\n");
  assert.match(out, /FAIL extra: made by the migrations, but not in the approved model/);
  assert.match(out, /FAIL label\.owner: made by the migrations, but not in the approved model/);
  writeFileSync(join(root, "db/migrations/0003-more.sql"), "");
  // An existing link's delete changed, though the page did not ask about it: still against what was approved.
  writeFileSync(join(root, "db/migrations/0001-core.sql"), CORE.replace("REFERENCES thread (id) ON DELETE CASCADE", "REFERENCES thread (id) ON DELETE SET NULL"));
  assert.match(modelCheck(root, view, "labels-model").lines.join("\n"), /FAIL note\.thread_id: on delete set null, but the model approved cascade/);
});

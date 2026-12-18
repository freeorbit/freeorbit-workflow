// The data model on an ask page: an erd block drawn from tables the spec
// lists, or from the project's SQLite migrations, read in memory, with what
// a proposed migration changes and the kit's own checks; and the datamodel
// template, which asks about it (docs/design/ask-blocks.md, "Data models").

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { normalize } from "../lib/ask/spec.mjs";
import { buildPage } from "../lib/ask/page.mjs";
import { modelData, schemaDiff, schemaOf } from "../lib/ask/erd.mjs";
import { codeFile, sqlFolder } from "../lib/ask/sources.mjs";
import { KIT_KINDS } from "../lib/design/annotate.mjs";
import { specProblem } from "../features/team/lib/check.mjs";

const CORE = `
CREATE TABLE app (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, made_at TEXT NOT NULL DEFAULT 'now') STRICT;
CREATE TABLE thread (id INTEGER PRIMARY KEY, app_id INTEGER NOT NULL REFERENCES app (id) ON DELETE CASCADE, title TEXT, old_flag INTEGER) STRICT;
CREATE INDEX thread_app ON thread (app_id);
`;
const NEXT = `
CREATE TABLE label (id INTEGER PRIMARY KEY, thread_id INTEGER REFERENCES thread (id), name TEXT NOT NULL) STRICT;
ALTER TABLE thread DROP COLUMN old_flag;
ALTER TABLE thread ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
CREATE TABLE note (body TEXT);
`;

/** A project with migrations in db/migrations, the last one the proposed change. */
function project() {
  const root = mkdtempSync(join(tmpdir(), "wf-erd-"));
  mkdirSync(join(root, "db/migrations"), { recursive: true });
  writeFileSync(join(root, "db/migrations/0001-schema.sql"), CORE);
  writeFileSync(join(root, "db/migrations/0002-labels.sql"), NEXT);
  return root;
}
const ctxFor = (root) => ({ file: (path) => codeFile(root, path), sqlFolder: (path) => sqlFolder(root, path) });

test("SQLite migrations are read in memory: tables, columns, keys, defaults, uniques, indexes, and what each foreign key does on delete", () => {
  const schema = schemaOf([{ path: "0001-schema.sql", text: CORE }]);
  assert.deepEqual(Object.keys(schema).sort(), ["app", "thread"]);
  const app = schema.app;
  assert.deepEqual(app.columns.map((c) => [c.name, c.type, c.pk, c.notnull, c.unique, c.default]), [["id", "INTEGER", true, false, false, ""], ["name", "TEXT", false, true, true, ""], ["made_at", "TEXT", false, true, false, "'now'"]]);
  assert.deepEqual(schema.thread.columns.find((c) => c.name === "app_id").fk, { table: "app", column: "id", onDelete: "cascade" });
  assert.deepEqual(schema.thread.indexes.map((i) => [i.name, i.columns, i.unique]), [["thread_app", ["app_id"], false]]);
  assert.throws(() => schemaOf([{ path: "0003-bad.sql", text: "CREATE TABLE (" }]), /0003-bad\.sql: /);
  // Read in memory only: nothing a migration says reaches a file.
  for (const text of ["ATTACH DATABASE 'x.db' AS x; CREATE TABLE x.t (a);", "SELECT '--'; ATTACH DATABASE 'y.db' AS y;", "CREATE TABLE t (a); VACUUM INTO 'copy.db';", "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT count(*) FROM c;", "CREATE TABLE b (x); INSERT INTO b VALUES (randomblob(1000000000));"]) assert.throws(() => schemaOf([{ path: "0009-x.sql", text }]), /0009-x\.sql: /, text);
  assert.ok(!existsSync("x.db") && !existsSync("y.db") && !existsSync("copy.db"), "no file was made");
  // Seed data may say the words: only what a statement does is refused.
  assert.ok(schemaOf([{ path: "0010-seed.sql", text: "CREATE TABLE hint (t TEXT); INSERT INTO hint VALUES ('Attach a file, or vacuum the cache');" }]).hint);
});

test("an erd block from migrations shows what the proposed one changes, and the kit's checks", () => {
  const root = project();
  const { spec, problems, advice } = normalize({ id: "model", title: "Labels", template: "decision", questions: [{ id: "q", text: "Ok?", options: [{ id: "y", label: "Yes", why: "y" }, { id: "n", label: "No", why: "n" }], recommended: "y", why: "w" }], blocks: [{ type: "erd", title: "The data", migrations: ["db/migrations"], proposed: ["db/migrations/0002-labels.sql"] }, { type: "questions" }] }, {}, ctxFor(root));
  assert.deepEqual(problems, []);
  const erd = spec.sections[0].blocks[0];
  const table = (name) => erd.tables.find((t) => t.name === name);
  assert.deepEqual(erd.tables.map((t) => [t.name, t.change]).sort(), [["app", ""], ["label", "add"], ["note", "add"], ["thread", "change"]]);
  assert.deepEqual(table("thread").columns.map((c) => [c.name, c.change]), [["id", ""], ["app_id", ""], ["title", ""], ["pinned", "add"], ["old_flag", "remove"]]);
  assert.deepEqual(erd.links.map((l) => [l.id, l.kind, l.onDelete, l.change]).sort(), [["label.thread_id", "many-one", "no action", "add"], ["thread.app_id", "many-one", "cascade", ""]]);
  const said = erd.checks.map((c) => `${c.level} ${c.at}: ${c.text}`);
  assert.ok(said.some((s) => s.startsWith("warn note: no primary key")), said.join("\n"));
  assert.ok(said.some((s) => s.startsWith("warn label.thread_id: no index")), said.join("\n"));
  assert.ok(said.some((s) => s.startsWith("info label.thread_id: can be empty")), said.join("\n"));
  assert.ok(said.some((s) => s.startsWith("warn thread.old_flag: dropped")), said.join("\n"));
  assert.ok(said.some((s) => s.startsWith("info label.thread_id: on delete")), said.join("\n"));
  assert.ok(!said.some((s) => s.startsWith("warn thread.app_id: no index")), "thread_app indexes it");
  assert.equal(erd.sql, undefined, "the proposed migration is a code block's, not kept twice");
  assert.equal(modelData({ migrations: ["db/migrations"], proposed: ["db/migrations/0002-labels.sql"] }, "m", [], ctxFor(root)).sql.trim(), NEXT.trim());
  assert.ok(advice.some((line) => line.startsWith("Data model: ")), advice.join("\n"));
});

test("an erd block from tables the spec lists: links come from each column's references, and what is wrong is said", () => {
  const raw = (tables, more = {}) => ({ id: "inline", title: "Inline", template: "decision", questions: [{ id: "q", text: "Ok?", options: [{ id: "y", label: "Yes", why: "y" }, { id: "n", label: "No", why: "n" }], recommended: "y", why: "w" }], blocks: [{ type: "erd", tables, ...more }, { type: "questions" }] });
  const { spec, problems } = normalize(raw([
    { name: "app", columns: [{ name: "id", type: "uuid", pk: true }] },
    { name: "profile", change: "add", note: "One per app", columns: [{ name: "app_id", type: "uuid", pk: true, references: "app.id", onDelete: "cascade" }, { name: "bio", type: "text", change: "add" }] },
  ]), {});
  assert.deepEqual(problems, []);
  const erd = spec.sections[0].blocks[0];
  assert.deepEqual(erd.links.map((l) => [l.id, l.kind, l.onDelete]), [["profile.app_id", "one-one", "cascade"]], "a key that is also the primary key is one to one");
  assert.equal(erd.tables[1].note, "One per app");
  for (const [tables, said] of [
    [[{ name: "a", columns: [{ name: "x", references: "b.id" }] }], /references b\.id, which is not a table's column/],
    [[{ name: "a", columns: [{ name: "x" }, { name: "x" }] }], /a: column names repeat/],
    [[{ name: "a", change: "grow", columns: [] }], /change is add, change, remove, or nothing/],
    [[], /an erd block lists its tables, or reads them from migrations/],
  ]) assert.match(normalize(raw(tables), {}).problems.join("\n"), said);
  assert.match(normalize(raw([{ name: "a", columns: [] }], { migrations: ["x"] }), {}).problems.join("\n"), /lists its tables or reads migrations, not both/);
});

test("migrations are read only from inside the project, and one that fails says which", () => {
  const root = project();
  const read = (block) => normalize({ id: "m", title: "M", template: "decision", questions: [{ id: "q", text: "Ok?", options: [{ id: "y", label: "Yes", why: "y" }, { id: "n", label: "No", why: "n" }], recommended: "y", why: "w" }], blocks: [{ type: "erd", ...block }, { type: "questions" }] }, {}, ctxFor(root)).problems.join("\n");
  assert.match(read({ migrations: ["../elsewhere"] }), /outside the project/);
  assert.match(read({ migrations: ["db/none"] }), /db\/none does not exist/);
  writeFileSync(join(root, "db/migrations/0003-broken.sql"), "CREATE TABLE (");
  assert.match(read({ migrations: ["db/migrations"] }), /db\/migrations\/0003-broken\.sql: /);
  assert.match(read({ migrations: ["db/migrations"], proposed: ["db/other.sql"] }), /db\/other\.sql does not exist/);
});

test("the datamodel template draws the model, shows the migration, and asks how the new links relate, what a delete does, each changed table, and the model as a whole", () => {
  const root = project();
  const view = join(root, ".cache/view");
  const { spec, advice } = buildPage(root, view, {
    id: "labels-model", title: "Labels: the data model", template: "datamodel", intro: "Labels on threads.",
    model: { migrations: ["db/migrations"], proposed: ["db/migrations/0002-labels.sql"], notes: { label: "A thread's labels", "label.name": "Shown on the chip" }, rows: { label: [{ id: 1, thread_id: 7, name: "Urgent" }] } },
    questions: [{ id: "colour", text: "Should a label have a colour?", options: [{ id: "yes", label: "Yes", why: "Easier to scan" }, { id: "no", label: "No", why: "Fewer choices" }], recommended: "no", why: "Names are enough for now" }],
  }, KIT_KINDS, {}, { ctx: ctxFor(root) });
  const blocks = spec.sections.flatMap((s) => s.blocks);
  assert.deepEqual(blocks.find((b) => b.type === "erd").page, true, "the block names the page's model, kept once");
  const erd = spec.model;
  assert.equal(erd.tables.find((t) => t.name === "label").note, "A thread's labels");
  assert.equal(erd.tables.find((t) => t.name === "label").columns.find((c) => c.name === "name").note, "Shown on the chip");
  assert.deepEqual(erd.tables.find((t) => t.name === "label").rows, [{ id: "1", thread_id: "7", name: "Urgent" }]);
  assert.equal(blocks.find((b) => b.type === "code").lang, "sql");
  const q = (id) => spec.questions.find((x) => x.id === id);
  assert.deepEqual(spec.questions.map((x) => x.id), ["links", "deletes", "tables", "lifecycle", "colour", "model"]);
  assert.deepEqual([q("links").type, q("links").rows.map((r) => r.id), q("links").recommended], ["grid", ["label.thread_id"], { "label.thread_id": "many-one" }]);
  assert.deepEqual(q("deletes").recommended, { "label.thread_id": "restrict" });
  assert.deepEqual(q("tables").rows.map((r) => r.id).sort(), ["label", "note", "thread"]);
  assert.deepEqual(q("model").options.map((o) => o.id), ["go", "rework"]);
  assert.ok(advice.some((line) => line.startsWith("Data model: warn note: no primary key")), advice.join("\n"));
});

test("a datamodel spec names its model; a field the kit does not know is named", () => {
  assert.match(normalize({ id: "m", title: "M", template: "datamodel" }, {}).problems.join("\n"), /a datamodel spec gives its model/);
  assert.match(normalize({ id: "m", title: "M", template: "datamodel", model: { tables: [{ name: "a", columns: [] }], colour: 1 } }, {}).problems.join("\n"), /model: no field colour/);
});

test("a rename is a rename, not data lost; a unique constraint and the primary key index their first column; a virtual table is left out", () => {
  const before = schemaOf([{ path: "a.sql", text: "CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE tag (id INTEGER PRIMARY KEY, x TEXT);" }]);
  const after = schemaOf([{ path: "a.sql", text: "CREATE TABLE topic (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE tag (id INTEGER PRIMARY KEY, label TEXT); CREATE VIRTUAL TABLE search USING fts5(body);" }]);
  const tables = schemaDiff(before, after);
  assert.deepEqual(tables.map((t) => [t.name, t.change, t.renamedFrom ?? ""]), [["topic", "change", "t"], ["tag", "change", ""]], "no table dropped, and the full-text index's tables are not drawn");
  assert.deepEqual(tables[1].columns.map((c) => [c.name, c.change, c.renamedFrom ?? ""]), [["id", "", ""], ["label", "change", "x"]]);
  const root = project();
  const join_ = "CREATE TABLE a (id INTEGER PRIMARY KEY); CREATE TABLE b (id INTEGER PRIMARY KEY); CREATE TABLE ab (a_id INTEGER NOT NULL REFERENCES a (id) ON DELETE SET NULL, b_id INTEGER NOT NULL REFERENCES b (id), UNIQUE (a_id, b_id)); CREATE VIRTUAL TABLE s USING fts5(x);";
  const said = modelData({ migrations: ["db/migrations"], sql: join_ }, "m", [], ctxFor(root)).checks.map((c) => `${c.level} ${c.at}: ${c.text}`);
  assert.ok(!said.some((c) => c.startsWith("warn ab.a_id: no index")), "the unique constraint's index starts with a_id");
  assert.ok(said.some((c) => c.startsWith("warn ab.b_id: no index")));
  assert.ok(said.some((c) => c.startsWith("warn ab.a_id: on delete set null, but it cannot be empty")), said.join("\n"));
  assert.ok(said.some((c) => c.startsWith("info s: a virtual table")));
  assert.ok(!said.some((c) => c.startsWith("warn s_data") || c.startsWith("warn s:")), "its shadow tables are not in the model");
});

test("a foreign key of several columns is drawn from its first, and said; one naming a table in another case still links", () => {
  const root = project();
  const sql = "CREATE TABLE Parent (a INTEGER, b INTEGER, PRIMARY KEY (a, b)); CREATE TABLE kid (id INTEGER PRIMARY KEY, pa INTEGER, pb INTEGER, FOREIGN KEY (pa, pb) REFERENCES parent (a, b)); CREATE INDEX kid_p ON kid (pa, pb);";
  const m = modelData({ migrations: ["db/migrations"], sql }, "m", [], ctxFor(root));
  const link = m.links.find((l) => l.from.table === "kid");
  assert.deepEqual([link.id, link.to.table, link.label], ["kid.pa", "Parent", "(pa, pb) → (a, b)"]);
  assert.ok(m.checks.some((c) => c.at === "kid.pa" && /a foreign key of 2 columns/.test(c.text)));
  assert.ok(!m.checks.some((c) => /not in the model/.test(c.text)));
});

test("a datamodel page's questions: row ids that are not question ids are made so, set default has its option, and blocks of its own place the model", () => {
  const spec = (model, more = {}) => normalize({ id: "dm", title: "DM", template: "datamodel", model, ...more }, {});
  const { spec: s, problems } = spec({ tables: [
    { name: "_audit", change: "add", columns: [{ name: "id", type: "INTEGER", pk: true }, { name: "user_id", type: "INTEGER", references: "users.id", onDelete: "set default", change: "add" }] },
    { name: "users", columns: [{ name: "id", type: "INTEGER", pk: true }] },
  ] });
  assert.deepEqual(problems, []);
  const q = (id) => s.questions.find((x) => x.id === id);
  assert.deepEqual(q("links").rows.map((r) => r.id), ["link-1"]);
  assert.deepEqual(q("deletes").recommended, { "link-1": "set-default" });
  assert.ok(q("deletes").options.some((o) => o.id === "set-default"));
  assert.deepEqual(q("tables").rows.map((r) => [r.id, r.label]), [["table-1", "_audit: new, 2 columns"]]);
  assert.match(spec({ tables: [{ name: "a", columns: [] }] }, { blocks: [{ type: "questions" }] }).problems.join("\n"), /places its model with an erd block/);
  assert.match(spec({ tables: [{ name: "a", columns: [] }] }, { blocks: [{ type: "erd", notes: { a: "x" } }, { type: "questions" }] }).problems.join("\n"), /give its notes and rows in the spec's model/);
});

test("the team server takes a data model page as the kit makes it, and refuses an erd block that is not one", () => {
  const root = project();
  const { spec } = buildPage(root, join(root, ".cache/view"), { id: "dm-team", title: "DM", template: "datamodel", model: { migrations: ["db/migrations"], proposed: ["db/migrations/0002-labels.sql"] } }, KIT_KINDS, {}, { ctx: ctxFor(root) });
  assert.equal(specProblem(spec, "dm-team"), "");
  const broken = structuredClone(spec);
  broken.model.tables[0].columns = "lots";
  assert.match(specProblem(broken, "dm-team"), /data model is not one the kit makes/);
  const bare = structuredClone(spec);
  delete bare.model;
  assert.match(specProblem(bare, "dm-team"), /names the page's data model, and the page has none/);
  const odd = structuredClone(spec);
  odd.sections[0].blocks[0] = { type: "erd", title: "", note: "" };
  assert.match(specProblem(odd, "dm-team"), /blocks the page draws/);
});

test("reading migrations is stopped when it runs too long, and a table named like an object's own field is a table", () => {
  const slow = "CREATE TABLE t (x); INSERT INTO t VALUES (1),(2),(3),(4),(5),(6),(7),(8),(9),(10); SELECT count(*) FROM t a, t b, t c, t d, t e, t f, t g, t h, t i, t j;";
  assert.throws(() => schemaOf([{ path: "0011-slow.sql", text: slow }], null, { ms: 1000 }), /took over 1 s or grew too large, so the kit stopped it/);
  const [before, after] = schemaOf([{ path: "a.sql", text: 'CREATE TABLE "constructor" (id INTEGER PRIMARY KEY); CREATE TABLE "__proto__" (id INTEGER PRIMARY KEY);' }], [{ path: "b.sql", text: 'DROP TABLE "constructor"; CREATE TABLE "toString" (id INTEGER PRIMARY KEY, n TEXT);' }]);
  assert.deepEqual(schemaDiff(before, after).map((t) => [t.name, t.change]).sort(), [["__proto__", ""], ["constructor", "remove"], ["toString", "add"]]);
});

test("one page reads its migrations once, and two blocks whose sql is as long as each other's show their own change", () => {
  const root = project();
  const ctx = { ...ctxFor(root), cache: new Map() };
  const read = (sql) => modelData({ migrations: ["db/migrations"], proposed: ["db/migrations/0002-labels.sql"], sql }, "m", [], ctx);
  const one = read("ALTER TABLE app ADD COLUMN bb TEXT;");
  const two = read("ALTER TABLE app ADD COLUMN cc TEXT;");
  assert.deepEqual([one.tables.find((t) => t.name === "app").columns.at(-1).name, two.tables.find((t) => t.name === "app").columns.at(-1).name], ["bb", "cc"]);
  assert.ok(ctx.cache.has("folder:db/migrations"), "the folder is read once");
});

test("a model from migrations is held to the page's limits, so the team server takes it; a folder that leads out is refused", () => {
  const root = project();
  const wide = `CREATE TABLE wide (${Array.from({ length: 101 }, (_, i) => `c${i} TEXT`).join(", ")}); CREATE TABLE d (id INTEGER PRIMARY KEY, v TEXT DEFAULT '${"x".repeat(120)}');`;
  const problems = [];
  const m = modelData({ migrations: ["db/migrations"], sql: wide }, "m", problems, ctxFor(root));
  assert.match(problems.join("\n"), /wide has 101 columns; the page draws at most 100 a table/);
  assert.ok(m.tables.find((t) => t.name === "d").columns.find((c) => c.name === "v").default.length <= 80);
  const out = mkdtempSync(join(tmpdir(), "wf-erd-out-"));
  writeFileSync(join(out, "0001.sql"), "CREATE TABLE secret (x);");
  symlinkSync(out, join(root, "db/away"));
  assert.throws(() => sqlFolder(root, "db/away"), /leads out of the project/);
});

test("a proposed migration too long to show is said to the agent", () => {
  const root = project();
  writeFileSync(join(root, "db/next.sql"), ["CREATE TABLE z (id INTEGER PRIMARY KEY);", ...Array.from({ length: 450 }, (_, i) => `-- step ${i}`)].join("\n"));
  const { advice } = normalize({ id: "long", title: "Long", template: "datamodel", model: { migrations: ["db/migrations"], proposed: ["db/next.sql"] } }, {}, ctxFor(root));
  assert.ok(advice.some((line) => /the proposed migration is over 400 lines, so the page does not show it/.test(line)), advice.join("\n"));
});

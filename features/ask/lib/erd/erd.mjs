// A data model for an ask page's erd block and its datamodel template:
// tables, their columns and keys, and the links between them, from tables
// the spec lists or from the project's SQLite migrations. Migrations are run
// in an in-memory database (node:sqlite) and read back, before and after the
// proposed ones, so the page draws the schema as it is, marks what the
// proposal changes, and says what the kit's checks find. Nothing is written
// to any database. The design is docs/features/ask-blocks.md, "Data models".

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

import { list, str } from "../blocks.mjs";

/** A model's limits, the same where the kit makes one and where the team server checks one (features/team/lib/check.mjs). */
export const ERD_LIMITS = { folders: 20, proposed: 50, path: 400, queries: 30, query: 4000, plan: 200, planLine: 400, said: 300, story: 80, personal: 200, tables: 80, columns: 100, indexes: 40, links: 200, checks: 2000, rows: 5, cell: 200, note: 600, name: 64, indexName: 128, type: 40, default: 80, was: 200, check: 400, sql: 400_000, files: 400 };
const CHANGES = ["add", "change", "remove", ""];
const DELETES = ["cascade", "set null", "set default", "restrict", "no action"];
/** The fields that give a model its tables: one source or the other. */
const SOURCE_FIELDS = ["tables", "migrations", "proposed", "sql"];
/** Every field of a model: its source, why each part is as it is, sample rows, and the table to open on. */
export const MODEL_FIELDS = [...SOURCE_FIELDS, "notes", "rows", "focus", "queries", "personal", "kept"];
const QUERY_FIELDS = ["id", "story", "text", "sql"];
const QID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const TABLE_FIELDS = ["name", "note", "change", "columns", "indexes"];
const COLUMN_FIELDS = ["name", "type", "pk", "notnull", "nullable", "unique", "default", "references", "onDelete", "change", "was", "note"];
const NAME = /^[A-Za-z_][A-Za-z0-9_$]{0,63}$/;

/** How long reading migrations may take, and how much it may write back, before the kit stops it. */
const READ_LIMITS = { ms: 15_000, bytes: 64 * 2 ** 20 };
const READER = fileURLToPath(new URL("./sqlite-read.mjs", import.meta.url));

/**
 * Run SQL files, in order, in an in-memory SQLite database and read back its
 * tables: `{ name: { columns, indexes, leads } }`, with `skipped`, its virtual
 * tables, alongside. With `then`, the database is read after `files`, then
 * again after `then`: `[before, after]`. Runs in a process of its own
 * (features/ask/lib/erd/sqlite-read.mjs), stopped after 15 s, so no migration hangs the
 * kit. Throws with the file that failed.
 */
export function schemaOf(files, then = null, { ms = READ_LIMITS.ms, queries = [] } = {}) {
  const got = spawnSync(process.execPath, ["--no-warnings", READER], { input: JSON.stringify({ files, then, queries }), encoding: "utf8", timeout: ms, maxBuffer: READ_LIMITS.bytes, killSignal: "SIGKILL" });
  if (got.error || got.signal) throw new Error(`reading the migrations took over ${ms / 1000} s or grew too large, so the kit stopped it; a migration that runs long queries or loads much data is not read`);
  let out;
  try {
    out = JSON.parse(got.stdout);
  } catch {
    throw new Error(`reading the migrations failed: ${str(got.stderr).trim().split("\n").at(-1) || "no answer"}`);
  }
  if (out.error) throw new Error(out.error);
  const shape = (s) => Object.defineProperty(Object.assign(Object.create(null), s.tables), "skipped", { value: s.skipped, enumerable: false });
  const result = then ? [shape(out.before), shape(out.after)] : shape(out.before);
  // Each query's plan, asked of the database as it ends, rides along.
  Object.defineProperty(result, "plans", { value: out.plans ?? {}, enumerable: false });
  return result;
}

/** A column as the page draws it, from a schema's or the spec's. */
const columnOut = (c, change = "", was = null) => ({ name: c.name, type: str(c.type), pk: Boolean(c.pk), notnull: Boolean(c.notnull), unique: Boolean(c.unique), default: str(c.default), ...(c.generated ? { generated: true } : {}), ...(c.fk ? { fk: { ...c.fk } } : {}), change, ...(was?.shape ? { was: was.shape } : {}), ...(was?.type != null ? { wasType: was.type } : {}), ...(was?.name ? { renamedFrom: was.name } : {}), note: "" });
/** A column's shape in words: type, keys, default, generated, and, with `link`, where it points and what a delete does. */
export const columnShape = (c, { link = true, unique = true } = {}) => `${c.type || "any"}${c.pk ? " primary key" : ""}${c.notnull ? " not null" : ""}${unique && c.unique ? " unique" : ""}${c.default ? ` default ${c.default}` : ""}${c.generated ? " generated" : ""}${link && c.fk ? ` → ${c.fk.table}.${c.fk.column} on delete ${c.fk.onDelete}` : ""}`;
/** Whether a foreign key column makes its link one to one: unique on its own, or the whole primary key; a key of several columns never is. */
export const oneToOne = (c, columns) => Boolean(c.fk) && !c.fk.columns && (c.unique || (c.pk && columns.filter((x) => x.pk && x.change !== "remove").length === 1));
/** A table's shape without its name, to see a rename: SQLite keeps every column as it was. */
const tableShape = (t) => t.columns.map((c) => `${c.name} ${columnShape(c)}`).join("|");

/**
 * The tables after, each marked with what changed from before: added,
 * removed, or changed, down to its columns and indexes. A table or a column
 * gone and another come with the same shape is taken as renamed, which keeps
 * its data, not as one dropped and one added.
 */
export function schemaDiff(before, after) {
  const out = [];
  const has = (o, n) => Object.hasOwn(o, n);
  const gone = Object.keys(before).filter((n) => !has(after, n));
  const renamedFrom = new Map();
  for (const [name, t] of Object.entries(after)) {
    if (has(before, name)) continue;
    const from = gone.find((g) => !renamedFrom.has(g) && tableShape(before[g]) === tableShape(t));
    if (from) renamedFrom.set(from, name);
  }
  const fromOf = new Map([...renamedFrom].map(([a, b]) => [b, a]));
  for (const [name, t] of Object.entries(after)) {
    const was = has(before, name) ? before[name] : fromOf.has(name) ? before[fromOf.get(name)] : null;
    if (!was) {
      out.push({ name, change: "add", columns: t.columns.map((c) => columnOut(c, "add")), indexes: t.indexes.map((ix) => ({ ...ix, change: "add" })), leads: t.leads });
      continue;
    }
    const goneCols = was.columns.filter((c) => !t.columns.some((x) => x.name === c.name));
    const used = new Set();
    const columns = t.columns.map((c) => {
      const old = was.columns.find((x) => x.name === c.name);
      if (!old) {
        // A column gone with the same shape as this new one was renamed to it.
        const from = goneCols.find((g) => !used.has(g.name) && columnShape(g) === columnShape(c));
        if (from) { used.add(from.name); return columnOut(c, "change", { name: from.name, shape: `renamed from ${from.name}` }); }
        return columnOut(c, "add");
      }
      return columnShape(old) === columnShape(c) ? columnOut(c) : columnOut(c, "change", { shape: columnShape(old), type: old.type || "any" });
    });
    for (const c of goneCols) if (!used.has(c.name)) columns.push(columnOut(c, "remove"));
    const indexes = t.indexes.map((ix) => ({ ...ix, change: was.indexes.some((x) => x.name === ix.name) ? "" : "add" }));
    for (const ix of was.indexes) if (!t.indexes.some((x) => x.name === ix.name)) indexes.push({ ...ix, change: "remove" });
    const changed = fromOf.has(name) || columns.some((c) => c.change) || indexes.some((ix) => ix.change);
    out.push({ name, change: changed ? "change" : "", ...(fromOf.has(name) ? { renamedFrom: fromOf.get(name) } : {}), columns, indexes, leads: t.leads });
  }
  for (const name of gone) if (!renamedFrom.has(name)) out.push({ name, change: "remove", columns: before[name].columns.map((c) => columnOut(c, "remove")), indexes: before[name].indexes.map((ix) => ({ ...ix, change: "remove" })), leads: before[name].leads });
  return out;
}

/** The links between tables, one for each foreign key: many to one, or one to one when its column is unique on its own or the whole primary key. */
function linksOf(tables) {
  const links = [];
  for (const t of tables) {
    for (const c of t.columns) {
      if (!c.fk) continue;
      const one = oneToOne(c, t.columns);
      const change = c.change === "add" || t.change === "add" ? "add" : c.change === "remove" || t.change === "remove" ? "remove" : c.change === "change" ? "change" : "";
      links.push({ id: `${t.name}.${c.name}`, from: { table: t.name, column: c.name }, to: { table: c.fk.table, column: c.fk.column }, kind: one ? "one-one" : "many-one", onDelete: c.fk.onDelete || "no action", change, ...(c.fk.columns ? { label: `(${c.fk.columns.join(", ")}) → (${c.fk.to.join(", ")})` } : {}) });
    }
  }
  return links;
}

/** What the kit's checks find in a model: `[{ level, at, text }]`, warnings first. */
export function modelChecks(tables, links, skipped = []) {
  const checks = [];
  const say = (level, at, text) => checks.push({ level, at, text });
  for (const t of tables) {
    if (t.change === "remove") {
      say("warn", t.name, "dropped, with its data; say where the data goes, or that it can go");
      continue;
    }
    const live = t.columns.filter((c) => c.change !== "remove");
    if (!live.some((c) => c.pk)) say("warn", t.name, "no primary key, so a row cannot be named for certain; give it one");
    // A column is indexed when an index, the primary key's or a unique constraint's too, starts with it.
    const leads = new Set([...(t.leads ?? []), ...t.indexes.filter((ix) => ix.change !== "remove").map((ix) => ix.columns[0]), ...live.filter((c) => c.pk).slice(0, 1).map((c) => c.name)]);
    for (const c of t.columns) {
      const at = `${t.name}.${c.name}`;
      if (c.change === "remove") say("warn", at, "dropped, with its data; say where the data goes, or that it can go");
      if (c.change === "change" && c.wasType != null && c.wasType !== (c.type || "any")) say("warn", at, `its type changes from ${c.wasType} to ${c.type || "any"}, which SQLite does by rebuilding the table`);
      if (!c.fk || c.change === "remove") continue;
      if (!leads.has(c.name) && !c.unique) say("warn", at, `no index, so finding a ${c.fk.table}'s rows, and each delete of one, reads the whole of ${t.name}`);
      if (!c.notnull && !c.pk) say("info", at, `can be empty: a ${t.name} with no ${c.fk.table}; say if that is meant`);
      if ((c.notnull || c.pk) && c.fk.onDelete === "set null") say("warn", at, `on delete set null, but it cannot be empty, so deleting a ${c.fk.table} with ${t.name} rows fails`);
      if (c.fk.columns) say("info", at, `a foreign key of ${c.fk.columns.length} columns, (${c.fk.columns.join(", ")}), drawn from its first`);
    }
  }
  for (const l of links) {
    if (l.change === "remove") continue;
    if (!tables.some((t) => t.name === l.to.table && t.change !== "remove")) say("warn", l.id, `points at ${l.to.table}, which is not in the model`);
    if ((l.change === "add" || l.change === "change") && (l.onDelete === "no action" || l.onDelete === "restrict")) say("info", l.id, `on delete ${l.onDelete}: deleting a ${l.to.table} with ${l.from.table} rows is refused; say if they should go too, or stay unlinked`);
  }
  for (const name of skipped) say("info", name, "a virtual table, such as a full-text index, which the model does not draw");
  return checks.sort((a, b) => (a.level === b.level ? 0 : a.level === "warn" ? -1 : 1));
}

/** A spec's tables, checked, as the page draws them; links from each column's `references` ("table.column"). */
function tablesFromSpec(raw, where, problems) {
  const given = list(raw);
  if (given.length > ERD_LIMITS.tables) problems.push(`${where}: at most ${ERD_LIMITS.tables} tables; show a part of the model`);
  const tables = given.slice(0, ERD_LIMITS.tables).map((t, i) => {
    const at = `${where} table ${i + 1}${t?.name ? ` (${t.name})` : ""}`;
    if (!t || typeof t !== "object") { problems.push(`${at}: a table is an object with a name and columns`); return null; }
    unknownKeys(t, TABLE_FIELDS, at, problems);
    if (!NAME.test(str(t.name))) problems.push(`${at}: a table's name is letters, digits, and _, at most 64`);
    if (!CHANGES.includes(str(t.change))) problems.push(`${at}: change is add, change, remove, or nothing`);
    const cols = list(t.columns);
    if (cols.length > ERD_LIMITS.columns) problems.push(`${at}: at most ${ERD_LIMITS.columns} columns`);
    const columns = cols.slice(0, ERD_LIMITS.columns).map((c, j) => {
      const cat = `${at} column ${j + 1}${c?.name ? ` (${c.name})` : ""}`;
      unknownKeys(c, COLUMN_FIELDS, cat, problems);
      if (!NAME.test(str(c?.name))) problems.push(`${cat}: a column's name is letters, digits, and _, at most 64`);
      if (!CHANGES.includes(str(c?.change))) problems.push(`${cat}: change is add, change, remove, or nothing`);
      const ref = str(c?.references);
      if (ref && !/^[A-Za-z_][A-Za-z0-9_$]*\.[A-Za-z_][A-Za-z0-9_$]*$/.test(ref)) problems.push(`${cat}: references is a table and its column, such as app.id`);
      const onDelete = str(c?.onDelete || (ref ? "no action" : "")).toLowerCase();
      if (ref && !DELETES.includes(onDelete)) problems.push(`${cat}: onDelete is ${DELETES.join(", ")}`);
      const [table, column] = ref.split(".");
      return { name: str(c?.name), type: str(c?.type).slice(0, 40), pk: c?.pk === true, notnull: c?.notnull === true || c?.nullable === false || c?.pk === true, unique: c?.unique === true, default: str(c?.default).slice(0, 80), ...(ref ? { fk: { table, column, onDelete } } : {}), change: str(c?.change), ...(c?.was ? { was: str(c.was).slice(0, 200) } : {}), note: str(c?.note).slice(0, ERD_LIMITS.note) };
    });
    const names = columns.map((c) => c.name);
    if (new Set(names).size !== names.length) problems.push(`${str(t.name) || at}: column names repeat`);
    const indexes = list(t.indexes).slice(0, ERD_LIMITS.indexes).map((ix) => ({ name: str(ix?.name), unique: ix?.unique === true, columns: list(ix?.columns).map(str), change: CHANGES.includes(str(ix?.change)) ? str(ix?.change) : "" }));
    return { name: str(t.name), change: str(t.change), note: str(t.note).slice(0, ERD_LIMITS.note), columns, indexes };
  }).filter(Boolean);
  const names = tables.map((t) => t.name);
  if (new Set(names).size !== names.length) problems.push(`${where}: table names repeat`);
  for (const t of tables) for (const c of t.columns) if (c.fk && !tables.some((x) => x.name === c.fk.table && x.columns.some((y) => y.name === c.fk.column))) problems.push(`${t.name}.${c.name}: references ${c.fk.table}.${c.fk.column}, which is not a table's column in the model`);
  return tables;
}

function unknownKeys(raw, allowed, where, problems) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  for (const key of Object.keys(raw)) if (!allowed.includes(key)) problems.push(`${where}: no field ${key}; the fields are ${allowed.join(", ")}`);
}

/**
 * A data model, checked and made ready for the page: from `tables` the spec
 * lists, or from `migrations` (folders of .sql files, run in name order) with
 * `proposed` (files among them, or others, and `sql` inline) as the change
 * shown. `notes` say why, by "table" or "table.column"; `rows` give a few
 * sample rows a table. `ctx.sqlFolder(path)` lists a folder's SQL files and
 * `ctx.file(path)` reads one, each inside the project only.
 */
export function modelData(raw, where, problems, ctx = {}) {
  unknownKeys(raw, [...MODEL_FIELDS, "type", "title", "note", "id"], where, problems);
  const fromSchema = SOURCE_FIELDS.slice(1).some((k) => raw[k] != null);
  if (fromSchema && raw.tables != null) { problems.push(`${where}: an erd block lists its tables or reads migrations, not both`); return null; }
  const queries = queriesOf(raw.queries, where, problems);
  let read;
  if (fromSchema) {
    read = schemaTables(raw, where, problems, ctx, queries);
    if (!read) return null;
  } else {
    if (!list(raw.tables).length) { problems.push(`${where}: an erd block lists its tables, or reads them from migrations`); return null; }
    read = { tables: tablesFromSpec(raw.tables, where, problems), skipped: [], sql: "", plans: null };
  }
  const { tables, skipped, sql, plans } = read;
  annotate(raw, tables, where, problems);
  const links = linksOf(tables);
  if (links.length > ERD_LIMITS.links) problems.push(`${where}: at most ${ERD_LIMITS.links} links`);
  const focus = str(raw.focus);
  if (focus && !tables.some((t) => t.name === focus)) problems.push(`${where}: focus names ${focus}, which is not a table in the model`);
  // Personal data, and how long each table is kept, as the spec says; what a delete takes, from the links.
  const lifecycle = lifecycleOf(tables, links, personalAndKept(raw, tables, where, problems));
  const asked = explainQueries(queries, plans, tables, where, problems);
  // At most so many checks, warnings first; the last line says how many more there are.
  let checks = [...modelChecks(tables, links, skipped), ...lifeChecks(lifecycle), ...asked.flatMap((q) => q.scans.map((t) => ({ level: "warn", at: `query ${q.id}`, text: `reads the whole of ${t}${q.story ? ` (${q.story})` : ""}; an index on what it looks up by lets it search` })))];
  checks = checks.sort((x, y) => (x.level === y.level ? 0 : x.level === "warn" ? -1 : 1));
  if (checks.length > ERD_LIMITS.checks) checks = [...checks.slice(0, ERD_LIMITS.checks - 1), { level: "info", at: "model", text: `and ${checks.length - ERD_LIMITS.checks + 1} more checks, left out` }];
  return { tables, links, checks, sql, focus, from: fromSchema ? "migrations" : "spec", ...(asked.length ? { queries: asked } : {}), ...(lifecycle.length ? { lifecycle } : {}), ...(fromSchema ? { source: { migrations: list(raw.migrations).map(str), proposed: list(raw.proposed).map(str) } } : {}) };
}

/**
 * The tables from migrations: the folders read, the proposed files and
 * `sql` run after them, and the two schemas compared; with the virtual
 * tables left out, the proposed SQL, and each query's plan. Cached for the
 * page, so blocks reading the same migrations with the same queries run them
 * once. Null, with the problem said, when they cannot be read.
 */
function schemaTables(raw, where, problems, ctx, queries) {
  if (!ctx.sqlFolder || !ctx.file) { problems.push(`${where}: migrations are read when the page is built`); return null; }
  const folders = list(raw.migrations).map(str);
  const proposedPaths = list(raw.proposed).map(str);
  if (folders.length > ERD_LIMITS.folders || proposedPaths.length > ERD_LIMITS.proposed || [...folders, ...proposedPaths].some((p) => p.length > ERD_LIMITS.path)) {
    problems.push(`${where}: at most ${ERD_LIMITS.folders} migration folders and ${ERD_LIMITS.proposed} proposed files, each path at most ${ERD_LIMITS.path} characters`);
    return null;
  }
  let all = [];
  for (const dir of folders) {
    try {
      // A folder read once a page, however many blocks name it.
      const files = ctx.cache?.get(`folder:${dir}`) ?? ctx.sqlFolder(dir);
      ctx.cache?.set(`folder:${dir}`, files);
      all.push(...files);
    } catch (err) {
      problems.push(`${where}: ${err.message}`);
      return null;
    }
    if (all.length > ERD_LIMITS.files) { problems.push(`${where}: at most ${ERD_LIMITS.files} migration files`); return null; }
  }
  const norm = (p) => p.replace(/^\.\//, "");
  const proposed = [];
  for (const path of proposedPaths) {
    const known = all.find((f) => norm(f.path) === norm(path));
    if (known) { proposed.push(known); continue; }
    try {
      proposed.push({ path, text: ctx.file(path) });
    } catch (err) {
      problems.push(`${where}: ${err.message}`);
      return null;
    }
  }
  if (raw.sql != null) proposed.push({ path: "the spec's sql", text: str(raw.sql) });
  all = all.filter((f) => !proposed.some((p) => norm(p.path) === norm(f.path)));
  const sql = proposed.map((p) => (proposed.length > 1 ? `-- ${p.path}\n${p.text.trim()}` : p.text.trim())).join("\n\n");
  if (sql.length > ERD_LIMITS.sql) { problems.push(`${where}: the proposed SQL is over ${ERD_LIMITS.sql} characters`); return null; }
  let tables;
  let read;
  try {
    // Plans are kept by query id, so the key holds each query's id with its SQL.
    const key = createHash("sha256").update(JSON.stringify([all.map((f) => f.path), proposed.map((f) => [f.path, f.text]), queries.map((q) => [q.id, q.sql])])).digest("hex");
    read = ctx.cache?.get(key) ?? schemaOf(all, proposed, { queries: queries.filter((q) => q.sql) });
    ctx.cache?.set(key, read);
    tables = schemaDiff(read[0], read[1]).map((t) => ({ ...t, note: "" }));
  } catch (err) {
    problems.push(`${where}: ${err.message}`);
    return null;
  }
  if (tables.length > ERD_LIMITS.tables) { problems.push(`${where}: ${tables.length} tables; at most ${ERD_LIMITS.tables}, so read fewer migration folders`); return null; }
  // The schema's own names and sizes, held to the limits a spec's tables are, so the team server takes the page too.
  for (const t of tables) {
    if (t.name.length > ERD_LIMITS.name) problems.push(`${where}: the table ${t.name.slice(0, 40)}… has a name over ${ERD_LIMITS.name} characters, which the page does not draw`);
    if (t.columns.length > ERD_LIMITS.columns) problems.push(`${where}: ${t.name} has ${t.columns.length} columns; the page draws at most ${ERD_LIMITS.columns} a table`);
    if (t.indexes.length > ERD_LIMITS.indexes) problems.push(`${where}: ${t.name} has ${t.indexes.length} indexes; the page lists at most ${ERD_LIMITS.indexes} a table`);
    for (const c of t.columns) {
      if (c.name.length > ERD_LIMITS.name) problems.push(`${where}: ${t.name} has a column named over ${ERD_LIMITS.name} characters`);
      fitColumn(c);
    }
    for (const ix of t.indexes) ix.name = ix.name.slice(0, ERD_LIMITS.indexName);
  }
  return { tables, skipped: read[1].skipped ?? [], sql, plans: read.plans ?? {} };
}

/** A column's type, default, and was, cut to what the page keeps; the chunk-end check cuts a column the same way before comparing. */
export function fitColumn(c) {
  c.type = str(c.type).slice(0, ERD_LIMITS.type);
  c.default = str(c.default).length > ERD_LIMITS.default ? `${str(c.default).slice(0, ERD_LIMITS.default - 1)}…` : str(c.default);
  if (c.was) c.was = c.was.slice(0, ERD_LIMITS.was);
  return c;
}

/** Why each table and column is as it is, from `notes`, and a few sample rows a table, from `rows`. */
function annotate(raw, tables, where, problems) {
  const notes = raw.notes && typeof raw.notes === "object" ? raw.notes : {};
  for (const [key, text] of Object.entries(notes)) {
    const [t, c] = key.split(".");
    const table = tables.find((x) => x.name === t);
    const column = c ? table?.columns.find((x) => x.name === c) : null;
    if (!table || (c && !column)) { problems.push(`${where}: notes names ${key}, which is not a table or column in the model`); continue; }
    (column ?? table).note = str(text).slice(0, ERD_LIMITS.note);
  }
  const rows = raw.rows && typeof raw.rows === "object" ? raw.rows : {};
  for (const [name, given] of Object.entries(rows)) {
    const table = tables.find((x) => x.name === name);
    if (!table) { problems.push(`${where}: rows names ${name}, which is not a table in the model`); continue; }
    const cols = table.columns.filter((c) => c.change !== "remove").map((c) => c.name);
    if (list(given).length > ERD_LIMITS.rows) problems.push(`${where}: at most ${ERD_LIMITS.rows} sample rows a table`);
    table.rows = list(given).slice(0, ERD_LIMITS.rows).map((r) => {
      for (const k of Object.keys(r ?? {})) if (!cols.includes(k)) problems.push(`${where}: a sample row of ${name} has ${k}, which is not one of its columns`);
      return Object.fromEntries(cols.filter((k) => r && Object.hasOwn(r, k)).map((k) => [k, str(r[k]).slice(0, ERD_LIMITS.cell)]));
    });
  }
}

const NOT_ALIAS = new Set(["where", "on", "join", "left", "right", "full", "inner", "outer", "cross", "natural", "group", "order", "limit", "using", "set", "values", "union", "window", "having", "as", "indexed", "not", "except", "intersect", "returning"]);
/** The names a query's SQL gives the model's tables, each table by its own name and by any alias, as a map of name to table. */
function namesIn(sql, tables) {
  const known = new Map(tables.map((t) => [t.name.toLowerCase(), t.name]));
  const out = new Map();
  const bare = (s) => s.replace(/^[`"[]|[`"\]]$/g, "");
  // An alias is the word after a table that is not a keyword, so a keyword is never taken, and the next JOIN is still found.
  const notAlias = `(?!(?:${[...NOT_ALIAS].join("|")})\\b)`;
  for (const m of String(sql).matchAll(new RegExp(`(?:\\bFROM|\\bJOIN|,)\\s+([\`"[]?[A-Za-z_][\\w$]*[\`"\\]]?)(?:\\s+(?:AS\\s+)?${notAlias}([\`"[]?[A-Za-z_][\\w$]*[\`"\\]]?))?`, "gi"))) {
    const table = known.get(bare(m[1]).toLowerCase());
    if (!table) continue;
    out.set(table.toLowerCase(), table);
    if (m[2] && !NOT_ALIAS.has(bare(m[2]).toLowerCase())) out.set(bare(m[2]).toLowerCase(), table);
  }
  return out;
}

/**
 * Each query with its plan, cut to what the page shows; the tables it reads,
 * from the plan, or, with no plan, from its SQL; and the tables it reads
 * whole, a plan's SCAN of a table, by its name or alias. A subquery's or a
 * CTE's own scan is not a table's.
 */
function explainQueries(queries, plans, tables, where, problems) {
  return queries.map((q) => {
    const got = plans?.[q.id];
    if (got?.error) problems.push(`${where}: query ${q.id}: ${got.error}`);
    // A plan longer than the page shows is cut, and says so.
    const plan = got?.plan ? (got.plan.length > ERD_LIMITS.plan ? [...got.plan.slice(0, ERD_LIMITS.plan - 1), `… and ${got.plan.length - ERD_LIMITS.plan + 1} more steps`] : got.plan).map((l) => l.slice(0, ERD_LIMITS.planLine)) : null;
    const names = namesIn(q.sql, tables);
    const table = (name) => names.get(String(name).toLowerCase());
    const scans = plan ? [...new Set(plan.map((line) => table(line.match(/^SCAN (\S+)$/)?.[1] ?? "")).filter(Boolean))] : [];
    const read = plan ? plan.map((line) => table(line.match(/^(?:SCAN|SEARCH) (\S+)/)?.[1] ?? "")) : [...names.values()];
    return { ...q, plan, scans, tables: [...new Set(read.filter(Boolean))] };
  });
}

/** A grid row's id: the name, where that is a question id, else its place. */
const rowId = (name, i, prefix) => (QID.test(name) ? name : `${prefix}-${i + 1}`);
/** The links a datamodel page asks about, the new and changed ones, at most 40, each with its grid row's id; and how many there were. */
export function askedLinks(model) {
  const all = model.links.filter((l) => l.change === "add" || l.change === "change");
  return { all: all.length, links: all.slice(0, 40).map((l, i) => ({ ...l, row: rowId(l.id, i, "link") })) };
}
/** The tables a datamodel page asks about, those the change touches, at most 40, each with its grid row's id; and how many there were. */
export function askedTables(model) {
  const all = model.tables.filter((t) => t.change);
  return { all: all.length, tables: all.slice(0, 40).map((t, i) => ({ ...t, row: rowId(t.name, i, "table") })) };
}

/** The spec's queries, checked: an id, the story it serves, what it reads in words, and its SQL, at most 30. */
function queriesOf(raw, where, problems) {
  if (raw == null) return [];
  if (!Array.isArray(raw)) { problems.push(`${where}: queries is a list of { id, story, text, sql }`); return []; }
  if (raw.length > ERD_LIMITS.queries) problems.push(`${where}: at most ${ERD_LIMITS.queries} queries`);
  const out = raw.slice(0, ERD_LIMITS.queries).map((q, i) => {
    const at = `${where} query ${i + 1}`;
    unknownKeys(q, QUERY_FIELDS, at, problems);
    if (!QID.test(str(q?.id))) problems.push(`${at}: a query has an id of letters, digits, dots, dashes, or underscores`);
    if (!str(q?.text)) problems.push(`${at}: a query says what it reads, in text`);
    if (str(q?.sql).length > ERD_LIMITS.query) problems.push(`${at}: its sql is at most ${ERD_LIMITS.query} characters`);
    return { id: str(q?.id), story: str(q?.story).slice(0, ERD_LIMITS.story), text: str(q?.text).slice(0, ERD_LIMITS.said), sql: str(q?.sql).slice(0, ERD_LIMITS.query) };
  });
  const ids = out.map((q) => q.id);
  if (new Set(ids).size !== ids.length) problems.push(`${where}: query ids repeat`);
  return out;
}

/** Mark each column the spec names in `personal`, and check `kept`, how long each table is kept, in words; gives `kept` checked. */
function personalAndKept(raw, tables, where, problems) {
  const personal = raw.personal == null ? [] : list(raw.personal).map(str);
  if (raw.personal != null && !Array.isArray(raw.personal)) problems.push(`${where}: personal lists columns, as table.column`);
  if (personal.length > ERD_LIMITS.personal) problems.push(`${where}: personal lists at most ${ERD_LIMITS.personal} columns`);
  for (const at of personal.slice(0, ERD_LIMITS.personal)) {
    const [t, c] = at.split(".");
    const column = tables.find((x) => x.name === t)?.columns.find((x) => x.name === c);
    if (!column) problems.push(`${where}: personal names ${at}, which is not a column in the model`);
    else column.personal = true;
  }
  const kept = {};
  if (raw.kept != null && (typeof raw.kept !== "object" || Array.isArray(raw.kept))) problems.push(`${where}: kept says, by table, how long it is kept`);
  for (const [t, said] of Object.entries(raw.kept && typeof raw.kept === "object" ? raw.kept : {})) {
    if (!tables.some((x) => x.name === t)) { problems.push(`${where}: kept names ${t}, which is not a table in the model`); continue; }
    kept[t] = str(said).slice(0, ERD_LIMITS.said);
  }
  return kept;
}

/**
 * What a delete of each table's row takes with it: the tables whose rows go
 * too, through ON DELETE CASCADE, and theirs in turn; the tables whose rows
 * are left unlinked (SET NULL or SET DEFAULT); and those whose rows refuse it.
 * With the table's personal columns and how long it is kept. Only tables with
 * something to say are listed.
 */
export function lifecycleOf(tables, links, kept = {}) {
  const live = links.filter((l) => l.change !== "remove");
  const into = (t) => live.filter((l) => l.to.table === t && l.from.table !== t);
  return tables.filter((t) => t.change !== "remove").map((t) => {
    const deletes = [];
    const queue = [t.name];
    const seen = new Set([t.name]);
    while (queue.length) {
      for (const l of into(queue.shift())) {
        if (l.onDelete !== "cascade" || seen.has(l.from.table)) continue;
        seen.add(l.from.table);
        deletes.push(l.from.table);
        queue.push(l.from.table);
      }
    }
    // What the delete reaches, its own rows and every row a cascade takes, may be pointed at by rows it unlinks or that refuse it.
    const reached = [t.name, ...deletes].flatMap(into).filter((l) => !seen.has(l.from.table));
    const unlinks = [...new Set(reached.filter((l) => l.onDelete === "set null" || l.onDelete === "set default").map((l) => l.from.table))];
    const refuses = [...new Set(reached.filter((l) => l.onDelete === "restrict" || l.onDelete === "no action").map((l) => l.from.table))];
    const personal = t.columns.filter((c) => c.personal && c.change !== "remove").map((c) => c.name);
    const entry = { table: t.name, deletes, unlinks, refuses, personal, kept: kept[t.name] ?? "" };
    return { ...entry, said: lifeWords(entry) };
  }).filter((x) => x.deletes.length || x.unlinks.length || x.refuses.length || x.personal.length || x.kept);
}

/** A table's lifecycle in words, for the page and the template alike. */
function lifeWords(x) {
  return [
    x.kept ? `kept: ${x.kept}` : "",
    x.personal.length ? `personal data in ${x.personal.join(", ")}` : "",
    x.deletes.length ? `deleting a row deletes its ${x.deletes.join(", ")} rows` : "",
    x.unlinks.length ? `unlinks ${x.unlinks.join(", ")} rows` : "",
    x.refuses.length ? `is refused while ${x.refuses.join(", ")} rows point at what it deletes` : "",
  ].filter(Boolean).join("; ");
}

/** The tables a datamodel page asks about the lifecycle of: those the change touches or reaches, or that hold personal data or say how long they are kept; at most 40, each with its grid row's id. */
export function askedLifecycle(model) {
  const touched = new Set(model.tables.filter((t) => t.change).map((t) => t.name));
  const all = (model.lifecycle ?? []).filter((x) => x.personal.length || x.kept || [x.table, ...x.deletes, ...x.unlinks, ...x.refuses].some((t) => touched.has(t)));
  return { all: all.length, life: all.slice(0, 40).map((x, i) => ({ ...x, row: rowId(x.table, i, "table") })) };
}

/** What the lifecycle's checks find: personal data with nothing said of how long it is kept. */
function lifeChecks(lifecycle) {
  return lifecycle.filter((x) => x.personal.length && !x.kept).map((x) => ({ level: "info", at: x.table, text: `holds personal data, and nothing says how long it is kept; say so in kept` }));
}

/**
 * An erd block as a page keeps it: its model without the proposed SQL, which
 * a code block shows. On a datamodel page, a block that names no tables or
 * migrations shows the page's model, kept once on the spec, opened on its own focus.
 */
export function erdBlockData(raw, where, problems, ctx) {
  if (ctx.pageModel && !SOURCE_FIELDS.some((k) => raw[k] != null)) {
    if (raw.notes != null || raw.rows != null) problems.push(`${where}: this erd block shows the page's model; give its notes and rows in the spec's model`);
    const focus = str(raw.focus);
    if (focus && !ctx.pageModel.tables.some((t) => t.name === focus)) problems.push(`${where}: focus names ${focus}, which is not a table in the model`);
    return { page: true, focus: focus || ctx.pageModel.focus };
  }
  const model = modelData(raw, where, problems, ctx);
  if (!model) return null;
  const { sql: _, ...kept } = model;
  return kept;
}


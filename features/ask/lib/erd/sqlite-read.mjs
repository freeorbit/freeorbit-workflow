// Reading a project's SQLite migrations, for an ask page's data model
// (features/ask/lib/erd/erd.mjs): run in a process of its own, which schemaOf starts with
// the files on stdin and a time limit, so a migration that runs long or grows
// without end stops that process, never the kit. It writes JSON to stdout:
// `{ before, after, plans }`, `before` and `after` each `{ tables, skipped }`
// and `plans` `{ id: { plan } | { error } }`, or `{ error }`.

import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const str = (value) => (value == null ? "" : String(value));

/** node:sqlite, or null on a Node that has it only behind a flag. */
function sqlite() {
  try {
    return createRequire(import.meta.url)("node:sqlite");
  } catch {
    return null;
  }
}

/** Whether SQL holds more than one statement: a ; outside its strings, names, and comments, with more after it. */
export function manyStatements(sql) {
  const s = String(sql);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'" || c === '"' || c === "`") { const end = s.indexOf(c, i + 1); if (end < 0) return false; i = end; continue; }
    if (c === "[") { const end = s.indexOf("]", i + 1); if (end < 0) return false; i = end; continue; }
    if (c === "-" && s[i + 1] === "-") { const end = s.indexOf("\n", i); if (end < 0) return false; i = end; continue; }
    if (c === "/" && s[i + 1] === "*") { const end = s.indexOf("*/", i + 2); if (end < 0) return false; i = end + 1; continue; }
    if (c === ";") return /\S/.test(s.slice(i + 1).replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ""));
  }
  return false;
}

/** Each query's plan in the database as it stands, from EXPLAIN QUERY PLAN, which runs nothing: `{ id: { plan } | { error } }`. */
function plansOf(db, queries, k) {
  // A query is only explained, and while it is, nothing but reading is allowed: a pragma applies when it is prepared, so none may be.
  db.setAuthorizer((action, a, b) => (action === k.SQLITE_SELECT || action === k.SQLITE_READ || (action === k.SQLITE_FUNCTION && !/^(randomblob|zeroblob|load_extension|readfile|writefile)$/i.test(String(b))) ? k.SQLITE_OK : k.SQLITE_DENY));
  const out = {};
  for (const q of queries ?? []) {
    if (manyStatements(q.sql)) { out[q.id] = { error: "one statement, a query, is explained" }; continue; }
    try {
      out[q.id] = { plan: db.prepare(`EXPLAIN QUERY PLAN ${q.sql}`).all().map((r) => String(r.detail)) };
    } catch (err) {
      out[q.id] = { error: /not authorized/i.test(err.message) ? "only a query that reads is explained" : err.message };
    }
  }
  return out;
}

/**
 * Run SQL files, in order, in an in-memory database and read back its
 * tables: `{ name: { columns, indexes } }`, each column `{ name, type, pk,
 * notnull, unique, default, fk }`. With `then`, the database is read after
 * `files`, then again after `then`: `[before, after]`, in one database.
 * Each of `queries` is explained in the database as it ends. Throws with
 * the file that failed.
 */
export function readHere(files, then = null, queries = []) {
  const lib = sqlite();
  if (!lib) throw new Error("reading migrations needs node:sqlite with its authorizer, in Node 24 or later; on another Node, list the tables in the spec");
  const db = new lib.DatabaseSync(":memory:", { allowExtension: false });
  try {
    // The database lives in memory only, and a migration only makes tables: an authorizer refuses ATTACH,
    // which could reach a file, and recursion and big blobs, which could hang the build. Without one, migrations are not read.
    const k = lib.constants ?? {};
    // Every guard needs its constant: one missing would quietly turn that guard off.
    if (typeof db.setAuthorizer !== "function" || !["SQLITE_ATTACH", "SQLITE_RECURSIVE", "SQLITE_FUNCTION", "SQLITE_PRAGMA", "SQLITE_SELECT", "SQLITE_READ", "SQLITE_DENY", "SQLITE_OK"].every((c) => typeof k[c] === "number")) throw new Error("reading migrations needs node:sqlite with its authorizer, in Node 24 or later; on another Node, list the tables in the spec");
    // SQLite's own memory, held to a quarter of a gigabyte.
    db.exec("PRAGMA hard_heap_limit = 268435456");
    // Temporary tables stay in memory too: no pragma may send them, or anything, to a folder.
    db.exec("PRAGMA temp_store = MEMORY");
    db.setAuthorizer((action, a, b) => (action === k.SQLITE_ATTACH || action === k.SQLITE_RECURSIVE || (action === k.SQLITE_PRAGMA && /^(temp_store|temp_store_directory|data_store_directory|hard_heap_limit|soft_heap_limit)$/i.test(String(a))) || (action === k.SQLITE_FUNCTION && /^(randomblob|zeroblob|load_extension|readfile|writefile)$/i.test(String(b))) ? k.SQLITE_DENY : k.SQLITE_OK));
    db.exec("PRAGMA foreign_keys = OFF");
    const run = (list) => {
      for (const f of list) {
        try {
          db.exec(f.text);
        } catch (err) {
          throw new Error(`${f.path}: ${/not authorized/i.test(err.message) ? "ATTACH, VACUUM INTO, recursion, big blobs, extensions, and pragmas that reach a folder or the memory limit are not run when the kit reads migrations" : err.message}`, { cause: err });
        }
      }
    };
    run(files);
    const before = read(db);
    if (!then) return { before, plans: plansOf(db, queries, k) };
    run(then);
    return { before, after: read(db), plans: plansOf(db, queries, k) };
  } finally {
    db.close();
  }
}

/**
 * The tables of an open database, as schemaOf gives them. A virtual table and
 * its shadow tables are left out, and named in `skipped`; a generated column
 * is kept, marked. A foreign key of several columns is drawn from its first,
 * which names the rest. `leads` lists the first column of every index, the
 * primary key's and unique constraints' too, so a column an index starts
 * with is known to be indexed.
 */
function read(db) {
  // Keyed by names from the database, so a table named constructor or __proto__ is a table, not the object's own.
  const tables = Object.create(null);
  const quoted = (name) => `"${String(name).replace(/"/g, '""')}"`;
  const kinds = new Map(db.prepare("PRAGMA table_list").all().filter((t) => t.schema === "main").map((t) => [t.name, t.type]));
  const all = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all().map((r) => r.name);
  const names = all.filter((n) => kinds.get(n) === "table");
  const skipped = all.filter((n) => kinds.get(n) === "virtual");
  // A foreign key names its table as written; the table may be spelt in another case.
  const lower = new Map(names.map((n) => [n.toLowerCase(), n]));
  for (const name of names) {
    const fks = db.prepare(`PRAGMA foreign_key_list(${quoted(name)})`).all();
    const indexes = db.prepare(`PRAGMA index_list(${quoted(name)})`).all().map((ix) => ({ name: ix.name, unique: ix.unique === 1, partial: ix.partial === 1, origin: ix.origin, columns: db.prepare(`PRAGMA index_info(${quoted(ix.name)})`).all().map((c) => c.name) }));
    const firstOf = new Map();
    for (const f of fks) if (!firstOf.has(f.id) || f.seq < firstOf.get(f.id).seq) firstOf.set(f.id, f);
    const columns = db.prepare(`PRAGMA table_xinfo(${quoted(name)})`).all().filter((c) => c.hidden !== 1).map((c) => {
      const f = [...firstOf.values()].find((x) => x.from === c.name);
      const group = f ? fks.filter((x) => x.id === f.id).sort((a, b) => a.seq - b.seq) : [];
      return {
        name: c.name,
        type: str(c.type),
        pk: c.pk > 0,
        notnull: c.notnull === 1,
        // Unique on its own: a one-column unique index over every row; a primary key says so itself.
        unique: indexes.some((ix) => ix.unique && !ix.partial && ix.origin !== "pk" && ix.columns.length === 1 && ix.columns[0] === c.name),
        default: c.dflt_value == null ? "" : String(c.dflt_value),
        ...(c.hidden === 2 || c.hidden === 3 ? { generated: true } : {}),
        ...(f ? { fk: { table: lower.get(String(f.table).toLowerCase()) ?? f.table, column: f.to ?? "", onDelete: String(f.on_delete).toLowerCase(), ...(group.length > 1 ? { columns: group.map((x) => x.from), to: group.map((x) => x.to ?? "") } : {}) } } : {}),
      };
    });
    // A primary key's own index, and a unique column's, are said on the column; the rest are listed.
    tables[name] = {
      columns,
      indexes: indexes.filter((ix) => ix.origin === "c").map(({ name: n, unique, columns: cols }) => ({ name: n, unique, columns: cols })),
      leads: [...new Set([...indexes.map((ix) => ix.columns[0]), ...columns.filter((c) => c.pk).slice(0, 1).map((c) => c.name)].filter(Boolean))],
    };
  }
  // A foreign key that names no column points at the other table's primary key.
  for (const t of Object.values(tables)) for (const c of t.columns) if (c.fk && !c.fk.column) c.fk.column = (Object.hasOwn(tables, c.fk.table) ? tables[c.fk.table] : null)?.columns.find((x) => x.pk)?.name ?? "";
  return { tables, skipped };
}


// Run as a process: the files come on stdin, the schema goes out on stdout.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const chunks = [];
  process.stdin.on("data", (c) => chunks.push(c));
  process.stdin.on("end", () => {
    let out;
    try {
      const { files, then, queries } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      out = readHere(files, then, queries);
    } catch (err) {
      out = { error: err.message };
    }
    process.stdout.write(JSON.stringify(out));
  });
}

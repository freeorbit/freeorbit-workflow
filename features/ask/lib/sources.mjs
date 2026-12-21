// The named sources a table block can show: logs the kit already keeps, read
// when the page is built. A spec names a source, never a path, so a page can
// show only what the kit chose to offer. A code block is the one block that
// names a path: a file of the project, read by codeFile below.

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { relative, resolve, sep } from "node:path";

import { below, realWithin } from "../../../shared/files.mjs";
import { isSecret } from "../../guard/guard.mjs";
import { decisionFiles, rows as decisionRows } from "../../docs/lib/logs/decisions.mjs";
import { questionRows } from "../../docs/lib/logs/questions.mjs";
import { featuresOn } from "../../config/lib/switches.mjs";
import { everyHook, hook } from "../../index.mjs";

/**
 * A log's text, or null when it is missing or lies outside the project: a
 * path from the config is read only inside the work tree, through no link
 * that leads out, as the kit's scripts promise (SECURITY.md).
 */
const read = (root, rel) => {
  const file = resolve(root, String(rel ?? ""));
  if (!below(resolve(root), file) || !existsSync(file)) return null;
  return realWithin(root, file, { below: true }) ? readFileSync(file, "utf8") : null;
};
// Files a code block never shows, as they may hold secrets: the guard's one
// list (SECRET_GLOBS), and beside it the git folder, certificates, and
// anything in a secrets folder. Each part of the path is checked, as typed
// and as it really is, so a link inside the project does not reach them.
const SECRET_PART = (part) => /^\.git$/i.test(part) || /^secrets?(\..*)?$/i.test(part) || /\.crt$/i.test(part) || isSecret(part) || isSecret(part.toLowerCase());
const CODE_BYTES = 1024 * 1024;

/**
 * A project file's text for a code block, or throws why not: inside the
 * project, reached through no link that leads out, not one that may hold
 * secrets, at most 1 MB, and text.
 */
export function codeFile(root, rel) {
  const name = String(rel ?? "");
  const file = resolve(root, name);
  if (!name || !below(resolve(root), file)) throw new Error(`${name || "a code block's file"} is outside the project; a code block shows a file in it`);
  const secret = (path) => path.split(sep).some(SECRET_PART);
  if (secret(relative(resolve(root), file))) throw new Error(`${name} may hold secrets, so a code block does not show it`);
  if (!existsSync(file)) throw new Error(`${name} does not exist`);
  const real = realWithin(root, file, { below: true });
  if (!real) throw new Error(`${name} leads out of the project`);
  if (secret(relative(realpathSync.native(root), real))) throw new Error(`${name} leads to a file that may hold secrets, so a code block does not show it`);
  const stat = statSync(real);
  if (!stat.isFile()) throw new Error(`${name} is not a file`);
  if (stat.size > CODE_BYTES) throw new Error(`${name} is over 1 MB; show it some other way`);
  const bytes = readFileSync(real);
  if (bytes.includes(0)) throw new Error(`${name} is not text`);
  return bytes.toString("utf8");
}

/** The most SQL files a migrations folder may hold, and their bytes together, counted before any is read. */
const SQL_LIMITS = { files: 400, bytes: 20 * 2 ** 20 };

/**
 * A project folder's SQL files, in name order, as `[{ path, text }]`, for an
 * erd block's migrations: the folder inside the project, reached through no
 * link that leads out, and each file read as a code block reads one. `rel` is
 * the folder from the project's root; a folder outside it, missing, or over
 * SQL_LIMITS throws, saying which.
 */
export function sqlFolder(root, rel) {
  const name = String(rel ?? "").replace(/\/+$/, "");
  const dir = resolve(root, name);
  if (!name || !below(resolve(root), dir)) throw new Error(`${name || "a migrations folder"} is outside the project; migrations are read from a folder in it`);
  if (!existsSync(dir)) throw new Error(`${name} does not exist`);
  if (!realWithin(root, dir, { below: true })) throw new Error(`${name} leads out of the project`);
  if (!statSync(dir).isDirectory()) throw new Error(`${name} is not a folder`);
  // Counted, and their sizes added up, before any is read.
  const files = readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".sql")).sort();
  if (files.length > SQL_LIMITS.files) throw new Error(`${name} holds ${files.length} SQL files; at most ${SQL_LIMITS.files} are read`);
  const bytes = files.reduce((n, f) => n + statSync(resolve(dir, f)).size, 0);
  if (bytes > SQL_LIMITS.bytes) throw new Error(`${name}'s SQL files are over ${SQL_LIMITS.bytes / 2 ** 20} MB; read fewer`);
  return files.map((f) => ({ path: `${name}/${f}`, text: codeFile(root, `${name}/${f}`) }));
}

/** What a block may read of the project, each inside it only: a file, and a folder's SQL files. One record, passed whole, so a new reader is added here once. */
export const projectReaders = (root) => ({ file: (path) => codeFile(root, path), sqlFolder: (path) => sqlFolder(root, path) });

const plain = (cell) => cell.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/`([^`]*)`/g, "$1");

/** The open questions log: one row per open question. */
function openQuestions(root, config) {
  const text = read(root, config.logs.openQuestions);
  if (text == null) return { columns: COLUMNS.questions, rows: [], empty: `No ${config.logs.openQuestions} in this project.` };
  const rows = questionRows(text).map((r) => ({ id: r.id, question: r.question, needs: r.needs, from: r.from, story: r.story, raised: r.raised }));
  return { columns: COLUMNS.questions, rows, empty: rows.length ? "" : "No open questions." };
}

/** Every decisions file's rows, or one file's with `filter`. */
function decisions(root, config, block) {
  const files = decisionFiles(config).filter((f) => !block.filter || f.id === block.filter);
  const rows = files.flatMap((f) => decisionRows(read(root, f.path) ?? "").map((r) => ({ id: r.id, decision: r.decision, why: r.why, date: r.date, status: r.status })));
  return { columns: COLUMNS.decisions, rows, empty: rows.length ? "" : block.filter ? `No decisions in ${block.filter}.` : "No decisions yet." };
}

/**
 * The review ledger's open findings, read by review's asks.mjs, which is
 * `review`: by default whether review is on or off, as wf doctor asks while it
 * is off; the table block's source passes it only while review is on.
 */
export function ledger(root, config, review = everyHook("asks").find((each) => each.id === "review")) {
  if (!review) return { columns: COLUMNS.ledger, rows: [], empty: "Review is off in this project." };
  const text = read(root, config.logs.ledger);
  if (text == null) return { columns: COLUMNS.ledger, rows: [], empty: `No ${config.logs.ledger} in this project.` };
  const unescape = (cell) => cell.replace(/\\\|/g, "|");
  const rows = review.openFindings(text).map((f) => ({ id: f.id, severity: f.severity, status: f.status, title: unescape(f.title), where: plain(unescape(f.where)) }));
  return { columns: COLUMNS.ledger, rows, empty: rows.length ? "" : "No open findings." };
}

const COLUMNS = {
  questions: [{ key: "id", label: "ID" }, { key: "question", label: "Question" }, { key: "needs", label: "Needs" }, { key: "from", label: "From" }, { key: "story", label: "Story" }, { key: "raised", label: "Raised" }],
  decisions: [{ key: "id", label: "ID" }, { key: "decision", label: "Decision" }, { key: "why", label: "Why" }, { key: "date", label: "Date" }, { key: "status", label: "Status" }],
  ledger: [{ key: "id", label: "ID" }, { key: "severity", label: "Severity" }, { key: "status", label: "Status" }, { key: "title", label: "Title" }, { key: "where", label: "Where" }],
};

export const SOURCES = { "open-questions": openQuestions, decisions, ledger: (root, config) => ledger(root, config, hook("review", "asks", featuresOn(config, root))) };

/** A source for blocks: `(name, block) => { columns, rows, empty }`, or null for a name the kit has none of. */
export function sourcesFor(root, config) {
  return (name, block) => (Object.hasOwn(SOURCES, name) ? SOURCES[name](root, config, block ?? {}) : null);
}

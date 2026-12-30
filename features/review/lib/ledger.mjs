// Reads the review ledger's Markdown, as ledger.py writes it: its state lines, its Light runs table, and each finding's
// section or closed row. The ledger is several files, which ledgerfiles.mjs finds, each in this
// one format. The gates, the pages, and the review comment read it here alone; nothing here writes it.

import { createHash } from "node:crypto";

import { cellsOf } from "../../docs/lib/table.mjs";

/** The statuses of a finding still open, as ledger.py's OPEN; a fixed one waits for review, and is not open. */
export const OPEN_STATUSES = new Set(["proposed", "accepted", "deferred"]);

/** A commit as the state lines name it: a short or full hash, as a word of its own. */
const COMMIT = "([0-9a-f]{7,40})\\b";

/** The text of a ledger, or "" for none. */
const textOf = (text) => String(text ?? "");

/** The ledger's state line that starts with `name:`, such as "Last run", or "". */
export const stateLine = (text, name) => textOf(text).match(new RegExp(`^${name}: (.*)$`, "m"))?.[1] ?? "";

/** The commit a state line names, "Last reviewed" or "Deep reviewed", or null when it names none. */
export const stateCommit = (text, name) => textOf(text).match(new RegExp(`^${name}: ${COMMIT}`, "m"))?.[1] ?? null;

/**
 * The commits a text's runs were at, by its "Last reviewed" or "Deep reviewed" line, the newest first: the line's own,
 * then those of the files `wf ledger prune` folded into it, which its Earlier lines name.
 */
export function runCommits(text, name) {
  const earlier = stateLine(text, name === "Deep reviewed" ? "Earlier deep reviewed" : "Earlier reviewed");
  return [stateCommit(text, name), ...[...earlier.matchAll(/`([0-9a-f]{7,40})`/g)].map((found) => found[1])].filter(Boolean);
}

/** The Deferred line: how many times the review was deferred, and the commit it was last deferred at, or null. */
export function deferral(text) {
  const line = stateLine(text, "Deferred");
  return { count: Number(line.match(/^(\d+) times?/)?.[1] ?? 0), at: line.match(new RegExp(`last at ${COMMIT}`))?.[1] ?? null };
}

/** A ledger given as one text, or as its files, each { path, text }, as files. */
const filesOf = (ledger) => (Array.isArray(ledger) ? ledger : [{ path: "", text: textOf(ledger) }]);

/** The ranges a text's Light runs table names, not its head. */
export function lightRanges(text) {
  const part = textOf(text).split(/^## Light runs[ \t]*$/m)[1]?.split(/^#/m)[0] ?? "";
  const rows = part.split("\n").map((line) => line.trim()).filter((line) => line.startsWith("|") && !/^\|\s*(?:Range|:?-+:?)\s*\|/.test(line));
  return rows.map((line) => (cellsOf(line)[0] ?? "").replaceAll("`", "").trim());
}

/** How many light runs wait for a deep run: each one a file lists that no file's Light runs covered line names. */
export function lightRunCount(ledger) {
  const files = filesOf(ledger);
  const covered = new Set(files.flatMap(({ text }) => [...stateLine(text, "Light runs covered").matchAll(/`([^`]+)`/g)].map((found) => found[1])));
  return files.flatMap(({ text }) => lightRanges(text)).filter((range) => !covered.has(range)).length;
}

/** When a file's last run was recorded, as text that sorts by time: its Recorded line, else the day its Last reviewed or Deferred line gives, else "". */
export function recordedAt(text) {
  const recorded = stateLine(text, "Recorded").match(/^\d{4}-\d\d-\d\dT[\d:]+Z/)?.[0];
  const day = `${stateLine(text, "Last reviewed")} ${stateLine(text, "Deferred")}`.match(/\b\d{4}-\d\d-\d\d\b/)?.[0];
  return recorded ?? (day ? `${day}T00:00:00Z` : "");
}

/** When a file's last run or deferral was, as text that sorts by time: a deferral has its day alone, so it counts as that day's last. */
export function eventAt(text) {
  const deferred = stateLine(text, "Deferred").match(/\b\d{4}-\d\d-\d\d\b/)?.[0];
  return [recordedAt(text), deferred ? `${deferred}T23:59:59Z` : ""].sort().at(-1);
}

/** A finding's section in eight characters, as ledger.py writes it in a copy's Copied from row, or "" when the text has none. */
export function sectionDigest(text, id) {
  const section = textOf(text).replace(/\r\n/g, "\n").match(new RegExp(`^### ${id}\n[^]*?(?=^#{2,3} |(?![^]))`, "m"))?.[0];
  return section ? createHash("sha256").update(section.trim()).digest("hex").slice(0, 8) : "";
}

/** Each finding of a ledger's open files and its closed summary, { path, text } or null: a filed finding that an open file has too is that file's, changed since. */
export function findingsOf(files, closed) {
  const open = files.flatMap((file) => [...summaryRows(file.text)].map(([id, row]) => ({ id, ...row, from: file.path })));
  const ids = new Set(open.map((each) => each.id));
  const filed = closed ? [...summaryRows(closed.text)].filter(([id]) => !ids.has(id)).map(([id, row]) => ({ id, ...row, from: closed.path })) : [];
  return [...open, ...filed];
}

/**
 * Where the whole ledger's reviews stand, over all its files: the newest text that names a commit as Last reviewed and
 * as Deep reviewed, each { commit, text } or null, the branch's own file before any other (`own` tells by its path);
 * how many deferrals no run has covered since, and the text of the first, the branch's own before any other; and how
 * many light runs wait for a deep one.
 */
export function wholeState(ledger, own = () => false) {
  const files = filesOf(ledger).map((file) => ({ ...file, at: recordedAt(file.text), own: own(file.path) }));
  const newest = (name) => {
    // A file's time is its last run's, so an older deep run beside a newer light one goes by the day its own line gives.
    const day = ({ text }) => (name === "Deep reviewed" ? (stateLine(text, name).match(/\b\d{4}-\d\d-\d\d\b/)?.[0] ?? "") : "");
    const named = files.filter((file) => stateCommit(file.text, name)).sort((a, b) => Number(b.own) - Number(a.own) || day(b).localeCompare(day(a)) || b.at.localeCompare(a.at))[0];
    return named ? { commit: stateCommit(named.text, name), text: named.text, at: named.at } : null;
  };
  const last = newest("Last reviewed");
  const run = last?.at.slice(0, 10) ?? "";
  const waiting = files.toSorted((a, b) => Number(b.own) - Number(a.own)).map(({ text }) => ({ ...deferral(text), text, day: stateLine(text, "Deferred").match(/\b\d{4}-\d\d-\d\d\b/)?.[0] ?? run })).filter(({ count, day }) => count && day >= run);
  return { last, deep: newest("Deep reviewed"), deferred: waiting.reduce((sum, { count }) => sum + count, 0), deferredIn: waiting[0]?.text ?? null, lightRuns: lightRunCount(ledger) };
}

/**
 * Each finding in a text: Map of ID to { severity, status, title, where, link }, in the text's order. A finding's own
 * section says them since v2.36.0; the closed summary, and a ledger from before that, have a table row for each too,
 * whose title and place stand where the section gives none.
 */
export function summaryRows(text) {
  const rows = tableRows(text);
  for (const [id, { title, Status, Severity, Where }] of allDetails(text)) {
    if (!Status) continue;
    const row = rows.get(id);
    rows.set(id, { severity: Severity ?? row?.severity ?? "", status: Status, title: row?.title ?? title ?? "", where: Where ?? row?.where ?? "", link: row?.link ?? `#${id.toLowerCase()}` });
  }
  return rows;
}

/** Each finding's row in a text's tables: Map of ID to { severity, status, title, where, link }. */
function tableRows(text) {
  const rows = new Map();
  for (const line of textOf(text).split(/\r?\n/)) {
    const found = line.match(/^\| \[([A-Z][A-Z0-9]*-\d+)\]\(([^)]*)\) \|/);
    if (!found) continue;
    const [, severity = "", status = "", title = "", where = ""] = cellsOf(line);
    rows.set(found[1], { severity, status, title, where, link: found[2] });
  }
  return rows;
}

/** The open findings' summary rows in a ledger, one text or its files, each { id, severity, status, title, where, link }, in its order. */
export const openFindings = (ledger) => filesOf(ledger).flatMap(({ text }) => [...summaryRows(text)]).filter(([, row]) => OPEN_STATUSES.has(row.status)).map(([id, row]) => ({ id, ...row }));

/** Every finding's detail fields in a text, in one pass: Map of ID to { Field: value }, from each `### <ID>` table, and its `title`, as a cell has it. */
export function allDetails(text) {
  const found = new Map();
  let fields = null;
  for (const line of textOf(text).split(/\r?\n/)) {
    const head = line.match(/^### ([A-Z][A-Z0-9]*-\d+)$/);
    if (head || /^#{2,3} /.test(line)) {
      fields = head && !found.has(head[1]) ? {} : null;
      if (fields) found.set(head[1], fields);
      continue;
    }
    const bold = fields && !fields.title && line.match(/^\*\*(.+)\*\*$/);
    if (bold) fields.title = bold[1].replace(/\|/g, "\\|");
    const [name, value] = fields && /^\| /.test(line) ? cellsOf(line) : [];
    if (name && name !== "Field" && !/^-+$/.test(name)) fields[name] = value ?? "";
  }
  return found;
}

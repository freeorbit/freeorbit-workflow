// The feedback log: each thing the client or the team asked for on the
// board, or a client in an email, one row a point, under its story's heading (docs/features/board-sync.md#the-feedback-log):
//
//   | Source | Said | From | Type | What they ask | Outcome | Led to |
//   | monday 1234567.1 | 2026-12-22T10:05:12Z | client (acme, monday) | change | Show the minutes left | planned | CH-12 |
//
// A row is found by its comment's ID and the point's number, so a comment is
// logged once, and Said is when its words were last changed, so an edit
// shows. What they ask is in the team's words, never the client's: a later
// session reads this file. `wf board log` writes it; doc:check holds its shape.

import { cell, cellsOf, isSeparator, words } from "../../docs/lib/table.mjs";

/** Each type a point has, with the outcome its row starts with. */
export const TYPES = { change: "new", fault: "new", question: "asked", answer: "noted", approval: "noted", information: "noted", note: "noted" };

/** Each outcome a row has, and what its Led to must name. */
export const OUTCOMES = {
  new: "logged, and not decided yet",
  asked: "waits on an open question, named in Led to",
  planned: "agreed; Led to names the story, chunk, or decision that takes it, or says none: <how>",
  done: "in the product, or answered",
  declined: "not taken up; Led to names the decision, or says none: <why>",
  later: "kept for a later phase",
  noted: "nothing to do",
  same: "the same as another row, named in Led to",
};

/** The most words What they ask takes. */
export const POINT_WORDS = 40;

const HEADER = "| Source | Said | From | Type | What they ask | Outcome | Led to |";
const RULE = "| --- | --- | --- | --- | --- | --- | --- |";
const COLUMNS = ["source", "said", "from", "type", "text", "outcome", "ledTo"];
/** An email's ID here: a letter, so it is never a comment's, and twelve digits made from the email. */
export const MAIL_ID = /^m[0-9a-f]{12}$/;
const SOURCE = /^(monday|mail) (\d+|m[0-9a-f]{12})\.(\d+)$/;
/** The Said of a row whose comment is not logged whole yet, so the comment goes on waiting. */
export const UNFINISHED = "1970-01-01T00:00:00Z";
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const FROM = /^(?:client|team) \([^()|]+\)$/;
const SINCE = /^Kept since (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\b/m;
/** A row's key, as the commands name it: the comment's ID and the point's number. */
export const KEY = /^(?:\d+|m[0-9a-f]{12})\.\d+$/;
const QID = /^Q-\d{3,}$/;
const ANY_ID = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-[A-Za-z0-9]+(?:-[a-z]+)?$/;

/** A time from monday as the log writes it, to the second. */
export const stamp = (time) => (Number.isNaN(Date.parse(time)) ? "" : new Date(time).toISOString().replace(/\.\d+Z$/, "Z"));

/** Every row in the log, each with its `key`, `comment`, `point`, `story`, `line`, and number of cells. */
export function logRows(text) {
  const rows = [];
  let story = "";
  let inTable = false;
  String(text ?? "").split("\n").forEach((line, at) => {
    const heading = line.match(/^## (\S+)/)?.[1];
    if (heading) story = heading;
    if (!line.startsWith("|")) {
      if (line.trim()) inTable = false;
      return;
    }
    const cells = cellsOf(line);
    if (cells[0] === "Source") inTable = true;
    else if (inTable && !isSeparator(line)) {
      const row = Object.fromEntries(COLUMNS.map((name, i) => [name, (cells[i] ?? "").replaceAll("\\|", "|")]));
      const [, , comment = "", point = ""] = row.source.match(SOURCE) ?? [];
      rows.push({ ...row, comment, point: Number(point), key: comment ? `${comment}.${point}` : row.source, story, line: at + 1, width: cells.length });
    }
  });
  return rows;
}

/** The log as feedback reads it: { since, rows, of }, `of` giving a comment's rows by its ID; null while the project has none. */
export function readLog(text) {
  if (text === null || text === undefined) return null;
  const rows = logRows(text);
  const by = Map.groupBy(rows, (row) => row.comment);
  return { since: text.match(SINCE)?.[1] ?? "", rows, of: (id) => (by.get(String(id)) ?? []).toSorted((a, b) => a.point - b.point) };
}

/** Why Led to does not fit its outcome, or null. */
export function ledProblem(outcome, ledTo) {
  const ids = ledTo.split(/,\s*/);
  if (outcome === "same") return KEY.test(ledTo) ? null : "same names the row it repeats, such as 1234567.1";
  if (outcome === "asked") return ids.every((id) => QID.test(id)) ? null : "asked names its open question, such as Q-012";
  if (outcome === "planned") return ids.every((id) => ANY_ID.test(id)) || /^none: \S/.test(ledTo) ? null : 'planned names the story, chunk, or decision that takes it, or says how: "none: <how>"';
  if (outcome === "declined") return ids.every((id) => ANY_ID.test(id)) || /^none: \S/.test(ledTo) ? null : 'declined names its decision, or says why: "none: <why>"';
  return ledTo === "none" || /^none: \S/.test(ledTo) || ids.every((id) => ANY_ID.test(id)) ? null : 'Led to is "none", "none: <why>", or IDs, comma-separated';
}

/** The problems in the log, for doc:check, each with its place. */
export function logProblems(path, text) {
  const problems = [];
  if (!SINCE.test(text)) problems.push(`${path}: the line "Kept since <time>" is gone, so an older reply cannot be told from a missed comment; put it back as git has it`);
  const seen = new Map();
  const rows = logRows(text);
  const keys = new Set(rows.map((row) => row.key));
  for (const row of rows) {
    const at = `${path}:${row.line}`;
    const bad = (why) => problems.push(`${at}: ${row.key || "a row"} ${why}`);
    if (row.width !== COLUMNS.length) bad(`has ${row.width} cells, not ${COLUMNS.length}`);
    if (!row.comment || !row.point) bad("is not a source such as monday 1234567.1");
    else if (row.source.startsWith("mail") !== MAIL_ID.test(row.comment)) bad("is monday with a comment's ID, or mail with an email's");
    if (seen.has(row.key)) bad(`is also at line ${seen.get(row.key)}; keep one`);
    seen.set(row.key, row.line);
    if (!row.story) bad("is under no story's heading");
    if (!STAMP.test(row.said)) bad("Said is a time, such as 2026-12-22T10:05:12Z");
    else if (row.said === UNFINISHED) bad("is of a comment not logged whole; run its wf board log add again");
    if (!FROM.test(row.from)) bad('From is "client (<name>, monday)", with email for an email, "client (monday)", or "team (monday)"');
    if (!Object.hasOwn(TYPES, row.type)) bad(`Type "${row.type}" is one of ${Object.keys(TYPES).join(", ")}`);
    if (!row.text) bad("says nothing in What they ask");
    else if (words(row.text) > POINT_WORDS) bad(`What they ask has ${words(row.text)} words, over ${POINT_WORDS}`);
    if (!Object.hasOwn(OUTCOMES, row.outcome)) bad(`Outcome "${row.outcome}" is one of ${Object.keys(OUTCOMES).join(", ")}`);
    else {
      const led = ledProblem(row.outcome, row.ledTo);
      if (led) bad(led);
      else if (row.outcome === "same" && (!keys.has(row.ledTo) || row.ledTo === row.key)) bad(`is the same as ${row.ledTo}, which is no other row here`);
    }
  }
  return problems;
}

/** A log with no rows yet, kept from `now`. */
export const emptyLog = (now) => [
  "# Client feedback",
  "",
  "What the client and the team asked for, on the board or by email, one row a point, in the team's words, and what came of it. `wf board log` writes it. The client's own words stay on the board.",
  "",
  `Kept since ${stamp(now)}. A comment the bot answered before then has no row here.`,
  "",
].join("\n");

const rowLine = (row) => `| ${MAIL_ID.test(row.key.split(".")[0]) ? "mail" : "monday"} ${row.key} | ${row.said} | ${cell(row.from)} | ${row.type} | ${cell(row.text)} | ${row.outcome} | ${cell(row.ledTo)} |`;

/** The log with these rows written: one it holds is changed in place, and a new one goes last under its story, whose heading and table are made when missing. The log is parsed once, however many rows. */
export function withRows(text, rows) {
  const lines = text.replace(/\n+$/, "").split("\n");
  const held = new Map(logRows(text).map((row) => [row.key, row]));
  const fresh = new Map();
  for (const row of rows) {
    const before = held.get(row.key);
    if (before) lines[before.line - 1] = rowLine({ ...before, ...row });
    else (fresh.get(row.story) ?? fresh.set(row.story, []).get(row.story)).push(rowLine(row));
  }
  for (const [story, added] of fresh) {
    // A heading may carry the story's title, which a person added.
    let at = lines.findIndex((line) => line.match(/^## (\S+)/)?.[1] === story);
    if (at < 0) {
      lines.push("", `## ${story}`, "", HEADER, RULE, ...added);
      continue;
    }
    let last = -1;
    for (at += 1; at < lines.length && !lines[at].startsWith("## "); at += 1) if (lines[at].startsWith("|")) last = at;
    if (last < 0) lines.splice(at, 0, HEADER, RULE, ...added, "");
    else lines.splice(last + 1, 0, ...added);
  }
  return `${lines.join("\n")}\n`;
}

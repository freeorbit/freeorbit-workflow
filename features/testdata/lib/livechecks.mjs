// A chunk's live checks, the dated tries of the real thing its proof file may hold for the client (docs/lib/logs/live.mjs):
// where one may be written up, for `wf testdata sentences` to list, and whether each row an agent typed names a doc that
// records it. The doc is asked once, when the command stamps the row, since docs move: after that doc:check's links hold it.

import { matcher } from "../../config/lib/config.mjs";
import { anchor } from "../../docs/lib/shape.mjs";
import { ACCEPTANCE_ID } from "../../docs/lib/ids/ids.mjs";
import { laneOf } from "../../docs/lib/lanes.mjs";
import { liveState } from "../../docs/lib/logs/live.mjs";
import { liveStamp } from "../../docs/lib/logs/proof.mjs";
import { latestToday } from "../../../shared/dates.mjs";
import { printable } from "../../../shared/words.mjs";

/** The most files the list names, those named after the chunk aside, headings a file, and lines a heading. */
const FILES = 10;
const HEADINGS = 5;
const LINES = 4;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const short = (month) => (month === "September" ? "Sept?" : month.slice(0, 3));
const MONTH = `(?:${MONTHS.map((month) => `${month}|${short(month)}`).join("|")})`;
const NTH = "(?:st|nd|rd|th)?";
// A day may run on into its time, as 2026-12-31T10:20 does.
const DAY = `(?:\\d{4}-\\d{2}-\\d{2}(?:(?=T\\d)|(?![\\w-]))|(?:\\d{1,2}${NTH} ${MONTH}|${MONTH} \\d{1,2}${NTH})(?![\\w-]))`;
const HAS_DAY = new RegExp(`(?<![\\w-])${DAY}`);
// A line that opens with its day, as a run's entry does, or a heading that holds one.
const OPENS = new RegExp(`^(?:#{1,6} .*(?<![\\w-])|[\\s|>*_-]*)${DAY}`);

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A doc's lines outside its code blocks, each { number, text, heading }, `heading` the one it sits under, or its own. */
function plainLines(text) {
  const out = [];
  let fenced = false;
  let heading = "";
  text.split(/\r?\n/).forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    else if (!fenced) {
      heading = line.match(/^#{1,6}\s+(\S.*)$/)?.[1].trim() ?? heading;
      out.push({ number: i + 1, text: line, heading });
    }
  });
  return out;
}

/** The project's docs a run may be written up in: every Markdown file but the kit's own logs, the stories, the test data, the design, and history. */
function recordDocs({ config, tracked }) {
  const { docs, logs, buildOrder, stories, design } = config;
  const under = (folders) => folders.filter(Boolean).map((folder) => `${folder}/**`);
  // Named here and never taken from docs.notHeld, where a project may list its runbooks. The notes beside the build order stay in.
  const left = matcher(
    [
      ...docs.history, ...stories.files, docs.index, buildOrder.file, buildOrder.done, design.doc,
      logs.openQuestions, logs.questionsResolved, logs.feedback, logs.efficiencyLog, logs.troubleshooting, logs.e2eRuns, logs.ledger, logs.ledgerClosed,
      ...under([docs.workflow, logs.ledgerReviews, logs.ledgerClosedDetails, logs.decisions, logs.decisionsClosed, logs.proof, design.frames, design.review]),
      ...config.areas.filter((area) => area.docs).flatMap((area) => [`${area.docs}/test-data/**`, `${area.docs}/story-changes.md`, ...(design.screens ? [`${area.docs}/${design.screens}`] : [])]),
      ".*/**",
    ].filter(Boolean),
  );
  return tracked.filter((path) => path.endsWith(".md") && !left(path));
}

/**
 * Where someone may have written up trying a chunk's stories, as { looked, files }: `looked` counts the docs read, and each
 * file is { path, named, opens, spots: [{ heading, lines }] }, with the dated lines that name the chunk or a story, or that
 * open with their day in a doc that does. Those named after the chunk come first, then those with a run's own entries.
 */
export function recordsFor(ctx, chunk, stories) {
  const base = laneOf(chunk)?.base ?? chunk;
  const bare = /^\d/.test(base);
  const names = [bare ? `[Cc]hunk ${escaped(base)}` : `${escaped(base)}(?:-[a-z]+)?`, ...stories.map(escaped)];
  const naming = new RegExp(`(?<![\\w-])(?:${names.join("|")})(?![\\w-])`);
  // A runbook named after its chunk may never say so in its text; a bare number in a file's name says nothing.
  const inName = bare ? null : new RegExp(`(?:^|[_-])${escaped(base)}(?![a-z0-9])`, "i");
  const docs = recordDocs(ctx);
  const files = docs.flatMap((path) => {
    const text = ctx.files(path);
    const named = Boolean(inName?.test(path.split("/").pop()));
    if (!named && !naming.test(text)) return [];
    const kept = plainLines(text).filter((line) => HAS_DAY.test(line.text) && (named || OPENS.test(line.text) || naming.test(line.text) || naming.test(line.heading)));
    if (!kept.length) return [];
    const spots = new Map();
    for (const line of kept) {
      if (!spots.has(line.heading)) spots.set(line.heading, []);
      spots.get(line.heading).push(line.number);
    }
    return [{ path, named, opens: kept.filter((line) => OPENS.test(line.text)).length, count: kept.length, spots: [...spots].map(([heading, lines]) => ({ heading, lines })) }];
  });
  files.sort((a, b) => Number(b.named) - Number(a.named) || Number(b.opens > 0) - Number(a.opens > 0) || b.count - a.count || a.path.localeCompare(b.path));
  return { looked: docs.length, files };
}

/** recordsFor's answer as lines to print, with what counts as a live check. */
export function recordLines({ looked, files }, chunk, stories) {
  const where = `${looked} Markdown ${looked === 1 ? "file" : "files"}, leaving out the kit's own logs, the stories, the test data, the design, and history`;
  if (!files.length) return [`Live checks: no dated line names ${chunk} or its stories (${stories.join(", ") || "none"}) in ${where}.`];
  const shown = files.filter((file, i) => file.named || i < FILES);
  const more = (list, most) => (list.length > most ? `, and ${list.length - most} more` : "");
  const spot = ({ heading, lines }) => `${printable(heading) || "the top"} (${lines.slice(0, LINES).join(", ")}${more(lines, LINES)})`;
  return [
    "Live checks: did someone try any of these lines on the real thing? Read these dated lines, by heading and line number:",
    ...shown.map(({ path, spots }) => `  ${printable(path)}: ${spots.slice(0, HEADINGS).map(spot).join("; ")}${more(spots, HEADINGS)}`),
    ...(files.length > shown.length ? [`  and, with fewer: ${files.slice(shown.length).map((file) => printable(file.path)).join(", ")}`] : []),
    `  Looked in ${where}.`,
    '  For each line one shows, add a row under "## Live checks" in the proof file, with the Stamp cell blank, and run this again:',
    "    | Line | What happened | Where | Date | Source | Stamp |",
    "    | --- | --- | --- | --- | --- | --- |",
    "    | GM-07.2 | We asked for a code with a real email. It arrived, and signed us in. | test | 2026-12-31 | docs/runbooks/sign-in.md#runs | |",
    "  Where is live for the system customers use, test for a dev or staging one even with real services, and drill for a practice run.",
    "  A step marked Done, or how it should work, is not one. When a run shows only part of a line, say only that part. With none, add nothing: no check waits on it.",
  ];
}

/** A row as a message names it: its line's ID, or the start of what was typed, made safe to print. */
export const rowName = (row) => (ACCEPTANCE_ID.test(row.id) ? row.id : `"${printable(row.typed ?? row.id).slice(0, 40)}"`);

/** The text under a doc's heading with this anchor, down to the next of its level or above, or null when it has none. */
function sectionAt(text, at) {
  const lines = plainLines(text);
  const level = (line) => line.text.match(/^(#{1,6})\s/)?.[1].length ?? 0;
  const from = lines.findIndex((line) => level(line) && anchor(line.heading) === at);
  if (from < 0) return null;
  const next = lines.findIndex((line, i) => i > from && level(line) && level(line) <= level(lines[from]));
  return lines.slice(from, next < 0 ? lines.length : next).map((line) => line.text).join("\n");
}

/** Whether a text names a day, 2026-12-31, as it stands or as 31 Dec, with its year or none. */
export function namesDay(text, day) {
  const [year, month, date] = day.split("-");
  const name = MONTHS[Number(month) - 1];
  const words = `(?:${name}|${short(name)})\\.?`;
  // Another year after it is another day; "31 Dec 2025" is not 2026-12-31.
  const sameYear = `(?!,?\\s+(?!${year})\\d{4}\\b)`;
  return new RegExp(`(?<![\\w-])(?:${day}(?:(?=T\\d)|(?![\\w-]))|(?:0?${Number(date)}${NTH}\\s+${words}(?![a-z])${sameYear}|${words}\\s+0?${Number(date)}${NTH}(?!\\w)${sameYear})(?![\\w-]))`, "i").test(text);
}

/** Why a row's Source does not record its day, or null: a doc of the project, the heading the run sits under, and the day there. */
function sourceProblem({ config, tracked, files }, { source, date }) {
  const [path, at] = source.split("#");
  if (!path) return "has no Source, the doc that records it";
  if (!path.endsWith(".md") || !tracked.includes(path) || path.startsWith(`${config.logs.proof}/`)) return `has Source "${path}", which is no doc of this project that could record it; give its path from the project's root`;
  const text = files(path);
  if (!at && plainLines(text).some((line) => /^#{2,6}\s/.test(line.text))) return `names ${path} and not the heading the run is under; add it, such as ${path}#runs`;
  const section = at ? sectionAt(text, at) : text;
  if (section === null) return `names ${path}#${at}, a heading that doc does not have`;
  return namesDay(section, date) ? null : `is dated ${date}, a day ${source} does not name; it may be written as 2026-12-31, 31 Dec, or Dec 31`;
}

/**
 * The rows as the file should have them, and what is wrong with each, as [{ row, problem }]. `lines` is a Map of the
 * chunk's line IDs to their words, `check` is liveChecker's. With `stamp`, as the command does, a row with none, or one
 * changed since, is held to its source and stamped; without, as the chunk's trace does, it only waits for that. A row
 * that is right loses its `typed`, so the file has it in the table's own form, and one that is not stays as it was typed.
 */
export function checkLive(ctx, lines, rows, check, { stamp = false } = {}) {
  return rows.map((row) => {
    const words = lines.get(row.id);
    const wrong = row.said !== null && words === undefined ? "is on no line still promised of the chunk's stories" : check(row) ?? (row.date > latestToday() ? `is dated ${row.date}, a day to come` : null);
    if (wrong) return { row, problem: wrong };
    const state = liveState(words, row);
    if (!state) return { row: { ...row, typed: null }, problem: null };
    if (state === "reworded") return { row, problem: "was written for its line as it read before: read the run against the line as it is, put the words right, then clear the Stamp cell" };
    if (!stamp) return { row, problem: "is not held to its source yet" };
    const problem = sourceProblem(ctx, row);
    return problem ? { row, problem } : { row: { ...row, stamp: liveStamp(words, row), typed: null }, problem: null };
  });
}

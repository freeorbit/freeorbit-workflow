// The record of a run: someone doing the real thing by a runbook or a plan, such as a restore, a deploy, or a trial. One
// table gives each run its row, `| Date | Where | Tried | What happened | Differed |`, under a `## Runs` heading. doc:check
// warns of a row with a cell left blank, and `wf evidence` gathers a chunk's. A doc with a shape of its own is left alone.

import { cellsOf, isSeparator } from "../table.mjs";
import { PLACES, isDay } from "./live.mjs";
import { plainLines } from "./records.mjs";

const COLUMNS = ["Date", "Where", "Tried", "What happened", "Differed"];
export const RUNS_HEAD = `| ${COLUMNS.join(" | ")} |\n| ${COLUMNS.map(() => "---").join(" | ")} |`;

const isHead = (line) => line.trimStart().startsWith("|") && cellsOf(line).join("|").toLowerCase() === COLUMNS.join("|").toLowerCase();
const MONTH = "(?:Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec)[a-z]*";
const DAY = `(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}(?:st|nd|rd|th)? ${MONTH}|${MONTH} \\d{1,2}\\b)`;
// A heading a project's own record of its runs is under: Runs, or Results, or Run on a day; never a step, "Run the 3 checks".
const SECTION = /^(?:runs?|results?)$/i;
const DATED = new RegExp(`^(?:[Aa]s )?[Rr]un(?:,| on)? .*${DAY}`);
// What a doc says when nobody followed it.
const UNUSED = /^[\s*_>-]*(?:not|never) (?:yet )?(?:followed|run|used|needed)\b/i;

/** What is wrong with a run's cells, or null. */
function runProblem({ date, where, tried, happened, differed }, today) {
  const blank = [["Date", date], ["Where", where], ["Tried", tried], ["What happened", happened], ["Differed", differed]].filter(([, cell]) => !cell || /^(?:<.*>|[-–—?]+)$/.test(cell)).map(([name]) => name);
  if (blank.length) return `says nothing under ${blank.join(", ")}${blank.includes("Differed") ? '; when all went as written, Differed is "nothing"' : ""}`;
  if (!isDay(date)) return `has Date "${date}", not a day such as 2026-12-31`;
  if (today && date > today) return `is dated ${date}, a day to come`;
  return PLACES.includes(where.toLowerCase()) ? null : `has Where "${where}", not ${PLACES.slice(0, -1).join(", ")}, or ${PLACES.at(-1)}`;
}

/**
 * A doc's runs, as { runs, tables, own, unused }: each run { date, where, tried, happened, differed, line, heading, problem },
 * how many tables of runs there are, `own`, each heading that holds runs in the doc's own shape, { heading, line }, and
 * `unused`, whether it says under one that nobody followed it.
 */
export function readRuns(text, today = "") {
  const runs = [];
  const own = new Map();
  const tabled = new Set();
  let unused = false;
  let inTable = false;
  // The section a line is in, when it is one of runs: the headings below it, such as each run's day, are in it too.
  let section = null;
  for (const { text: line, number, heading } of plainLines(text)) {
    const level = line.match(/^(#{1,6})\s+\S/)?.[1].length;
    if (level) {
      inTable = false;
      if (!section || level <= section.level) section = SECTION.test(heading) || DATED.test(heading) ? { level, heading } : null;
      continue;
    }
    if (isHead(line)) {
      inTable = true;
      tabled.add(section?.heading ?? heading);
      own.delete(section?.heading);
      continue;
    }
    if (inTable && line.trimStart().startsWith("|")) {
      if (isSeparator(line)) continue;
      const cells = cellsOf(line);
      const [date = "", where = "", tried = "", happened = "", differed = ""] = cells;
      const run = { date, where, tried, happened, differed };
      runs.push({ ...run, line: number, heading, problem: cells.length === COLUMNS.length ? runProblem(run, today) : `has ${cells.length} cells, not ${COLUMNS.length}` });
      continue;
    }
    inTable = false;
    if (!section || !line.trim()) continue;
    if (UNUSED.test(line)) unused = true;
    else if (!own.has(section.heading) && !tabled.has(section.heading)) own.set(section.heading, { heading: section.heading, line: number });
  }
  return { runs, tables: tabled.size, own: [...own.values()], unused };
}

/** What doc:check warns of in the docs' tables of runs, `docs` their paths. */
export const runWarnings = (docs, files, today) => docs.flatMap((path) => {
  const text = files(path);
  // Most docs have none, so only one with the table's words is taken apart.
  return /What happened\s*\|\s*Differed/i.test(text) ? readRuns(text, today).runs.filter((run) => run.problem).map((run) => `${path}:${run.line}: the run ${run.problem}`) : [];
});

// Which pull request files of the review ledger `wf ledger prune` folds into one a week, for the prune to give ledger.py,
// which writes them, and for the summary to say how many wait; and which files a week's file has folded already.

import path from "node:path";

import { localToday } from "../../../shared/dates.mjs";
import { gitRun } from "../../../shared/process.mjs";
import { eventAt, stateLine } from "./ledger.mjs";
import { isWeekFile, ownFile, ownFiles, weekOf } from "./ledgerfiles.mjs";

/** What a line of a ledger file's head starts with, as ledger_files.py's STATE writes them. */
const STATE = /^(?:Branch|Last reviewed|Deep reviewed|Deferred|Last run|Recorded|Earlier reviewed|Earlier deep reviewed|Light runs covered|Used and dropped, so none is used again|Folded here): /;
/** The lines of the files by the kit's own hand, whatever the kit: a table's head, an empty group, and what the last section says. */
const KNOWN = /^(?:\| Range \| Date \| Mode \||\| --- \| --- \| --- \||None\.|Part of the review ledger, which only `npx wf ledger` writes\..*)?$/;

/** The day `days` before `today`, both written 2026-12-30. */
export const daysBefore = (today, days) => new Date(Date.parse(`${today}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

/** The first thing in a file that is in no place a ledger file has, or that it lacks, so folding would lose words or stop; "" for none. */
export function strangeIn(text) {
  let part = "";
  let finding = false;
  const heads = new Set();
  for (const line of text.split(/\r?\n/).slice(1)) {
    if (/^#{1,2} /.test(line)) {
      [part, finding] = [line, false];
      if (!["## Light runs", "## Findings", "## About this file"].includes(line) || heads.has(line)) return line;
      heads.add(line);
    } else if (/^### /.test(line)) {
      finding = part === "## Findings" && /^### [A-Z][A-Z0-9]*-\d+$/.test(line);
      if (!finding) return line;
    } else if (!finding && !KNOWN.test(line) && !(part === "" && STATE.test(line)) && !(part === "## Light runs" && line.startsWith("| "))) return line;
  }
  return ["## Light runs", "## Findings"].find((head) => !heads.has(head)) ? "a heading is missing" : "";
}

/** Whether a file, by its path, is still an open branch's: one the base does not hold, or, where git ignores the ledger, so the base holds none, this branch's own by its Branch line. */
export function stillOwn(root, config) {
  const ignored = gitRun(root, ["check-ignore", "-q", "--", `${config.logs.ledgerReviews}/x.md`]).status === 0;
  if (!ignored) return ownFiles(root, config);
  const mine = ownFile(root, config, localToday()).path;
  return (file) => file === mine;
}

/** The names of the pull requests' files that a ledger's week files have folded. */
export const foldedNames = (files, config) => new Set(files.filter((file) => isWeekFile(config, file.path)).flatMap((file) => [...stateLine(file.text, "Folded here").matchAll(/`([^`]+)`/g)].map((found) => found[1])));

/**
 * The files to fold of the ledger's open ones, each { path, text }, as { a week's file: [the files] }, by their names in
 * the reviews folder: each pull request's file whose last run or deferral, or, with neither, the day its name starts
 * with, was `after` days or more before `today`, under the week of that day. Not one `own` says is a branch's still, by
 * its path, nor one alone in a week that has no file, which would only change its name. Gives { weeks, left }: that, and
 * the files left since they, or their week's, hold words folding would lose, each { path, strange }.
 */
export function foldPlan(files, config, { today, after, own = () => false }) {
  const last = daysBefore(today, after);
  const weeks = new Map();
  const left = files.filter((file) => isWeekFile(config, file.path)).map(({ path: at, text }) => ({ path: at, strange: strangeIn(text) })).filter(({ strange }) => strange);
  const shut = new Set(left.map((file) => path.posix.basename(file.path)));
  for (const file of files) {
    if (file.path === config.logs.ledger || isWeekFile(config, file.path) || own(file.path)) continue;
    const name = path.posix.basename(file.path);
    const day = eventAt(file.text).slice(0, 10) || name.match(/^\d{4}-\d\d-\d\d(?=-)/)?.[0];
    if (!day || Number.isNaN(Date.parse(day)) || day > last) continue;
    const week = `${weekOf(day)}.md`;
    if (shut.has(week)) continue;
    const strange = strangeIn(file.text);
    if (strange) {
      left.push({ path: file.path, strange });
      continue;
    }
    weeks.set(week, [...(weeks.get(week) ?? []), name]);
  }
  const there = new Set(files.filter((file) => isWeekFile(config, file.path)).map((file) => path.posix.basename(file.path)));
  return { weeks: Object.fromEntries([...weeks].filter(([week, names]) => names.length > 1 || there.has(week)).sort()), left };
}

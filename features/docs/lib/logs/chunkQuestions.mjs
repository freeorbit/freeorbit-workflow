// `wf question table`: the questions this branch asked, for its pull request's
// body, as one table:
//
//   ## Questions asked in this chunk
//
//   | Question | Answer | Decision |
//   | Q-012 Should risk names match the client's register? | Risk names follow the client's register. | D-REV-004 |
//   | Q-013 Which export comes first? | Open: waits on owner. | none yet |
//
// The logs are the list, read where the branch parts from the base branch and
// as they are now, uncommitted rows included. A question is the branch's when
// it was resolved on the branch, so one logged earlier and answered now
// counts; or when it is open and the branch logged it, or moved it under
// another heading, as a revisited question moves under its chunk. So nothing
// has to be remembered from chunk start: a question asked only in chat is
// logged with `wf question add` first. Each answer is its decisions' text,
// from the decisions log or its closed files, so a decision superseded since
// still reads as it was decided.
//
// The text goes into a pull request on GitHub, so every file is read through
// the project's reader: a link that leads out of the project is not read.

import { project } from "../../../config/lib/config.mjs";
import { git, mergeBase } from "../../../../shared/process.mjs";
import { ID as DECISION_ID, decisionFiles, rows as decisionRows } from "./decisions.mjs";
import { CLIENT, ID, questionRows } from "./questions.mjs";

export const TABLE_HEADING = "## Questions asked in this chunk";
const HEADER = ["| Question | Answer | Decision |", "| --- | --- | --- |"];

const number = (id) => Number(id.slice(2));

/**
 * The rows of the table, in ID order. `before` is the logs where the branch
 * parts from its base, as { open: heading by Q-ID, resolved: Q-IDs };
 * `decisions` maps a decision ID to its text.
 */
export function branchQuestions({ before, open, resolved, decisions }) {
  const rows = new Map();
  for (const row of questionRows(open)) {
    if (!ID.test(row.id) || before.resolved.has(row.id) || before.open.get(row.id) === row.heading) continue;
    const who = row.needs === CLIENT ? "the client" : row.needs;
    rows.set(row.id, { id: row.id, question: row.question, answer: `Open: waits on ${who}.`, decision: "none yet" });
  }
  // A row in both logs, as while a rebase is half done, reads as resolved.
  for (const row of questionRows(resolved)) {
    if (!ID.test(row.id) || before.resolved.has(row.id)) continue;
    const none = row.decision.match(/^none: (.+)$/);
    const ids = none ? [] : [...row.decision.matchAll(DECISION_ID)].map((match) => match[0]);
    const answer = none ? none[1] : ids.map((id) => decisions.get(id) ?? `${id} is in no decisions file.`).join(" ");
    rows.set(row.id, { id: row.id, question: row.question, answer, decision: none ? "none" : ids.join(", ") });
  }
  return [...rows.values()].sort((a, b) => number(a.id) - number(b.id));
}

/** The table's lines, under its heading; "None." when the branch asked nothing. */
export function questionTable(rows) {
  if (!rows.length) return [TABLE_HEADING, "", "None."];
  return [TABLE_HEADING, "", ...HEADER, ...rows.map((row) => `| ${row.id} ${row.question} | ${row.answer} | ${row.decision} |`)];
}

/** A log's text at a commit, or "" where it was not yet a file. */
export function textAt(root, commit, path) {
  // A link is listed as one too, and git shows what it points to as text, never the file there, so it reads as no question.
  if (!git(root, ["ls-tree", "--name-only", commit, "--", path]).trim()) return "";
  return git(root, ["show", `${commit}:${path}`]);
}

/** `wf question table`: print the table for this branch's pull request body. */
export function runQuestionTable(root, config) {
  const { openQuestions, questionsResolved } = config.logs;
  const ctx = project(root);
  const tracked = new Set(ctx.tracked);
  // A file the project does not hold, or a link, is no question and no decision.
  const now = (path) => (tracked.has(path) && !ctx.links.has(path) ? ctx.files(path) : "");
  const at = mergeBase(root, config.design.base);
  if (!at) throw new Error(`no ${config.design.base} branch here, on origin or local, that shares history with this one; set design.base to the branch it merges into`);
  const before = {
    open: new Map(questionRows(textAt(root, at, openQuestions)).map((row) => [row.id, row.heading])),
    resolved: new Set(questionRows(textAt(root, at, questionsResolved)).map((row) => row.id)),
  };
  const decisions = new Map();
  for (const file of decisionFiles(config)) {
    for (const path of [file.path, file.closed]) for (const row of decisionRows(now(path))) if (!decisions.has(row.id)) decisions.set(row.id, row.decision);
  }
  const rows = branchQuestions({ before, open: now(openQuestions), resolved: now(questionsResolved), decisions });
  for (const line of questionTable(rows)) console.log(line);
  return 0;
}

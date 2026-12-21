// `wf ask record`, and `wf question ask`: the answers recorded to the logs,
// each question left for later sent to the team server, and the open
// questions asked again on a page of their own.

import { join } from "node:path";

import { localToday } from "../../../../shared/dates.mjs";
import { writeWhole } from "../../../../shared/files.mjs";
import { readJson } from "../../../../shared/json.mjs";
import { recordAnswers } from "../life/answers.mjs";
import { askAgainPages, recordLater } from "../life/later.mjs";
import { askDir } from "../life/store.mjs";
import { asker, register, startHub } from "../view/hub.mjs";
import { viewAddress } from "../view/view.mjs";
import { context, current, teamClient, teamOf } from "./context.mjs";

/** `wf ask record <id>`: the answers to the page as it is now, recorded to the decisions and open questions logs; 1 when one is not. */
export async function record(c, [id], log) {
  const { spec, answers } = current(c, id);
  if (!answers) {
    log(`No answers to the page ${id} as it is now.`);
    return 1;
  }
  const marks = join(askDir(c.view, id), "recorded.json");
  const kept = readJson(marks, {}) ?? {};
  // A page of open questions asked again: each answer goes under its own row, once. One on a team server comes in
  // with npx wf question pull, which knows who gave it.
  if (spec.later) {
    if (!spec.local) {
      log(`${id} is on the team server: npx wf question pull brings its answers in, each under its own row.`);
      return 1;
    }
    const { lines, noted } = recordLater(c.root, c.config, spec, answers, localToday(), new Map(Object.entries(kept[spec.hash] ?? {})));
    if (noted.length) writeWhole(marks, `${JSON.stringify({ ...kept, [spec.hash]: { ...kept[spec.hash], ...Object.fromEntries(noted.map((q) => [q, spec.later.questions[q].qid])) } })}\n`);
    for (const line of lines) log(line);
    if (!lines.length) log("Nothing to record: no question on the page is answered yet.");
    return 0;
  }
  const later = [];
  // The questions this page, as it is, has left for later already, so a second record leaves none twice, resolved since or not.
  const lines = recordAnswers(c.root, c.config, spec, answers, localToday(), later, new Map(Object.entries(kept[spec.hash] ?? {})));
  if (later.length) writeWhole(marks, `${JSON.stringify({ ...kept, [spec.hash]: { ...kept[spec.hash], ...Object.fromEntries(later.map((it) => [it.question.id, it.qid])) } })}\n`);
  for (const line of lines) log(line);
  // With a team server, each question left for later goes there too, for its role to answer before this branch merges.
  // One that does not get there is said, and npx wf question publish sends it later; the row stays in the log either way,
  // so the server is asked for only after the log is written: a missing token never loses a row.
  let unsent = 0;
  let team = null;
  try {
    team = later.length ? teamOf(c, spec) : null;
  } catch (err) {
    unsent = later.length;
    for (const { qid } of later) log(`${qid}: not on the team server yet: ${err.message}. Send it with npx wf question publish ${qid}.`);
  }
  // A page kept here sends nothing, its open questions too; they are the project's, so each says how to send it.
  if (!team && !unsent && spec.local && c.config.teamServer?.url) for (const { qid, needs } of later) log(`${qid}: kept on this machine with its page; send it to the team server for ${needs} with npx wf question publish ${qid}.`);
  if (team) {
    // The questions left for later on this page go together, the team's on one page and a client's on another.
    let pages;
    try {
      pages = await teamClient(c).publishRecorded({ root: c.root, view: c.view, config: c.config, kinds: c.kinds, team }, { spec, answers, later });
    } catch (err) {
      pages = [{ items: later, error: err.message }];
    }
    for (const page of pages) {
      const ids = page.items.map((it) => it.qid);
      if (page.error) {
        unsent += ids.length;
        log(`${ids.join(", ")}: not on the team server yet: ${page.error}. Send ${ids.length === 1 ? "it" : "them"} with npx wf question publish ${ids.join(" ")}.`);
      } else log(`${ids.join(", ")}: on the team server for ${[...new Set(page.items.map((it) => it.needs))].join(", ")}, at ${page.address}`);
    }
  }
  if (!lines.length) log("Nothing to record: no question was left for later, and none names a decisions file in record.");
  return lines.some((line) => line.includes("not recorded")) || unsent ? 1 : 0;
}

/**
 * `wf question ask <Q-ID> ...`: ask open questions again on this machine,
 * each as it was asked, on a page of their own; `wf ask record` on it notes
 * each answer under its row. Resolves to the exit code.
 */
export async function runAskAgain(qids, log = console.log) {
  if (!qids.length || !qids.every((q) => /^Q-\d{3,}$/.test(q))) {
    log("Usage: wf question ask <Q-ID> [<Q-ID> ...]");
    return 2;
  }
  const c = context();
  const pages = askAgainPages(c, qids, { date: localToday(), who: asker(c.root), key: register(c.root) });
  await startHub(c.root, { register: false });
  for (const { page, spec, items, missing } of pages) {
    if (missing) log(`${items.map((it) => it.qid).join(", ")}: the ask page ${missing} is not on this machine, so ${items.length === 1 ? "it is" : "they are"} asked in the log's words.`);
    log(`${items.map((it) => it.qid).join(", ")}: ${spec.id}, ${viewAddress(c.root, page)}`);
    log(`Next: npx wf ask open ${spec.id}, then npx wf ask wait ${spec.id}, then npx wf ask record ${spec.id}.`);
  }
  return 0;
}

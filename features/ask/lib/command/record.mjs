// `wf ask record`, `remove`, and `prune`, and `wf question ask`: the answers
// recorded to the logs, the open questions asked again, and the pages done
// with removed, here and on the team server.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { localToday } from "../../../../shared/dates.mjs";
import { writeWhole } from "../../../../shared/files.mjs";
import { sleep } from "../../../../shared/process.mjs";
import { askState, recordAnswers } from "../life/answers.mjs";
import { askAgainPages, recordLater } from "../life/later.mjs";
import { doneWith, keptLine, onTeamServer, prunable } from "../life/prune.mjs";
import { answersPath, askDir, historyDir, ID, readSpec, removeAsk } from "../life/store.mjs";
import { asker, register, startHub } from "../view/hub.mjs";
import { viewAddress } from "../view/view.mjs";
import { waitingSince } from "../view/waiting.mjs";
import { context, current, flag, teamClient, teamOf, USAGE } from "./context.mjs";

export async function record(c, [id], log) {
  const { spec, answers } = current(c, id);
  if (!answers) {
    log(`No answers to the page ${id} as it is now.`);
    return 1;
  }
  const marks = join(askDir(c.view, id), "recorded.json");
  let kept = {};
  try {
    kept = existsSync(marks) ? JSON.parse(readFileSync(marks, "utf8")) : {};
  } catch {
    kept = {};
  }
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
 * `wf ask remove <id> [--force]`: remove a page, its answers, and its kept
 * rounds, from the team server it went to first, then here. Never one an
 * agent waits on; one still asked, or a status page still running, only
 * with --force. A team server that cannot remove it leaves it here too, so
 * the command can run again.
 */
export async function remove(c, args, log) {
  const id = args.find((a) => !a.startsWith("--"));
  if (!ID.test(id ?? "")) { log(USAGE); return 2; }
  const spec = readSpec(c.view, id);
  if (!spec && !existsSync(askDir(c.view, id)) && !existsSync(answersPath(c.view, id)) && !existsSync(historyDir(c.view, id))) throw new Error(`no ask page ${id} here`);
  if (waitingSince(c.view, id)) { log(`${id}: an agent waits on it; stop its wf ask wait first.`); return 1; }
  if (spec && !args.includes("--force") && !doneWith(c.view, id, spec)) {
    const open = spec.questions.length ? `${askState(c.view, id, spec).open} of its questions are still open` : "its status page still runs";
    log(`${id}: ${open}. Remove it anyway with --force.`);
    return 1;
  }
  const team = spec ? teamOf(c, spec) : null;
  if (team) await teamClient(c).removePage(team, id, { hash: spec.hash, force: args.includes("--force") });
  removeAsk(c.view, id);
  log(`Removed ${id}${team ? ", here and on the team server" : ""}: its page, answers, and kept rounds. What wf ask record wrote to the logs stays.`);
  return 0;
}

/**
 * `wf ask prune [--days <n>] [--dry-run]`: remove the pages answered,
 * archived, or finished that nothing touched for ask.keep days, or --days,
 * from the team server each went to and here. Exit 1 when one could not go.
 */
export async function prune(c, args, log) {
  const given = flag(args, "--days");
  const days = given === undefined ? c.config.ask.keep : Number(given);
  if (!Number.isInteger(days) || days < 0) { log("--days takes a whole number of days, 0 or more."); return 2; }
  const dryRun = args.includes("--dry-run");
  const { go, kept } = prunable(c.view, days);
  const there = (spec) => Boolean(spec) && onTeamServer(c.config, spec);
  // The team server's token once, before anything goes: with none, a page there stays here too, and the rest still go.
  let team = null;
  let noTeam = "";
  if (!dryRun && go.some((g) => there(g.spec))) {
    try {
      team = teamClient(c)?.teamFor(c.config, process.env, c.root) ?? null;
    } catch (err) {
      noTeam = err.message;
      log(`The pages on the team server stay: ${noTeam}.`);
    }
  }
  // The server takes a person's changes a minute up to its limit, which a first prune of many pages can reach: it waits a minute, twice at most.
  const removeThere = async (id, hash) => {
    for (let tries = 0; ; tries += 1) {
      try {
        return await teamClient(c).removePage(team, id, { hash });
      } catch (err) {
        if (tries >= 2 || !/too many changes this minute/.test(err.message)) throw err;
        log("The team server's limit of changes a minute is reached: waiting a minute.");
        await sleep(60_000);
      }
    }
  };
  let failed = 0;
  for (const { id, why, spec } of go) {
    const where = there(spec) ? ", here and on the team server" : "";
    if (dryRun) { log(`would remove ${id} (${why})${where}`); continue; }
    if (there(spec) && !team) { failed += 1; continue; }
    try {
      if (there(spec)) await removeThere(id, spec.hash);
      removeAsk(c.view, id);
      log(`removed ${id} (${why})${where}`);
    } catch (err) {
      failed += 1;
      log(`kept ${id}: ${err.message}`);
      // A server that does not answer will not for the next page either: the rest on it stay, and those only here still go.
      if (err instanceof teamClient(c).Unreachable) team = null;
    }
  }
  const gone = go.length - failed;
  log(`${dryRun ? `${go.length} would go` : `Removed ${gone}`}, of pages untouched for ${days} ${days === 1 ? "day" : "days"}${kept.length ? `; kept ${keptLine(kept)}` : ""}.${kept.some((k) => k.why === "still asked") ? " A page still asked goes with npx wf ask remove <id> --force." : ""}`);
  return failed ? 1 : 0;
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

// `wf ask remove` and `prune`: the pages done with, removed here and on the
// team server they went to.

import { existsSync } from "node:fs";

import { sleep } from "../../../../shared/process.mjs";
import { askState } from "../life/answers.mjs";
import { doneWith, keptLine, onTeamServer, prunable } from "../life/prune.mjs";
import { answersPath, askDir, historyDir, ID, readSpec, removeAsk } from "../life/store.mjs";
import { waitingSince } from "../view/waiting.mjs";
import { flag, teamClient, teamOf, USAGE } from "./context.mjs";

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
  if (!dryRun && go.some((g) => there(g.spec))) {
    try {
      team = teamClient(c)?.teamFor(c.config, process.env, c.root) ?? null;
    } catch (err) {
      log(`The pages on the team server stay: ${err.message}.`);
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

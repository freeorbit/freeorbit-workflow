// `wf ask wait`, `answers`, `import`, `export`, and `history`: the answers to a
// page, waited for, shown, brought back from an exported page, written out,
// and every round kept.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

import { writeWhole } from "../../../../shared/files.mjs";
import { sleep } from "../../../../shared/process.mjs";
import { answersMarkdown, askState, checkAnswers } from "../life/answers.mjs";
import { everyAsk, historyMarkdown, keepRound, readLive, readReplies, rounds } from "../life/live.mjs";
import { askLines, markTold, pendingAsks, untoldAsks, withMore } from "../life/more.mjs";
import { answersPath, askDir, otherSession, specFollower } from "../life/store.mjs";
import { exportHtml } from "../page.mjs";
import { desktopNotifier } from "../view/desktop.mjs";
import { markUnread } from "../view/harness.mjs";
import { asker, hubUp, keptToken, register, startHub } from "../view/hub.mjs";
import { VIEW_PORT } from "../view/view.mjs";
import { clearWaiting, markWaiting, noticeDue, noticeText, tellWaiting } from "../view/waiting.mjs";
import { current, flag, noServer, specOrFail, teamClient, teamOf } from "./context.mjs";

/** Pull the answers JSON out of what the page's Copy answers gives, or a plain file. */
export function answersFromText(text) {
  const fenced = text.match(/```json\s*([\s\S]*?)```/);
  return JSON.parse(fenced ? fenced[1] : text);
}

/** `wf ask import`: answers from an exported page, or pasted from the chat. */
export function importAnswers(c, [file], log) {
  const raw = answersFromText(readFileSync(file, "utf8"));
  const spec = specOrFail(c.view, raw?.id);
  const { answers, problems } = checkAnswers(spec, raw, c.kinds);
  if (problems) {
    for (const problem of problems) log(problem);
    return 1;
  }
  mkdirSync(join(c.view, "answers"), { recursive: true, mode: 0o700 });
  writeWhole(answersPath(c.view, spec.id), `${JSON.stringify(answers, null, 2)}\n`);
  keepRound(c.view, spec, answers);
  log(answersMarkdown(spec, answers, readReplies(c.view, spec.id), { brief: true }).trimEnd());
  return 0;
}

/** The asks for more as lines for the agent, with what to run. */
function asksSaid(spec, asks, heading) {
  return [heading, ...askLines(spec, asks), `Answer each with npx wf ask more ${spec.id} <question | --page> --md <file | -> (Markdown, code in fences), --blocks <file | -> (a diff, a table, a code block of a file's lines), or --option '{"id","label","why"}' to add the option they proposed; then npx wf ask wait ${spec.id} again. The page keeps their answers.`].join("\n");
}

/** `wf ask history`: every ask with answers kept, or one page's rounds. */
export function history(c, args, log) {
  const id = args[0] && !args[0].startsWith("--") ? args[0] : null;
  if (!id) {
    const all = everyAsk(c.view);
    if (args.includes("--json")) log(JSON.stringify(all, null, 2));
    else if (!all.length) log("No answers kept yet. Each send to an ask page keeps a round here.");
    else for (const a of all) log(`${a.id.padEnd(28)} ${String(a.rounds).padStart(3)} ${a.rounds === 1 ? "round " : "rounds"}  last ${a.last.replace("T", " ").slice(0, 16)}  ${a.title}`);
    return 0;
  }
  log(args.includes("--json") ? JSON.stringify(rounds(c.view, id), null, 2) : historyMarkdown(c.view, id).trimEnd());
  return 0;
}

/**
 * `wf ask wait`: until the page is answered, in part or whole, after it was
 * built. While it runs, the page is marked as waited on, so the inbox and the
 * page say an agent is blocked on it, and the person is told on the desktop:
 * at the start, and once more after ask.remind minutes (ask.notify).
 */
export async function wait(c, args, log) {
  const id = args[0];
  let spec = specOrFail(c.view, id);
  const timeout = Number(flag(args, "--timeout") ?? 0) * 1000;
  const team = teamOf(c, spec);
  if (team) return teamClient(c).waitTeam(c, team, spec, timeout, log, asksSaid);
  const rebuilt = specFollower(c.view, id);
  const start = Date.now();
  let checked = 0;
  const notify = c.config.ask.notify && !noServer();
  const sent = new Set();
  let local;
  const tell = async (kind) => {
    sent.add(kind);
    local ??= desktopNotifier({ log });
    const text = noticeText(kind, { project: spec.asker?.project || asker(c.root).project, title: spec.title, minutes: Math.round((Date.now() - start) / 60_000) });
    await tellWaiting({ key: register(c.root), id, text, port: VIEW_PORT, token: keptToken(VIEW_PORT), local });
    // In Orca, the workspace's unread dot too, where the person watches each agent.
    if (kind === "first") void markUnread();
  };
  const stop = () => {
    clearWaiting(c.view, id);
    process.exit(130);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    for (;;) {
      // The page can send only while the server runs; start it again if it stopped.
      if (Date.now() - checked > 10000) {
        checked = Date.now();
        if (!noServer() && !(await hubUp())) await startHub(c.root, { register: false }).catch((err) => log(err.message));
      }
      // Built again while this waits: the person answers the new page, so that is the one waited on,
      // unless another session built it, or it went to the team server, where this wait does not look.
      const newer = rebuilt(spec);
      if (newer) {
        const why = otherSession(spec, newer) ?? (newer.local !== true && c.config.teamServer?.url ? "it was built again for the team server, where this wait does not look" : null);
        if (why) {
          log(`${id}: ${why}. This wait stops; run npx wf ask wait ${id} again for the page as it is now.`);
          return 1;
        }
        spec = withMore(c.view, newer);
        log(`${id} was built again while this waited; it now waits on the new page.`);
      }
      const now = askState(c.view, id, spec);
      if (now.state === "status") {
        log(`${id} is a status page; it has no questions to wait for.`);
        return 0;
      }
      // An ask for more wakes the agent once, while the person goes on answering.
      const asks = untoldAsks(c.view, spec);
      if (now.state !== "waiting") {
        log(answersMarkdown(spec, now.answers, readReplies(c.view, id), { brief: true }).trimEnd());
        if (asks.length) {
          markTold(c.view, spec, asks);
          log(`\n${asksSaid(spec, asks, "More asked too, while the person answered:")}`);
        }
        return 0;
      }
      if (asks.length) {
        markTold(c.view, spec, asks);
        log(asksSaid(spec, asks, `More asked on the page ${id}, while the person answers:`));
        return 0;
      }
      if (!sent.size) markWaiting(c.view, id);
      const due = noticeDue(Date.now() - start, sent, c.config.ask.remind);
      if (due) {
        if (notify) await tell(due);
        else sent.add(due);
      }
      if (timeout && Date.now() - start > timeout) {
        log(`No answers to ${id} after ${timeout / 1000} s.`);
        return 3;
      }
      await sleep(500);
    }
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    clearWaiting(c.view, id);
  }
}

export function showAnswers(c, args, log) {
  const { spec, answers, raw } = current(c, args[0]);
  if (args.includes("--json")) {
    log(JSON.stringify(raw ?? null, null, 2));
    return 0;
  }
  const waiting = pendingAsks(c.view, spec);
  log(`${answersMarkdown(spec, answers, readReplies(c.view, spec.id), { brief: !args.includes("--all") }).trimEnd()}${waiting.length ? `\n\nAsked for more, not answered yet:\n${askLines(spec, waiting).join("\n")}` : ""}`);
  return 0;
}

export function exportPage(c, args, log) {
  const id = args[0];
  const { spec, answers } = current(c, id);
  const out = flag(args, "--out") ?? join(askDir(c.view, id), "export");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `${id}.html`), exportHtml(c.view, spec, c.kinds, answers));
  writeFileSync(join(out, `${id}.md`), answersMarkdown(spec, answers));
  writeFileSync(join(out, `${id}.answers.json`), `${JSON.stringify(answers, null, 2)}\n`);
  const kept = rounds(c.view, id).length;
  if (kept) writeFileSync(join(out, `${id}.history.md`), historyMarkdown(c.view, id));
  const live = spec.live ? readLive(c.view, id) : null;
  if (live) writeFileSync(join(out, `${id}.status.json`), `${JSON.stringify(live, null, 2)}\n`);
  log(`${relative(c.root, out) || out}: ${id}.html (one file, pictures inside; answered offline, it saves an answers file for npx wf ask import), ${id}.md, ${id}.answers.json${kept ? `, ${id}.history.md (${kept} ${kept === 1 ? "round" : "rounds"})` : ""}${live ? `, ${id}.status.json` : ""}`);
  return 0;
}

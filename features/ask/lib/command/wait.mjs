// `wf ask wait`: block until a page's answers are sent, or the person asks
// for more, telling them on the desktop that an agent waits.

import { answersMarkdown, askState } from "../life/answers.mjs";
import { readReplies } from "../life/live.mjs";
import { askLines, markTold, untoldAsks, withMore } from "../life/more.mjs";
import { otherSession, specFollower } from "../life/store.mjs";
import { sleep } from "../../../../shared/process.mjs";
import { desktopNotifier } from "../view/desktop.mjs";
import { markUnread } from "../view/harness.mjs";
import { asker, hubUp, keptToken, register, startHub } from "../view/hub.mjs";
import { VIEW_PORT } from "../view/view.mjs";
import { clearWaiting, markWaiting, noticeDue, noticeText, tellWaiting } from "../view/waiting.mjs";
import { flag, noServer, specOrFail, teamOf, teamClient } from "./context.mjs";

/** The asks for more as lines for the agent, with what to run. */
function asksSaid(spec, asks, heading) {
  return [heading, ...askLines(spec, asks), `Answer each with npx wf ask more ${spec.id} <question | --page> --md <file | -> (Markdown, code in fences), --blocks <file | -> (a diff, a table, a code block of a file's lines), or --option '{"id","label","why"}' to add the option they proposed${spec.template === "settings" ? `, or --recommend '[{"setting","value","why"}]' for settings that fit, each with a button on the page that takes it` : ""}; then npx wf ask wait ${spec.id} again. The page keeps their answers.`].join("\n");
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
        // With what the agent added while this waited, which the answers may take.
        spec = specOrFail(c.view, id);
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

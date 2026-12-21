// Which ask pages a clean-up may remove: `wf ask prune` and `wf disk`. A page
// goes once it is done with (answered, archived, or a status page that
// finished) and nothing has touched it for `days`, never while an agent waits
// on it. Answers or rounds kept after their page went go by the same age.
// What `wf ask record` wrote to the logs is not here, so it stays.

import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { alive } from "../../../../shared/process.mjs";
import { waitingSince } from "../view/waiting.mjs";
import { askState } from "./answers.mjs";
import { readLive } from "./live.mjs";
import { answersPath, archivePath, askDir, historyDir, ID, isArchived, readSpec } from "./store.mjs";

const DAY = 86_400_000;

const mtime = (path) => {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return 0;
  }
};

/** The ids named in a folder of the ask store: each page's folder, or its answers file. */
const idsIn = (dir) => (existsSync(dir) ? readdirSync(dir) : []).map((name) => name.replace(/\.json$/, "")).filter((id) => ID.test(id));

/**
 * Why a page may go, or null while it is still asked: "answered",
 * "archived" (in the inbox, as it was last asked), "finished" (a status page
 * whose run ended), or "left over" when only its answers or rounds are kept.
 */
export function doneWith(view, id, spec = readSpec(view, id)) {
  if (!spec) return "left over";
  if (isArchived(view, id)) return "archived";
  if (!spec.questions.length) {
    const live = readLive(view, id);
    return !live || live.state === "done" || live.state === "failed" ? "finished" : null;
  }
  return askState(view, id, spec).state === "answered" ? "answered" : null;
}

/** When anything last touched a page: its build, a reply or more, its status, an archive, its answers, or a kept round. */
export function lastTouched(view, id) {
  const page = askDir(view, id);
  const files = [join(page, "spec.json"), join(page, "replies.json"), join(page, "more.json"), join(page, "live.json"), archivePath(view, id), answersPath(view, id)];
  const rounds = historyDir(view, id);
  const kept = existsSync(rounds) ? readdirSync(rounds).map((name) => join(rounds, name)) : [];
  return Math.max(0, ...[...files, ...kept].map(mtime));
}

/**
 * The pages a clean-up removes from the served folder `view`, `{ go, kept }`:
 * each `go` is `{ id, why, spec }`, each `kept` `{ id, why }`, where why is
 * "waited on", "still asked", or "recent".
 */
export function prunable(view, days, { now = Date.now(), isAlive = alive } = {}) {
  const ids = new Set([...idsIn(join(view, "ask")), ...idsIn(join(view, "answers")), ...idsIn(join(view, "history"))]);
  const go = [];
  const kept = [];
  for (const id of [...ids].sort()) {
    if (waitingSince(view, id, isAlive, now)) {
      kept.push({ id, why: "waited on" });
      continue;
    }
    // The file times first: they are cheap, and a recent page needs no spec or answers read.
    if (now - lastTouched(view, id) < days * DAY) {
      kept.push({ id, why: "recent" });
      continue;
    }
    const spec = readSpec(view, id);
    const why = doneWith(view, id, spec);
    if (why) go.push({ id, why, spec });
    else kept.push({ id, why: "still asked" });
  }
  return { go, kept };
}

/** Whether a page went to the project's team server, as teamOf decides, without its token: a clean-up that runs offline asks no more. */
export const onTeamServer = (config, spec) => Boolean(config.teamServer?.url) && spec?.local !== true;

/** What was kept, counted by why, as one clause: "2 still asked, 1 recent". */
export const keptLine = (kept) => {
  const counts = new Map();
  for (const { why } of kept) counts.set(why, (counts.get(why) ?? 0) + 1);
  return [...counts].map(([why, n]) => `${n} ${why}`).join(", ");
};

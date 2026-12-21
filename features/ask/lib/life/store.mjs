// Where an ask page and its answers live on disk, under a project's
// .cache/view: the one place that knows the layout. The ask commands write
// it, and the ask-pages server reads it to serve each page (TA-1).

import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";

/** An ask page's id. */
export const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Where an ask page's files and its answers live under the served folder. */
export const askDir = (dir, id) => join(dir, "ask", id);
export const answersPath = (dir, id) => join(dir, "answers", `${id}.json`);
/** Where a page's answered rounds are kept, for `wf ask history`. */
export const historyDir = (dir, id) => join(dir, "history", id);
/** What under the served folder holds the asks, which a clean-up of the rest keeps: the pages, their answers and rounds, and the open questions published to a team server (features/team/lib/questions.mjs). */
export const ASK_STORE = ["ask", "answers", "history", "team-questions.json"];

/**
 * Remove a page from the served folder: its page, its answers, and its kept
 * rounds. What `wf ask record` wrote to the logs stays. On Windows a file
 * the server has open a moment is waited for.
 */
export function removeAsk(dir, id) {
  for (const path of askPaths(dir, id)) rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

/** removeAsk for a server, whose retries must not hold up everyone else's requests. */
export async function removeAskAsync(dir, id) {
  for (const path of askPaths(dir, id)) await rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

/** A page's three places: its folder, its answers, and its kept rounds. */
export function askPaths(dir, id) {
  if (typeof id !== "string" || !ID.test(id)) throw new Error(`${id} is not an ask page's id`);
  return [askDir(dir, id), answersPath(dir, id), historyDir(dir, id)];
}
/** What a page said between builds that a page built again with other questions drops: it was about the page before. A team server writes working.json again with the answers the new page still asks (carried in features/team/lib/collab.mjs), and replies.json is written again with the agent's replies under the questions still asked (keptReplies in features/ask/lib/life/live.mjs). */
export const DROPPED_ON_CHANGE = ["replies.json", "asks.json", "more.json", "working.json", "collab.json"];
/** Whether a page built again is for the same people as before (the same `for`): what was said on it is carried only then, on this machine, in an export, and on a team server. */
export function samePeople(before, spec) {
  const audience = (s) => JSON.stringify([...(Array.isArray(s?.for) ? s.for : [])].sort());
  return Boolean(before) && audience(before) === audience(spec);
}
/** The mark a person leaves when they archive an ask in the inbox, beside its spec. */
export const archivePath = (dir, id) => join(askDir(dir, id), "archived.json");

/**
 * When a page was archived, as the time it was asked that the archive covers,
 * or null. Asked again, the page has a newer spec, so the mark no longer
 * covers it and it shows again.
 */
export function archivedAsked(dir, id) {
  const file = archivePath(dir, id);
  if (!existsSync(file)) return null;
  try {
    const mark = JSON.parse(readFileSync(file, "utf8"));
    return typeof mark?.asked === "string" ? mark.asked : null;
  } catch {
    return null;
  }
}

/**
 * When a page was built, as an ISO time: its spec's time, which an archive
 * mark's `asked` names, so every place that marks or reads one agrees. Null
 * for a page that is not there.
 */
export function builtAt(dir, id) {
  const st = statSync(join(askDir(dir, id), "spec.json"), { throwIfNoEntry: false });
  return st ? new Date(st.mtimeMs).toISOString() : null;
}

/** Whether a page is archived as it is asked now: the mark covers the page as it was built, and asked again it shows again. `asked` is its build's time, when the caller has it. */
export function isArchived(dir, id, asked = null) {
  const built = asked ?? builtAt(dir, id);
  return built !== null && archivedAsked(dir, id) === built;
}

/** A page's spec, or null: for an id that is not one, a file that is not JSON, or a spec that is not a page's. */
export function readSpec(dir, id) {
  if (typeof id !== "string" || !ID.test(id)) return null;
  const file = join(askDir(dir, id), "spec.json");
  if (!existsSync(file)) return null;
  try {
    const spec = JSON.parse(readFileSync(file, "utf8"));
    return spec && spec.id === id && Array.isArray(spec.questions) ? spec : null;
  } catch {
    return null;
  }
}

/**
 * A follower of one page's spec, for a wait that runs while the agent builds
 * the page again (wf ask page --replace): given the spec in hand, it gives the
 * page as built now when that is another, else null. Its first look reads the
 * spec, so a rebuild just before the wait began is seen; after that it reads
 * only when the file's time changed, so a turn costs one stat, and a read that
 * fails, as while the file is replaced, is tried again on the next turn.
 */
export function specFollower(dir, id) {
  const file = join(askDir(dir, id), "spec.json");
  let seen;
  return (spec) => {
    const now = statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
    if (now === seen) return null;
    const fresh = readSpec(dir, id);
    if (!fresh) return null;
    seen = now;
    return fresh.hash !== spec.hash ? fresh : null;
  };
}

/** Why a wait does not follow its page to `fresh`, built again: another session built it, so its answers are not this wait's; else null. */
export function otherSession(spec, fresh) {
  const by = (page) => page.asker?.session ?? "";
  return by(fresh) === by(spec) ? null : `another session${by(fresh) ? ` (${by(fresh)})` : ""} built it again, so its answers are not this wait's`;
}

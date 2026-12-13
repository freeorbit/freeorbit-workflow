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
/** What under the served folder holds the asks, which a clean-up of the rest keeps: the pages, their answers and rounds, and the open questions published to a team server (lib/team/questions.mjs). */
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
/** What a page said between builds that a page built again with other questions drops: it was about the page before. A team server writes working.json again with the answers the new page still asks (carried in lib/team/collab.mjs), and replies.json is written again with the agent's replies under the questions still asked (keptReplies in lib/ask/live.mjs). */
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

/** Whether a page is archived as it is asked now: the mark covers the page as it was built, and asked again it shows again. `asked` is its build's time, when the caller has it. */
export function isArchived(dir, id, asked = null) {
  const built = asked ?? (() => {
    try {
      return new Date(statSync(join(askDir(dir, id), "spec.json")).mtimeMs).toISOString();
    } catch {
      return null;
    }
  })();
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

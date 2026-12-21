// The local hub's inbox: every ask page of the registered projects, each a
// line made from its files and kept until they change, waiting ones first;
// and the short list an open page polls.

import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { stamped, stampOf } from "../../../../../shared/json.mjs";
import { waitingSince } from "../waiting.mjs";
import { answersPath, archivePath, askDir, isArchived, readSpec } from "../../life/store.mjs";

// Each page's inbox line, with the times of the files it was made from, so a
// poll reads and parses again only the pages that changed since (P-1).
// Kept for each state rule given, as a test may give another.
const LINES = new WeakMap();
/** How many days an answered page stays in the inbox; its answers stay in wf ask history. */
export const ANSWERED_DAYS = 30;
/** Whether an inbox line has left the inbox: answered, and last changed (`last`, in ms) more than ANSWERED_DAYS before `now`. */
export const answeredLongAgo = (state, last, now) => state === "answered" && now - last > ANSWERED_DAYS * 86_400_000;
const RANK = { waiting: 0, partial: 1, status: 2, answered: 3 };
/** The inbox's order: waiting first, then partly answered, status pages, and answered ones, each newest first. */
export const byInboxOrder = (a, b) => RANK[a.state] - RANK[b.state] || b.asked.localeCompare(a.asked);

/**
 * Every ask page of the projects, waiting ones first, then newest. `stateOf`
 * gives a page's `{ state, open, answers }`, the one rule for what answered
 * means (askState in features/ask/lib/life/answers.mjs). A page answered more than
 * ANSWERED_DAYS ago is left out, so the list does not grow with every ask.
 */
export function inbox(list, stateOf, liveOf = () => null, now = Date.now()) {
  const items = [];
  if (!LINES.has(stateOf)) LINES.set(stateOf, new Map());
  const lines = LINES.get(stateOf);
  for (const project of list) {
    const dir = join(project.view, "ask");
    if (!existsSync(dir)) continue;
    for (const id of readdirSync(dir)) {
      const page = askDir(project.view, id);
      // The spec's and the answers' stats give their times and their stamps, so each is read once.
      const specSt = statSync(join(page, "spec.json"), { throwIfNoEntry: false });
      if (!specSt) continue;
      const answersSt = statSync(answersPath(project.view, id), { throwIfNoEntry: false });
      const specAt = specSt.mtimeMs;
      const answeredAt = answersSt?.mtimeMs ?? 0;
      // The agent's replies and its more ask again, so they are in the stamp too.
      const stamp = [stamped(specSt), answersSt ? stamped(answersSt) : "-", ...[join(page, "live.json"), join(page, "replies.json"), join(page, "more.json"), archivePath(project.view, id)].map((file) => stampOf(file) ?? "-")].join("|");
      const cacheKey = `${project.view}\0${id}`;
      let line = lines.get(cacheKey);
      if (line?.stamp !== stamp) {
        const spec = readSpec(project.view, id);
        if (!spec) {
          lines.delete(cacheKey);
          continue;
        }
        const { state, open, answers } = stateOf(project.view, id, spec);
        const live = spec.live ? liveOf(project.view, id) : null;
        const asked = new Date(specAt).toISOString();
        // An archive covers the page as it was asked then; asked again, it shows again.
        const archived = isArchived(project.view, id, asked);
        // A page of open questions asked again says where they came from and each one's Q-ID, which the inbox labels.
        const later = spec.later ? { source: { id: spec.later.source.id, title: spec.later.source.title, at: spec.later.source.at }, questions: Object.values(spec.later.questions).slice(0, 60).map((q) => ({ qid: q.qid, needs: q.needs, chunk: q.chunk })) } : null;
        line = { stamp, item: { id, title: spec.title, template: spec.template, questions: spec.questions.length, open, state, asked, sent: answers?.submitted ?? null, asker: spec.asker ?? null, ...(later ? { later } : {}), ...(archived ? { archived: true } : {}), ...(live ? { live: { state: live.state, step: live.step, progress: live.progress, at: live.at } } : {}) } };
        lines.set(cacheKey, line);
      }
      const { item } = line;
      if (answeredLongAgo(item.state, Math.max(specAt, answeredAt), now)) continue;
      // Whether an agent waits is read each time: its process can end with no file changing.
      const waiting = item.state === "waiting" || item.state === "partial" ? waitingSince(project.view, id) : null;
      items.push({ key: project.key, project: project.name, ...item, waitingSince: waiting, href: `/${project.key}/ask/${id}/` });
    }
  }
  return items.sort(byInboxOrder);
}

/**
 * The inbox a page shows: every waiting ask, and the newest others up to
 * `limit` in all, so an open page polls a short list (P-2).
 */
export function inboxFor(items, limit) {
  if (!limit) return items;
  // Split by state, in one pass each, so a long inbox costs no search of the waiting ones for each other item.
  const waits = (i) => i.state === "waiting" || i.state === "partial";
  const waiting = items.filter(waits);
  return [...waiting, ...items.filter((i) => !waits(i)).slice(0, Math.max(0, limit - waiting.length))];
}

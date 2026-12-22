// `wf board log due`: the requests whose work is finished while their row
// still says planned or asked, so the client has not been told. Nothing is
// kept for it: what each row led to says when it is finished, by the build
// order, the done list, and the resolved questions, and setting the row's
// outcome closes it (docs/features/board-sync.md#closing-the-loop).

import { join } from "node:path";

import { prefixesOf, storyPattern } from "../../docs/lib/ids/ids.mjs";
import { chunkId, laneOf } from "../../docs/lib/lanes.mjs";
import { questionRows } from "../../docs/lib/logs/questions.mjs";
import { chunkRows, readBuildOrder } from "../../docs/lib/shape.mjs";
import { projectStories } from "../../docs/lib/stories.mjs";
import { storyRows } from "./status.mjs";

/** The outcomes that wait on what a row led to. */
const WAITING = ["planned", "asked"];

/**
 * A lookup from an ID to how it stands: { done, says } for a chunk, a lane,
 * a story, or a question, `missing` when the project has none of that ID, or
 * null for one that says nothing of when its work is finished, such as a
 * decision. A chunk is done when every lane of it is, and every part it was
 * split into, such as CH-12b of CH-12.
 */
export function finishedIn({ root, config, tracked, files }, read) {
  const { buildOrder, done } = readBuildOrder(root, config);
  const open = chunkRows(buildOrder).map((row) => ({ ...row, done: false }));
  const rows = [...open, ...chunkRows(done).map((row) => ({ ...row, done: true }))].map((row) => {
    const id = chunkId(row.chunk);
    return { ...row, id, base: laneOf(id)?.base ?? id };
  });
  const stories = storyRows(config, buildOrder, done);
  const isStory = storyPattern(prefixesOf(config), "");
  const live = new Set(tracked ? projectStories({ config, tracked, files }).filter((story) => !story.removed).map((story) => story.id) : []);
  const resolved = new Map(questionRows(read(join(root, config.logs.questionsResolved)) ?? "").map((row) => [row.id, row]));
  const asked = new Set(questionRows(read(join(root, config.logs.openQuestions)) ?? "").map((row) => row.id));
  return (id) => {
    // CH-12b is a part of CH-12, and CH-12b2 of CH-12b, but CH-12 is none of CH-1.
    const part = /[a-z]$/.test(id) ? /^[a-z0-9]+$/ : /^[a-z][a-z0-9]*$/;
    const whole = laneOf(id) ? [] : rows.filter((row) => row.base === id || (row.base.startsWith(id) && part.test(row.base.slice(id.length))));
    const lanes = whole.length ? whole : rows.filter((row) => row.id === id);
    if (lanes.length) {
      const said = [...new Set(lanes.map((lane) => lane.forClient).filter(Boolean))].join(" ");
      return { done: lanes.every((lane) => lane.done), says: `${id} is done${said ? `: ${said}` : ""}` };
    }
    const chunks = stories.get(id);
    if (chunks) return { done: chunks.every((chunk) => chunk.state === "done"), says: `${id} is built` };
    if (resolved.has(id)) return { done: true, says: `${id} is answered: ${resolved.get(id).decision}` };
    if (asked.has(id)) return { done: false, says: "" };
    if (id.match(isStory)?.[0] === id) return { done: false, says: "", ...(live.size && !live.has(id) ? { missing: true } : {}) };
    return /^(?:CH|Q)-\d/.test(id) ? { done: false, says: "", missing: true } : null;
  };
}

/** The IDs in a Led to cell. */
const idsIn = (ledTo) => (/^none\b/.test(ledTo) ? [] : ledTo.split(/,\s*/));

/**
 * Why a row cannot be planned under this Led to, or null: all of it is
 * finished already, so it would read as built the moment it is agreed. Most
 * feedback is on what is built, so this is the usual slip.
 */
export function plannedProblem(ledTo, stands) {
  const known = idsIn(ledTo).map((id) => ({ id, how: stands(id) })).filter(({ how }) => how);
  if (!known.length || !known.every(({ how }) => how.done)) return null;
  const ids = known.map(({ id }) => id).join(", ");
  return `${ids} ${known.length === 1 ? "is" : "are"} finished already, so it cannot say when this is; name the chunk that will take it, or say how it will be done, as planned "none: a quick fix". When it is in the product already, the outcome is done`;
}

/**
 * The log's rows to close: { due, untold, lost }. Each due row holds `why`,
 * what says it is finished, and `too`, the rows that asked for the same.
 * `untold` are the planned rows that name nothing whose end can be told, and
 * `lost` those that name a story, chunk, or question the project does not have.
 */
export function dueRows(rows, stands) {
  const same = Map.groupBy(rows.filter((row) => row.outcome === "same"), (row) => row.ledTo);
  /** Every row that is the same as this one, or as one that is. */
  const joined = (key, seen = new Set([key])) => (same.get(key) ?? []).filter((row) => !seen.has(row.key)).flatMap((row) => [row, ...joined(row.key, seen.add(row.key))]);
  const out = { due: [], untold: [], lost: [] };
  for (const row of rows.filter((each) => WAITING.includes(each.outcome))) {
    const known = idsIn(row.ledTo).map(stands).filter(Boolean);
    if (!known.length) out.untold.push(row);
    else if (known.some((each) => each.missing)) out.lost.push(row);
    else if (known.every((each) => each.done)) out.due.push({ ...row, why: known.map((each) => each.says), too: joined(row.key) });
  }
  return out;
}

// Which of the board's comments one `wf board feedback` shows: the stories
// and areas `--story` and `--area` name, and with `--again` those already
// handled there. It counts what it leaves out, so a narrow run never reads
// as "nothing new" (docs/features/board-sync.md).
//
// The board is read whole and narrowed here, not at monday: a guest can edit
// the Area column, a work item has none, and a thread sits on one item, so a
// story or an area always takes whole threads.

import { idKinds, kindIn } from "../../docs/lib/ids/ids.mjs";
import { areaOf } from "../../docs/lib/stories.mjs";

const VALUED = { "--story": "stories", "--area": "areas" };
const SWITCHES = { "--json": "json", "--brief": "brief", "--again": "again" };

/** `wf board feedback`'s arguments as { json, brief, again, stories, areas }, or null when they do not fit its usage. */
export function feedbackArgs(args) {
  const out = { json: false, brief: false, again: false, stories: [], areas: [] };
  for (let i = 0; i < args.length; i += 1) {
    if (Object.hasOwn(SWITCHES, args[i])) out[SWITCHES[args[i]]] = true;
    else if (Object.hasOwn(VALUED, args[i]) && args[i + 1] && !args[i + 1].startsWith("--")) out[VALUED[args[i]]].push(args[(i += 1)]);
    else return null;
  }
  return out.json && out.brief ? null : out;
}

/** The area an item's ID belongs to, a story's or a work item's, by its prefix, or null. */
const areaOfKey = (config, key, kind) => areaOf(config, kind === "work" ? key.slice("W-".length) : key);

/**
 * The scope the arguments ask for, checked against the config before the
 * board is read: { stories, areas, again }, each story ID in upper case and
 * each area by its id. Throws for an ID of another shape, an area the config
 * lacks, and `--again` with no story or area, which would list the whole board.
 */
export function scopeOf(config, { stories, areas, again }) {
  const kindOf = kindIn(idKinds(config));
  const scope = {
    stories: [...new Set(stories.map((id) => id.toUpperCase()))],
    areas: [...new Set(areas.map((name) => {
      const area = config.areas.find((each) => [each.id, each.prefix].some((word) => word?.toLowerCase() === name.toLowerCase()));
      if (!area) throw new Error(`no area ${JSON.stringify(name)} in the config; the areas are ${config.areas.map((each) => each.id).join(", ") || "none"}`);
      return area.id;
    }))],
    again,
  };
  for (const id of scope.stories) if (!["story", "work"].includes(kindOf(id))) throw new Error(`${JSON.stringify(id)} is not a story or work item ID of this project, such as APP-01 or W-APP-07`);
  if (again && !scope.stories.length && !scope.areas.length) throw new Error("--again lists what was already handled, so name where: --story <ID> or --area <id>");
  return scope;
}

/** The most handled comments one run lists over several stories: as many as the blind reader reads at once and a person can go through. */
export const HANDLED_MAX = 50;

/** The scope as words for a line: "APP-01, billing", or "" for the whole board. */
export const scopeWords = ({ stories, areas }) => [...stories, ...areas].join(", ");

/**
 * The feedback in one scope, from `feedback()`'s whole: { pending, edited,
 * handled, scope, areas, outside, handledHere, skipped }. `handled` is filled
 * only with `again`; `areas` counts what waits in each area of the board, and
 * `outside` what this scope leaves out. `keys` is every synced item's ID on
 * the board: a story or an area with no item there throws, never reads as nothing new,
 * and so does `again` over more than HANDLED_MAX comments, which names the stories to take one by one.
 */
export function inScope(config, found, keys, scope) {
  const kindOf = kindIn(idKinds(config));
  const areaIds = new Map(keys.map((key) => [key, areaOfKey(config, key, kindOf(key))?.id ?? null]));
  for (const id of scope.stories) if (!areaIds.has(id)) throw new Error(`${id} has no item on the board, so there is no feedback to read on it`);
  const onBoard = new Set(areaIds.values());
  for (const id of scope.areas) if (!onBoard.has(id)) throw new Error(`area ${id} has no item on the board, so there is no feedback to read on it`);
  const whole = !scope.stories.length && !scope.areas.length;
  const here = (entry) => whole || scope.stories.includes(entry.story) || scope.areas.includes(areaIds.get(entry.story));
  const pending = found.pending.filter(here);
  const edited = found.edited.filter(here);
  const handled = found.handled.filter(here);
  const byStory = new Map();
  for (const { story } of handled) byStory.set(story, (byStory.get(story) ?? 0) + 1);
  if (scope.again && handled.length > HANDLED_MAX && byStory.size > 1)
    throw new Error(`${handled.length} comments are handled there, more than the ${HANDLED_MAX} one run lists; name fewer stories with --story: ${[...byStory].map(([story, count]) => `${story} (${count})`).join(", ")}`);
  const areas = {};
  for (const [name, list] of [["new", found.pending], ["edited", found.edited]])
    for (const entry of list) {
      const count = (areas[areaIds.get(entry.story) ?? "none"] ??= { new: 0, edited: 0 });
      count[name] += 1;
    }
  return {
    scope,
    pending,
    edited,
    handled: scope.again ? handled : [],
    handledHere: handled.length,
    areas,
    outside: { new: found.pending.length - pending.length, edited: found.edited.length - edited.length },
    skipped: found.skipped,
  };
}

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** What a run left out, as lines for a person: outside the scope, handled already, and the comments no run reads. */
export function leftOutLines({ scope, outside, handledHere, skipped }) {
  const out = [];
  const where = scopeWords(scope);
  if (outside.new || outside.edited) out.push(`Outside ${where}: ${outside.new} new and ${outside.edited} edited.`);
  if (where && !scope.again && handledHere) out.push(`${plural(handledHere, "comment")} here handled already; --again lists ${handledHere === 1 ? "it" : "them"}.`);
  if (skipped.noId) out.push(`${plural(skipped.noId, "comment")} not read, on items with no Story ID or Work ID of this project.`);
  if (skipped.team) out.push(`${plural(skipped.team, "team comment")} not read, since none starts with the bot's name or is by a person board.readFrom lists.`);
  if (skipped.full.length) out.push(`${skipped.full.join(", ")}: monday gave its newest 100 comments, so an older one may be missing.`);
  return out;
}

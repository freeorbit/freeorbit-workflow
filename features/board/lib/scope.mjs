// Which of the board's comments one `wf board feedback` or `read` shows: the
// stories, areas, clients, and days its flags name, and with `--again` those
// already handled there. It counts what it leaves out, so a narrow run never reads
// as "nothing new" (docs/features/board-sync.md).
//
// The board is read whole and narrowed here, not at monday: a guest can edit
// the Area column, a work item has none, and a thread sits on one item, so a
// story or an area always takes whole threads. A client or a day can split one, which
// the feedback log makes safe: each comment has a row of its own there.

import { idKinds, kindIn } from "../../docs/lib/ids/ids.mjs";
import { areaOf } from "../../docs/lib/stories.mjs";
import { clientLabels } from "./clients.mjs";

const VALUED = { "--story": "stories", "--area": "areas", "--from": "from", "--since": "since" };
const SWITCHES = { "--json": "json", "--brief": "brief", "--again": "again" };

/** Arguments as the flags `valued` names, each with a value and as often as needed, and `switches`, each alone; null when they do not fit. */
export function takeFlags(args, valued, switches = {}) {
  const out = { ...Object.fromEntries(Object.values(switches).map((name) => [name, false])), ...Object.fromEntries(Object.values(valued).map((name) => [name, []])) };
  for (let i = 0; i < args.length; i += 1) {
    if (Object.hasOwn(switches, args[i])) out[switches[args[i]]] = true;
    else if (Object.hasOwn(valued, args[i]) && args[i + 1] && !args[i + 1].startsWith("--")) out[valued[args[i]]].push(args[(i += 1)]);
    else return null;
  }
  return out;
}

/** `wf board feedback`'s arguments as { json, brief, again, stories, areas, from, since }, or null when they do not fit its usage. */
export function feedbackArgs(args) {
  const out = takeFlags(args, VALUED, SWITCHES);
  return out && !(out.json && out.brief) ? out : null;
}

/** `wf board read`'s arguments: feedback's, with no form to print in. */
export const readArgs = (args) => takeFlags(args, VALUED, { "--again": "again" });

/** The area an item's ID belongs to, a story's or a work item's, by its prefix, or null. */
export const areaOfKey = (config, key) => areaOf(config, kindIn(idKinds(config))(key) === "work" ? key.slice("W-".length) : key);

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The scope the arguments ask for, checked against the config before the
 * board is read: { stories, areas, from, since, again }, each story ID in
 * upper case, each area by its id, and `from` client labels, "client" for
 * any client, or "team". Throws for a name the config lacks, a day that is
 * none, and `--again` alone, which would list the whole board.
 */
export function scopeOf(config, { stories, areas, from = [], since = [], again }) {
  const kindOf = kindIn(idKinds(config));
  const labels = clientLabels(config);
  const scope = {
    stories: [...new Set(stories.map((id) => id.toUpperCase()))],
    areas: [...new Set(areas.map((name) => {
      const area = config.areas.find((each) => [each.id, each.prefix].some((word) => word?.toLowerCase() === name.toLowerCase()));
      if (!area) throw new Error(`no area ${JSON.stringify(name)} in the config; the areas are ${config.areas.map((each) => each.id).join(", ") || "none"}`);
      return area.id;
    }))],
    from: [...new Set(from.map((name) => name.toLowerCase()))],
    since: since.at(-1) ?? "",
    again,
  };
  for (const id of scope.stories) if (!["story", "work"].includes(kindOf(id))) throw new Error(`${JSON.stringify(id)} is not a story or work item ID of this project, such as APP-01 or W-APP-07`);
  for (const name of scope.from) if (!["client", "team", ...labels].includes(name)) throw new Error(`${JSON.stringify(name)} is no client in board.clients; --from takes ${[...labels, "client", "team"].join(", ")}`);
  if (since.length > 1 || (scope.since && (!DAY.test(scope.since) || Number.isNaN(Date.parse(scope.since)) || new Date(scope.since).toISOString().slice(0, 10) !== scope.since))) throw new Error("--since takes one day, such as 2026-12-01");
  if (again && !scopeWords(scope)) throw new Error("--again lists what was already handled, so say which: --story <ID>, --area <id>, --from <client>, or --since <day>");
  return scope;
}

/** The most handled comments one run lists over several stories: as many as the blind reader reads at once and a person can go through. */
export const HANDLED_MAX = 50;

/** The scope as words for a line: "APP-01, billing", or "" for the whole board. */
export const scopeWords = ({ stories, areas, from, since }) => [...stories, ...areas, ...from.map((name) => `from ${name}`), ...(since ? [`since ${since}`] : [])].join(", ");

/**
 * The feedback in one scope, from `feedback()`'s whole: { pending, edited,
 * handled, scope, areas, clients, unrecorded, outside, handledHere, skipped }.
 * `handled` is filled only with `again`; `areas` and `clients` count what
 * waits on the whole board, `unrecorded` the answered comments with no row in
 * the log, by story, and `outside` what this scope leaves out. `keys` is every synced item's ID on
 * the board: a story or an area with no item there throws, never reads as nothing new,
 * and so does `again` over more than HANDLED_MAX comments, which names the stories to take one by one.
 */
export function inScope(config, found, keys, scope) {
  const areaIds = new Map(keys.map((key) => [key, areaOfKey(config, key)?.id ?? null]));
  for (const id of scope.stories) if (!areaIds.has(id)) throw new Error(`${id} has no item on the board, so there is no feedback to read on it`);
  const onBoard = new Set(areaIds.values());
  for (const id of scope.areas) if (!onBoard.has(id)) throw new Error(`area ${id} has no item on the board, so there is no feedback to read on it`);
  const anywhere = !scope.stories.length && !scope.areas.length;
  const here = (entry) =>
    (anywhere || scope.stories.includes(entry.story) || scope.areas.includes(areaIds.get(entry.story))) &&
    (!scope.from.length || scope.from.includes(entry.from) || scope.from.includes(entry.client)) &&
    (!scope.since || entry.version.slice(0, 10) >= scope.since);
  const pending = found.pending.filter(here);
  const edited = found.edited.filter(here);
  const handled = found.handled.filter(here);
  const byStory = new Map();
  for (const { story } of handled) byStory.set(story, (byStory.get(story) ?? 0) + 1);
  if (scope.again && handled.length > HANDLED_MAX && byStory.size > 1)
    throw new Error(`${handled.length} comments are handled there, more than the ${HANDLED_MAX} one run lists; name fewer stories with --story: ${[...byStory].map(([story, count]) => `${story} (${count})`).join(", ")}`);
  const areas = {};
  const clients = {};
  for (const [name, list] of [["new", found.pending], ["edited", found.edited]])
    for (const entry of list) {
      (areas[areaIds.get(entry.story) ?? "none"] ??= { new: 0, edited: 0 })[name] += 1;
      (clients[entry.client ?? entry.from] ??= { new: 0, edited: 0 })[name] += 1;
    }
  return {
    scope,
    pending,
    edited,
    handled: scope.again ? handled : [],
    handledHere: handled.length,
    areas,
    clients,
    // Answered, with no row here: another branch may hold it, or nobody logged it.
    unrecorded: Object.fromEntries([...Map.groupBy(handled.filter((entry) => entry.unrecorded), (entry) => entry.story)].map(([story, list]) => [story, list.length])),
    outside: { new: found.pending.length - pending.length, edited: found.edited.length - edited.length },
    skipped: found.skipped,
  };
}

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** What a run left out, as lines for a person: outside the scope, handled already, and the comments no run reads. */
export function leftOutLines({ scope, outside, handledHere, unrecorded, skipped }) {
  const out = [];
  const where = scopeWords(scope);
  if (outside.new || outside.edited) out.push(`Outside ${where}: ${outside.new} new and ${outside.edited} edited.`);
  if (where && !scope.again && handledHere) out.push(`${plural(handledHere, "comment")} here handled already; --again lists ${handledHere === 1 ? "it" : "them"}.`);
  const unlogged = Object.entries(unrecorded);
  if (unlogged.length) out.push(`Answered, with no row in this branch's feedback log: ${unlogged.map(([story, count]) => `${story} (${count})`).join(", ")}. Another branch may hold them; --again --story reads them.`);
  if (skipped.noId) out.push(`${plural(skipped.noId, "comment")} not read, on items with no Story ID or Work ID of this project.`);
  if (skipped.team) out.push(`${plural(skipped.team, "team comment")} not read, since none starts with the bot's name or is by a person board.clients or board.readFrom lists.`);
  if (skipped.full.length) out.push(`${skipped.full.join(", ")}: monday gave its newest 100 comments, so an older one may be missing.`);
  return out;
}

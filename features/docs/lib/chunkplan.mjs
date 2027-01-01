// A chunk's plans and runbooks: the docs for its work that is not a story, or the reason it needs no plan. The chunk's note,
// or its row's Detail, names them in `Plan:` and `Runbook:` lines, as many as it has; and a doc named after the chunk is its
// plan when its first line is `# <Title>: plan`, and its runbook when it says it is one. A plan agreed on an ask page is the
// decisions it was logged as, so a `Plan:` line may name those.
// `wf ready` and `wf done` ask here by tracks.plan, and `wf plan`, `wf evidence`, and doc:check read the same plan.

import { posix } from "node:path";

import { escapeRe, prefixesOf } from "./ids/ids.mjs";
import { chunkId, laneOf } from "./lanes.mjs";
import { decisionFiles, loggedDecisions } from "./logs/decisions.mjs";
import { namedAfter, plainLines, recordDocs } from "./logs/records.mjs";
import { listedPlans, planTitle, readPlan } from "./plan.mjs";
import { chunkRows, findChunk, lanesIn } from "./shape.mjs";
import { projectStories } from "./stories.mjs";
import { cellsOf } from "./table.mjs";

// The colon may stand before the bold ends or after it: **Plan:** and **Plan**: both.
const WORD = "\\**(Plan|Runbook)s?(?::\\**|\\*+:)";
const SAID = new RegExp(`^(\\s*)([-*•]\\s*)?${WORD}\\s*([^\\s*].*)$`);
// The word alone, its docs in the bullets under it.
const LIST = new RegExp(`^(\\s*)([-*•]\\s*)?${WORD}\\s*$`);
const NONE = /^none\b/i;
// What parts "none" from its reason, and words after it that give none.
const BETWEEN = /^[\s,;:.–—-]+/;
const NEEDED = /^(?:is )?(?:needed|required)\b/i;
const NO_REASON = /^(?:|<.*>|(?:not )?yet|so far|for now|tbd|todo)\.?$/i;
const A_DECISION = /\bD-[A-Z]+-\d{3,}\b/;
// A decision's ID, and the last of a run of them: D-APP-012 to D-APP-015, or to 015. A day after a dash is no end.
const DECIDED = /\bD-([A-Z]+)-(\d{3,})\b(?:\s*(?:to|through|until|\.{2,3}|[-–—])\s*D-([A-Z]+)-(\d{3,})\b|(?:\s+(?:to|through|until)\s+|[-–—])(\d{3,})\b(?!-))?/g;
// What may stand before a decision that is a line's plan, from the line's start, the doc, or the decision before it. After any
// other words, as in "TBD, see D-APP-012" or "D-APP-012, not D-APP-013", it is only mentioned.
const AGREED = /^[\s,;&(]*(?:and )?(?:(?:as )?(?:agreed|approved|decided|logged)(?:,?(?: on)? (?:(?:an|the) ask page|\d{4}-\d{2}-\d{2}))*(?: (?:in|as|by)|[,:])? |see )?(?:the )?(?:decisions?:? )?$/i;
// A bullet that starts with a decision, in a link, in backticks, or in bold.
const ONE_MORE = /^[[`*]*D-[A-Z]+-\d{3,}\b/;
// The most a line that names docs holds; past it nothing is read, so a crafted one cannot stall a check.
const MOST = 2000;

/** The folder of the areas' chunk notes, beside the build order. */
const notesFolder = (config) => `${posix.join(posix.dirname(config.buildOrder.file), "build-order")}/`;

/** Why a line that starts with "none" says so, or "" when it does not say. */
function reasonIn(said) {
  const rest = said.replace(NONE, "").replace(BETWEEN, "").replace(NEEDED, "").replace(BETWEEN, "").trim();
  return NO_REASON.test(rest) ? "" : rest;
}

/** A row's cell in its pieces: its bullets, and a `Plan:` or `Runbook:` after the end of a sentence or a comma. */
export const cellPieces = (cell) => cell.split(/<br\s*\/?>|(?<=[.;,])\s+(?=\**(?:Plan|Runbook)s?(?::|\*+:))/i);

/** A `Plan:` or `Runbook:` line taken apart: { word, said, from }, or null. */
const sayingOf = (text, from) => {
  const [, , , word, said] = text.match(SAID) ?? [];
  return word ? { word, said: said.trim(), from } : null;
};

/** The words of the last doc or decision a list named, or "". */
const lastSaid = (list) => list.last?.said ?? "";

/** What one note's lines say of plans and runbooks: on the word's own line, on where that line wraps, and in the bullets under it. */
function sayingsIn(lines, from) {
  const out = [];
  // The word whose docs the next lines may go on naming: `alone` with nothing after it, and its indent, -1 when it is no bullet.
  let list = null;
  for (const line of lines) {
    const alone = line.match(LIST);
    const start = alone ?? line.match(SAID);
    if (start) {
      list = { word: start[3], alone: Boolean(alone), indent: start[2] ? start[1].length : -1, last: null };
      const saying = sayingOf(line, from);
      if (saying) out.push((list.last = saying));
      continue;
    }
    if (!line.trim()) {
      // What follows a line that said something is the note's own; the bullets of a word alone may stand apart from it.
      if (list?.alone) list.last = null;
      else list = null;
      continue;
    }
    const item = line.match(/^(\s*)[-*•]\s+(\S.*)$/);
    if (list && item && item[1].length > list.indent && (list.alone || list.indent >= 0)) {
      // Under a bullet that says something, only one deeper that names a doc is one more, or a decision under a decision.
      if (list.alone || /\.md\b/.test(item[2]) || (ONE_MORE.test(item[2]) && ONE_MORE.test(lastSaid(list)))) out.push((list.last = { word: list.word, said: item[2].trim(), from }));
    } else if (list?.last && !item && (/^\s/.test(line) || /(?:,|&|\band)$/.test(list.last.said))) {
      if (list.last.said.length <= MOST) list.last.said += ` ${line.trim()}`;
    }
    else list = null;
  }
  return out;
}

const kept = new WeakMap();

/**
 * What every chunk's `### <chunk>` notes and rows say of its plans and runbooks, in one pass, kept for the context: a Map of
 * chunk ID to { said, notes }, `notes` the files with a note of it, since a chunk of two areas may have two.
 */
function sayings(context) {
  if (kept.has(context)) return kept.get(context);
  const { config, tracked, files } = context;
  const all = new Map();
  const of = (id) => all.get(id) ?? all.set(id, { said: [], notes: [] }).get(id);
  for (const path of tracked.filter((each) => each.startsWith(notesFolder(config)) && each.endsWith(".md"))) {
    let id = "";
    let lines = [];
    const close = () => {
      if (id) of(id).said.push(...sayingsIn(lines, path));
      lines = [];
    };
    for (const line of plainLines(files(path))) {
      const heading = line.text.match(/^(#{1,6})\s+(\S.*)$/);
      // A heading below the note's own, `####`, is still the note's.
      if (heading && heading[1].length <= 3) {
        close();
        id = heading[1].length === 3 ? chunkId(heading[2].split(":")[0]) : "";
        if (id) of(id).notes.push(path);
      } else lines.push(line.text);
    }
    close();
  }
  for (const path of [config.buildOrder.file, config.buildOrder.done].filter((each) => tracked.includes(each)))
    for (const line of files(path).split("\n").filter((each) => each.startsWith("|") && /Plans?:|Runbooks?:/.test(each)))
      of(chunkId(cellsOf(line)[0])).said.push(...cellsOf(line).flatMap((cell) => cellPieces(cell)).map((piece) => sayingOf(piece, path)).filter((each) => each !== null));
  kept.set(context, all);
  return all;
}

/** The doc a target names, from the file it is in, the docs folder, or the project's root; null when none of them has it. */
function docAt({ config, tracked }, target, from) {
  let path = target.replace(/#.*$/, "").trim();
  try {
    path = decodeURI(path);
  } catch {
    // A name with a bare % is that name.
  }
  const places = [posix.dirname(from), posix.dirname(config.docs.index), "."];
  return places.map((folder) => posix.normalize(posix.join(folder, path))).find((each) => each.endsWith(".md") && tracked.includes(each)) ?? null;
}

/** Whether a path is one of the decisions log's files. */
const inDecisions = (config, path) => decisionFiles(config).some((file) => path === file.path || path === file.closed);

/** The docs a line names, one or several, as links, as paths, or both: { docs, wrong }, `wrong` what it names that is none. */
function docsNamed(context, said, from) {
  if (said.length > MOST) return { docs: [], wrong: [said] };
  const docs = [];
  const wrong = [];
  const LINK = /\[[^\]]*\]\(<?([^)>]+)>?\)/g;
  // A web address beside a doc says where it was agreed, and is no doc itself.
  const links = [...said.matchAll(LINK)].map((match) => match[1]).filter((target) => !/^[a-z]+:/i.test(target));
  for (const target of links) {
    const doc = docAt(context, target, from);
    if (doc) docs.push(doc);
    else wrong.push(target);
  }
  for (const piece of said.replace(LINK, ",").replace(/[`<>]/g, "").split(/[,;]|\s(?:and|&)\s/)) {
    if (!piece.includes(".md")) continue;
    // A name may hold a space, so the whole piece is tried before the word that ends in .md.
    const whole = piece.slice(0, piece.lastIndexOf(".md") + 3).trim();
    const word = whole.split(/\s/).at(-1);
    const doc = docAt(context, whole, from) ?? docAt(context, word, from);
    if (doc) docs.push(doc);
    else wrong.push(word);
  }
  return { docs, wrong: docs.length || wrong.length ? wrong : [said] };
}

/** The logged decisions that are a line's plan, one by one or as the first to the last of a run: { ids, wrong, mentioned }, `wrong` each it names that is not in the log, `mentioned` the first decision in it, whether or not it is its plan. */
function decisionsNamed(context, said) {
  const ids = new Set();
  const wrong = [];
  if (said.length > MOST) return { ids: [], wrong, mentioned: "" };
  // A link is its words, or the ID it leads to when they hold none, and one to a doc is nothing here, as its path is.
  const text = said
    .replace(/\[([^\]]*)\]\(<?([^)>]+)>?\)/g, (_, words, target) => (A_DECISION.test(words) ? words : target.match(A_DECISION)?.[0] ?? (/\.md(?:#|$)/.test(target) ? "" : words)))
    .replace(/[`*]/g, "")
    .replace(/[^\s,;]+\.md\b(?:#[^\s,;]*)?/g, "");
  const all = A_DECISION.test(text) ? loggedDecisions(context) : new Map();
  let end = 0;
  for (const match of text.matchAll(DECIDED)) {
    const [whole, prefix, first, lastPrefix, lastId, lastNumber] = match;
    if (!AGREED.test(text.slice(end, match.index))) break;
    end = match.index + whole.length;
    const last = lastId ?? lastNumber;
    const of = lastPrefix ?? prefix;
    for (const id of [`D-${prefix}-${first}`, ...(last ? [`D-${of}-${last}`] : [])]) {
      if (all.has(id)) ids.add(id);
      else wrong.push(id);
    }
    // Of a run, each that is there: a number between may be another branch's, or never used.
    if (last && prefix === of) for (const id of all.keys()) {
      const [, series, number] = id.split("-");
      if (series === prefix && Number(number) > Number(first) && Number(number) < Number(last)) ids.add(id);
    }
  }
  return { ids: [...ids].sort((x, y) => x.localeCompare(y, "en", { numeric: true })), wrong, mentioned: text.match(A_DECISION)?.[0] ?? "" };
}

/** Where a chunk's plan goes: `plans/` in its area's folder, or docs/plans for a chunk of no area, or of several. A plan kept elsewhere is found all the same. */
export function plansFolder({ config, tracked, files }, chunk) {
  const texts = [config.buildOrder.file, config.buildOrder.done].filter((path) => tracked.includes(path)).map((path) => files(path));
  const named = (findChunk(texts, chunk) ?? findChunk(texts, lanesIn(texts, chunk)[0]))?.area ?? "";
  const id = named.replace(/^\[([^\]]+)\]\([^)]*\)$/, "$1").trim().toLowerCase();
  const area = config.areas.find((each) => each.id.toLowerCase() === id);
  return `${area?.docs ? area.docs.replace(/\/+$/, "") : "docs"}/plans/`;
}

/** The first line of the kit's template, its title not filled in yet. */
const unfilled = (text) => /^<.*>$/.test(planTitle(text));

/**
 * A chunk's plans and runbooks, as { plans, decisions, runbooks, reason, wrong, wrongRunbooks, near, place }. `plans`: each doc its `Plan:` lines name,
 * then those named after it, since a chunk may have several. `decisions`: the logged ones its `Plan:` lines name, when it was agreed
 * in those. `runbooks`: each its `Runbook:` lines name, then the other docs
 * named after it that are runbooks. `reason`: why it needs no plan, or "". `wrong`: what a `Plan:` line says that is neither, or a plan
 * that is still the template; `wrongRunbooks`: what a `Runbook:` line names that is no doc. `near`: the docs named after it that are no plan. `place`: where its lines go, in words. A lane
 * with no `Plan:` line of its own has its chunk's, and so with `Runbook:`.
 */
export function chunkPlan(context, chunk) {
  const base = laneOf(chunk)?.base;
  const docs = recordDocs(context).filter(namedAfter(chunk, context.config.lanes.names));
  const titled = docs.filter((path) => planTitle(context.files(path)));
  const near = docs.filter((path) => !titled.includes(path));
  const all = sayings(context);
  const own = all.get(chunk) ?? { said: [], notes: [] };
  const place = own.notes[0] ? `under ### ${chunk} in ${own.notes[0]}` : `in a note, ### ${chunk}, in its area's file under ${notesFolder(context.config)}, or in its row's Detail`;
  const found = { plans: [], decisions: [], runbooks: [], reason: "", wrong: [], wrongRunbooks: [], near, place };
  const linesOf = (word) => {
    const mine = own.said.filter((each) => each.word === word);
    return mine.length ? mine : ((base && all.get(base)?.said) || []).filter((each) => each.word === word);
  };
  for (const { word, said, from } of [...linesOf("Plan"), ...linesOf("Runbook")]) {
    const none = said.length <= MOST && NONE.test(said);
    if (none && word === "Runbook") continue;
    if (none) {
      const reason = reasonIn(said);
      if (reason) found.reason ||= reason;
      else found.wrong.push(`${from} says "Plan: none" and not why`);
    } else {
      const { docs, wrong: others } = docsNamed(context, said, from);
      const agreed = word === "Plan" ? decisionsNamed(context, said) : { ids: [], wrong: [], mentioned: "" };
      // The decisions log is no plan doc: what a link to it says is the decision.
      const named = word === "Plan" ? docs.filter((path) => !inDecisions(context.config, path)) : docs;
      found.decisions.push(...agreed.ids);
      // Beside a doc, doc:check says when a decision is not in the log, and one only mentioned is the line's own words.
      if (!named.length) {
        for (const id of agreed.wrong) found.wrong.push(`${from} names ${id} in its plan, which is not in the decisions log`);
        if (agreed.mentioned && !agreed.ids.length && !agreed.wrong.length) found.wrong.push(`${from} mentions ${agreed.mentioned} in its plan, after other words: if the plan was agreed in it, start with it, as "Plan: ${agreed.mentioned}"`);
        if (docs.length && !agreed.mentioned) found.wrong.push(`${from} names the decisions log as its plan, and not which decision: write its ID, such as D-APP-012`);
      }
      // A line with a decision and no doc is judged by the decision; a doc it names that is not there is still said.
      const wrong = agreed.mentioned ? others.filter((each) => each !== said) : others;
      found[word === "Plan" ? "plans" : "runbooks"].push(...named);
      for (const each of wrong) found[word === "Plan" ? "wrong" : "wrongRunbooks"].push(`${from} names "${each.slice(0, 80)}" as its ${word.toLowerCase()}, which is no Markdown doc of this project`);
    }
  }
  const every = [...new Set([...found.plans, ...titled])];
  const plans = every.filter((path) => !unfilled(context.files(path)));
  for (const path of every.filter((each) => !plans.includes(each))) found.wrong.push(`${path} is still the plan template, its title and steps not filled in`);
  const runbooks = [...new Set([...found.runbooks, ...near.filter((path) => isRunbook(path, context.files(path)))])].filter((path) => !every.includes(path));
  return { ...found, plans, decisions: [...new Set(found.decisions)], runbooks };
}

/** Whether a plan or a runbook is another chunk's too: named in that chunk's lines, or after both, as ch-12-13-move.md is; a version or a day in its name is no chunk. */
export function isShared(context, path, chunk) {
  const { config, tracked, files } = context;
  const base = (id) => laneOf(id)?.base ?? id;
  const letters = chunk.match(/^[A-Z]+-/)?.[0];
  const run = letters && posix.basename(path).match(new RegExp(`(?:^|[_-])${escapeRe(letters)}((?:\\d{1,3}[a-z]?-){1,5}\\d{1,3}[a-z]?)(?![a-z0-9])`, "i"))?.[1];
  if (run) {
    const known = new Set([config.buildOrder.file, config.buildOrder.done].filter((each) => tracked.includes(each)).flatMap((each) => chunkRows(files(each)).map((row) => base(chunkId(row.chunk)))));
    if (run.split("-").map((number) => `${letters}${number}`).some((id) => id !== base(chunk) && known.has(id))) return true;
  }
  return [...sayings(context)].some(([id, { said }]) => base(id) !== base(chunk) && said.some((each) => docsNamed(context, each.said, each.from).docs.includes(path)));
}

/** Whether a doc is a runbook, by its path or its first line. */
export const isRunbook = (path, text) => /run[ -]?(?:book|sheet)/i.test(`${path} ${String(text).trimStart().split("\n")[0]}`);

const live = new WeakMap();

/** The IDs of the stories still promised, kept for the context, since doc:check reads a plan for each open chunk. */
function liveStories(context) {
  if (!live.has(context)) live.set(context, new Set(projectStories(context).filter((story) => !story.removed).map((story) => story.id)));
  return live.get(context);
}

/**
 * A plan doc read for its steps, wherever it is listed, as { title, phases, steps, problems }: the area its IDs are of is the
 * one its first step names. A doc with no `## Phase` heading, such as a runbook, has no steps, and no problems.
 */
export function readPlanDoc(context, path) {
  const text = context.files(path);
  const title = planTitle(text);
  if (!/^## Phase\b/im.test(text)) return { title, phases: [], steps: [], problems: [] };
  const prefixes = prefixesOf(context.config);
  const named = text.match(/^\|\s*W-([A-Z][A-Z0-9]*)-\d{2,}\s*\|/m)?.[1];
  const listed = listedPlans(context.config).find((each) => each.path === path);
  const prefix = context.config.areas.find((area) => area.id === listed?.areaId)?.prefix ?? named ?? prefixes[0] ?? "APP";
  const stories = liveStories(context);
  const { phases, problems } = readPlan(text, { path, prefix, key: listed?.key ?? null, prefixes, stories });
  const unknown = named && !prefixes.includes(named) ? [`${path}: its step IDs start W-${named}, and no area in the config has the prefix ${named}, so wf id finds none of them`] : [];
  return { title, phases, steps: phases.flatMap((phase) => phase.steps), problems: [...unknown, ...problems] };
}

/** What doc:check warns of in the plans of the chunks still open: a `Plan:` line that names nothing, and the shape of one board.workItems.plans does not list, which it holds itself. */
export function chunkPlanWarnings(context) {
  const { config, tracked, files } = context;
  if (config.tracks.plan === "off" || !tracked.includes(config.buildOrder.file)) return [];
  const listed = new Set(listedPlans(config).map((each) => each.path));
  const out = new Set();
  for (const id of new Set(chunkRows(files(config.buildOrder.file)).map((row) => chunkId(row.chunk)))) {
    const { plans, wrong, wrongRunbooks } = chunkPlan(context, id);
    for (const why of [...wrong, ...wrongRunbooks]) out.add(`${id}: ${why}`);
    for (const path of plans.filter((each) => !listed.has(each) && planTitle(files(each)))) for (const why of readPlanDoc(context, path).problems) out.add(why);
  }
  return [...out];
}

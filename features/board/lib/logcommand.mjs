// `wf board log`: the feedback log listed, points added to it from the
// checked drafts, and a row's outcome set. The text of a row comes from the
// drafts' file, never from the command line, so a reader's words never pass
// through a shell. A question is added to the open questions log with its row.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { below, realWithin } from "../../../shared/files.mjs";
import { lf } from "../../config/lib/config.mjs";
import { findChunk, readBuildOrder } from "../../docs/lib/shape.mjs";
import { idBatch, want } from "../../docs/lib/ids/reserve.mjs";
import { addQuestion, nextNumber } from "../../docs/lib/logs/questions.mjs";
import { words } from "../../docs/lib/table.mjs";
import { dueRows, finishedIn, plannedProblem } from "./due.mjs";
import { emptyLog, KEY, ledProblem, logRows, MAIL_ID, OUTCOMES, POINT_WORDS, readLog, TYPES, UNFINISHED, withRows } from "./log.mjs";
import { POINTS_FILE, startsAs, textProblem } from "./points.mjs";
import { areaOfKey, scopeOf, takeFlags } from "./scope.mjs";

/** A file's text with Linux's line endings, or null when it is not there; any other fault throws, so a log that cannot be read is never taken for none. */
export function textOr(readText, path) {
  try {
    return lf(readText(path));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

const fromDisk = (path) => readFileSync(path, "utf8");

/** The feedback log's path; throws for one that leads out of the project, by itself or through a link. */
export function logPath({ root, config }) {
  const path = join(root, config.logs.feedback);
  if (!below(root, path) || (existsSync(path) && !realWithin(root, path))) throw new Error("logs.feedback leads out of the project, so it is neither read nor written");
  return path;
}

/** The project's feedback log, read from the disk, since a row counts before it is committed; null while there is none. */
export const loadLog = (context, readText = fromDisk) => readLog(textOr(readText, logPath(context)));

const commaIds = (led) => (/^none:/.test(led) ? led : led.replace(/,\s*/g, ", ")).trim();

/**
 * What to log, from arguments such as `1234567 1234568.2=planned:CH-12
 * 1234568.3:fault 1234568.4=drop`: a Map of comment ID to a Map of its
 * points' own words, { type, outcome, ledTo, drop }. Naming a comment, or any
 * point of it, logs every point it has.
 */
export function addArgs(args) {
  const out = new Map();
  for (const arg of args) {
    const [, id, point, type, outcome, ledTo] = arg.match(/^(\d+|m[0-9a-f]{12})(?:\.(\d+)(?::([a-z]+))?(?:=([a-z]+)(?::(.+))?)?)?$/) ?? [];
    if (!id) throw new Error(`${arg} is not a comment, such as 1234567, or a point with what to change, such as 1234567.2=planned:CH-12, 1234567.2:fault, or 1234567.2=drop`);
    const points = out.get(id) ?? out.set(id, new Map()).get(id);
    if (!point) continue;
    const key = `${id}.${Number(point)}`;
    if (points.has(key)) throw new Error(`${key} is named twice`);
    if (type && (!Object.hasOwn(TYPES, type) || type === "note")) throw new Error(`${key}: ${type} is not a type; one of ${Object.keys(TYPES).filter((each) => each !== "note").join(", ")}`);
    if (outcome && outcome !== "drop" && !Object.hasOwn(OUTCOMES, outcome)) throw new Error(`${key}: ${outcome} is not an outcome; one of ${Object.keys(OUTCOMES).join(", ")}, or drop`);
    points.set(key, { type, outcome: outcome === "drop" ? undefined : outcome, ledTo: ledTo === undefined ? undefined : commaIds(ledTo), drop: outcome === "drop" });
  }
  return out;
}

const CHUNK = /^CH-\d+[a-z0-9-]*$/i;

/** What one point is logged as, from what was given for it, the row it has, and the draft: { type, outcome, ledTo }, `ledTo` null for a question to add. */
function outcomeOf(point, given, held) {
  // A row this draft wrote before, as in a run stopped partway, keeps the type it was given then.
  const type = given.type ?? (held && point.changed === undefined ? held.type : point.type);
  const start = startsAs({ ...point, type, ...(type === point.type ? {} : { same: undefined, answers: undefined }) }, held);
  if (!given.outcome) return { type, ...(start.ledTo === undefined ? { ...start, ledTo: "none" } : start) };
  // Asked already: named again, as when a stopped run is run again, it keeps its question.
  if (given.outcome === "asked" && held?.outcome === "asked" && (given.ledTo === undefined || CHUNK.test(given.ledTo))) return { type, outcome: "asked", ledTo: held.ledTo };
  if (given.ledTo !== undefined) return { type, outcome: given.outcome, ledTo: given.ledTo };
  if (given.outcome === "asked") return { type, outcome: "asked", ledTo: null };
  // What it led to is kept when only the outcome moves on.
  const before = held?.ledTo ?? start.ledTo ?? "none";
  return { type, outcome: given.outcome, ledTo: ledProblem(given.outcome, before) ? "none" : before };
}

/** Whether a row is the note a comment gets when nothing of it is logged: its gist, under the first key. */
const isStandIn = (row, draft) => row.type === "note" && row.text === draft.gist && draft.points.length > 0;

/**
 * One draft's rows, each { row, ask }, `ask` the question to add for a row
 * that gets its Q-ID now, or null. A comment with nothing left to log is a
 * note, so it is on record as read.
 */
function rowsOf(config, draft, own, held) {
  // The note that stands for a comment with nothing logged is no point's row, though it has the first one's key.
  const real = held.filter((row) => !isStandIn(row, draft));
  const drawn = new Set(draft.points.map((point) => point.key));
  // A row no point matched, as when the client took it back, may be given an outcome here too.
  const points = [...draft.points, ...real.filter((row) => !drawn.has(row.key) && own.has(row.key)).map(({ key, type, text, story }) => ({ key, type, text, story, changed: false }))];
  const known = new Set(points.map((point) => point.key));
  const stray = [...own.keys()].find((key) => !known.has(key));
  if (stray) throw new Error(`${stray} is no point of that comment; it has ${[...known].join(", ") || "none"}`);
  const base = { said: draft.said, from: draft.from };
  const said = [config.decisions?.["missing-information"] ?? config.roles[0]].flat()[0];
  // A question for the client is asked on the board, where others would read what one client wrote by email.
  const role = MAIL_ID.test(draft.id) && said === "client" ? config.roles.find((each) => each !== "client") : said;
  const rows = points.flatMap((point) => {
    const given = own.get(point.key) ?? {};
    const before = real.find((row) => row.key === point.key);
    if (given.drop && before) throw new Error(`${point.key} is logged already, so it is not dropped; give it an outcome, such as ${point.key}=declined:none: <why>`);
    if (given.drop) return [];
    let { type, outcome, ledTo } = outcomeOf(point, given, before);
    let ask = null;
    // asked with no Q-ID, or with the chunk it blocks, is a question to add.
    if (outcome === "asked" && (ledTo === null || CHUNK.test(ledTo))) {
      if (type !== "question") throw new Error(`${point.key} is a ${type}, so name its open question: ${point.key}=asked:Q-012, or make it one with ${point.key}:question`);
      const long = words(point.text);
      if (long > config.docs.cellWords) throw new Error(`${point.key} has ${long} words, and a question takes ${config.docs.cellWords}; add it in fewer with npx --no wf question add, its From "${draft.from}", then log ${point.key}=asked:<its Q-ID>`);
      ask = { chunk: ledTo ?? "none", question: point.text, needs: point.needs ?? role, from: draft.from, story: point.story };
      ledTo = null;
    } else {
      const why = ledProblem(outcome, ledTo);
      if (why) throw new Error(`${point.key}: ${why}`);
      if (outcome === "same" && ledTo === point.key) throw new Error(`${point.key} cannot be the same as itself`);
    }
    return [{ row: { ...base, key: point.key, story: before?.story ?? point.story, type, text: point.text, outcome, ledTo }, ask }];
  });
  // A row no point matched was still read with the rest, so it takes the comment's time.
  const rest = held.filter((row) => !rows.some((each) => each.row.key === row.key)).map((row) => ({ row: { ...row, said: draft.said }, ask: null }));
  const all = [...rows, ...rest];
  return all.length ? all : [{ row: { ...base, key: `${draft.id}.1`, story: draft.story, type: "note", text: draft.gist, outcome: "noted", ledTo: "none" }, ask: null }];
}

/** How to read a comment, or an email, again: an email is read from its file, never from the board. */
const readAgain = (id, story) => (MAIL_ID.test(id) ? "npx --no wf board mail <its file> --from <client> --again" : `npx --no wf board read --again${story ? ` --story ${story}` : ""}`);

/** Throws for a row newly planned under work that is all finished (due.mjs plannedProblem). */
function checkPlanned(context, rows, before, readText) {
  const planned = rows.filter((row) => row.outcome === "planned" && !(before.get(row.key)?.outcome === "planned" && before.get(row.key)?.ledTo === row.ledTo));
  if (!planned.length) return;
  const stands = finishedIn(context, (path) => textOr(readText, path));
  for (const row of planned) {
    const why = plannedProblem(row.ledTo, stands);
    if (why) throw new Error(`${row.key}: ${why}`);
  }
}

/** The drafts kept from the last readings, by comment. */
const savedDrafts = ({ root }, readText) => new Map(JSON.parse(textOr(readText, join(root, POINTS_FILE)) ?? "[]").map((draft) => [draft.id, draft]));

/** Throws when a comment's rows are not those its draft was made against: merged in, or changed by hand, since. Rows this draft wrote itself, before a run stopped, are its own. */
function checkHeld(draft, held) {
  const read = new Map(draft.rows.map((row) => [row.key, row.text]));
  const own = new Map(draft.points.map((point) => [point.key, point.text]));
  if (held.every((row) => read.get(row.key) === row.text || own.get(row.key) === row.text || (row.type === "note" && row.text === draft.gist)) && draft.rows.every((row) => held.some((each) => each.key === row.key))) return;
  throw new Error(`${draft.id} has other rows in the log than when it was read; read it again, with ${readAgain(draft.id, draft.story)}`);
}

/** Drafts written to the log, one comment at a time: `named` is each draft with what was given for its points. */
function writeDrafts(context, named, { log, readText, writeFile, now, add = addQuestion, take = null }) {
  const { root, config } = context;
  const path = logPath(context);
  const before = textOr(readText, path);
  const by = Map.groupBy(logRows(before), (row) => row.comment);
  // Everything is worked out before anything is written, so a wrong argument logs nothing.
  const plans = named.map(({ draft, own }) => {
    const held = by.get(draft.id) ?? [];
    checkHeld(draft, held);
    return rowsOf(config, draft, own, held);
  });
  const rows = plans.flat();
  const keys = new Set([...[...by.values()].flat().map((row) => row.key), ...rows.map((each) => each.row.key)]);
  for (const { row } of rows) if (row.outcome === "same" && !keys.has(row.ledTo)) throw new Error(`${row.key} is the same as ${row.ledTo}, which is not logged; log it too, or give ${row.key} an outcome of its own`);
  checkPlanned(context, rows.map((each) => each.row), new Map([...by.values()].flat().map((row) => [row.key, row])), readText);
  const count = rows.filter((each) => each.ask).length;
  const open = textOr(readText, join(root, config.logs.openQuestions));
  if (count && open === null) throw new Error(`there is no ${config.logs.openQuestions} for the questions; npx wf init writes it`);
  // One reservation for every question of the run, since each takes seconds.
  const taken = take ?? idBatch(root, config, () => (count ? [want("question", "Q", { count, next: nextNumber([open, textOr(readText, join(root, config.logs.questionsResolved))]) })] : []));
  const { buildOrder, done } = count ? readBuildOrder(root, config) : { buildOrder: null, done: null };
  // Read again each time: an ID takes seconds to reserve, and another run here may have changed the log by now.
  const put = (changed) => writeFile(path, withRows(textOr(readText, path) ?? emptyLog(now), changed));
  for (const plan of plans) {
    for (const [i, each] of plan.entries()) {
      if (!each.ask) continue;
      const title = each.ask.chunk === "none" ? "" : findChunk([buildOrder, done], each.ask.chunk)?.title ?? "";
      try {
        each.row.ledTo = add(root, config, { ...each.ask, date: now.slice(0, 10), title }, taken);
      } catch (error) {
        throw new Error(`${error.message}. ${each.row.key} and what comes after it are not logged; run the same command again`, { cause: error });
      }
      // Written at once, so this one is not added again, and marked unfinished, so the comment waits until it is logged whole.
      put(plan.slice(0, i + 1).map((one) => ({ ...one.row, said: UNFINISHED })));
    }
    put(plan.map((each) => each.row));
    for (const { row } of plan) log(`logged ${row.key} on ${row.story}: ${row.type}, ${row.outcome}${row.ledTo === "none" ? "" : ` ${row.ledTo}`}`);
  }
  if (before === null && !config.logs.feedback.startsWith(".cache/")) log(`${config.logs.feedback} is new; npx wf docs sync adds it to the docs index.`);
  return 0;
}

/** `wf board log add`: the named comments' points as rows, and each question as an open question. */
export function addToLog(context, args, on) {
  const named = addArgs(args);
  if (!named.size) throw new Error("name the comments to log, by the IDs the drafts were printed with");
  const drafts = savedDrafts(context, on.readText);
  return writeDrafts(context, [...named].map(([id, own]) => {
    const draft = drafts.get(id);
    if (!draft) throw new Error(`${id} has no checked draft here; read it first, with ${MAIL_ID.test(id) ? readAgain(id) : "npx --no wf board read, and --again when it was handled before"}`);
    if (draft.failed) throw new Error(`no draft of ${id} passed its checks; once a person has read it ${MAIL_ID.test(id) ? "in the email" : "on the board"}, log it in their words: npx --no wf board log write ${id} <type> "<what they ask>"`);
    return { draft, own };
  }), on);
}

/** `wf board log write <id> <type> "<what they ask>"`: one more point of a comment, in the words of a person who read it on the board, for one the reader could not draft. */
export function writeToLog(context, args, on) {
  const [id, type, text, ...more] = args;
  if (!/^(?:\d+|m[0-9a-f]{12})$/.test(id ?? "") || !Object.hasOwn(TYPES, type ?? "") || text === undefined || more.length) throw new Error(`wf board log write takes a comment, its type (${Object.keys(TYPES).join(", ")}), and what they ask in quotes`);
  const why = textProblem(text, POINT_WORDS);
  if (why) throw new Error(`what they ask ${why}`);
  if (type === "answer") throw new Error("an answer needs its question; log it as information, then set its Led to with wf board log set");
  const about = savedDrafts(context, on.readText).get(id);
  if (!about) throw new Error(`${id} was not read here; read it first, with ${MAIL_ID.test(id) ? readAgain(id) : "npx --no wf board read"}`);
  const held = logRows(textOr(on.readText, logPath(context)) ?? "").filter((row) => row.comment === id);
  const waiting = about.points.filter((point) => !held.some((row) => row.key === point.key));
  if (waiting.length || held.some((row) => row.said === UNFINISHED)) throw new Error(`${id} has points not logged yet; log them first, with npx --no wf board log add ${id}`);
  const key = `${id}.${Math.max(0, ...held.map((row) => row.point)) + 1}`;
  return writeDrafts(context, [{ draft: { ...about, rows: held, gist: text, points: [{ key, type, text: text.trim(), story: about.story }] }, own: new Map() }], on);
}

/** `wf board log set <key>[,<key>] <outcome> [IDs | "none: why"]`: the outcome of one row or several, once something came of them. */
export function setInLog(context, args, { log, readText, writeFile }) {
  const { config } = context;
  const [named, outcome, ...led] = args;
  const keys = (named ?? "").split(",").filter(Boolean);
  if (!keys.length || !keys.every((key) => KEY.test(key)) || !Object.hasOwn(OUTCOMES, outcome ?? "")) throw new Error(`wf board log set takes a row, such as 1234567.1, or several with commas between, and their outcome: ${Object.keys(OUTCOMES).join(", ")}`);
  const path = logPath(context);
  const text = textOr(readText, path);
  if (text === null) throw new Error(`there is no ${config.logs.feedback} yet`);
  const all = new Map(logRows(text).map((row) => [row.key, row]));
  // Every row is checked before any is changed.
  const changed = keys.map((key) => {
    const row = all.get(key);
    if (!row) throw new Error(`${key} is no row in ${config.logs.feedback}`);
    // What it led to is kept when only the outcome moves on, as planned to done.
    const ledTo = led.length ? commaIds(led.join(" ")) : ledProblem(outcome, row.ledTo) ? "none" : row.ledTo;
    const why = ledProblem(outcome, ledTo);
    if (why) throw new Error(`${key}: ${why}`);
    if (outcome === "same" && (ledTo === key || !all.has(ledTo))) throw new Error(`${key}: ${ledTo} is no other row in the log`);
    return { row, ledTo };
  });
  checkPlanned(context, changed.map(({ row, ledTo }) => ({ ...row, outcome, ledTo })), all, readText);
  writeFile(path, withRows(text, changed.map(({ row, ledTo }) => ({ ...row, outcome, ledTo }))));
  for (const { row, ledTo } of changed) log(`${row.key} on ${row.story}: ${row.outcome} → ${outcome}${ledTo === "none" ? "" : ` ${ledTo}`}`);
  return 0;
}

/** The log's rows that a list's flags take, or null when the flags do not fit. */
function rowsAsked(config, args, rows) {
  const asked = takeFlags(args, { "--story": "stories", "--area": "areas", "--from": "from", "--since": "since", "--type": "types", "--outcome": "outcomes" });
  if (!asked) return null;
  const scope = scopeOf(config, { ...asked, again: false });
  for (const [list, all, what] of [[asked.types, TYPES, "type"], [asked.outcomes, OUTCOMES, "outcome"]]) for (const each of list) if (!Object.hasOwn(all, each)) throw new Error(`${each} is not a ${what}; one of ${Object.keys(all).join(", ")}`);
  const side = (row) => (row.from.startsWith("team") ? "team" : "client");
  const label = (row) => row.from.match(/^client \(([a-z0-9-]+), /)?.[1];
  return rows
    .filter((row) => (!scope.stories.length && !scope.areas.length) || scope.stories.includes(row.story) || scope.areas.includes(areaOfKey(config, row.story)?.id))
    .filter((row) => !scope.from.length || scope.from.some((from) => from === side(row) || from === label(row)))
    .filter((row) => !scope.since || row.said.slice(0, 10) >= scope.since)
    .filter((row) => (!asked.types.length || asked.types.includes(row.type)) && (!asked.outcomes.length || asked.outcomes.includes(row.outcome)));
}

const rowLine = (row) => `  ${row.key} ${row.said.slice(0, 10)} ${row.from}, ${row.type}: ${row.text}`;

/** `wf board log [--story] [--area] [--from] [--since] [--type] [--outcome]`: the rows that match, by story, with a count of each outcome. It reads no board. */
export function listLog(context, args, { log, readText }) {
  const { config } = context;
  const text = textOr(readText, logPath(context));
  const rows = rowsAsked(config, args, logRows(text));
  if (!rows) return null;
  if (text === null) {
    log(`No feedback is logged yet; wf board log add starts ${config.logs.feedback}.`);
    return 0;
  }
  for (const [story, held] of Map.groupBy(rows, (row) => row.story)) {
    log(story);
    for (const row of held) log(`${rowLine(row)} → ${row.outcome}${row.ledTo === "none" ? "" : ` ${row.ledTo}`}`);
  }
  const counts = Object.entries(Object.groupBy(rows, (row) => row.outcome)).map(([outcome, held]) => `${held.length} ${outcome}`);
  log(rows.length ? `${rows.length} in all: ${counts.join(", ")}.` : "No row matches.");
  return 0;
}

/** The rows to close, and those that say nothing of when they are, from the whole log (due.mjs). */
export const dueIn = (context, rows, readText) => dueRows(rows, finishedIn(context, (path) => textOr(readText, path)));

/** `wf board log due`: the requests whose work is finished, or question answered, that nobody has closed, with who else asked. It takes a list's flags. */
export function listDue(context, args, { log, readText }) {
  const all = logRows(textOr(readText, logPath(context)));
  const asked = rowsAsked(context.config, args, all);
  if (!asked) return null;
  const keys = new Set(asked.map((row) => row.key));
  const { due, untold, lost } = dueIn(context, all, readText);
  // One that asked for the same counts too: its client is told as well.
  const mine = due.filter((row) => keys.has(row.key) || row.too.some((each) => keys.has(each.key)));
  for (const [story, held] of Map.groupBy(mine, (row) => row.story)) {
    log(story);
    for (const row of held) {
      log(rowLine(row));
      for (const why of row.why) log(`    ${why}`);
      for (const each of row.too) log(`    asked too: ${each.key} on ${each.story}, ${each.from}`);
    }
  }
  log(mine.length ? `${mine.length} to close: tell who asked, then npx --no wf board log set <key> done, or the outcome its answer gives.` : "Nothing is finished and waiting to be closed.");
  const quiet = untold.filter((row) => keys.has(row.key));
  if (quiet.length) log(`Planned with nothing that says when it is finished, so that is for you to say: ${quiet.map((row) => row.key).join(", ")}.`);
  const gone = lost.filter((row) => keys.has(row.key));
  if (gone.length) log(`Names a story, a chunk, or a question this project does not have: ${gone.map((row) => `${row.key} (${row.ledTo})`).join(", ")}.`);
  return 0;
}

/** `wf board log ...`; resolves to the exit code, or null for the usage. */
export function runLog(context, [sub, ...rest], on) {
  if (sub === "add") return addToLog(context, rest, on);
  if (sub === "due") return listDue(context, rest, on);
  if (sub === "write") return writeToLog(context, rest, on);
  if (sub === "set") return setInLog(context, rest, on);
  return listLog(context, sub === undefined ? [] : [sub, ...rest], on);
}

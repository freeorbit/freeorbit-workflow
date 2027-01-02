// Reads an area's plan doc: the work before and around its stories that is
// not a story, in the shape writing-docs.md#plan-docs gives:
//
//   ## Phase 1. Understand the documents
//
//   Learn what the documents hold before deciding what to build.
//
//   | ID | Step | Who | Status | Leaves behind | Unblocks |
//   | --- | --- | --- | --- | --- | --- |
//   | W-ANL-07 | 1.7 Get four sets of documents | Glen, developer | Waiting on Glen: asked 2026-11-20 | A contract for records | ANL-03 |
//
// Only `## Phase N. Title` sections are read; any other `##` section is the
// team's. The board shows a phase's title and lead, and a step's text, Who,
// and Status, so in a plan a client reads those hold nothing internal: no ID,
// link, backtick, or path. A plan only the team reads is held to its phases
// and its steps, and the rest is written as the work needs. Either is read
// the same way, so a plan put on the board later needs new words at most, and its
// notes after its steps.
// Pure: it knows no file system.

import { relativeInside } from "../../../shared/files.mjs";
import { cellsOf, isSeparator } from "./table.mjs";
import { PLAN_KEY, phaseId, prefixesOf, stepIdPattern, storyPattern } from "./ids/ids.mjs";
import { projectStories } from "./stories.mjs";

/** The status words a step's Status starts with, each with its key in board.workStatuses. */
export const STATUS_WORDS = { Done: "done", Now: "now", Next: "next", Later: "later", Waiting: "waiting" };
const REQUIRED = ["ID", "Step", "Who", "Status"];
const OPTIONAL = ["Leaves behind", "Unblocks"];

const PHASE = /^## Phase (\d+)\. (\S.*)$/;
// Something with the look of an ID: D-ANL-001, Q-027, CH-12, SEC-083, ANL-03, MIN-RAS-0057.
const ID_LIKE = /(?<![A-Za-z0-9_-])[A-Z][A-Z0-9]*(?:-[A-Z][A-Z0-9]*)*-\d+[a-z]?(?![A-Za-z0-9_-])/;
const CODE_FILE = /\b[\w-]+\.(?:md|mjs|cjs|js|ts|tsx|jsx|json|py|rs|toml|ya?ml|sh|html|css|sql)\b/;
const FOLDER = /(?:^|\s)\.{0,2}\/?[\w.-]+\/[\w.-]+\/|(?:^|\s)\.{0,2}\/[\w.-]+/;

/**
 * Why a text the client reads on the board is refused, or null: an ID, a link,
 * a backtick, or a file path is the team's, never the client's. A story ID is
 * told apart, since a step that names one is likely that story's work.
 */
export const leakOf = (text, prefixes = []) => leakWith(text, storyPattern(prefixes, ""));

/** leakOf for many texts: the story ID pattern built once for `prefixes`. */
export const leakChecker = (prefixes = []) => {
  const storyId = storyPattern(prefixes, "");
  return (text) => leakWith(text, storyId);
};

// What leakOf does not see, since a plan's Status may say it. A proof file's cell turned each backtick into a quote, so
// code there no longer shows by one.
const CODE_OR_CONTACT = new RegExp(
  [
    /[<>{}]|\w_\w/, // a tag, a brace, or snake_case
    /(?<!\w)\w+\((?!s\))/, // a call, but not "file(s)"
    /\b[a-z]+[A-Z]\w*/, // camelCase
    /\b(?!Ma?c[A-Z])[A-Z][a-z0-9]+[A-Z]\w*/, // PascalCase, as a component's name, but not a surname such as McKay
    /\b[A-Za-z]\w+\.[A-Za-z]\w+|\b\w+\.[A-Za-z]{2,}\/\w/, // auth.login, users.csv, or a web address, x.com/a too
    /\b[A-Z]+-\d+[a-z0-9]*-[a-z]+\b/, // a lane, such as CH-12-fe, which leakOf's ID pattern passes
    /(?<!\S)\S*@\S*/, // an email address or a handle
    /\d[\d ().+-]{6,}\d/, // a phone number
  ].map((each) => each.source).join("|"),
);
// Names a client knows that are spelled as code is, and a date, whose digits read as a phone number; not at the start of
// an address, such as PayPal.me/sam.
const KNOWN = /\b(?:iPhone|iPad|iOS|macOS|eBay|PayPal|LinkedIn|YouTube|WhatsApp|TikTok|PowerPoint|OneDrive|SharePoint|GitHub|\d{4}-\d{2}-\d{2})s?\b(?!\.?[\w@/])/g;

// A character that does not show, which could hide a word or turn the text around.
const HIDDEN = /[\p{C}\p{Default_Ignorable_Code_Point}]/u;
// The most a proof file's cell holds as the kit writes it, and a plan's too. Past it nothing is read, so one typed by hand cannot
// stall a sync.
const MOST = 2000;

/**
 * leakChecker, and code or contact details as well, for the words of a proof file the client may read: a function that
 * says why a text is refused, naming what it found, or null.
 */
export function clientChecker(prefixes = []) {
  const leak = leakChecker(prefixes);
  return (text) => {
    const said = String(text ?? "");
    if (said.length > MOST) return `holds over ${MOST} characters`;
    if (HIDDEN.test(said)) return "holds a character that does not show";
    const found = said.replace(KNOWN, "").match(CODE_OR_CONTACT)?.[0];
    return leak(said) ?? (found ? `holds "${found}", which reads as code or contact details` : null);
  };
}

/** leakOf with the story ID pattern built once by the caller. */
function leakWith(text, storyId) {
  const s = String(text ?? "");
  // What a page hides is in a tag or a definition, and the board would show it.
  // A line break, which a table's cell has no other way to write, hides nothing.
  if (/<[!?/]|<[A-Za-z][^<>]*>|-->|^[\s>*+-]*\[[^\]]*\]:/.test(s.replace(/<br\s{0,9}\/?>/gi, " "))) return "holds a tag, a comment, or a link's definition, which the board would show as it is written";
  if (s.includes("`")) return "holds a backtick; code names stay off the board";
  if (/\[[^\]]*\]\([^)]*\)|https?:\/\//.test(s)) return "holds a link";
  if (CODE_FILE.test(s) || FOLDER.test(s)) return "holds a file path";
  const story = s.match(storyId);
  if (story) return `names story ${story[0]}; a step that builds a story belongs to the build order, and one it unblocks goes under Unblocks`;
  const id = s.match(ID_LIKE);
  if (id) return `holds ${id[0]}; IDs are the team's, so say it in words`;
  return null;
}

/** A Status cell taken apart: { word, key, waitsOn, note } or { problem }. `note` is the whole cell when it says more than its word, else "". */
export function readStatus(cell) {
  // A run of spaces is one, or a crafted cell would hold the pattern below for seconds.
  const match = String(cell ?? "").replace(/\s+/g, " ").match(/^(\w+)(.*)$/);
  const word = match?.[1];
  if (!word || !(word in STATUS_WORDS)) return { problem: `starts "${String(cell ?? "").split(/[\s,:]/)[0]}", not one of ${Object.keys(STATUS_WORDS).join(", ")}` };
  const rest = match[2];
  if (word === "Waiting") {
    const on = rest.match(/^ on ([^,:]+?)\s*(?:[,:]\s*\S.*)?$/);
    return on ? { word, key: STATUS_WORDS[word], waitsOn: on[1], note: String(cell) } : { problem: 'is "Waiting on <name>", then a comma or colon and any more' };
  }
  if (rest && !/^[,:]\s*\S/.test(rest)) return { problem: `has "${rest.trim()}" after ${word}; a comma or colon goes first` };
  return { word, key: STATUS_WORDS[word], waitsOn: null, note: rest ? String(cell) : "" };
}

/** A phase's status from its steps' keys: done when all are, else waiting, now, or next when any is, else later. */
export function phaseStatus(keys) {
  if (keys.length && keys.every((key) => key === "done")) return "done";
  return ["waiting", "now", "next"].find((key) => keys.includes(key)) ?? "later";
}

// A code block's first line, a comment's start outside inline code, and a heading written as a line with another of dashes or
// equals signs under it.
const FENCE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;
const COMMENT = /(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)|<!--/g;
const UNDERLINE = /^ {0,3}(?:-+|=+)\s*$/;
const TITLED = /^ {0,3}(?![-*+>|#\s]|\d+[.)]\s)\S/;
// A phase ends at the next heading of its own level or above, and a heading that means to start one may have marks or more spaces.
const ENDS = /^#{1,2}(?:\s|$)/;
const MEANT = /^##\s+[*_]*Phase(?![\w-])/i;
// The longest line read; the patterns above take the square of a crafted one's length.
const LONGEST = 20000;

/** Where the next comment of a line starts, from `from` on, or -1. */
function commentAt(line, from) {
  COMMENT.lastIndex = from;
  for (let found = COMMENT.exec(line); found; found = COMMENT.exec(line)) if (found[0] === "<!--") return found.index;
  return -1;
}

let last = null;

/**
 * A doc's lines as a reader of the page sees them: what is in a code block or a comment left blank, each line kept in its
 * place, and a heading or a table row that stands in by up to three spaces at the margin. What a page hides in any other way is
 * refused by leakWith. `faults` is each line that keeps the rest from being read, with why, and `marks` each line where a
 * comment starts after other words and does not end. The answer for the last doc is kept, since a plan is asked of a few times.
 */
function shown(text) {
  const doc = String(text ?? "");
  if (last?.doc === doc) return last;
  const faults = [];
  const marks = [];
  let fence = "";
  let comment = false;
  let open = 0;
  const lines = doc.split("\n").map((line, i) => {
    if (line.length > LONGEST) {
      faults.push([i + 1, `this line is over ${LONGEST} characters, so it is not read`]);
      return "";
    }
    if (fence) {
      const end = line.match(/^ {0,3}(`{3,}|~{3,})\s*$/)?.[1];
      if (end?.startsWith(fence)) fence = "";
      return "";
    }
    if (!comment) {
      fence = line.match(FENCE)?.[1] ?? "";
      if (fence) {
        open = i + 1;
        return "";
      }
    }
    const first = line.search(/\S/);
    let out = "";
    let at = 0;
    for (;;) {
      if (comment) {
        const end = line.indexOf("-->", at);
        if (end < 0) return out;
        at = end + 3;
        comment = false;
      }
      let start = commentAt(line, at);
      // A page ends such a comment with its paragraph, and its writer meant to hide more: nothing is hidden, and it is said.
      if (start > first && !line.includes("-->", start + 2)) {
        marks.push(i + 1);
        start = -1;
      }
      if (start < 0) return (out + line.slice(at)).replace(/^ {1,3}(?=\||#{1,6}\s)/, "");
      out += line.slice(at, start);
      // From the dashes of its start, since <!--> is a comment too.
      at = start + 2;
      comment = true;
      open = i + 1;
    }
  });
  if (fence || comment) faults.push([open, "the code block or the comment that starts here never ends, so nothing after it is read"]);
  for (let i = 1; i < lines.length; i += 1) if (UNDERLINE.test(lines[i]) && TITLED.test(lines[i - 1])) lines[i - 1] = `${lines[i].trim()[0] === "=" ? "#" : "##"} ${lines[i - 1].trim()}`;
  last = { doc, lines, faults, marks };
  return last;
}

/** What keeps a doc from being read whole, such as a comment that never ends, each with its line. */
export const unreadable = (text, path) => shown(text).faults.map(([line, why]) => `${path}:${line}: ${why}`);

/** Whether a doc has a phase, so steps to read; one in a code block or a comment is none. */
export const hasPhase = (text) => shown(text).lines.some((line) => MEANT.test(line));

/** The area prefix in the first step's ID, or undefined: of a table of steps in a phase, since any other may name another plan's. */
export function stepPrefix(text) {
  const { lines } = shown(text);
  for (let i = 0; i < lines.length; i += 1) {
    if (!PHASE.test(lines[i])) continue;
    for (const start of tablesFrom(lines, i + 1).filter((each) => holdsSteps(lines[each]))) {
      const at = headerOf(lines[start]).indexOf("ID");
      for (let row = start + 1; lines[row]?.startsWith("|"); row += 1) {
        const named = cellsOf(lines[row])[at]?.match(/^W-([A-Z][A-Z0-9]*)-\d{2,}$/)?.[1];
        if (named) return named;
      }
    }
  }
  return undefined;
}

/**
 * The phases of one plan doc and every problem in its shape, as
 * { phases, problems, wording, left, unread }. Each phase is { id, number, title, lead, line, steps },
 * and each step { id, name, who, status, note, key, waitsOn, leaves, unblocks, line }. `prefix` is the area's story prefix, `prefixes` every area's, and
 * `stories` the live stories' IDs, the ones Unblocks may name. `wording` is what would have to be said another way before a
 * client reads the plan; those are problems too when `client` says one does, on the board or pasted. `left` is what the team's
 * plan holds that the board has no place for, which is never sent: columns of its own, and what Unblocks names that is no story.
 * `unread` is each table in a phase that is not one of steps, and each row with a step ID that no step has.
 */
export function readPlan(text, { path = "", prefix, key = null, prefixes = [], stories = new Set(), client = true } = {}) {
  const { lines, marks } = shown(text);
  const raw = String(text ?? "").split("\n");
  const problems = [];
  const at = (line, why) => problems.push(`${path}:${line}: ${why}`);
  const wording = [];
  const left = [];
  const unread = [];
  /** Words a client would read, and should not. */
  const reword = (line, why) => {
    wording.push(`${path}:${line}: ${why}`);
    if (client) at(line, why);
  };
  const phases = [];
  const ids = new Map();
  const storyId = storyPattern(prefixes, "");
  const leak = (value) => (value.length > MOST ? `is over ${MOST} characters` : leakWith(value, storyId));
  problems.push(...unreadable(text, path));
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!/^##\s/.test(line)) {
      i += 1;
      continue;
    }
    const heading = line.match(PHASE);
    if (!heading) {
      if (MEANT.test(line)) at(i + 1, `"${line}" is not "## Phase N. Title"`);
      i += 1;
      continue;
    }
    const number = Number(heading[1]);
    const current = { id: phaseId(prefix, number, key), number, title: `Phase ${number}. ${heading[2].trim()}`, lead: "", line: i + 1, steps: [] };
    phases.push(current);
    if (number !== phases.length) at(i + 1, `Phase ${number} comes after ${phases.length - 1 ? `Phase ${phases[phases.length - 2].number}` : "no phase"}; number the phases 1, 2, 3, in order, a new one last`);
    const why = leak(heading[2]);
    if (why) reword(i + 1, `the phase's title ${why}`);
    // The lead: the one paragraph between the phase's heading and its steps, or its first heading. With more there, hidden or
    // not, which one is for the client would be a guess, so it is refused. What follows the steps is the team's.
    i += 1;
    const lead = [];
    while (i < lines.length && !/^(?:\||#{1,6}\s)/.test(lines[i])) lead.push(lines[i++]);
    current.lead = lead.join("\n").trim().split(/\n\s*\n/)[0].replace(/\s+/g, " ").trim();
    const several = raw.slice(current.line, i).join("\n").trim().split(/\n\s*\n/).length > 1;
    if (!current.lead) reword(current.line, "the phase has no lead: one sentence under its heading, before its table");
    else if (several) reword(current.line, "the phase's lead is more than one paragraph; keep the one for the client there, and put the rest after the steps");
    else if (/[.!?]\s+[A-Z]/.test(current.lead)) reword(current.line, "the phase's lead is more than one sentence");
    const leadWhy = current.lead && leak(current.lead);
    if (leadWhy) reword(current.line, `the phase's lead ${leadWhy}`);
    // The steps may be in several tables, such as one under each `###`. With none that is right, the first that is likely one
    // is read, which says what it lacks. Each table that is not read is named, so no step is lost unsaid, and one that holds
    // steps, by a step's ID or its number, is a fault.
    const numbers = new Set();
    const tables = tablesFrom(lines, i);
    const right = tables.filter((start) => holdsSteps(lines[start]));
    const steps = right.length ? right : tables.filter((start) => likelySteps(lines[start])).slice(0, 1);
    if (!steps.length) at(current.line, `the phase has no table of steps, with the columns ${REQUIRED.join(", ")}`);
    // A tag on a line of its own may hide or fold the table after it, which the board would show.
    const tag = lines.findIndex((each, nth) => nth >= i && nth < (steps.at(-1) ?? 0) && /^ {0,3}<[A-Za-z!?]/.test(each));
    if (tag >= 0) reword(tag + 1, "a tag stands before a table of steps, and may hide it on the page; put the steps before it");
    for (const start of steps) readTable(lines, start, current, { at, reword, left, path, prefix, storyId, leak, stories, ids, numbers });
    /** Whether a cell names a step of this phase that was not read. */
    const missed = (cell) => (stepIdPattern(prefix).test(unmarked(cell)) ? !ids.has(unmarked(cell)) : cell.startsWith(`${number}.`) && /^\d+\.\d+\s/.test(cell) && !numbers.has(cell.match(/^\d+\.(\d+)/)[1]));
    for (const [nth, start] of tables.entries()) {
      const before = tables[nth - 1];
      if (steps.includes(start)) continue;
      if (!isSeparator(lines[start + 1] ?? "") && steps.includes(before) && !lines.slice(tableEnd(lines, before), start).some((line) => line.trim())) at(start + 1, `the row "${cellsOf(lines[start]).slice(0, 2).join(" | ").slice(0, 80)}" is cut off from its table, which ends at the line above it`);
      else if (lacking(lines[start]).length === 1 && lines.slice(start, tableEnd(lines, start)).some((row) => cellsOf(row).some(missed))) at(start + 1, `this table has no ${lacking(lines[start])[0]} column, so its steps are not read`);
      else unread.push(`${path}:${start + 1}: the table with ${cellsOf(lines[start]).join(", ").slice(0, 80)}`);
    }
    // One that stands further in is under a bullet, or is code.
    for (; i < lines.length && !ENDS.test(lines[i]); i += 1) if (/^\s+\|/.test(lines[i]) && !/^\s*\|/.test(lines[i - 1])) unread.push(`${path}:${i + 1}: the table with ${cellsOf(lines[i]).join(", ").slice(0, 80)}, which is not at the margin`);
    for (const line of marks.filter((each) => each > current.line && each <= i)) at(line, "the comment that starts here does not end on its line, so it hides nothing; start it on a line of its own");
  }
  // However a table is written, a row with a step's ID that no step has is said; a step's own may name another plan's.
  const taken = new Set(phases.flatMap((phase) => phase.steps.map((step) => step.line)));
  for (const [nth, line] of lines.entries()) {
    if (taken.has(nth + 1)) continue;
    const lost = line.includes("|") ? (line.match(new RegExp(`(?<![\\w-])W-${prefix}-\\d{2,}\\b`, "g")) ?? []).filter((id) => !ids.has(id)) : [];
    if (lost.length) unread.push(`${path}:${nth + 1}: a row with ${lost[0]}, which is no step of this plan`);
  }
  return { phases, problems, wording, left, unread };
}

/** The line after a table's last. */
function tableEnd(lines, start) {
  let end = start;
  while (lines[end]?.startsWith("|")) end += 1;
  return end;
}

/** A cell without the marks of bold or code around its words. */
const unmarked = (cell) => cell.replace(/^[*_`]+|[*_`]+$/g, "").trim();

/** A table's column names, a step's as this file writes them, whatever their case or marks. */
const headerOf = (line) => cellsOf(line).map((cell) => [...REQUIRED, ...OPTIONAL].find((name) => name.toLowerCase() === unmarked(cell).toLowerCase()) ?? cell);

/** The line each table of a phase starts on, from line `i` to the phase's end. */
function tablesFrom(lines, i) {
  const starts = [];
  for (let at = i; at < lines.length && !ENDS.test(lines[at]); at += 1) if (lines[at].startsWith("|") && (at === i || !lines[at - 1].startsWith("|"))) starts.push(at);
  return starts;
}

/** The columns a step needs that a table's header does not have. */
function lacking(line) {
  const header = headerOf(line);
  return REQUIRED.filter((name) => !header.includes(name));
}

/** Whether a table's header has each column a step needs. */
const holdsSteps = (line) => !lacking(line).length;

/** Whether a table's header may be one of steps, in a phase that has no right one. */
function likelySteps(line) {
  const header = headerOf(line);
  return header[0] === "ID" || (header.includes("Step") && header.includes("Status"));
}

/** One step table of a phase from line `i`, its rows into the phase. */
function readTable(lines, i, phase, { at, reword, left, path, prefix, storyId, leak, stories, ids, numbers }) {
  const header = headerOf(lines[i]);
  const tableLine = i + 1;
  if (header[0] !== "ID") at(tableLine, `the steps table's first column is "${header[0]}", not ID`);
  for (const name of REQUIRED.filter((each) => !header.includes(each))) at(tableLine, `the steps table has no ${name} column`);
  for (const name of header.filter((each) => !REQUIRED.includes(each) && !OPTIONAL.includes(each))) left.push(`${path}:${tableLine}: the column "${name}", which is not one a step has (${[...REQUIRED, ...OPTIONAL].join(", ")})`);
  i += 1;
  if (isSeparator(lines[i] ?? "")) i += 1;
  const stepPattern = stepIdPattern(prefix);
  const before = phase.steps.length;
  for (; i < lines.length && lines[i].startsWith("|"); i += 1) {
    const cells = cellsOf(lines[i]);
    const get = (name) => (header.includes(name) ? (cells[header.indexOf(name)] ?? "").trim() : "");
    const line = i + 1;
    const id = get("ID");
    if (!header.includes("ID")) {
      // The table's missing ID column is its one problem, not each row's.
    } else if (!stepPattern.test(id)) at(line, `"${id}" is not a step ID such as W-${prefix}-01`);
    else if (ids.has(id)) at(line, `${id} is also the ID of the step on line ${ids.get(id)}; an ID is never reused`);
    else ids.set(id, line);
    const step = get("Step").match(/^(\d+)\.(\d+)\s+(\S.*)$/);
    if (!step) at(line, `${id}'s Step "${get("Step")}" is not "${phase.number}.<n> <what is done>"`);
    else if (Number(step[1]) !== phase.number) at(line, `${id}'s Step ${step[1]}.${step[2]} is not numbered under Phase ${phase.number}`);
    else if (numbers.has(step[2])) at(line, `${id}'s Step ${step[1]}.${step[2]} has the number of another step`);
    if (step) numbers.add(step[2]);
    const who = get("Who");
    if (!who) at(line, `${id} has no Who`);
    const status = readStatus(get("Status"));
    if (status.problem) at(line, `${id}'s Status ${status.problem}`);
    for (const [field, value] of [["Step", step?.[3] ?? ""], ["Who", who], ["Status", get("Status")]]) {
      const why = leak(value);
      if (why) reword(line, `${id}'s ${field} ${why}`);
    }
    const unblocks = get("Unblocks");
    const named = unblocks && unblocks !== "none" ? unblocks.split(/,\s*/) : [];
    const isStory = (each) => each.match(storyId)?.[0] === each;
    for (const each of named) {
      // The team may say what else waits on the step, such as another step or a chunk. A story among other words would be lost.
      if (!isStory(each)) {
        if (storyId.test(each)) reword(line, `${id}'s Unblocks "${each}" names a story among other words; list the story IDs comma-separated`);
        else left.push(`${path}:${line}: "${each}" under ${id}'s Unblocks, which is no story ID`);
      } else if (!stories.has(each)) at(line, `${id}'s Unblocks names ${each}, which is not a live story in the story files`);
    }
    phase.steps.push({ id, name: get("Step"), who, status: get("Status"), note: status.note ?? "", key: status.key ?? null, waitsOn: status.waitsOn ?? null, leaves: get("Leaves behind"), unblocks: named.filter(isStory), line });
  }
  if (phase.steps.length === before) at(tableLine, "the phase's table has no steps");
}

/**
 * Each plan board.workItems.plans lists, as { areaId, key, path }: an area's
 * one plan, its path, has key null; an area that lists several, by key, has
 * one entry for each. A value of neither shape is the config's problem
 * (board/settings.mjs), and is left out here.
 */
export function listedPlans(config) {
  const listed = [];
  for (const [areaId, value] of Object.entries(config.board?.workItems?.plans ?? {})) {
    if (typeof value === "string") listed.push({ areaId, key: null, path: value });
    else if (value && typeof value === "object" && !Array.isArray(value)) for (const [key, path] of Object.entries(value)) if (typeof path === "string") listed.push({ areaId, key, path });
  }
  return listed;
}

/**
 * A plan's title, as its board group shows it: "AWS move" from the doc's
 * first line, "# AWS move: plan", after any comment above it; "" when its
 * first line is not that heading. Only that line counts, so a "# " line in a
 * comment or a code block never names a group.
 */
export function planTitle(text) {
  const first = String(text ?? "").replace(/^(?:\s*<!--[\s\S]*?-->)*\s*/, "").split("\n")[0];
  return first.match(/^# (\S.*?):\s*plan\s*$/i)?.[1].trim() ?? "";
}

/**
 * Each plan doc board.workItems.plans lists, read, as { plans: [{ areaId,
 * key, title, path, read }], problems }: a doc not in the repo, each doc's
 * shape, and a step ID two docs both use. A plan listed by key needs a title,
 * which names its group on the board; it is the team's own words, so it may
 * name chunks and decisions, but never a line break or an angle bracket.
 * A listed area unknown to the config is the config's problem
 * (board/settings.mjs), and is skipped here. doc:check and the board share it.
 */
export function readPlanDocs(context) {
  const { config, tracked, files } = context;
  const plans = [];
  const problems = [];
  const listed = listedPlans(config);
  if (!listed.length) return { plans, problems };
  const live = new Set(projectStories(context).filter((story) => !story.removed).map((story) => story.id));
  const prefixes = prefixesOf(config);
  const seen = new Map();
  for (const { areaId, key, path } of listed) {
    const area = config.areas.find((each) => each.id === areaId);
    if (!area?.prefix) continue;
    const named = key ? `${areaId}'s plan ${key}` : `${areaId}'s plan doc`;
    if (!tracked.includes(path)) {
      problems.push(`${path}: board.workItems.plans names it as ${named}, and it is not in the repo`);
      continue;
    }
    const text = files(path);
    const title = planTitle(text);
    // A title names a group when the plan is listed by key, or the group's title names {plan}.
    if (key || (config.board?.workItems?.group ?? "").includes("{plan}")) {
      const same = plans.find((other) => other.areaId === areaId && other.title && other.title === title);
      if (!title) problems.push(`${path}:1: ${named} does not start with a "# <Title>: plan" heading, which names its group on the board`);
      else if (/[<>]/.test(title) || title.length > 80) problems.push(`${path}:1: ${named}'s title is at most 80 characters, with no angle bracket, as a board group's title`);
      else if (same) problems.push(`${path}:1: ${named}'s title "${title}" is also ${same.path}'s; each plan has a group of its own, so give it another`);
    }
    const read = readPlan(text, { path, prefix: area.prefix, key, prefixes, stories: live });
    problems.push(...read.problems);
    for (const step of read.phases.flatMap((phase) => phase.steps)) {
      if (seen.has(step.id) && seen.get(step.id) !== path) problems.push(`${path}:${step.line}: ${step.id} is also a step in ${seen.get(step.id)}; an ID is unique across the app`);
      seen.set(step.id, path);
    }
    plans.push({ areaId, area, key, title, path, read });
  }
  return { plans, problems };
}

/** A plan doc's path as the config may give it: a .md path inside the repo. */
const planPath = (path) => typeof path === "string" && /^[A-Za-z0-9_][A-Za-z0-9_./ -]*\.md$/.test(path) && relativeInside(path);

/**
 * The work items config's problems: each plan is a listed area's, with a
 * prefix for its IDs, at a plain path inside the repo, listed once; an area
 * gives its one plan's path, or several plans, each by a short key that
 * goes in its phases' IDs. The group title and the people's ids are plain.
 */
export function workItemProblems(config) {
  const work = config.board?.workItems ?? {};
  const problems = [];
  const paths = new Map();
  const once = (path, where) => {
    if (paths.has(path)) problems.push(`${where} "${path}" is also ${paths.get(path)}; list a plan once`);
    else paths.set(path, where);
  };
  for (const [areaId, value] of Object.entries(work.plans ?? {})) {
    const area = (config.areas ?? []).find((each) => each.id === areaId);
    if (!area) problems.push(`board.workItems.plans names area "${areaId}", which areas does not list`);
    else if (!area.prefix) problems.push(`board.workItems.plans names area "${areaId}", which has no prefix for its work IDs`);
    const where = `board.workItems.plans.${areaId}`;
    if (typeof value === "string") {
      if (planPath(value)) once(value, where);
      else problems.push(`${where} "${value}" is a .md path inside the repo, such as docs/areas/${areaId}/playbook.md`);
      continue;
    }
    if (!value || typeof value !== "object" || Array.isArray(value) || !Object.keys(value).length) {
      problems.push(`${where} is the area's plan doc's path, or its plans by key, such as { "aws": "docs/areas/${areaId}/plans/aws-move.md" }`);
      continue;
    }
    for (const [key, path] of Object.entries(value)) {
      // A key such as p2 would read as a phase's number in W-<prefix>-P2-P1.
      if (!PLAN_KEY.test(key) || /^p\d+$/.test(key)) problems.push(`${where} key "${key}" is 1 to 12 lowercase letters and digits, starting with a letter and not p and a number, such as aws; it goes in the plan's phase IDs, W-${area?.prefix ?? "<prefix>"}-${PLAN_KEY.test(key) ? key.toUpperCase() : "AWS"}-P1`);
      if (planPath(path)) once(path, `${where}.${key}`);
      else problems.push(`${where}.${key} "${path}" is a .md path inside the repo, such as docs/areas/${areaId}/plans/${PLAN_KEY.test(key) ? key : "aws"}.md`);
    }
  }
  if (!/^[^\n<>]{1,100}$/.test(work.group ?? "")) problems.push(`board.workItems.group "${work.group}" is 1 to 100 characters, with no line break or angle bracket`);
  for (const [name, id] of Object.entries(work.people ?? {})) {
    if (!/^\d{1,15}$/.test(String(id))) problems.push(`board.workItems.people.${name} is "${id}", not a monday user id, such as 48202303`);
  }
  const labels = Object.values(config.board?.workStatuses ?? {});
  if (labels.some((label) => typeof label !== "string" || !label.trim()) || new Set(labels).size !== labels.length) problems.push("board.workStatuses are each a label of their own");
  return problems;
}

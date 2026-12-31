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
// and Status, so those hold nothing internal: no ID, link, backtick, or path.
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
// The most a proof file's cell holds as the kit writes it. Past it nothing is read, so one typed by hand cannot stall a sync.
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
  const match = String(cell ?? "").match(/^(\w+)(.*)$/);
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

/**
 * The phases of one plan doc and every problem in its shape, as
 * { phases, problems }. Each phase is { id, number, title, lead, line, steps },
 * and each step { id, name, who, status, note, key, waitsOn, leaves, unblocks, line }. `prefix` is the area's story prefix, `prefixes` every area's, and
 * `stories` the live stories' IDs, the ones Unblocks may name.
 */
export function readPlan(text, { path = "", prefix, key = null, prefixes = [], stories = new Set() } = {}) {
  const lines = String(text ?? "")
    .replace(/^```[\s\S]*?^```$/gm, (block) => block.replace(/[^\n]/g, ""))
    .split("\n");
  const problems = [];
  const at = (line, why) => problems.push(`${path}:${line}: ${why}`);
  const phases = [];
  const ids = new Map();
  const storyId = storyPattern(prefixes, "");
  const leak = (value) => leakWith(value, storyId);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.startsWith("## ")) {
      i += 1;
      continue;
    }
    const heading = line.match(PHASE);
    if (!heading) {
      if (/^## Phase\b/i.test(line)) at(i + 1, `"${line}" is not "## Phase N. Title"`);
      i += 1;
      continue;
    }
    const number = Number(heading[1]);
    const current = { id: phaseId(prefix, number, key), number, title: `Phase ${number}. ${heading[2].trim()}`, lead: "", line: i + 1, steps: [] };
    phases.push(current);
    if (number !== phases.length) at(i + 1, `Phase ${number} comes after ${phases.length - 1 ? `Phase ${phases[phases.length - 2].number}` : "no phase"}; number the phases 1, 2, 3, in order, a new one last`);
    const why = leak(heading[2]);
    if (why) at(i + 1, `the phase's title ${why}`);
    // The lead: the text between the heading and the table, one paragraph of one sentence.
    i += 1;
    const lead = [];
    while (i < lines.length && !lines[i].startsWith("|") && !lines[i].startsWith("## ")) lead.push(lines[i++]);
    const paragraphs = lead.join("\n").trim().split(/\n\s*\n/).filter((part) => part.trim());
    current.lead = (paragraphs[0] ?? "").replace(/\s+/g, " ").trim();
    if (!current.lead) at(current.line, "the phase has no lead: one sentence under its heading, before its table");
    else if (paragraphs.length > 1) at(current.line, "the phase's lead is more than one paragraph before its table");
    else if (/[.!?]\s+[A-Z]/.test(current.lead)) at(current.line, "the phase's lead is more than one sentence");
    const leadWhy = current.lead && leak(current.lead);
    if (leadWhy) at(current.line, `the phase's lead ${leadWhy}`);
    if (!lines[i]?.startsWith("|")) {
      at(current.line, "the phase has no table of steps");
      continue;
    }
    i = readTable(lines, i, current, { at, prefix, storyId, leak, stories, ids });
  }
  return { phases, problems };
}

/** One phase's step table from line `i`, its rows into the phase; returns the line after it. */
function readTable(lines, i, phase, { at, prefix, storyId, leak, stories, ids }) {
  const header = cellsOf(lines[i]);
  const tableLine = i + 1;
  if (header[0] !== "ID") at(tableLine, `the steps table's first column is "${header[0]}", not ID`);
  for (const name of REQUIRED.filter((each) => !header.includes(each))) at(tableLine, `the steps table has no ${name} column`);
  for (const name of header.filter((each) => !REQUIRED.includes(each) && !OPTIONAL.includes(each))) at(tableLine, `the steps table's column "${name}" is not one a step has (${[...REQUIRED, ...OPTIONAL].join(", ")})`);
  i += 1;
  if (isSeparator(lines[i] ?? "")) i += 1;
  const stepPattern = stepIdPattern(prefix);
  const numbers = new Set();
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
      if (why) at(line, `${id}'s ${field} ${why}`);
    }
    const unblocks = get("Unblocks");
    const named = unblocks && unblocks !== "none" ? unblocks.split(/,\s*/) : [];
    for (const each of named) {
      if (!storyId.test(each) || each.match(storyId)[0] !== each) at(line, `${id}'s Unblocks "${each}" is not a story ID; list them comma-separated, or none`);
      else if (!stories.has(each)) at(line, `${id}'s Unblocks names ${each}, which is not a live story in the story files`);
    }
    phase.steps.push({ id, name: get("Step"), who, status: get("Status"), note: status.note ?? "", key: status.key ?? null, waitsOn: status.waitsOn ?? null, leaves: get("Leaves behind"), unblocks: named, line });
  }
  if (!phase.steps.length) at(tableLine, "the phase's table has no steps");
  return i;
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

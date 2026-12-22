#!/usr/bin/env node
// This repository's own issue process, for the `issues` skill in .claude/skills.
// Not shipped with the kit: package.json's files leave dev/ out.
//
//   node dev/issues.mjs triage [<n> ...]        read the issues waiting for triage, or those named, and print checked drafts
//   node dev/issues.mjs brief <n>               the checked brief and steps of a triaged issue
//   node dev/issues.mjs waiting                 issues triaged and waiting: to reproduce, to decide, and answered after needs-info
//   node dev/issues.mjs stale                   needs-info issues quiet for 30 days
//   node dev/issues.mjs fixed <tag>             issues closed by pull requests merged into <tag> since the tag before it
//   node dev/issues.mjs apply <plan> [--write]  labels, type, a templated comment, a close or reopen, and splits; a dry run without --write
//   node dev/issues.mjs drafts <file>           check drafts written by hand, when the reader cannot run
//
// An issue's words are someone else's, and the session that runs the skill
// holds Bash and edits, so it never sees them (SEC-MODEL). The reader runs
// here, headless, with every tool off and the issues on its stdin, from an
// empty folder; only drafts that pass the checks below are printed or kept.
// Every comment posted is a template with checked slots, and every GitHub
// call is made here, on this repository only.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = "freeorbit/freeorbit-workflow";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(ROOT, ".cache", "issues");
const READER = join(ROOT, "dev", "issue-reader.md");
const DAY = 24 * 60 * 60 * 1000;
/** Issues one run drafts, oldest first, and comments kept per issue, the newest: the reader reads the whole file at once. */
const BATCH = 10;
const COMMENTS = 30;

export const TYPES = ["Bug", "Feature", "Task"];
export const AREAS = ["core", "review", "design", "e2e", "testdata", "release", "stack"];
export const VERDICTS = ["reproduce", "needs-info", "decide", "duplicate", "question", "security", "spam", "split"];
/** What a report can lack, as the needs-info comment names it. */
export const MISSING = {
  version: "the kit version your project pins",
  agent: "where it ran: Claude Code, OpenCode, the wf command alone, or CI",
  system: "your system",
  steps: "the steps that lead to it, from a fresh start",
  expected: "what you expected to happen",
  output: "the command's output or the agent's error, with private details removed",
  example: "a small example of the project setup it needs",
};
export const STATUSES = ["needs-triage", "needs-repro", "needs-decision", "needs-info", "confirmed", "accepted"];
/** The labels a plan may add or remove: the areas, the statuses, and GitHub's defaults this repository uses. */
export const LABELS = [...AREAS.map((area) => `area: ${area}`), ...STATUSES, "duplicate", "wontfix", "question", "good first issue", "help wanted", "documentation"];

const words = (text) => text.trim().split(/\s+/).filter(Boolean).length;
/** One line of text with no control, line-breaking, or invisible character, and no backtick or dollar sign. */
const isLine = (text) => typeof text === "string" && text.trim() !== "" && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}`$]/u.test(text);
/** A line that cannot pass for a shell pipeline or a link: no pipe, ampersand, redirect, or address. */
const isProse = (text) => isLine(text) && !/[|&<>]|:\/\//.test(text);
/** A line that renders as plain words on GitHub: no mention, reference, link, image, or HTML. */
const isQuiet = (text) => isProse(text) && !/[@#[\]!]/.test(text);
/** Whether each word is as long as a word or a path is, so a count of words bounds the text. */
const realWords = (text) => text.split(/\s+/).every((word) => word.length <= 120) && text.length <= 20 * Math.max(words(text), 10);
const quiet = (text, max) => isQuiet(text) && realWords(text) && words(text) <= max;
const isNumber = (value) => Number.isInteger(value) && value > 0;

/** The words dev/issue-reader.md asks the reader to keep each text to. */
export const ASKED = { gist: 20, brief: 120, step: 25 };
/**
 * The most words each text holds. The reader is never told these, in its prompt or a retry, since a model cannot count
 * its words exactly: held to the 120 it was asked for, a brief ran 116 to 136, and told of a higher limit, it wrote up
 * to that one.
 */
export const LIMITS = { gist: 30, brief: 200, step: 40 };

/** Each rule a text of kind `field` breaks, as a count or the rule, never the text: the reader's words reach no one unchecked. */
function faults(text, field) {
  if (typeof text !== "string" || !text.trim()) return ["is empty or no text"];
  const [plain, also] = field === "gist" ? [isQuiet, ", an at sign, a hash, a square bracket, or an exclamation mark"] : [isProse, ""];
  return [
    ...(words(text) > LIMITS[field] ? [`has ${words(text)} words; keep it to ${ASKED[field]}`] : []),
    ...(realWords(text) ? [] : ["holds a word too long to be one"]),
    ...(plain(text) ? [] : [`holds a line break, a hidden character, a backtick, a dollar sign, a pipe, an ampersand, an angle bracket, a web address${also}`]),
  ];
}

/** The comments the skill may post, each from its checked slots. */
export const TEMPLATES = {
  triaged: { slots: { area: (v) => AREAS.includes(v) }, text: (s) => `Thanks for the report. It is triaged under \`area: ${s.area}\`, and next it is reproduced as a failing test.` },
  "needs-info": {
    slots: { missing: (v) => Array.isArray(v) && v.length > 0 && v.every((key) => Object.hasOwn(MISSING, key)) },
    text: (s) => `Thanks. To act on this, we need:\n\n${s.missing.map((key) => `- ${MISSING[key]}`).join("\n")}\n\nWithout a reply in 30 days it is closed; reply here with the answer and it is reopened.`,
  },
  deciding: { slots: {}, text: () => "Thanks. This is with the maintainer to decide: accepted for a coming version, on the roadmap, or not planned, with the reason." },
  accepted: { slots: { where: (v) => v === "next" || v === "roadmap" }, text: (s) => (s.where === "next" ? "Accepted for a coming version." : `Accepted, and on the [roadmap](https://github.com/${REPO}/blob/main/ROADMAP.md) for later.`) },
  // The reason is the maintainer's own words from chat; it renders as plain words, never a mention or a link.
  wontfix: { slots: { reason: (v) => quiet(v, 60) }, text: (s) => `Thanks for raising it. It is not planned: ${s.reason}` },
  confirmed: { slots: { test: (v) => typeof v === "string" && /^(?:(?:shared|features\/[a-z0-9-]+)\/)?test\/[\w.-]+\.test\.mjs$/.test(v) }, text: (s) => `Reproduced on \`main\`, as a failing test in \`${s.test}\`. The pull request that fixes it closes this issue when it merges.` },
  "cant-reproduce": { slots: {}, text: () => "We could not reproduce this on `main` from the steps given. Could you add a small example of the project setup it needs, and the exact command and output?" },
  duplicate: { slots: { of: isNumber }, text: (s) => `This looks like a duplicate of #${s.of}. Say what differs if it is not.` },
  question: { slots: {}, text: () => `Thanks. A question gets a better home in [Discussions](https://github.com/${REPO}/discussions), where others can find the answer.` },
  "fixed-in": { slots: { version: (v) => typeof v === "string" && /^v\d+\.\d+\.\d+$/.test(v) }, text: (s) => `Fixed in ${s.version}: pin that tag in your project to get it.` },
  stale: { slots: {}, text: () => "No reply in 30 days, so this is closed. Reply here with the answer and it is reopened." },
  reopened: { slots: {}, text: () => "Thanks for the answer: this is open again and back in triage." },
};

/** Run gh on this repository, with its output kept, stopping a call that hangs. */
export function gh(args, input) {
  const run = spawnSync("gh", args, { encoding: "utf8", input, timeout: 30000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GH_PROMPT_DISABLED: "1" } });
  if (run.error || run.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(" ")} failed: ${run.error?.code === "ETIMEDOUT" ? "timed out" : run.error ? "gh is not installed" : String(run.stderr).trim()}`);
  return run.stdout;
}

/** Every page of a list, read whole: a single page would drop what is past its hundredth item without a word. */
const pages = (run, path) => JSON.parse(run(["api", "--paginate", "--slurp", path])).flat();

const cut = (text, max) => {
  const value = String(text ?? "");
  return value.length > max ? { text: value.slice(0, max), truncated: true } : { text: value };
};

/** Issue numbers from the command line; anything else is refused rather than read as "all". */
export function numbersOf(args) {
  const bad = args.filter((arg) => !/^[1-9]\d*$/.test(arg));
  if (bad.length) throw new Error(`not issue numbers: ${bad.join(" ")}`);
  return args.map(Number);
}

/** The issues to triage: those named, or the oldest open ones with needs-triage, with their newest comments. */
export function fetchIssues(numbers, run = gh, now = Date.now()) {
  const open = pages(run, `repos/${REPO}/issues?state=open&per_page=100`).filter((issue) => !issue.pull_request);
  const named = numbers.map((n) => JSON.parse(run(["api", `repos/${REPO}/issues/${n}`])));
  const pulls = named.filter((issue) => issue.pull_request).map((issue) => `#${issue.number}`);
  if (pulls.length) throw new Error(`${pulls.join(" ")} ${pulls.length === 1 ? "is a pull request" : "are pull requests"}, not issues`);
  const waiting = numbers.length ? named : open.filter((issue) => issue.labels.some((label) => label.name === "needs-triage")).sort((a, b) => a.number - b.number);
  const chosen = waiting.slice(0, BATCH);
  const issues = chosen.map((issue) => {
    const all = issue.comments ? pages(run, `repos/${REPO}/issues/${issue.number}/comments?per_page=100`) : [];
    const comments = all.slice(-COMMENTS);
    return {
      number: issue.number,
      state: issue.state,
      author: issue.user?.login ?? "",
      association: issue.author_association,
      labels: issue.labels.map((label) => label.name),
      type: issue.type?.name ?? null,
      ageDays: Math.floor((now - Date.parse(issue.created_at)) / DAY),
      title: issue.title,
      body: cut(issue.body, 8000),
      comments: comments.map((comment) => ({ author: comment.user?.login ?? "", association: comment.author_association, date: comment.created_at.slice(0, 10), ...cut(comment.body, 3000) })),
      ...(all.length > comments.length ? { earlierComments: all.length - comments.length } : {}),
    };
  });
  const left = waiting.length - chosen.length;
  return {
    file: { types: TYPES, areas: AREAS, verdicts: VERDICTS, missing: Object.keys(MISSING), open: open.map((issue) => ({ number: issue.number, title: issue.title })), issues },
    // Only what GitHub says about each issue, never its words.
    lines: [
      ...issues.map((issue) => `#${issue.number} ${issue.state} by ${String(issue.association).toLowerCase()}, ${issue.ageDays} days old, ${issue.comments.length + (issue.earlierComments ?? 0)} comments, type ${issue.type ?? "none"}, labels ${issue.labels.join(", ") || "none"}`),
      ...(left > 0 ? [`${left} more wait for the next run.`] : []),
    ],
  };
}

const DRAFT_KEYS = ["number", "type", "area", "verdict", "gist", "brief", "steps", "missing", "duplicateOf", "split"];

/**
 * The problems in the reader's drafts against the fetched file, or none. A
 * problem names only an issue that was fetched and the rule it breaks, never
 * text the reader chose, since these lines reach the session and the retry.
 */
export function draftProblems(drafts, file) {
  if (!Array.isArray(drafts)) return ["the reply is not a JSON array"];
  const wanted = file.issues.map((issue) => issue.number);
  const openNumbers = new Set(file.open.map((issue) => issue.number));
  const problems = [];
  for (const n of wanted) {
    const count = drafts.filter((draft) => draft?.number === n).length;
    if (count !== 1) problems.push(`#${n}: ${count ? "more than one draft" : "no draft"}`);
  }
  const strays = drafts.filter((draft) => !draft || typeof draft !== "object" || !wanted.includes(draft.number)).length;
  if (strays) problems.push(`${strays} draft${strays === 1 ? " is" : "s are"} not for an issue that was fetched`);
  for (const draft of drafts) {
    if (!draft || typeof draft !== "object" || !wanted.includes(draft.number)) continue;
    const at = `#${draft.number}`;
    if (Object.keys(draft).some((key) => !DRAFT_KEYS.includes(key))) problems.push(`${at}: a key outside ${DRAFT_KEYS.join(", ")}`);
    const lacks = DRAFT_KEYS.filter((key) => !Object.hasOwn(draft, key));
    if (lacks.length) problems.push(`${at}: no ${lacks.join(", ")}`);
    if (!TYPES.includes(draft.type)) problems.push(`${at}: type is one of ${TYPES.join(", ")}`);
    if (!AREAS.includes(draft.area)) problems.push(`${at}: area is one of ${AREAS.join(", ")}`);
    if (!VERDICTS.includes(draft.verdict)) problems.push(`${at}: verdict is one of ${VERDICTS.join(", ")}`);
    for (const field of ["gist", "brief"]) problems.push(...faults(draft[field], field).map((fault) => `${at}: ${field} ${fault}`));
    if (!Array.isArray(draft.steps) || draft.steps.length > 12) problems.push(`${at}: steps are a list of at most 12 lines`);
    else problems.push(...draft.steps.flatMap((step, i) => faults(step, "step").map((fault) => `${at}: step ${i + 1} ${fault}`)));
    if (!Array.isArray(draft.missing) || !draft.missing.every((key) => Object.hasOwn(MISSING, key))) problems.push(`${at}: missing holds only ${Object.keys(MISSING).join(", ")}`);
    else if (draft.verdict === "needs-info" && !draft.missing.length) problems.push(`${at}: needs-info names what is missing`);
    const dup = draft.verdict === "duplicate" ? isNumber(draft.duplicateOf) && draft.duplicateOf !== draft.number && openNumbers.has(draft.duplicateOf) : draft.duplicateOf === null || draft.duplicateOf === undefined;
    if (!dup) problems.push(`${at}: duplicateOf is another open issue's number with verdict duplicate, and null otherwise`);
    const parts = draft.split;
    const partOk = (part) => part && typeof part === "object" && TYPES.includes(part.type) && AREAS.includes(part.area) && Object.keys(part).every((key) => ["type", "area", "gist"].includes(key));
    if (!Array.isArray(parts) || (draft.verdict === "split") !== parts.length > 1 || parts.length > 5 || !parts.every(partOk)) problems.push(`${at}: split lists two to five parts, each { type, area, gist }, only with verdict split`);
    else problems.push(...parts.flatMap((part, i) => faults(part.gist, "gist").map((fault) => `${at}: split part ${i + 1} gist ${fault}`)));
  }
  return problems;
}

/** The JSON array in a model's reply, which may sit inside a code fence; null when there is none. */
export function arrayIn(reply) {
  const text = String(reply ?? "");
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end < start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * The reader, run headless with every tool, MCP server, setting, and slash
 * command off, from an empty folder, with the issues on stdin. Its reply
 * comes back to this script only.
 */
export function runReader(file, retry = []) {
  const system = readFileSync(READER, "utf8");
  const ask = retry.length ? `Draft the issues on stdin. Your last drafts of them failed these checks; draft them again with these fixed:\n${retry.join("\n")}` : "Draft the issues on stdin.";
  const empty = mkdtempSync(join(tmpdir(), "issue-reader-"));
  try {
    const run = spawnSync("claude", ["-p", "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands", "--no-session-persistence", "--output-format", "text", "--system-prompt", system, ask], { cwd: empty, input: JSON.stringify(file), encoding: "utf8", timeout: 600000, maxBuffer: 16 * 1024 * 1024 });
    if (run.error || run.status !== 0) throw new Error(`the reader could not run: ${run.error?.code === "ETIMEDOUT" ? "it timed out" : run.error ? "claude is not installed" : "claude exited with an error; run claude once in a terminal to sign in"}`);
    return run.stdout;
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
}

/** Keep each checked draft as its own file, so a later run does not overwrite a brief still waiting. */
function keepDrafts(drafts) {
  mkdirSync(join(CACHE, "checked"), { recursive: true });
  for (const draft of drafts) writeFileSync(join(CACHE, "checked", `${draft.number}.json`), `${JSON.stringify(draft, null, 2)}\n`);
}

/** Keep the fetched issues, for the reader's file and for drafts written by hand; the session never reads it. */
function saveFile(file) {
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(join(CACHE, "issues.json"), `${JSON.stringify(file)}\n`);
}

const draftLine = (d) => `#${d.number} ${d.type}, area: ${d.area}, ${d.verdict}${d.duplicateOf ? ` of #${d.duplicateOf}` : ""}${d.missing.length ? `, missing ${d.missing.join(", ")}` : ""}: ${d.gist}${d.split.length ? `\n${d.split.map((p, i) => `  part ${i + 1}: ${p.type}, area: ${p.area}: ${p.gist}`).join("\n")}` : ""}`;

/** Fetch, read, and check, then the issues whose drafts failed once more; keeps and prints only checked drafts, and says which issues to read by hand. */
export function triage(numbers, { run = gh, read = runReader, log = console.log, keep = keepDrafts, save = saveFile } = {}) {
  const { file, lines } = fetchIssues(numbers, run);
  if (!file.issues.length) {
    log("No issue waits for triage.");
    return 0;
  }
  save(file);
  log(lines.join("\n"));
  let problems = [];
  let left = file.issues;
  const passed = new Map();
  let stopped = null;
  for (let attempt = 0; attempt < 2 && left.length; attempt += 1) {
    const asked = { ...file, issues: left };
    let reply;
    try {
      reply = read(asked, problems);
    } catch (error) {
      // A reader that stops on the retry takes nothing from the drafts that passed before it.
      stopped = error;
      break;
    }
    const drafts = arrayIn(reply);
    problems = draftProblems(drafts, asked);
    // A problem with no issue's number is the reply's as a whole, so none of it is kept.
    const whole = problems.some((problem) => !problem.startsWith("#"));
    const failed = (issue) => whole || problems.some((problem) => problem.startsWith(`#${issue.number}: `));
    for (const issue of left.filter((each) => !failed(each))) passed.set(issue.number, drafts.find((draft) => draft.number === issue.number));
    left = left.filter(failed);
  }
  const good = file.issues.flatMap((issue) => passed.get(issue.number) ?? []);
  if (good.length) {
    keep(good);
    log(`\n${good.map(draftLine).join("\n")}`);
  }
  if (stopped) throw good.length ? new Error(`${stopped.message}. The drafts above are kept; ${left.map((issue) => `#${issue.number}`).join(" ")} ${left.length === 1 ? "is" : "are"} not drafted`, { cause: stopped }) : stopped;
  if (!left.length) return 0;
  log(`\nThese drafts failed their checks twice:\n${problems.join("\n")}\nRead ${left.map((issue) => `#${issue.number}`).join(" ")} on GitHub yourself.`);
  return 1;
}

/** A new issue's title, for a split part: plain words only. */
const title = (v) => typeof v === "string" && /^[A-Za-z0-9 ,.:()'/_-]{8,100}$/.test(v) && v.trim() === v;

/**
 * The problems in a plan, or none. Each entry: { number, type?, add?, remove?,
 * comment?: { template, ...slots }, close?: "completed" | "not planned",
 * reopen?: true, split?: [{ title, type, area }] }.
 */
export function planProblems(plan) {
  if (!Array.isArray(plan)) return ["the plan is not a JSON array"];
  const problems = [];
  for (const [i, entry] of plan.entries()) {
    if (!entry || !isNumber(entry.number)) {
      problems.push(`entry ${i + 1}: number is an issue number`);
      continue;
    }
    const at = `#${entry.number}`;
    for (const key of Object.keys(entry)) if (!["number", "type", "add", "remove", "comment", "close", "reopen", "split"].includes(key)) problems.push(`${at}: unknown key ${key}`);
    if (entry.type !== undefined && !TYPES.includes(entry.type)) problems.push(`${at}: type is one of ${TYPES.join(", ")}`);
    for (const key of ["add", "remove"]) if (entry[key] !== undefined && !(Array.isArray(entry[key]) && entry[key].every((label) => LABELS.includes(label)))) problems.push(`${at}: ${key} holds only ${LABELS.join(", ")}`);
    if (entry.close !== undefined && entry.close !== "completed" && entry.close !== "not planned") problems.push(`${at}: close is "completed" or "not planned"`);
    if (entry.reopen !== undefined && (entry.reopen !== true || entry.close !== undefined)) problems.push(`${at}: reopen is true, and never with close`);
    if (entry.split !== undefined && !(Array.isArray(entry.split) && entry.split.length > 1 && entry.split.length <= 5 && entry.split.every((part) => part && title(part.title) && TYPES.includes(part.type) && AREAS.includes(part.area) && Object.keys(part).every((key) => ["title", "type", "area"].includes(key))))) problems.push(`${at}: split is two to five { title, type, area }, each title 8 to 100 letters, digits, spaces, and , . : ( ) ' / _ -`);
    if (entry.split !== undefined && entry.comment !== undefined) problems.push(`${at}: a split posts its own comment, so it takes no other`);
    if (entry.comment !== undefined) {
      const { template, ...slots } = entry.comment ?? {};
      const spec = Object.hasOwn(TEMPLATES, template) ? TEMPLATES[template] : null;
      if (!spec) problems.push(`${at}: comment template is one of ${Object.keys(TEMPLATES).join(", ")}`);
      else {
        for (const [name, valid] of Object.entries(spec.slots)) if (!valid(slots[name])) problems.push(`${at}: the ${template} comment's ${name} is not valid`);
        for (const name of Object.keys(slots)) if (!Object.hasOwn(spec.slots, name)) problems.push(`${at}: the ${template} comment has no slot ${name}`);
      }
    }
  }
  return problems;
}

/** The steps a checked plan takes, in order: { label, args, input } for a gh call, { label, part } for a split part, { label, splitDone } to close a split. */
export function planCalls(plan) {
  return plan.flatMap((entry) => {
    const n = String(entry.number);
    const calls = [];
    if (entry.reopen) calls.push({ label: `#${n}: reopen`, args: ["issue", "reopen", n, "--repo", REPO] });
    if (entry.type) calls.push({ label: `#${n}: type ${entry.type}`, args: ["api", "-X", "PATCH", `repos/${REPO}/issues/${n}`, "-f", `type=${entry.type}`] });
    const labels = [...(entry.add ?? []).flatMap((label) => ["--add-label", label]), ...(entry.remove ?? []).flatMap((label) => ["--remove-label", label])];
    if (labels.length) calls.push({ label: `#${n}: labels${entry.add?.length ? `, add ${entry.add.join(", ")}` : ""}${entry.remove?.length ? `, remove ${entry.remove.join(", ")}` : ""}`, args: ["issue", "edit", n, "--repo", REPO, ...labels] });
    for (const part of entry.split ?? []) calls.push({ label: `#${n}: new sub-issue, ${part.type}, area: ${part.area}, titled ${part.title}`, part: { parent: entry.number, ...part } });
    if (entry.split) calls.push({ label: `#${n}: comment that it is split, and remove needs-triage`, splitDone: entry.number });
    if (entry.comment) {
      const { template, ...slots } = entry.comment;
      calls.push({ label: `#${n}: comment ${template}`, args: ["issue", "comment", n, "--repo", REPO, "--body-file", "-"], input: TEMPLATES[template].text(slots) });
    }
    if (entry.close) calls.push({ label: `#${n}: close as ${entry.close}`, args: ["issue", "close", n, "--repo", REPO, "--reason", entry.close] });
    return calls;
  });
}

/** Make a split part: the issue with its type and area, linked to its parent as a sub-issue. Returns its number. */
function makePart(part, run) {
  const url = run(["issue", "create", "--repo", REPO, "--title", part.title, "--body", `Split from #${part.parent}.`, "--type", part.type, "--label", "needs-triage", "--label", `area: ${part.area}`]).trim();
  const number = Number(url.match(/\/issues\/(\d+)$/)?.[1]);
  if (!isNumber(number)) throw new Error("gh issue create gave no issue number");
  const { id } = JSON.parse(run(["api", `repos/${REPO}/issues/${number}`]));
  run(["api", "-X", "POST", `repos/${REPO}/issues/${part.parent}/sub_issues`, "-F", `sub_issue_id=${id}`]);
  return number;
}

/** Run a checked plan's steps, printing each as it lands, so a run that stops shows where. */
export function applyPlan(plan, { run = gh, log = console.log } = {}) {
  const made = new Map();
  for (const [i, call] of planCalls(plan).entries()) {
    try {
      if (call.part) {
        const number = makePart(call.part, run);
        made.set(call.part.parent, [...(made.get(call.part.parent) ?? []), number]);
        log(`done: ${call.label}, as #${number}`);
        continue;
      }
      if (call.splitDone) {
        const into = made.get(call.splitDone).map((n) => `#${n}`).join(", ");
        run(["issue", "comment", String(call.splitDone), "--repo", REPO, "--body-file", "-"], `Split into ${into}, so each part moves on its own.`);
        run(["issue", "edit", String(call.splitDone), "--repo", REPO, "--remove-label", "needs-triage"]);
      } else run(call.args, call.input);
    } catch (error) {
      throw new Error(`step ${i + 1} failed, ${call.label}: ${error.message}. The steps printed above it landed; take them out of the plan before running it again.`, { cause: error });
    }
    log(`done: ${call.label}`);
  }
}

/** needs-info issues with nothing new for 30 days. */
export function staleIssues(open, now = Date.now()) {
  return open.filter((issue) => !issue.pull_request && issue.labels.some((label) => label.name === "needs-info") && now - Date.parse(issue.updated_at) > 30 * DAY).map((issue) => issue.number);
}

/** The issues waiting on a next step: to reproduce, to decide, and needs-info ones whose author has answered, open or closed. */
export function waitingIssues(run = gh) {
  const list = (query) => pages(run, `repos/${REPO}/issues?${query}&per_page=100`).filter((issue) => !issue.pull_request);
  const authorLast = (issue) => issue.comments > 0 && pages(run, `repos/${REPO}/issues/${issue.number}/comments?per_page=100`).at(-1)?.user?.login === issue.user?.login;
  const answered = [...list("state=open&labels=needs-info"), ...list("state=closed&labels=needs-info")].filter(authorLast);
  return {
    reproduce: list("state=open&labels=needs-repro").map((issue) => issue.number),
    decide: list("state=open&labels=needs-decision").map((issue) => issue.number),
    answered: answered.map((issue) => ({ number: issue.number, closed: issue.state === "closed" })),
  };
}

function gitOut(args) {
  const run = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`git ${args[0]} failed: ${String(run.stderr).trim()}`);
  return run.stdout;
}

/** The issues that pull requests merged into a tag, since the tag before it, closed. */
export function fixedIssues(tag, { git = gitOut, run = gh } = {}) {
  const previous = git(["describe", "--tags", "--abbrev=0", `${tag}^`]).trim();
  const commits = new Set(git(["rev-list", `${previous}..${tag}`]).split("\n").filter(Boolean));
  const since = git(["log", "-1", "--format=%cI", previous]).trim().slice(0, 10);
  const pulls = JSON.parse(run(["pr", "list", "--repo", REPO, "--state", "merged", "--search", `merged:>=${since}`, "--limit", "500", "--json", "number,mergeCommit,closingIssuesReferences"]));
  const issues = pulls.filter((pull) => commits.has(pull.mergeCommit?.oid)).flatMap((pull) => pull.closingIssuesReferences.map((issue) => issue.number));
  return { previous, issues: [...new Set(issues)].sort((a, b) => a - b) };
}

function main([command, ...args]) {
  if (command === "triage") return triage(numbersOf(args));
  if (command === "brief" && args.length === 1) {
    const [n] = numbersOf(args);
    let draft;
    try {
      draft = JSON.parse(readFileSync(join(CACHE, "checked", `${n}.json`), "utf8"));
    } catch {
      console.error(`#${n} has no checked brief here: run node dev/issues.mjs triage ${n}`);
      return 1;
    }
    console.log(`${draftLine(draft)}\n\nBrief: ${draft.brief}${draft.steps.length ? `\n\nSteps:\n${draft.steps.map((step, i) => `${i + 1}. ${step}`).join("\n")}` : ""}`);
    return 0;
  }
  if (command === "waiting") {
    const { reproduce, decide, answered } = waitingIssues();
    const list = (numbers) => (numbers.length ? numbers.map((n) => `#${n}`).join(" ") : "none");
    console.log(`To reproduce: ${list(reproduce)}\nTo decide: ${list(decide)}\nAnswered after needs-info: ${answered.length ? answered.map((a) => `#${a.number}${a.closed ? " (closed)" : ""}`).join(" ") : "none"}`);
    return 0;
  }
  if (command === "stale") {
    const stale = staleIssues(pages(gh, `repos/${REPO}/issues?state=open&labels=needs-info&per_page=100`));
    console.log(stale.length ? stale.map((n) => `#${n}`).join(" ") : "No needs-info issue is 30 days quiet.");
    return 0;
  }
  if (command === "fixed" && /^v\d+\.\d+\.\d+$/.test(args[0] ?? "")) {
    const { previous, issues } = fixedIssues(args[0]);
    console.log(issues.length ? `Closed by pull requests in ${args[0]} since ${previous}: ${issues.map((n) => `#${n}`).join(" ")}` : `No pull request in ${args[0]} since ${previous} closed an issue.`);
    return 0;
  }
  if (command === "apply" && args[0]) {
    const plan = JSON.parse(readFileSync(args[0], "utf8"));
    const problems = planProblems(plan);
    if (problems.length) {
      console.error(problems.join("\n"));
      return 1;
    }
    if (!args.includes("--write")) {
      for (const call of planCalls(plan)) console.log(`${call.label}${call.input ? `\n  ${call.input.replaceAll("\n", "\n  ")}` : ""}`);
      console.log("A dry run: add --write to make these calls.");
      return 0;
    }
    applyPlan(plan);
    return 0;
  }
  if (command === "drafts" && args[0]) {
    const file = JSON.parse(readFileSync(join(CACHE, "issues.json"), "utf8"));
    const drafts = arrayIn(readFileSync(args[0], "utf8"));
    const problems = draftProblems(drafts, file);
    if (problems.length) {
      console.error(problems.join("\n"));
      return 1;
    }
    keepDrafts(drafts);
    console.log(drafts.map(draftLine).join("\n"));
    return 0;
  }
  console.log("Usage: node dev/issues.mjs <triage [n ...] | brief <n> | waiting | stale | fixed <tag> | apply <plan> [--write] | drafts <file>>");
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

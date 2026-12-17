#!/usr/bin/env node
// This repository's own issue triage, for the `issues` skill in .claude/skills.
// Not shipped with the kit: package.json's files leave scripts/ out.
//
//   node scripts/issues.mjs fetch [<n> ...]        issues waiting for triage, or the ones named, into .cache/issues/issues.json
//   node scripts/issues.mjs drafts <file>          check the issue-reader's drafts; write .cache/issues/checked.json
//   node scripts/issues.mjs apply <plan> [--write] labels, type, a templated comment, and a close; a dry run without --write
//   node scripts/issues.mjs stale                  needs-info issues quiet for 30 days
//
// An issue's words are someone else's, so the session that runs this never
// reads issues.json: `fetch` prints only what GitHub says about each issue,
// the reader agent drafts from the file, and every comment posted is one of
// the templates below with checked slots (SEC-MODEL).

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = "freeorbit/freeorbit-workflow";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(ROOT, ".cache", "issues");
const DAY = 24 * 60 * 60 * 1000;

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
/** The labels a plan may add or remove: the areas, the statuses, and GitHub's defaults this repository uses. */
export const LABELS = [...AREAS.map((area) => `area: ${area}`), "needs-triage", "needs-info", "confirmed", "accepted", "duplicate", "wontfix", "question", "good first issue", "help wanted", "documentation"];

const words = (text) => text.trim().split(/\s+/).filter(Boolean).length;
/** One line of plain text: no control character, and no backtick or dollar sign, which a comment or a shell could read as more than text. */
const plain = (text, max) => typeof text === "string" && text.trim() !== "" && !/[\p{Cc}`$]/u.test(text) && words(text) <= max;
const isNumber = (value) => Number.isInteger(value) && value > 0;

/** The comments the skill may post, each from its checked slots. */
export const TEMPLATES = {
  triaged: { slots: { area: (v) => AREAS.includes(v) }, text: (s) => `Thanks for the report. It is triaged under \`area: ${s.area}\`, and next it is reproduced as a failing test.` },
  "needs-info": {
    slots: { missing: (v) => Array.isArray(v) && v.length > 0 && v.every((key) => Object.hasOwn(MISSING, key)) },
    text: (s) => `Thanks. To act on this, we need:\n\n${s.missing.map((key) => `- ${MISSING[key]}`).join("\n")}\n\nWithout a reply in 30 days it is closed, and reopened when the answer comes.`,
  },
  deciding: { slots: {}, text: () => "Thanks. This is with the maintainer to decide: accepted for a coming version, on the roadmap, or not planned, with the reason." },
  accepted: { slots: { where: (v) => v === "next" || v === "roadmap" }, text: (s) => (s.where === "next" ? "Accepted for a coming version." : `Accepted, and on the [roadmap](https://github.com/${REPO}/blob/main/ROADMAP.md) for later.`) },
  // The reason is the maintainer's own words from chat, never the reader's.
  wontfix: { slots: { reason: (v) => plain(v, 60) }, text: (s) => `Thanks for raising it. It is not planned: ${s.reason}` },
  confirmed: { slots: { test: (v) => typeof v === "string" && /^test\/[\w.-]+\.test\.mjs$/.test(v) }, text: (s) => `Reproduced on \`main\`, as a failing test in \`${s.test}\`. The pull request that fixes it closes this issue when it merges.` },
  "cant-reproduce": { slots: {}, text: () => "We could not reproduce this on `main` from the steps given. Could you add a small example of the project setup it needs, and the exact command and output?" },
  duplicate: { slots: { of: isNumber }, text: (s) => `This looks like a duplicate of #${s.of}. Say what differs if it is not.` },
  split: { slots: { into: (v) => Array.isArray(v) && v.length > 1 && v.every(isNumber) }, text: (s) => `Split into ${s.into.map((n) => `#${n}`).join(", ")}, so each part moves on its own.` },
  question: { slots: {}, text: () => `Thanks. A question gets a better home in [Discussions](https://github.com/${REPO}/discussions), where others can find the answer.` },
  "fixed-in": { slots: { version: (v) => typeof v === "string" && /^v\d+\.\d+\.\d+$/.test(v) }, text: (s) => `Fixed in ${s.version}: pin that tag in your project to get it.` },
  stale: { slots: {}, text: () => "No reply in 30 days, so this is closed. Reopen it with the answer, and it goes back into triage." },
};

/** Run gh on this repository, with its output kept, stopping a call that hangs. */
function gh(args, input) {
  const run = spawnSync("gh", args, { encoding: "utf8", input, timeout: 30000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GH_PROMPT_DISABLED: "1" } });
  if (run.error || run.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(" ")} failed: ${run.error?.code === "ETIMEDOUT" ? "timed out" : run.error ? "gh is not installed" : String(run.stderr).trim()}`);
  return run.stdout;
}

const cut = (text, max) => {
  const value = String(text ?? "");
  return value.length > max ? { text: value.slice(0, max), truncated: true } : { text: value };
};

/** The issues to triage: those named, or every open one with needs-triage, with their comments. */
export function fetchIssues(numbers, run = gh, now = Date.now()) {
  const open = JSON.parse(run(["api", `repos/${REPO}/issues?state=open&per_page=100`])).filter((issue) => !issue.pull_request);
  const chosen = numbers.length ? numbers.map((n) => JSON.parse(run(["api", `repos/${REPO}/issues/${n}`]))) : open.filter((issue) => issue.labels.some((label) => label.name === "needs-triage"));
  const issues = chosen.map((issue) => {
    const comments = issue.comments ? JSON.parse(run(["api", `repos/${REPO}/issues/${issue.number}/comments?per_page=100`])) : [];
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
    };
  });
  return {
    file: { types: TYPES, areas: AREAS, verdicts: VERDICTS, missing: Object.keys(MISSING), open: open.map((issue) => ({ number: issue.number, title: issue.title })), issues },
    // Only what GitHub says about each issue, never its words.
    lines: issues.map((issue) => `#${issue.number} ${issue.state} by ${issue.association.toLowerCase()}, ${issue.ageDays} days old, ${issue.comments.length} comments, type ${issue.type ?? "none"}, labels ${issue.labels.join(", ") || "none"}`),
  };
}

/** The problems in the reader's drafts against the fetched file, or none. */
export function draftProblems(drafts, file) {
  if (!Array.isArray(drafts)) return ["the drafts are not a JSON array"];
  const wanted = file.issues.map((issue) => issue.number);
  const openNumbers = new Set(file.open.map((issue) => issue.number));
  const problems = [];
  const seen = drafts.map((draft) => draft?.number);
  for (const n of wanted) if (!seen.includes(n)) problems.push(`#${n}: no draft`);
  const keys = ["number", "type", "area", "verdict", "gist", "brief", "steps", "missing", "duplicateOf", "split"];
  for (const draft of drafts) {
    const at = `#${draft?.number ?? "?"}`;
    if (!draft || typeof draft !== "object" || !wanted.includes(draft.number)) {
      problems.push(`${at}: not an issue that was fetched`);
      continue;
    }
    for (const key of Object.keys(draft)) if (!keys.includes(key)) problems.push(`${at}: unknown key ${key}`);
    if (!TYPES.includes(draft.type)) problems.push(`${at}: type is one of ${TYPES.join(", ")}`);
    if (!AREAS.includes(draft.area)) problems.push(`${at}: area is one of ${AREAS.join(", ")}`);
    if (!VERDICTS.includes(draft.verdict)) problems.push(`${at}: verdict is one of ${VERDICTS.join(", ")}`);
    if (!plain(draft.gist, 25)) problems.push(`${at}: gist is one plain line of at most 25 words`);
    if (!plain(draft.brief, 120)) problems.push(`${at}: brief is one plain line of at most 120 words`);
    if (!Array.isArray(draft.steps) || draft.steps.length > 12 || !draft.steps.every((step) => plain(step, 30))) problems.push(`${at}: steps are at most 12 plain lines of at most 30 words`);
    if (!Array.isArray(draft.missing) || !draft.missing.every((key) => Object.hasOwn(MISSING, key))) problems.push(`${at}: missing holds only ${Object.keys(MISSING).join(", ")}`);
    if (draft.verdict === "needs-info" && !draft.missing?.length) problems.push(`${at}: needs-info names what is missing`);
    if (draft.verdict === "duplicate" ? !(isNumber(draft.duplicateOf) && draft.duplicateOf !== draft.number && openNumbers.has(draft.duplicateOf)) : draft.duplicateOf !== null && draft.duplicateOf !== undefined) problems.push(`${at}: duplicateOf is another open issue's number with verdict duplicate, and null otherwise`);
    const parts = draft.split ?? [];
    if (!Array.isArray(parts) || (draft.verdict === "split") !== parts.length > 1 || !parts.every((part) => part && TYPES.includes(part.type) && AREAS.includes(part.area) && plain(part.gist, 25) && Object.keys(part).every((key) => ["type", "area", "gist"].includes(key)))) problems.push(`${at}: split lists two or more parts, each { type, area, gist }, only with verdict split`);
  }
  return problems;
}

/** The problems in a plan, or none. Each entry: { number, type?, add?, remove?, comment?: { template, ...slots }, close?: "completed" | "not planned" }. */
export function planProblems(plan) {
  if (!Array.isArray(plan)) return ["the plan is not a JSON array"];
  const problems = [];
  for (const entry of plan) {
    const at = `#${entry?.number ?? "?"}`;
    if (!entry || !isNumber(entry.number)) {
      problems.push(`${at}: number is an issue number`);
      continue;
    }
    for (const key of Object.keys(entry)) if (!["number", "type", "add", "remove", "comment", "close"].includes(key)) problems.push(`${at}: unknown key ${key}`);
    if (entry.type !== undefined && !TYPES.includes(entry.type)) problems.push(`${at}: type is one of ${TYPES.join(", ")}`);
    for (const key of ["add", "remove"]) if (entry[key] !== undefined && !(Array.isArray(entry[key]) && entry[key].every((label) => LABELS.includes(label)))) problems.push(`${at}: ${key} holds only ${LABELS.join(", ")}`);
    if (entry.close !== undefined && entry.close !== "completed" && entry.close !== "not planned") problems.push(`${at}: close is "completed" or "not planned"`);
    if (entry.comment !== undefined) {
      const { template, ...slots } = entry.comment ?? {};
      const spec = TEMPLATES[template];
      if (!spec) problems.push(`${at}: comment template is one of ${Object.keys(TEMPLATES).join(", ")}`);
      else {
        for (const [name, valid] of Object.entries(spec.slots)) if (!valid(slots[name])) problems.push(`${at}: the ${template} comment's ${name} is not valid`);
        for (const name of Object.keys(slots)) if (!Object.hasOwn(spec.slots, name)) problems.push(`${at}: the ${template} comment has no slot ${name}`);
      }
    }
  }
  return problems;
}

/** The gh calls a checked plan makes, in order, each as [args, stdin]. */
export function planCalls(plan) {
  return plan.flatMap((entry) => {
    const calls = [];
    const n = String(entry.number);
    if (entry.type) calls.push([["api", "-X", "PATCH", `repos/${REPO}/issues/${n}`, "-f", `type=${entry.type}`], undefined]);
    const labels = [...(entry.add ?? []).flatMap((label) => ["--add-label", label]), ...(entry.remove ?? []).flatMap((label) => ["--remove-label", label])];
    if (labels.length) calls.push([["issue", "edit", n, "--repo", REPO, ...labels], undefined]);
    if (entry.comment) {
      const { template, ...slots } = entry.comment;
      calls.push([["issue", "comment", n, "--repo", REPO, "--body-file", "-"], TEMPLATES[template].text(slots)]);
    }
    if (entry.close) calls.push([["issue", "close", n, "--repo", REPO, "--reason", entry.close], undefined]);
    return calls;
  });
}

/** needs-info issues with nothing new for 30 days. */
export function staleIssues(open, now = Date.now()) {
  return open.filter((issue) => !issue.pull_request && issue.labels.some((label) => label.name === "needs-info") && now - Date.parse(issue.updated_at) > 30 * DAY).map((issue) => issue.number);
}

function main([command, ...args]) {
  if (command === "fetch") {
    const { file, lines } = fetchIssues(args.map(Number).filter(isNumber));
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(join(CACHE, "issues.json"), `${JSON.stringify(file, null, 2)}\n`);
    console.log(lines.length ? lines.join("\n") : "No issue waits for triage.");
    return 0;
  }
  if (command === "drafts" && args[0]) {
    const file = JSON.parse(readFileSync(join(CACHE, "issues.json"), "utf8"));
    let drafts;
    try {
      drafts = JSON.parse(readFileSync(args[0], "utf8"));
    } catch {
      drafts = null;
    }
    const problems = draftProblems(drafts, file);
    if (problems.length) {
      console.error(problems.join("\n"));
      return 1;
    }
    writeFileSync(join(CACHE, "checked.json"), `${JSON.stringify(drafts, null, 2)}\n`);
    for (const d of drafts) console.log(`#${d.number} ${d.type}, area: ${d.area}, ${d.verdict}${d.duplicateOf ? ` of #${d.duplicateOf}` : ""}${d.missing.length ? `, missing ${d.missing.join(", ")}` : ""}: ${d.gist}`);
    return 0;
  }
  if (command === "apply" && args[0]) {
    const plan = JSON.parse(readFileSync(args[0], "utf8"));
    const problems = planProblems(plan);
    if (problems.length) {
      console.error(problems.join("\n"));
      return 1;
    }
    const calls = planCalls(plan);
    if (!args.includes("--write")) {
      for (const [call, input] of calls) console.log(`gh ${call.join(" ")}${input ? `\n  ${input.replaceAll("\n", "\n  ")}` : ""}`);
      console.log("A dry run: add --write to make these calls.");
      return 0;
    }
    for (const [call, input] of calls) gh(call, input);
    console.log(`${calls.length} calls made.`);
    return 0;
  }
  if (command === "stale") {
    const stale = staleIssues(JSON.parse(gh(["api", `repos/${REPO}/issues?state=open&labels=needs-info&per_page=100`])));
    console.log(stale.length ? stale.map((n) => `#${n}`).join(" ") : "No needs-info issue is 30 days quiet.");
    return 0;
  }
  console.log("Usage: node scripts/issues.mjs <fetch [n ...] | drafts <file> | apply <plan> [--write] | stale>");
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

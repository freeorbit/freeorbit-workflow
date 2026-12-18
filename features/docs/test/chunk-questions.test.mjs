// `wf question table`: the questions a branch logged, with their answers and
// decisions, for a chunk's pull request body (#214).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";
import { branchQuestions, questionTable, runQuestionTable, TABLE_HEADING } from "../lib/logs/chunkQuestions.mjs";
import { OPEN_HEADER, RESOLVED_HEADER } from "../lib/logs/questions.mjs";

const config = merge(DEFAULTS, { areas: [{ id: "review", prefix: "REV", docs: "docs/review" }] });

const openLog = (...rows) => ["# Open questions", "", "## Chunk 3: Risk names", "", ...OPEN_HEADER, ...rows, ""].join("\n");
const resolvedLog = (...rows) => ["# Resolved questions", "", ...RESOLVED_HEADER, ...rows, ""].join("\n");
const decisionsLog = (...rows) => ["# review decisions", "", "| ID | Date | Decision | Why | Status |", "| --- | --- | --- | --- | --- |", ...rows, ""].join("\n");

const decisions = new Map([
  ["D-REV-004", "Risk names follow the client's register."],
  ["D-REV-005", "Exports are CSV first."],
]);

const none = { open: new Map(), resolved: new Set() };

test("the branch's questions are those in either log now and in neither at the base, in ID order", () => {
  const rows = branchQuestions({
    before: { open: new Map([["Q-002", "Chunk 3: Risk names"]]), resolved: new Set(["Q-001"]) },
    open: openLog("| Q-002 | Old and open? | owner | developer | none | 2026-11-01 |", "| Q-014 | Which export comes first? | owner | developer | REV-03 | 2026-12-01 |", "| Q-015 | Does the client want a PDF? | client | developer | none | 2026-12-02 |"),
    resolved: resolvedLog(
      "| Q-001 | Old and settled? | owner | developer | none | 2026-11-01 | 2026-11-02 | D-REV-001 |",
      "| Q-012 | Should risk names match the client's register? | owner | client (monday) | REV-03 | 2026-11-30 | 2026-12-01 | D-REV-004, D-REV-005 |",
      "| Q-013 | Is a dark theme in scope? | designer | developer | none | 2026-11-30 | 2026-12-01 | none: out of scope for this chunk |",
    ),
    decisions,
  });
  assert.deepEqual(rows, [
    { id: "Q-012", question: "Should risk names match the client's register?", answer: "Risk names follow the client's register. Exports are CSV first.", decision: "D-REV-004, D-REV-005" },
    { id: "Q-013", question: "Is a dark theme in scope?", answer: "out of scope for this chunk", decision: "none" },
    { id: "Q-014", question: "Which export comes first?", answer: "Open: waits on owner.", decision: "none yet" },
    { id: "Q-015", question: "Does the client want a PDF?", answer: "Open: waits on the client.", decision: "none yet" },
  ]);
});

test("a decision missing from the logs says so in its answer, and a row in both logs reads as resolved", () => {
  const rows = branchQuestions({
    before: none,
    open: openLog("| Q-020 | Half moved? | owner | developer | none | 2026-12-01 |"),
    resolved: resolvedLog("| Q-020 | Half moved? | owner | developer | none | 2026-12-01 | 2026-12-02 | D-REV-099 |"),
    decisions,
  });
  assert.deepEqual(rows, [{ id: "Q-020", question: "Half moved?", answer: "D-REV-099 is in no decisions file.", decision: "D-REV-099" }]);
});

test("a question logged before the branch counts once the branch resolves it, or moves it under another heading", () => {
  const untied = ["## Not tied to a chunk yet", "", ...OPEN_HEADER, "| Q-007 | Still waiting? | owner | developer | none | 2026-10-01 |", ""].join("\n");
  const rows = branchQuestions({
    // At the base: Q-005 and Q-006 open, Q-007 untied, and Q-001 resolved.
    before: { open: new Map([["Q-005", "Not tied to a chunk yet"], ["Q-006", "Not tied to a chunk yet"], ["Q-007", "Not tied to a chunk yet"]]), resolved: new Set(["Q-001"]) },
    // Now: Q-006 revisited under the chunk, still open; Q-007 untouched.
    open: `${openLog("| Q-006 | Revisited? | owner | developer | none | 2026-10-01 |")}\n${untied}`,
    // Q-005 answered on the branch; Q-001 long settled.
    resolved: resolvedLog("| Q-001 | Old and settled? | owner | developer | none | 2026-10-01 | 2026-10-02 | D-REV-001 |", "| Q-005 | Asked again now? | owner | developer | none | 2026-10-01 | 2026-12-02 | D-REV-004 |"),
    decisions,
  });
  assert.deepEqual(rows.map((row) => [row.id, row.answer]), [
    ["Q-005", "Risk names follow the client's register."],
    ["Q-006", "Open: waits on owner."],
  ]);
});

test("the table has its heading, one row a question, and None. when the branch asked nothing", () => {
  assert.deepEqual(questionTable([]), [TABLE_HEADING, "", "None."]);
  assert.deepEqual(questionTable([{ id: "Q-012", question: "Which first?", answer: "CSV.", decision: "D-REV-005" }]), [
    TABLE_HEADING,
    "",
    "| Question | Answer | Decision |",
    "| --- | --- | --- |",
    "| Q-012 Which first? | CSV. | D-REV-005 |",
  ]);
});

test("wf question table reads the base from git, the logs as they are now, and closed decisions too", (t) => {
  const top = mkdtempSync(join(tmpdir(), "wf-chunk-questions-"));
  t.after(() => rmSync(top, { recursive: true, force: true }));
  const root = top;
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root, encoding: "utf8" }).trim();
  const put = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  put(config.logs.questionsResolved, resolvedLog("| Q-001 | Old and settled? | owner | developer | none | 2026-11-01 | 2026-11-02 | D-REV-001 |"));
  put(`${config.logs.decisions}/review.md`, decisionsLog("| D-REV-001 | 2026-11-02 | Old. | Old. | active |"));
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  git("switch", "-q", "-c", "review/chunk-3");
  put(config.logs.questionsResolved, resolvedLog("| Q-001 | Old and settled? | owner | developer | none | 2026-11-01 | 2026-11-02 | D-REV-001 |", "| Q-002 | Which export first? | owner | developer | none | 2026-12-01 | 2026-12-02 | D-REV-002 |"));
  put(`${config.logs.decisionsClosed}/review.md`, decisionsLog("| D-REV-002 | 2026-12-02 | Exports are CSV first. | Asked. | superseded by D-REV-003 |"));
  git("add", "-A");
  git("commit", "-q", "-m", "chunk");
  // An open question not committed yet is the branch's too.
  put(config.logs.openQuestions, openLog("| Q-003 | Is a dark theme in scope? | designer | developer | none | 2026-12-03 |"));

  const lines = [];
  const was = console.log;
  console.log = (line) => lines.push(line);
  try {
    assert.equal(runQuestionTable(root, config), 0);
  } finally {
    console.log = was;
  }
  assert.deepEqual(lines.slice(4), ["| Q-002 Which export first? | Exports are CSV first. | D-REV-002 |", "| Q-003 Is a dark theme in scope? | Open: waits on designer. | none yet |"]);
});

test("wf question table says which base it could not find", (t) => {
  const root = mkdtempSync(join(tmpdir(), "wf-chunk-questions-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", "-b", "trunk"], { cwd: root });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "one"], { cwd: root });
  assert.throws(() => runQuestionTable(root, config), /no main branch here, on origin or local, that shares history with this one; set design.base/);
});

test("wf question table reads no file through a link, so no text from outside the project reaches the body", { skip: process.platform === "win32" && "a link needs rights on Windows" }, (t) => {
  const top = mkdtempSync(join(tmpdir(), "wf-chunk-questions-"));
  t.after(() => rmSync(top, { recursive: true, force: true }));
  const root = join(top, "app");
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root, encoding: "utf8" }).trim();
  mkdirSync(join(root, config.logs.decisions), { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  git("commit", "-q", "--allow-empty", "-m", "base");
  git("switch", "-q", "-c", "review/chunk-3");
  writeFileSync(join(top, "outside.md"), decisionsLog("| D-REV-001 | 2026-01-01 | Outside text. | x | active |"));
  symlinkSync(join(top, "outside.md"), join(root, config.logs.decisions, "review.md"));
  writeFileSync(join(root, config.logs.questionsResolved), resolvedLog("| Q-001 | Which first? | owner | developer | none | 2026-12-01 | 2026-12-02 | D-REV-001 |"));
  const lines = [];
  const was = console.log;
  console.log = (line) => lines.push(line);
  try {
    runQuestionTable(root, config);
  } finally {
    console.log = was;
  }
  assert.deepEqual(lines.slice(4), ["| Q-001 Which first? | D-REV-001 is in no decisions file. | D-REV-001 |"]);
});

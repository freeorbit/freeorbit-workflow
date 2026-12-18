import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { emptyOpen, emptyResolved } from "../lib/logs/questions.mjs";
import { addQuestion, noteAnswer, blockingRows, storyList, insertRow, looseBullets, nextId, questionCounts, questionProblems, questionRows, resolveQuestion, revisitTriggers, untiedRows } from "../lib/logs/questions.mjs";
import { status } from "../lib/facts.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(join(here, "fixtures/questions", name), "utf8");
const config = (more = {}) => merge(DEFAULTS, { areas: [{ id: "review", prefix: "REV", docs: "docs/review" }], ...more });
const OPEN = DEFAULTS.logs.openQuestions;
const RESOLVED = DEFAULTS.logs.questionsResolved;

/** doc:check's question problems for the given texts, by path. */
function check(texts, more = {}) {
  return questionProblems({ config: config(more), tracked: Object.keys(texts), files: (path) => texts[path] });
}

test("rows are read from each heading's table, with their cells and heading", () => {
  const rows = questionRows(fixture("open.md"));
  assert.deepEqual(rows.map((row) => `${row.id} ${row.needs} ${row.from} ${row.story} ${row.heading}`), [
    "Q-012 owner client (monday) REV-03 CH-03: Risk register",
    "Q-013 developer:backend designer REV-03, REV-04 CH-03: Risk register",
    "Q-014 owner owner none Not tied to a chunk yet",
  ]);
  assert.equal(rows[0].question, "Should risk names match the client's register exactly?");
});

test("a well-formed open and resolved log pass", () => {
  assert.deepEqual(check({ [OPEN]: fixture("open.md"), [RESOLVED]: fixture("resolved.md") }), []);
});

test("the new logs wf init writes pass", () => {
  assert.deepEqual(check({ [OPEN]: emptyOpen({ decisions: "decisions", resolved: "questions-resolved.md" }), [RESOLVED]: emptyResolved({ decisions: "decisions", open: "open-questions.md" }) }), []);
});

test("an old-style log fails on each bullet and the ticked item, until it is listed as loose", () => {
  const found = check({ [OPEN]: fixture("old-open.md") });
  assert.equal(found.filter((problem) => /a ticked question stays here/.test(problem)).length, 1);
  assert.equal(found.filter((problem) => /is a row in its heading's table/.test(problem)).length, 3);
  const loose = check({ [OPEN]: fixture("old-open.md") }, { logs: { looseQuestions: [OPEN] } });
  assert.deepEqual(loose.map((problem) => problem.replace(/:\d+:.*/, "")), [OPEN], "a loose log still fails on a ticked item");
  assert.match(loose[0], /ticked/);
});

test("doc:check holds the IDs, cells, header, and details", () => {
  const head = "| ID | Question | Needs | From | Story | Raised |\n| --- | --- | --- | --- | --- | --- |";
  const bad = [
    "## CH-01",
    "",
    head,
    "| Q-1 | Short? | owner | owner | none | 2026-11-10 |",
    "| Q-002 | Who? | boss | somebody | APP-01 | 10 Nov |",
    `| Q-003 | ${"long ".repeat(31)}| owner | client (monday) | none | 2026-11-10 |`,
    "| Q-003 | Twice? | owner | owner | none | 2026-11-10 |",
    "| Q-004 | Short? | owner | owner | none |",
    "",
    "- **Q-009.** Detail for a row that is not here.",
    "",
    "## CH-02",
    "",
    "| ID | Question | Needs |",
    "| --- | --- | --- |",
  ].join("\n");
  const found = check({ [OPEN]: bad });
  for (const pattern of [
    /Q-1 is not an ID/,
    /Q-002 Needs "boss"/,
    /Q-002 From "somebody"/,
    /Q-002 Story is "none", or story or work item IDs/,
    /Q-002 Raised is a date/,
    /Q-003 Question has 31 words, over 30/,
    /Q-003 is also at/,
    /Q-004 has 5 cells, not 6/,
    /a detail bullet for Q-009/,
    /the table header is \| ID \| Question \| Needs \| From \| Story \| Raised \|/,
  ]) {
    assert.ok(found.some((problem) => pattern.test(problem)), `${pattern} in:\n${found.join("\n")}`);
  }
});

test("an ID used in both logs fails, and a resolved row needs its date and decision", () => {
  const resolved = fixture("resolved.md").replace("| D-ST-004 |", "| decided |").replace("| 2026-11-10 | none:", "| 2026-11-01 | none:");
  const open = fixture("open.md").replace("Q-014", "Q-001");
  const found = check({ [OPEN]: open, [RESOLVED]: resolved });
  assert.ok(found.some((problem) => /Q-001 is also at docs\/log\/open-questions.md/.test(problem)), found.join("\n"));
  assert.ok(found.some((problem) => /Q-001 Decision cites decision IDs/.test(problem)));
  assert.ok(found.some((problem) => /Q-011 is resolved before it was raised/.test(problem)));
});

test("counts per heading take table rows and old bullets, not details", () => {
  assert.deepEqual(questionCounts(fixture("open.md")), [
    { heading: "CH-03: Risk register", count: 2 },
    { heading: "Not tied to a chunk yet", count: 1 },
  ]);
  assert.deepEqual(questionCounts(fixture("old-open.md")), [
    { heading: "CH-01: skeleton and sign-in", count: 2 },
    { heading: "Not tied to a chunk yet", count: 1 },
  ]);
  assert.deepEqual(looseBullets("- **Q-001.** detail\n- old\n  - nested").map((bullet) => bullet.line), [2]);
});

test("only rows under a chunk's heading block a merge", () => {
  assert.deepEqual(blockingRows(fixture("open.md")).map((row) => `${row.id} ${row.role}`), ["Q-012 owner", "Q-013 developer:backend"]);
});

test("the next ID is past every one in both logs", () => {
  assert.equal(nextId([fixture("open.md"), fixture("resolved.md")]), "Q-015");
  assert.equal(nextId(["", ""]), "Q-001");
});

test("a row goes into its heading's table, which is made in place of None. or before the untied heading", () => {
  const start = emptyOpen({ decisions: "decisions", resolved: "questions-resolved.md" });
  const one = insertRow(start, "Not tied to a chunk yet", "", "| Q-001 | A? | owner | owner | none | 2026-11-10 |");
  assert.doesNotMatch(one, /None\./);
  const two = insertRow(one, "CH-02", "Search", "| Q-002 | B? | owner | owner | none | 2026-11-10 |");
  assert.ok(two.indexOf("## CH-02: Search") < two.indexOf("## Not tied to a chunk yet"));
  const three = insertRow(two, "CH-02", "Search", "| Q-003 | C? | owner | owner | none | 2026-11-10 |");
  assert.deepEqual(questionRows(three).map((row) => `${row.id} ${row.heading}`), ["Q-002 CH-02: Search", "Q-003 CH-02: Search", "Q-001 Not tied to a chunk yet"]);
  assert.deepEqual(check({ [OPEN]: three }), []);
});

test("add assigns the next ID and refuses a bad cell; resolve moves the row, its detail, and leaves None.", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-questions-"));
  mkdirSync(join(root, "docs/log"), { recursive: true });
  writeFileSync(join(root, OPEN), fixture("open.md"));
  writeFileSync(join(root, RESOLVED), fixture("resolved.md"));
  const id = addQuestion(root, config(), { chunk: "none", question: "Can a client add a risk?", needs: "owner", from: "client (monday)", date: "2026-11-15" });
  assert.equal(id, "Q-015");
  assert.throws(() => addQuestion(root, config(), { chunk: "none", question: "Q?", needs: "boss", from: "owner", date: "2026-11-15" }), /Needs "boss"/);
  // A teammate's board comment is logged as the board-feedback skill says, team (<channel>).
  assert.equal(addQuestion(root, config(), { chunk: "none", question: "Should a teammate's note count?", needs: "owner", from: "team (monday)", date: "2026-11-15" }), "Q-016");
  for (const from of ["team", "team ()", "staff (monday)", "team (a (b))"]) {
    assert.throws(() => addQuestion(root, config(), { chunk: "none", question: "Q?", needs: "owner", from, date: "2026-11-15" }), /is a role, "client \(<channel>\)", or "team \(<channel>\)"/, from);
  }

  resolveQuestion(root, config(), "Q-012", "D-REV-001", "2026-11-16");
  resolveQuestion(root, config(), "Q-013", "none: the import keeps every field", "2026-11-16");
  const open = readFileSync(join(root, OPEN), "utf8");
  assert.doesNotMatch(open, /Q-012|Q-013/, "the rows and their details are gone");
  assert.match(open, /## CH-03: Risk register\n\nNone\.\n/);
  const resolved = questionRows(readFileSync(join(root, RESOLVED), "utf8"));
  assert.deepEqual(resolved.map((row) => `${row.id} ${row.resolved} ${row.decision}`), [
    "Q-001 2026-11-10 D-ST-004",
    "Q-011 2026-11-10 none: approved as drafted",
    "Q-012 2026-11-16 D-REV-001",
    "Q-013 2026-11-16 none: the import keeps every field",
  ]);
  assert.throws(() => resolveQuestion(root, config(), "Q-014", "because", "2026-11-16"), /decision IDs/);
  assert.throws(() => resolveQuestion(root, config(), "Q-099", "D-REV-001", "2026-11-16"), /Q-099 is not in/);
  assert.deepEqual(check({ [OPEN]: open, [RESOLVED]: readFileSync(join(root, RESOLVED), "utf8") }), []);
});

test("resolve keeps the answers brought in from a team server, under the row in the resolved log, and drops the rest of its detail", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-questions-answers-"));
  mkdirSync(join(root, "docs/log"), { recursive: true });
  writeFileSync(join(root, OPEN), fixture("open.md"));
  writeFileSync(join(root, RESOLVED), fixture("resolved.md"));
  const id = addQuestion(root, config(), { chunk: "none", question: "Which path?", needs: "owner", from: "developer", date: "2026-11-15", revisit: "the next ask about route", note: "Ask Ana", asked: { page: "route", question: "path" } });
  noteAnswer(root, config(), id, "Answer (ana, on the team server, 2026-11-16): street STREET (note: the park is dark)");
  noteAnswer(root, config(), id, "Answer (bo, on the team server, 2026-11-17): park PARK");
  resolveQuestion(root, config(), id, "none: decided in chat", "2026-11-18");
  const resolved = readFileSync(join(root, RESOLVED), "utf8");
  assert.match(resolved, new RegExp(`- \\*\\*${id}\\.\\*\\* Answer \\(ana, on the team server, 2026-11-16\\): street STREET \\(note: the park is dark\\)\n  - Answer \\(bo, on the team server, 2026-11-17\\): park PARK\n$`));
  assert.doesNotMatch(resolved, /Ask Ana|Revisit when|Asked on the ask page/, "the rest of its detail goes");
  // A row resolved after it lands in the table, above the answers.
  resolveQuestion(root, config(), "Q-012", "D-REV-001", "2026-11-18");
  const after = readFileSync(join(root, RESOLVED), "utf8");
  assert.deepEqual(questionRows(after).map((row) => row.id).slice(-2), [id, "Q-012"]);
  assert.deepEqual(check({ [OPEN]: readFileSync(join(root, OPEN), "utf8"), [RESOLVED]: after }), []);
});

test("a row a union merge put below another branch's answer bullet is still the resolved table's", () => {
  const head = "| ID | Question | Needs | From | Story | Raised | Resolved | Decision |\n| --- | --- | --- | --- | --- | --- | --- | --- |";
  // Branch A added Q-002 and its answer; main added Q-003; git's union merge keeps both, A's first.
  const merged = `# Resolved questions\n\n${head}\n| Q-001 | One? | owner | developer | none | 2026-11-01 | 2026-11-02 | none: done |\n| Q-002 | Two? | owner | developer | none | 2026-11-01 | 2026-11-03 | none: done |\n\n- **Q-002.** Answer (ana, on the team server, 2026-11-03): yes\n| Q-003 | Three? | owner | developer | none | 2026-11-01 | 2026-11-03 | none: done |\n`;
  assert.deepEqual(questionRows(merged).map((row) => row.id), ["Q-001", "Q-002", "Q-003"]);
  assert.equal(nextId([merged]), "Q-004", "no ID is given twice");
  assert.deepEqual(check({ [RESOLVED]: merged }), []);
  // A paragraph still ends a table, as a heading does.
  assert.deepEqual(questionRows(`${head}\n| Q-001 | One? | owner | developer | none | 2026-11-01 | 2026-11-02 | none: done |\n\nA note.\n| Q-009 | Stray? |`).map((row) => row.id), ["Q-001"]);
});

const UNTIED_LOG = [
  "# Open questions",
  "",
  "## CH-03: Risk register",
  "",
  "| ID | Question | Needs | From | Story | Raised |",
  "| --- | --- | --- | --- | --- | --- |",
  "| Q-012 | Which fields does the import keep? | owner | owner | none | 2026-11-14 |",
  "",
  "- **Q-012.** Revisit when: never read, since a chunk's question comes back at its chunk.",
  "",
  "## Not tied to a chunk yet",
  "",
  "| ID | Question | Needs | From | Story | Raised |",
  "| --- | --- | --- | --- | --- | --- |",
  "| Q-014 | When does inviting users become a story? | owner | owner | none | 2026-11-10 |",
  "| Q-015 | When does the code get a linter? | developer | owner | none | 2026-11-11 |",
  "| Q-016 | When is the board public? | owner | owner | none | 2026-11-11 |",
  "",
  "- **Q-014.** Revisit when: email sending is built.",
  "- **Q-015.** Not yet, from a check on 2026-11-11.",
  "  - Revisit when: a lint-catchable finding comes up twice.",
  "  - Revisit when: a second trigger is ignored; the first one counts.",
  "- **Q-016.** No trigger here.",
  "Revisit when: a line outside any detail is not a trigger.",
  "",
].join("\n");

test("a revisit trigger is read from a question's detail bullet or a sub-bullet, first one only", () => {
  assert.deepEqual(Object.fromEntries(revisitTriggers(UNTIED_LOG)), {
    "Q-012": "never read, since a chunk's question comes back at its chunk.",
    "Q-014": "email sending is built.",
    "Q-015": "a lint-catchable finding comes up twice.",
  });
  assert.deepEqual(untiedRows(UNTIED_LOG).map((row) => `${row.id} ${row.role} ${row.revisit}`), [
    "Q-014 owner email sending is built.",
    "Q-015 developer a lint-catchable finding comes up twice.",
    "Q-016 owner null",
  ]);
  assert.deepEqual(check({ [OPEN]: UNTIED_LOG.replace(/^Revisit when: a line.*\n/m, "") }), [], "triggers pass doc:check");
});

test("add --revisit writes the trigger bullet for an untied question, and refuses one under a chunk", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-questions-"));
  mkdirSync(join(root, "docs/log"), { recursive: true });
  writeFileSync(join(root, OPEN), emptyOpen({ decisions: "decisions", resolved: "questions-resolved.md" }));
  const first = addQuestion(root, config(), { chunk: "none", question: "When does the code get a linter?", needs: "developer", from: "owner", date: "2026-11-11", revisit: "a finding  comes\nup twice" });
  const second = addQuestion(root, config(), { chunk: "none", question: "When is the board public?", needs: "owner", from: "owner", date: "2026-11-11", revisit: "the client asks" });
  addQuestion(root, config(), { chunk: "none", question: "No trigger?", needs: "owner", from: "owner", date: "2026-11-11" });
  const text = readFileSync(join(root, OPEN), "utf8");
  assert.match(text, /\| Q-003 \| No trigger\? .*\|\n\n- \*\*Q-001\.\*\* Revisit when: a finding comes up twice\n- \*\*Q-002\.\*\* Revisit when: the client asks\n$/);
  assert.deepEqual(untiedRows(text).map((row) => `${row.id} ${row.revisit}`), [`${first} a finding comes up twice`, `${second} the client asks`, "Q-003 null"]);
  assert.deepEqual(check({ [OPEN]: text }), []);
  assert.throws(() => addQuestion(root, config(), { chunk: "CH-01", question: "Q?", needs: "owner", from: "owner", date: "2026-11-11", revisit: "later" }), /only|untied/);
});

test("doc:facts status lists each untied question's trigger and names those with none", async () => {
  const lines = await status({ root: tmpdir(), config: config(), tracked: [OPEN], files: () => UNTIED_LOG });
  assert.ok(lines.includes("  Revisit Q-014 (owner) when: email sending is built."), lines.join("\n"));
  assert.ok(lines.includes("  Revisit Q-015 (developer) when: a lint-catchable finding comes up twice."));
  assert.ok(lines.includes("  No revisit trigger: Q-016"));
  assert.ok(!lines.some((line) => line.includes("Q-012")), "a chunk's question is not listed");
});

test("question add keeps every story ID given", () => {
  assert.equal(storyList([]), "none");
  assert.equal(storyList(["none"]), "none");
  assert.equal(storyList(["GM-01"]), "GM-01");
  assert.equal(storyList(["GM-01", "GM-02,GM-03", "GM-02"]), "GM-01, GM-02, GM-03");
  assert.equal(storyList(["GM-01, GM-04"]), "GM-01, GM-04");
});

test("a question's note goes under its revisit trigger, which runs to the end of its line", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-questions-note-"));
  mkdirSync(join(root, "docs/log"), { recursive: true });
  writeFileSync(join(root, OPEN), fixture("open.md"));
  writeFileSync(join(root, RESOLVED), fixture("resolved.md"));
  const id = addQuestion(root, config(), { chunk: "none", question: "Who writes the copy?", needs: "designer", from: "developer", date: "2026-11-19", revisit: "the next ask about x", note: "Sam has a draft" });
  const text = readFileSync(join(root, OPEN), "utf8");
  assert.match(text, new RegExp(`- \\*\\*${id}\\.\\*\\* Revisit when: the next ask about x\\n  - Note: Sam has a draft\\n`));
  assert.deepEqual(check({ [OPEN]: text }), [], "and the log still checks");
});

test("an answer from a team server is noted under its question: under its detail bullet, or as one", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-questions-"));
  mkdirSync(join(root, "docs/log"), { recursive: true });
  writeFileSync(join(root, OPEN), emptyOpen({ decisions: "decisions", resolved: "questions-resolved.md" }));
  const withDetail = addQuestion(root, config(), { chunk: "none", question: "Tabs?", needs: "designer", from: "owner", date: "2026-11-23", revisit: "the frames are done" });
  const bare = addQuestion(root, config(), { chunk: "CH-01", question: "Icons?", needs: "designer", from: "owner", date: "2026-11-23" });
  noteAnswer(root, config(), withDetail, "Answer (ana, on the team server, 2026-11-23): Tabs.");
  noteAnswer(root, config(), bare, "Answer (ana, on the team server, 2026-11-23): None.");
  const text = readFileSync(join(root, OPEN), "utf8");
  assert.match(text, /- \*\*Q-001\.\*\* Revisit when: the frames are done\n {2}- Answer \(ana, on the team server, 2026-11-23\): Tabs\./);
  assert.match(text, /- \*\*Q-002\.\*\* Answer \(ana, on the team server, 2026-11-23\): None\./);
  assert.equal(questionRows(text).length, 2, "the rows stay open");
  assert.throws(() => noteAnswer(root, config(), "Q-009", "x"), /Q-009 is not in/);
});

test("a questions log checked out with Windows line endings takes a new question under its own heading, not a second one", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-questions-"));
  mkdirSync(join(root, "docs/log"), { recursive: true });
  writeFileSync(join(root, OPEN), fixture("open.md").replace(/\n/g, "\r\n"));
  writeFileSync(join(root, RESOLVED), fixture("resolved.md").replace(/\n/g, "\r\n"));
  assert.equal(addQuestion(root, config(), { chunk: "none", question: "Can a client add a risk?", needs: "owner", from: "owner", date: "2026-11-15" }), "Q-015");
  const text = readFileSync(join(root, OPEN), "utf8");
  assert.equal(text.split("\n").filter((line) => line.replace(/\r$/, "") === "## Not tied to a chunk yet").length, 1);
});

test("a resolve that cannot write the resolved log, in its old form with no table, leaves the question open", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-questions-"));
  mkdirSync(join(root, "docs/log"), { recursive: true });
  writeFileSync(join(root, OPEN), fixture("open.md"));
  writeFileSync(join(root, RESOLVED), "# Resolved questions\n\n- Q-001: an old bullet.\n");
  assert.throws(() => resolveQuestion(root, config(), "Q-012", "D-REV-001", "2026-11-16"), /no resolved table/);
  assert.ok(questionRows(readFileSync(join(root, OPEN), "utf8")).some((row) => row.id === "Q-012"), "still in the open log");
});

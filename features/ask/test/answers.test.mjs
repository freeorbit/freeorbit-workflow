// `wf ask answers`, `import`, `record`, `wait`, and `export`: the answers checked, read as Markdown, recorded, waited for, and carried out.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { answered, answersMarkdown, askState, checkAnswers, localTime, recordAnswers } from "../lib/life/answers.mjs";
import { runAsk } from "../lib/command.mjs";
import { EXAMPLES } from "../lib/command/build.mjs";
import { answersFromText } from "../lib/command/answers.mjs";
import { buildPage, exportHtml } from "../lib/page.mjs";
import { answersPath } from "../lib/life/store.mjs";
import { normalize } from "../lib/spec.mjs";
import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { KIT_KINDS } from "../../../shared/kinds.mjs";
import { projectKey } from "../lib/view/view.mjs";
import { emptyFile } from "../../docs/lib/logs/decisions.mjs";
import { answerSteps, example, project } from "./fixtures/ask.mjs";

const here = dirname(fileURLToPath(import.meta.url));

test("the agent's answers are brief: a count, then only the answers that are not plain agreements", () => {
  const raw = example("testdata");
  raw.tables[0].rows = Array.from({ length: 12 }, (_, i) => ({ id: `R-${i + 1}`, cells: [`Rule ${i + 1}`, "limit", "none"], recommended: "ok" }));
  const { spec } = normalize(raw);
  const answers = Object.fromEntries(spec.questions.map((q) => [q.id, { choice: "ok" }]));
  answers["R-ACC.R-3"] = { choice: "wrong" };
  answers["R-ACC.R-5"] = { choice: "ok", note: "but see the fixture" };
  delete answers["R-ACC.R-7"];
  const record = { id: spec.id, hash: spec.hash, submitted: "2026-11-15T10:03:00.000Z", answers };
  const brief = answersMarkdown(spec, record, {}, { brief: true });
  assert.match(brief, /11 of 12 answered: 9 as recommended with nothing added, 2 other, 1 open\./);
  assert.match(brief, /Only the 3 that are not as recommended are listed; npx wf ask answers accounts-rules --all lists every one\./);
  assert.deepEqual(brief.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.match(/R-\d+/)[0]), ["R-3", "R-5", "R-7"]);
  assert.match(brief, /but see the fixture/);
  // In full, and for a page with few agreements, every answer is listed.
  assert.equal(answersMarkdown(spec, record).split("\n").filter((l) => l.startsWith("- ")).length, 12);
  const { spec: small } = normalize(example("batch"));
  const few = answersMarkdown(small, { id: small.id, hash: small.hash, submitted: "2026-11-15T10:03:00.000Z", answers: Object.fromEntries(small.questions.map((q) => [q.id, { choice: q.type === "many" ? [].concat(q.recommended) : q.recommended }])) }, {}, { brief: true });
  assert.equal(few.split("\n").filter((l) => l.startsWith("- ")).length, small.questions.length);
  assert.match(few, /3 of 3 answered: 3 as recommended with nothing added, 0 other, 0 open\./);
});

test("the agent reads the time the person's clock showed", () => {
  const raw = example("testdata");
  const { root, view } = project(raw);
  const { spec } = buildPage(root, view, raw, KIT_KINDS);
  const sent = "2026-11-14T23:02:41.017Z";
  const d = new Date(sent);
  const two = (n) => String(n).padStart(2, "0");
  assert.equal(localTime(sent), `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`);
  assert.match(answersMarkdown(spec, { id: spec.id, hash: spec.hash, submitted: sent, answers: {} }), new RegExp(`answered ${localTime(sent)}`));
  assert.equal(localTime("not a time"), "not a time");
});

test("the steps say what a plain agreement is, and which rows each filter shows", () => {
  const S = answerSteps();
  const raw = example("testdata");
  raw.tables[0].rows = Array.from({ length: 12 }, (_, i) => ({ id: `R-${i + 1}`, cells: [`Rule ${i + 1}`, "limit", "none"], recommended: "ok" }));
  const { spec } = normalize(raw);
  const [a, b, c, d] = spec.questions;
  const answers = { [a.id]: { choice: "ok" }, [b.id]: { choice: "wrong" }, [c.id]: { choice: "ok", note: "see the fixture" } };
  // A plain agreement is the recommendation with nothing added; the agent's Markdown and the receipt read this one rule.
  assert.deepEqual([a, b, c, d].map((q) => S.asRecommended(q, answers[q.id])), [true, false, false, false]);
  assert.deepEqual([a, b, c, d].map((q) => S.rowShows("open", q, answers[q.id])), [false, false, false, true]);
  assert.deepEqual([a, b, c, d].map((q) => S.rowShows("other", q, answers[q.id])), [false, true, true, true]);
  assert.deepEqual([a, b, c, d].map((q) => S.rowShows("all", q, answers[q.id])), [true, true, true, true]);
});

test("answers keep to what the page asks", () => {
  const { spec } = normalize(example("decision"));
  const good = checkAnswers(spec, { id: spec.id, hash: spec.hash, answers: { layout: { choice: "list", note: "longer is fine", junk: 1 } } }, KIT_KINDS);
  assert.deepEqual(good.answers.answers, { layout: { choice: "list", note: "longer is fine" } });
  assert.equal(good.answers.partial, true);
  assert.deepEqual(good.answers.open, ["empty"]);
  const fail = (answers, hash = spec.hash) => checkAnswers(spec, { id: spec.id, hash, answers }, KIT_KINDS).problems?.join("\n") ?? "";
  assert.match(fail({ layout: { choice: "grid" } }), /not one of its options/);
  assert.match(fail({ nope: { choice: "a" } }), /not a question on this page/);
  assert.match(fail({ layout: { choice: "tabs" } }, "000000000000"), /an older page/);
  assert.match(fail({ layout: { pins: [] } }), /takes no pins/);
  assert.match(fail({ layout: { note: "x".repeat(5001) } }), /at most 5000/);
  const { spec: pairs } = normalize(example("compare"));
  const pin = (p) => checkAnswers(pairs, { id: pairs.id, hash: pairs.hash, answers: { "accounts-wide": { pins: [p] } } }, KIT_KINDS);
  assert.deepEqual(pin({ picture: 1, x: 10.4, y: 20, kind: "bug", text: "clipped", box: 1 }).answers.answers["accounts-wide"].pins, [{ picture: 1, x: 10, y: 20, kind: "bug", text: "clipped", box: 1 }]);
  assert.match(pin({ picture: 2, x: 1, y: 1, kind: "bug" }).problems.join(), /a pin has/);
  assert.match(pin({ picture: 0, x: 1, y: 1, kind: "shiny" }).problems.join(), /a pin has/);
  for (const kind of ["constructor", "toString", "__proto__"]) assert.match(pin({ picture: 0, x: 1, y: 1, kind }).problems.join(), /a pin has/, `${kind} is no pin kind`);
  const { spec: rank } = normalize(example("rank"));
  assert.match(checkAnswers(rank, { id: rank.id, hash: rank.hash, answers: { order: { order: ["search"] } } }, KIT_KINDS).problems.join(), /every item once/);
  assert.equal(answered({ decide: "later" }), true);
  assert.equal(answered({ note: "only a note" }), true, "a note alone is the answer");
  assert.equal(answered({ note: "  " }), false);
});

test("the answers read as Markdown, and the page's copied text reads back", () => {
  const { spec } = normalize(example("compare"));
  const record = checkAnswers(spec, { id: spec.id, hash: spec.hash, submitted: "2026-11-13T09:30:00Z", answers: { "accounts-wide": { choice: "drift", pins: [{ picture: 1, x: 640, y: 380, kind: "drift", text: "tags clipped", box: 1 }] }, "accounts-narrow": { decide: "agent" } } }, KIT_KINDS).answers;
  const md = answersMarkdown(spec, record);
  assert.ok(md.startsWith(`# Accounts: frame against the app (accounts-drift), answered ${localTime("2026-11-13T09:30:00Z")}\n`));
  assert.match(md, /- \*\*accounts-wide\*\* Accounts, wide: do these match\?: \*\*drift\*\* Drifts from the frame\.\n  - Pin 1 on App at 640, 380 \(drift\), in box 1: tags clipped/);
  assert.match(md, /- \*\*accounts-narrow\*\* .*: you decide\./);
  const { spec: grouped } = normalize(example("batch"));
  const notes = answersMarkdown(grouped, { answers: { retention: { choice: "30", note: "fine" }, icon: { choice: "dot" } } });
  assert.match(notes, /  - Note: fine\n\n## designer\n/, "a heading after a note still has its blank line");
  const copied = `Answers to the ask page x.\n\n\`\`\`json\n${JSON.stringify({ id: "x", answers: {} })}\n\`\`\`\n`;
  assert.deepEqual(answersFromText(copied), { id: "x", answers: {} });
  assert.deepEqual(answersFromText('{"id":"y"}'), { id: "y" });
});

test("record writes later answers as open questions and recorded choices as decisions", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-ask-record-"));
  const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }] });
  mkdirSync(join(root, "docs/log/decisions"), { recursive: true });
  writeFileSync(join(root, config.logs.openQuestions), readFileSync(join(here, "../../docs/test/fixtures/questions/open.md"), "utf8"));
  writeFileSync(join(root, config.logs.questionsResolved), readFileSync(join(here, "../../docs/test/fixtures/questions/resolved.md"), "utf8"));
  writeFileSync(join(root, "docs/log/decisions/app.md"), emptyFile({ id: "app", prefix: "APP", title: "app" }));
  const { spec } = normalize(example("decision"));
  const lines = recordAnswers(root, config, spec, { answers: { layout: { choice: "tabs" }, empty: { decide: "later" } } }, "2026-11-13");
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^layout: /);
  assert.match(readFileSync(join(root, "docs/log/decisions/app.md"), "utf8"), /How should the accounts list be laid out\? Tabs per provider/);
  assert.match(lines[1], /^empty: open question Q-\d{3}, for owner$/, "with no one picked, the question's own role, else the owner");
  assert.match(readFileSync(join(root, config.logs.openQuestions), "utf8"), /What does the screen say with no accounts\?/);
  const [, first] = lines[1].match(/(Q-\d{3})/);
  assert.match(readFileSync(join(root, config.logs.openQuestions), "utf8"), new RegExp(`- \\*\\*${first}\\.\\*\\* Asked on the ask page ${spec.id}, question empty\\.`), "the row says where it was asked");
  // Recorded again, the same page's question is not recorded twice.
  assert.deepEqual(recordAnswers(root, config, spec, { answers: { empty: { decide: "later" } } }, "2026-11-13"), [`empty: already open question ${first}, from this page`]);
  // Left for a person the page lists, with a note, which goes under the question.
  const other = { ...spec, id: "other-page" };
  const later = recordAnswers(root, config, other, { answers: { empty: { decide: "later", for: "designer", note: "Sam has the copy" } } }, "2026-11-13");
  const [, id] = later[0].match(/^empty: open question (Q-\d{3}), for designer$/);
  const open = readFileSync(join(root, config.logs.openQuestions), "utf8");
  assert.match(open, new RegExp(`\\| ${id} \\| What does the screen say with no accounts\\? \\| designer \\|`));
  assert.match(open, new RegExp(`- \\*\\*${id}\\.\\*\\* Note: Sam has the copy\n  - Asked on the ask page other-page, question empty\\.`), "a chunk's question has no trigger, so the note is its detail");
  assert.match(recordAnswers(root, config, { ...spec, id: "third-page" }, { answers: { empty: { decide: "later", for: "boss" } } }, "2026-11-13")[0], /^empty: not recorded: .*Needs "boss"/, "a role the project does not have is refused");
});

test("a question left for later may name who it is for, and only then", () => {
  const { spec } = normalize(example("decision"));
  const check = (value) => checkAnswers(spec, { id: spec.id, hash: spec.hash, answers: { empty: value } }, KIT_KINDS);
  assert.equal(check({ decide: "later", for: "designer" }).answers.answers.empty.for, "designer");
  assert.equal(check({ decide: "later", for: "developer:frontend" }).answers.answers.empty.for, "developer:frontend");
  assert.match(check({ decide: "agent", for: "designer" }).problems.join(), /for is only with decide "later"/);
  assert.match(check({ decide: "later", for: "Designer; rm" }).problems.join(), /for is a role, such as designer, or client/);
  assert.match(answersMarkdown(spec, { answers: { empty: { decide: "later", for: "client" } } }), /later, for client/);
});

test("Ask again: a question left for later goes under the chunk picked, or comes back on a day, and doc:check says when the day has come", async () => {
  const { spec } = normalize(example("decision"));
  const check = (value) => checkAnswers(spec, { id: spec.id, hash: spec.hash, answers: { empty: value } }, KIT_KINDS);
  assert.equal(check({ decide: "later", again: "chunk:CH-40" }).answers.answers.empty.again, "chunk:CH-40");
  assert.equal(check({ decide: "later", again: "date:2027-01-15" }).answers.answers.empty.again, "date:2027-01-15");
  assert.match(check({ decide: "agent", again: "chunk:CH-40" }).problems.join(), /again is only with decide "later"/);
  for (const bad of ["chunk:../x", "date:2027-02-30", "date:2027-13-01", "soon"]) assert.match(check({ decide: "later", again: bad }).problems.join(), /again is chunk:<id>/, bad);
  assert.match(answersMarkdown(spec, { answers: { empty: { decide: "later", again: "date:2027-01-15" } } }), /later, asked again on 2027-01-15/);

  const root = mkdtempSync(join(tmpdir(), "wf-ask-again-"));
  const config = merge(DEFAULTS, {});
  mkdirSync(join(root, "docs/log"), { recursive: true });
  writeFileSync(join(root, config.logs.openQuestions), readFileSync(join(here, "../../docs/test/fixtures/questions/open.md"), "utf8"));
  writeFileSync(join(root, config.logs.questionsResolved), readFileSync(join(here, "../../docs/test/fixtures/questions/resolved.md"), "utf8"));
  writeFileSync(join(root, config.buildOrder.file), "# Build order\n\n| Chunk | Title | Who | Status |\n| --- | --- | --- | --- |\n| CH-40 | Export | developer | Not started |\n| CH-41 | Search | developer | Done |\n");
  // A chunk the build order has not got still to do moves nothing: an answer from anyone else keeps a question under its own.
  const kept = recordAnswers(root, config, { ...spec, id: "kept-page" }, { answers: { empty: { decide: "later", again: "chunk:CH-41" } } }, "2026-12-19");
  assert.match(kept[0], /CH-41 is not a chunk the build order has still to do, so it stays under CH-12/);
  // A later chunk: the question goes under it, whose merge it then holds.
  const moved = recordAnswers(root, config, spec, { answers: { empty: { decide: "later", again: "chunk:CH-40" } } }, "2026-12-19");
  assert.deepEqual(moved.slice(1), ["empty: asked again when CH-40 starts"]);
  const [, first] = moved[0].match(/(Q-\d{3})/);
  const open = () => readFileSync(join(root, config.logs.openQuestions), "utf8");
  assert.match(open(), new RegExp(`## CH-40\\n\\n[^#]*\\| ${first} \\|`));
  // A day, for a chunk's question: it stays under its chunk, and the day goes with its note.
  recordAnswers(root, config, { ...spec, id: "dated" }, { answers: { empty: { decide: "later", again: "date:2027-01-15", note: "After the launch" } } }, "2026-12-19");
  assert.match(open(), /Note: After the launch Ask again on 2027-01-15\./);
  // A day, for an untied question: its trigger, which doc:check notes once the day has come.
  const untied = { ...spec, id: "untied", chunk: "", questions: spec.questions.map((q) => ({ ...q, chunk: "" })) };
  const [line] = recordAnswers(root, config, untied, { answers: { empty: { decide: "later", again: "date:2027-01-15" } } }, "2026-12-19");
  const [, id] = line.match(/(Q-\d{3})/);
  assert.match(open(), new RegExp(`- \\*\\*${id}\\.\\*\\* Revisit when: on 2027-01-15`));
  const { questionWarnings } = await import("../../docs/lib/logs/questions.mjs");
  const warn = (today) => questionWarnings({ config, tracked: [config.logs.openQuestions], files: () => open() }, today);
  assert.deepEqual(warn("2027-01-14"), []);
  assert.match(warn("2027-01-15")[0], new RegExp(`${id} was to be asked again on 2027-01-15`));

  // The page offers the build order's chunks not done.
  writeFileSync(join(root, "package.json"), "{}");
  const { page } = buildPage(root, join(root, ".cache/view"), { id: "later-chunks", title: "Chunks", questions: [{ id: "a", text: "Which?", type: "text" }] }, KIT_KINDS, {}, { ctx: { config } });
  assert.match(readFileSync(page, "utf8"), /"chunks":\[\{"id":"CH-40","title":"Export"\}\]/);
});

test("wait returns once answers to the page as it is now are sent, and export makes one offline file", async () => {
  const raw = example("rank");
  const { root, view } = project(raw);
  writeFileSync(join(root, "package.json"), "{}");
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow/config.json"), "{}");
  spawnSync("git", ["init", "-q"], { cwd: root });
  const cwd = process.cwd();
  process.chdir(root);
  try {
    const out = [];
    const log = (line) => out.push(line);
    process.env.CLAUDE_CODE_HOST_SESSION_ID = "local_first123";
    assert.equal(await runAsk(["page", join(EXAMPLES, "rank.json")], log), 0);
    assert.match(out.join("\n"), new RegExp(`Open: http://127\\.0\\.0\\.1:8765/${projectKey(root)}/ask/next-chunks/index\\.html`));
    // Another session's page that still waits is not replaced without --replace.
    const mine = process.env.CLAUDE_CODE_HOST_SESSION_ID;
    process.env.CLAUDE_CODE_HOST_SESSION_ID = "local_other123";
    await assert.rejects(runAsk(["page", join(EXAMPLES, "rank.json")], log), /another session \(local_\w+\) is still waiting on the ask page next-chunks/);
    assert.equal(await runAsk(["page", join(EXAMPLES, "rank.json"), "--replace"], log), 0);
    if (mine === undefined) delete process.env.CLAUDE_CODE_HOST_SESSION_ID;
    else process.env.CLAUDE_CODE_HOST_SESSION_ID = mine;
    const spec = JSON.parse(readFileSync(join(view, "ask/next-chunks/spec.json"), "utf8"));
    // While wait runs, the page is marked as waited on, and the mark goes when it ends.
    const waiting = runAsk(["wait", "next-chunks", "--timeout", "0.6"], log);
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(existsSync(join(view, "ask/next-chunks/waiting.json")), true);
    assert.equal(await waiting, 3);
    assert.equal(existsSync(join(view, "ask/next-chunks/waiting.json")), false);
    const file = answersPath(view, "next-chunks");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ id: "next-chunks", hash: spec.hash, submitted: "2026-11-13T10:00:00Z", answers: { order: { order: ["labels", "search", "offline"] } } }));
    const later = (Date.now() + 2000) / 1000;
    utimesSync(file, later, later);
    out.length = 0;
    assert.equal(await runAsk(["wait", "next-chunks", "--timeout", "5"], log), 0);
    assert.match(out.join("\n"), /order: Labels → Search → Offline mode/);
    assert.equal(await runAsk(["export", "next-chunks"], log), 0);
    const html = readFileSync(join(view, "ask/next-chunks/export/next-chunks.html"), "utf8");
    assert.match(html, /"offline":true/);
    assert.match(html, /<meta name="wf-token" content="">/);
    assert.ok(existsSync(join(view, "ask/next-chunks/export/next-chunks.md")));
    writeFileSync(join(root, "back.json"), `Answers\n\`\`\`json\n${JSON.stringify({ id: "next-chunks", hash: spec.hash, answers: { order: { decide: "agent" } } })}\n\`\`\``);
    assert.equal(await runAsk(["import", join(root, "back.json")], log), 1, "a rank question has no decide");
  } finally {
    process.chdir(cwd);
  }
});

test("an exported page carries its pictures inside it", () => {
  const raw = example("frame-review");
  const { root, view } = project(raw);
  const { spec } = buildPage(root, view, raw, KIT_KINDS);
  const html = exportHtml(view, spec, KIT_KINDS, null);
  assert.match(html, /data:image\/png;base64,/);
  assert.doesNotMatch(html, /"src":"p\//);
});

test("an exported launch page carries the pictures in its runs' details", () => {
  const raw = example("launch");
  const { root, view } = project(raw);
  const { spec } = buildPage(root, view, raw, KIT_KINDS);
  const html = exportHtml(view, spec, KIT_KINDS, null);
  assert.match(html, /data:image\/png;base64,/);
  assert.doesNotMatch(html, /"src":"p\//, "no picture is left pointing at the view folder");
});

test("answered means one thing: sent after the page was built, for the page as it is", () => {
  const raw = example("decision");
  const { root, view } = project(raw);
  const { spec } = buildPage(root, view, raw, KIT_KINDS);
  assert.equal(askState(view, spec.id, spec).state, "waiting");
  mkdirSync(join(view, "answers"), { recursive: true });
  const file = answersPath(view, spec.id);
  const later = (Date.now() + 2000) / 1000;
  writeFileSync(file, JSON.stringify({ id: spec.id, hash: "000000000000", answers: { layout: { choice: "tabs" } } }));
  utimesSync(file, later, later);
  assert.equal(askState(view, spec.id, spec).state, "waiting", "answers to an older page");
  writeFileSync(file, JSON.stringify({ id: spec.id, hash: spec.hash, answers: { layout: { choice: "tabs" } } }));
  utimesSync(file, later, later);
  assert.deepEqual([askState(view, spec.id, spec).state, askState(view, spec.id, spec).open], ["partial", 1]);
});

test("a submitted time is the browser's only when it is a time, and never breaks the Markdown", () => {
  const { spec } = normalize(example("rank"));
  const at = (submitted) => checkAnswers(spec, { id: spec.id, hash: spec.hash, submitted, answers: {} }, KIT_KINDS).answers.submitted;
  assert.equal(at("2026-11-13T09:30:00Z"), "2026-11-13T09:30:00Z");
  assert.notEqual(at("2026\n# Forged"), "2026\n# Forged");
  assert.match(at("2026\n# Forged"), /^\d{4}-\d{2}-\d{2}T/);
  assert.doesNotMatch(answersMarkdown(spec, { submitted: "2026-11\n# x", answers: {} }).split("\n")[0], /\n/);
});

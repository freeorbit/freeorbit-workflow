import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { emptyOpen } from "../../docs/lib/logs/questions.mjs";
import { problems as docProblems } from "../docchecks.mjs";
import { authorIn, clientProblems, fromCell, needsEmails } from "../lib/clients.mjs";
import { boardKeys, feedback, feedbackBrief, feedbackLines } from "../lib/feedback.mjs";
import { runBoard } from "../lib/index.mjs";
import { emptyLog, ledProblem, logProblems, logRows, readLog, stamp, UNFINISHED, withRows } from "../lib/log.mjs";
import { addArgs, addToLog, loadLog, runLog } from "../lib/logcommand.mjs";
import { checkDrafts, draftLines, textProblem } from "../lib/points.mjs";
import { claudeReads, drafted, firstOf, readerPrompt } from "../lib/read.mjs";
import { inScope, scopeOf } from "../lib/scope.mjs";
import { covering, isBot, loggedReply, notedReply } from "../lib/voice.mjs";

const ME = "7";
const at = (minute) => `2026-12-22T10:${String(minute).padStart(2, "0")}:00.000Z`;
const said = (minute) => stamp(at(minute));
const config = (board = {}) =>
  merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }, { id: "billing", prefix: "BIL", docs: "docs/billing" }], stories: { files: ["docs/app/user-stories.md"] }, ids: { shared: false }, board: { boardId: "42", clients: { acme: ["50", "@acme.example"], beta: ["sam@beta.example"] }, ...board } });
const person = (id, text, minute, more = {}) => ({ id, text_body: text, creator_id: "50", creator: { name: "Dana Client", kind: "guest" }, created_at: at(minute), edited_at: at(minute), ...more });
const bot = (id, html, minute) => ({ id, text_body: html.replace(/<\/p>/g, "\n").replace(/<[^>]+>/g, "").trim(), creator_id: ME, creator: { name: "Owner", kind: "member" }, created_at: at(minute), edited_at: at(minute) });
const item = (id, story, updates) => ({ id, name: `${story} · A story`, group: { title: "App" }, column_values: [{ id: "story_id", text: story }], updates });
const boardOf = (...items) => ({ name: "Client board", columns: [], groups: [], views: [], items });
const row = (key, more = {}) => ({ key, said: said(1), from: "client (acme, monday)", story: "APP-01", type: "change", text: "Show the minutes left.", outcome: "new", ledTo: "none", ...more });
const logOf = (since, ...rows) => readLog(withRows(emptyLog(at(since)), rows));

test("a comment's client is told by monday's user ID or email, never by a name, and an ID wins over an email over its domain", () => {
  const of = authorIn(config({ clients: { acme: ["50", "@acme.example"], beta: ["sam@beta.example", "lee@acme.example"] }, readFrom: ["Gim@team.example"] }));
  for (const [comment, client, listed] of [
    [{ creator_id: "50", creator: { email: "sam@beta.example" } }, "acme", false],
    [{ creator_id: "9", creator: { email: " Lee@Acme.Example" } }, "beta", false],
    [{ creator_id: "9", creator: { email: "jo@acme.example" } }, "acme", false],
    [{ creator_id: "9", creator: { email: "jo@notacme.example" } }, null, false],
    [{ creator_id: "9", creator: { name: "sam@beta.example" } }, null, false],
    [{ creator_id: "9", creator: { email: "gim@team.example" } }, null, true],
    [{ creator_id: "9" }, null, false],
  ]) assert.deepEqual(of(comment), { client, listed }, JSON.stringify(comment));
  assert.equal(fromCell({ from: "client", client: "acme" }), "client (acme, monday)");
  assert.equal(fromCell({ from: "client", client: null }), "client (monday)");
  assert.equal(fromCell({ from: "team", client: null }), "team (monday)");
  assert.equal(needsEmails(config({ clients: { acme: ["50"] } })), false, "IDs alone ask monday for no email");
  assert.equal(needsEmails(config()), true);
});

test("board.clients is held to labels and people, and a problem never prints a person's entry", () => {
  assert.deepEqual(clientProblems(config().board.clients), []);
  assert.deepEqual(clientProblems({}), []);
  for (const [clients, why] of [
    [["acme"], /each client's label with its people/],
    [{ Acme: ["50"] }, /label 0 \(counted from 0\) is not 1 to 31/],
    [{ team: ["50"] }, /not client or team/],
    [{ acme: "50" }, /acme is a list of people/],
    [{ acme: [] }, /acme is a list of people/],
    [{ acme: [50] }, /entry 0 .* not a monday user ID in quotes/],
    [{ acme: ["ok@acme.example", "secret-name"] }, /entry 1 /],
    [{ acme: ["@acme.example"], beta: ["@ACME.example"] }, /beta: entry 0 .* is in acme too/],
  ]) assert.match(clientProblems(clients).join("\n"), why, JSON.stringify(clients));
  assert.doesNotMatch(clientProblems({ acme: ["secret-name"], "dana@acme.example": ["acme"] }).join("\n"), /secret-name|dana/);
});

test("a named client who is a member is read and answered as a client, and --from and --since narrow by who and when", () => {
  const cfg = config();
  const member = { creator_id: "60", creator: { name: "Sam", kind: "member", email: "sam@beta.example" } };
  const board = boardOf(item("1", "APP-01", [person("1", "One.", 1), person("2", "Two.", 2, member), person("3", "Three.", 3, { creator_id: "70", creator: { name: "X", kind: "guest" } }), person("4", "Orbit: from a call.", 4, { creator_id: "80", creator: { name: "Gim", kind: "member" } })]), item("2", "BIL-01", [person("5", "Five.", 5, { edited_at: "2026-12-24T09:00:00Z" })]));
  const found = feedback(cfg, board, ME);
  assert.deepEqual(found.pending.map(({ id, from, client }) => [id, from, client]), [["1", "client", "acme"], ["2", "client", "beta"], ["3", "client", null], ["4", "team", null], ["5", "client", "acme"]]);
  const idsOf = (flags) => inScope(cfg, found, boardKeys(cfg, board), scopeOf(cfg, { stories: [], areas: [], again: false, ...flags })).pending.map((entry) => entry.id).join(" ");
  assert.equal(idsOf({ from: ["acme"] }), "1 5");
  assert.equal(idsOf({ from: ["BETA", "team"] }), "2 4");
  assert.equal(idsOf({ from: ["client"] }), "1 2 3 5");
  assert.equal(idsOf({ from: ["acme"], stories: ["APP-01"] }), "1");
  assert.equal(idsOf({ since: ["2026-12-23"] }), "5", "by when its words were last changed");
  const shown = inScope(cfg, found, boardKeys(cfg, board), scopeOf(cfg, { stories: [], areas: [], from: ["acme"], again: false }));
  assert.deepEqual(shown.clients, { acme: { new: 2, edited: 0 }, beta: { new: 1, edited: 0 }, client: { new: 1, edited: 0 }, team: { new: 1, edited: 0 } });
  assert.ok(feedbackLines(shown).includes("Outside from acme: 3 new and 0 edited."));
  assert.throws(() => idsOf({ from: ["acne"] }), /"acne" is no client in board\.clients; --from takes acme, beta, client, team/);
  for (const since of [["yesterday"], ["2026-02-30"], ["2026-12-01", "2026-12-02"]]) assert.throws(() => idsOf({ since }), /--since takes one day/);
});

test("the log is a table a story, a row changed in place and a new one last, and reads back as it was written", () => {
  let text = withRows(emptyLog(at(0)), [row("100.1"), row("200.1", { story: "BIL-02", text: "Totals | taxes", from: "client (monday)" })]);
  text = withRows(text, [row("100.2", { type: "fault", outcome: "planned", ledTo: "CH-12" }), { key: "100.1", outcome: "declined", ledTo: "none: out of scope" }]);
  assert.match(text, /^Kept since 2026-12-22T10:00:00Z\./m);
  assert.deepEqual(logRows(text).map(({ key, story, type, outcome, ledTo }) => [key, story, type, outcome, ledTo]), [
    ["100.1", "APP-01", "change", "declined", "none: out of scope"],
    ["100.2", "APP-01", "fault", "planned", "CH-12"],
    ["200.1", "BIL-02", "change", "new", "none"],
  ]);
  assert.equal(logRows(text)[2].text, "Totals | taxes");
  assert.equal(withRows(text, [row("100.1", { outcome: "declined", ledTo: "none: out of scope" })]), text, "the same row again changes nothing");
  assert.deepEqual(logProblems("log.md", text), []);
  assert.deepEqual(docProblems({ config: config(), tracked: ["docs/log/feedback.md"], files: () => text }), []);
  assert.match(docProblems({ config: config(), tracked: ["docs/log/feedback.md"], files: () => text.replace("planned", "agreed") }).join("\n"), /feedback\.md:\d+: 100\.2 Outcome "agreed"/);
});

test("doc:check names each row off its shape", () => {
  const text = (line) => `${emptyLog(at(0))}\n## APP-01\n\n| Source | Said | From | Type | What they ask | Outcome | Led to |\n| --- | --- | --- | --- | --- | --- | --- |\n${line}\n`;
  const good = "| monday 1.1 | 2026-12-22T10:01:00Z | client (acme, monday) | change | Do it. | new | none |";
  assert.deepEqual(logProblems("l", text(good)), []);
  for (const [line, why] of [
    [good.replace("monday 1.1", "email 1"), /not a source/],
    [`${good}\n${good}`, /1\.1 is also at line/],
    [good.replace("2026-12-22T10:01:00Z", "2026-12-22"), /Said is a time/],
    [good.replace("client (acme, monday)", "Dana"), /From is/],
    [good.replace("change", "wish"), /Type "wish"/],
    [good.replace("Do it.", "word ".repeat(41)), /41 words, over 40/],
    [good.replace("| new |", "| asked |"), /asked names its open question/],
    [good.replace("| new | none |", "| same | 9.1 |"), /no other row here/],
    [good.replace("| none |", ""), /cells, not 7/],
  ]) assert.match(logProblems("l", text(line)).join("\n"), why, line);
  assert.match(logProblems("l", text(good).replace(/^Kept since.*$/m, "")).join("\n"), /"Kept since <time>" is gone/);
  for (const [outcome, ledTo, fits] of [["planned", "CH-12-fe, D-APP-003", true], ["planned", "soon", false], ["planned", "none: a quick fix", true], ["declined", "none", false], ["declined", "none: not now", true], ["done", "none", true], ["asked", "Q-012", true], ["same", "1.2", true], ["same", "none", false]]) assert.equal(ledProblem(outcome, ledTo) === null, fits, `${outcome} ${ledTo}`);
});

test("with a log each comment is handled by its own row, whatever its thread holds", () => {
  const cfg = config();
  // One reply to c1 follows c1 and c2, after the log began.
  const board = (extra = {}) => boardOf(item("1", "APP-01", [person("1", "One.", 1, { replies: [person("2", "Two.", 2, extra), bot("r1", loggedReply("Orbit", ["Q-004"]), 5)] })]));
  const state = (found) => Object.fromEntries(["pending", "edited", "handled"].flatMap((name) => found[name].map((entry) => [entry.id, name])));
  assert.deepEqual(state(feedback(cfg, board(), ME)), { 1: "handled", 2: "handled" }, "with no log, the thread says");
  const log = logOf(3, row("1.1"));
  const found = feedback(cfg, board(), ME, log);
  assert.deepEqual(state(found), { 1: "handled", 2: "pending" }, "2 has no row, and too few replies follow to have answered it");
  assert.equal(found.pending[0].replied, true);
  assert.ok(feedbackLines(inScope(cfg, found, ["APP-01"], scopeOf(cfg, { stories: [], areas: [], again: false }))).includes("  a reply follows it, for another comment"));
  // A reply from before the log began is taken as it was then.
  assert.deepEqual(state(feedback(cfg, board(), ME, logOf(9, row("9.1")))), { 1: "handled", 2: "handled" });
  // Enough replies and no row: another branch may hold it, so it is counted, not listed as new.
  const both = boardOf(item("1", "APP-01", [person("1", "One.", 1, { replies: [person("2", "Two.", 2), bot("r1", covering(notedReply("Orbit"), 2), 5)] })]));
  const other = feedback(cfg, both, ME, log);
  assert.deepEqual(state(other), { 1: "handled", 2: "handled" });
  const lines = feedbackLines(inScope(cfg, other, ["APP-01"], scopeOf(cfg, { stories: [], areas: [], again: false })));
  assert.ok(lines.some((line) => line.startsWith("Answered, with no row in this branch's feedback log: APP-01 (1).")));
  // Words newer than the row are an edit, even with a reply after them, until the row is written again.
  const changed = board({ edited_at: at(4) });
  assert.equal(state(feedback(cfg, changed, ME, logOf(3, row("1.1"), row("2.1", { said: said(2) }))))[2], "edited");
  assert.equal(state(feedback(cfg, changed, ME, logOf(3, row("1.1"), row("2.1", { said: said(4) }))))[2], "handled");
});

/** The brief for a board, and a good draft for its first comment. */
const briefOf = (board, { log = null, questions = [], again = false } = {}) => {
  const cfg = config();
  const found = feedback(cfg, board, ME, log);
  return feedbackBrief(cfg, board, inScope(cfg, found, boardKeys(cfg, board), scopeOf(cfg, { stories: again ? ["APP-01"] : [], areas: [], again })), { questions, log });
};
const one = () => boardOf(item("1", "APP-01", [person("1", "Show a time. Also Q-027: yes.", 1)]), item("2", "BIL-01", []));
const Q27 = { id: "Q-027", question: "May drafts lack a domain?", story: "BIL-01" };

test("a comment is drafted as points of any type, and an answer finds its question in any thread", () => {
  const brief = briefOf(one(), { questions: [Q27, { id: "Q-030", question: "Other?", story: "BIL-01" }] });
  assert.deepEqual(brief.questions.map((q) => q.id), ["Q-027"], "named in the comment, though on another story");
  const { drafts, problems } = checkDrafts(brief, [{ id: "1", gist: "Wants a time, and answers a question.", points: [
    { type: "change", text: "Show the minutes left.", story: "APP-01" },
    { type: "answer", text: "Drafts may lack a domain.", story: "BIL-01", answers: "Q-027", full: true },
    { type: "question", text: "Is there a limit?", story: "APP-01", needs: "owner" },
  ] }]);
  assert.deepEqual(problems, []);
  assert.deepEqual(draftLines(drafts), [
    "APP-01, 1, client (acme, monday): Wants a time, and answers a question.",
    "  1.1 change: Show the minutes left. → new",
    "  1.2 answer to Q-027 on BIL-01: Drafts may lack a domain. → noted",
    "  1.3 question for owner: Is there a limit? → asked",
  ]);
});

test("a draft off its shape is refused by its comment alone, and no problem repeats the reader's words", () => {
  const board = boardOf(item("1", "APP-01", [person("1", "One.", 1), person("2", "Two.", 2)]));
  const brief = briefOf(board);
  const good = { id: "2", gist: "Fine.", points: [] };
  const point = { type: "change", text: "Do it.", story: "APP-01" };
  for (const [draft, why] of [
    [{ gist: "x" }, /1: points is a list/],
    [{ gist: "x", points: [point], run: "rm" }, /1: has a key outside/],
    [{ gist: "", points: [] }, /1: gist is empty/],
    [{ gist: "x", points: [{ ...point, type: "SECRET" }] }, /point 1 type is one of/],
    [{ gist: "x", points: [{ ...point, story: "SECRET" }] }, /point 1 story is one of/],
    [{ gist: "x", points: [{ ...point, needs: "owner" }] }, /needs goes with a question only/],
    [{ gist: "x", points: [{ ...point, type: "question", needs: "client" }] }, /needs is one of owner/],
    [{ gist: "x", points: [{ ...point, type: "answer", answers: "Q-099", full: true }] }, /answers is the ID of one of questions/],
    [{ gist: "x", points: [{ ...point, row: "1.1", changed: true }] }, /row is one of the comment's own rows/],
    [{ gist: "x", points: [{ ...point, same: "2.1" }] }, /same is the key of a row in rows, or <comment id>#<n>/],
    [{ gist: "x", points: Array(9).fill(point) }, /at most 8/],
    [{ gist: "x", points: [{ ...point, text: "<b>SECRET</b>" }] }, /point 1 text holds/],
    [{ gist: "x", points: [], change: "y" }, /1: has a key outside/],
  ]) {
    const { drafts, problems } = checkDrafts(brief, [{ id: "1", ...draft }, good]);
    const lines = problems.map((problem) => `${problem.id}: ${problem.why}`).join("\n");
    assert.match(lines, why);
    assert.doesNotMatch(lines, /SECRET/);
    assert.deepEqual(drafts.map((each) => each.id), ["2"], "the good one stands");
  }
  assert.equal(checkDrafts(brief, [good, { ...good, id: "9" }]).problems.some((problem) => problem.id === null), true);
  assert.equal(checkDrafts(brief, "no").problems[0].id, null);
  for (const [text, why] of [["a\nb", /not one line/], ["[note](gone.md)", /a link/], ["![x](//evil.example/a.png)", /a link/], ["see www.evil.example", /a link/], ["mail dana@acme.example", /an @/], ["a\u200bb", /not one line/], ["see https://x", /link/], ["a | b", /a \|/], ["word ".repeat(6), /6 words, more than 5/]]) assert.match(textProblem(text, 5), why);
  for (const text of ["A contrast of 4.5:1.", "By 22/12/2026, at 10:30.", "It scored 4.5/5.", "Versions 1.2/1.3 only."]) assert.equal(textProblem(text, 9), null, text);
});

test("an edited comment's points keep their rows, a new one takes the next number, and one taken back is said", () => {
  const board = boardOf(item("1", "APP-01", [person("1", "Show a time, in red.", 1, { edited_at: at(9) }), person("2", "A time, please.", 10)]));
  const log = logOf(0, row("1.1"), row("1.2", { text: "Use a bold font." }));
  const brief = briefOf(board, { log });
  assert.deepEqual(brief.rows.map((each) => each.key), ["1.1", "1.2"]);
  const drafts = [
    { id: "1", gist: "Wants a red time.", change: "Asks for red in place of bold.", points: [{ type: "change", text: "Show the minutes left.", story: "APP-01", row: "1.1", changed: false }, { type: "change", text: "Show it in red.", story: "APP-01" }] },
    { id: "2", gist: "Wants a time.", points: [{ type: "change", text: "Show the time.", story: "APP-01", same: "1.1" }] },
  ];
  const checked = checkDrafts(brief, drafts);
  assert.deepEqual(checked.problems, []);
  assert.deepEqual(draftLines(checked.drafts), [
    "APP-01, 2, client (acme, monday): Wants a time.",
    "  2.1 change: Show the time. → the same as 1.1",
    "APP-01, 1, client (acme, monday) (logged 2026-12-22: 1 change new, 2 change new; not answered since): Wants a red time.",
    "  changed: Asks for red in place of bold.",
    "  1.1 change: Show the minutes left. → new, as logged",
    "  1.3 change: Show it in red. → new",
    "  no longer in it: 1.2",
  ]);
});

test("the reader is asked once more for the drafts that failed, alone, and what fails twice is named", () => {
  const brief = briefOf(boardOf(item("1", "APP-01", [person("1", "One.", 1), person("2", "Two.", 2), person("3", "Three.", 3)])));
  const good = (id) => ({ id, gist: "Fine.", points: [] });
  const asks = [];
  const replies = [`Here:\n\`\`\`json\n${JSON.stringify([good("1"), { id: "2" }, { id: "3" }])}\n\`\`\``, JSON.stringify([good("2"), { id: "3" }])];
  const { drafts, failed } = drafted(brief, (left) => (asks.push([left.pending.map((entry) => entry.id).join(), left.problems?.[0]]), replies.shift()));
  assert.deepEqual(asks, [["1,2,3", undefined], ["2,3", "2: gist is empty"]]);
  assert.deepEqual(drafts.map((draft) => draft.id), ["1", "2"]);
  assert.deepEqual(failed.map((entry) => entry.id), ["3"]);
  // A draft for a comment that is not there leaves nothing in that reply to trust.
  assert.deepEqual(drafted(brief, () => JSON.stringify([good("1"), good("9")])).drafts, []);
  assert.deepEqual(drafted(brief, () => "no json").failed.length, 3);
  // A reader that stops the second time takes nothing from the drafts that passed the first.
  let runs = 0;
  const stopped = drafted(brief, () => {
    if ((runs += 1) > 1) throw new Error("it timed out");
    return JSON.stringify([good("1"), good("2"), { id: "3" }]);
  });
  assert.deepEqual([stopped.drafts.map((draft) => draft.id), stopped.failed.map((entry) => entry.id), stopped.problems.at(-1).why], [["1", "2"], ["3"], "it timed out"]);
  assert.throws(() => drafted(brief, () => { throw new Error("claude is not installed"); }), /not installed/);
});

test("a run reads thirty, and the next takes others: edited, new, then the handled read longest ago", () => {
  const many = (n, more = {}) => Array.from({ length: n }, (_, i) => ({ id: `${more.rows ? "r" : "h"}${i}`, ...more }));
  const first = firstOf({ pending: many(40), edited: many(3), handled: [] });
  assert.deepEqual([first.batch.edited.length, first.batch.pending.length, first.waiting, first.handled], [3, 27, 13, 0]);
  const handled = [...many(20, { rows: [{}] }), ...many(20)];
  const one = firstOf({ pending: [], edited: [], handled });
  assert.deepEqual([one.batch.handled.filter((entry) => !entry.rows).length, one.handled], [20, 10], "those with no row first");
  const readAt = new Map(one.batch.handled.map((entry) => [entry.id, "2026-12-22"]));
  const two = firstOf({ pending: [], edited: [], handled: handled.filter((entry) => entry.rows) }, readAt, 10);
  assert.deepEqual(two.batch.handled.map((entry) => entry.id), many(20, { rows: [] }).slice(10).map((entry) => entry.id), "then those not read yet");
  assert.match(readerPrompt(), /^# Feedback reader/);
});

test("log add's arguments name comments and what to change in a point", () => {
  const parsed = addArgs(["1", "2.2=planned:CH-12,D-APP-003", "2.3:fault", "2.4:change=declined:none: no room", "2.5=drop"]);
  assert.deepEqual([...parsed.keys()], ["1", "2"]);
  assert.deepEqual([...parsed.get("2")].map(([key, { type, outcome, ledTo, drop }]) => [key, type, outcome, ledTo, drop]), [
    ["2.2", undefined, "planned", "CH-12, D-APP-003", false], ["2.3", "fault", undefined, undefined, false], ["2.4", "change", "declined", "none: no room", false], ["2.5", undefined, undefined, undefined, true],
  ]);
  for (const [arg, why] of [["x", /is not a comment/], ["1.2=maybe", /maybe is not an outcome/], ["1.2:wish", /wish is not a type/], ["1:fault", /is not a comment/]]) assert.throws(() => addArgs([arg]), why);
  assert.throws(() => addArgs(["1.2", "1.2=drop"]), /named twice/);
});

/** A project on disk with its checked drafts, and `wf board` run on it. */
function project(board, { reader, cfg = config(), more = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-feedback-log-"));
  const put = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  put(cfg.logs.openQuestions, emptyOpen({ decisions: "decisions", resolved: "questions-resolved.md" }));
  for (const [path, text] of Object.entries(more)) put(path, text);
  const sent = [];
  const fetch = async (url, init) => {
    const { query, variables: v } = JSON.parse(init.body);
    let data = { boards: [{ ...board, id: "42", items_page: { cursor: null, items: board.items } }] };
    if (query.startsWith("mutation")) {
      sent.push(v);
      const made = bot(`n${sent.length}`, v.b, 30 + sent.length);
      board.items.flatMap((each) => each.updates).find((top) => top.id === v.p).replies ??= [];
      board.items.flatMap((each) => each.updates).find((top) => top.id === v.p).replies.push(made);
      data = { create_update: { id: made.id } };
    } else if (query.includes("me {")) data = { me: { id: ME } };
    else if (query.includes("items(ids")) data = { items: board.items.filter((each) => v.i.includes(each.id)) };
    return { status: 200, text: async () => JSON.stringify({ data }) };
  };
  const text = (path) => readFileSync(join(root, path), "utf8");
  const run = async (...args) => {
    const out = [];
    const context = { root, config: cfg, tracked: [cfg.logs.openQuestions], files: text };
    const code = await runBoard(context, args, { env: { MONDAY_API_TOKEN: "t" }, fetch, sleep: async () => {}, git: () => "", log: (line) => out.push(line), reader, now: at(20) });
    return { code, out: out.join("\n") };
  };
  return { root, text, run, sent, put };
}

test("read, log, and reply: one comment of a thread goes through alone, and the other still waits", async () => {
  const board = boardOf(item("1", "APP-01", [person("1", "SECRET: show a time. Is there a limit?", 1, { replies: [person("2", "And a number.", 2, { creator_id: "9", creator: { name: "Sam", kind: "member", email: "sam@beta.example" } })] })]));
  const reader = (brief) => JSON.stringify([...brief.pending, ...brief.edited].map((entry) => ({ id: entry.id, gist: "Asks for a time.", ...(brief.edited.includes(entry) ? { change: "Adds red." } : {}), points: [{ type: "change", text: "Show the minutes left.", story: "APP-01" }, { type: "question", text: "Is there a limit?", story: "APP-01", needs: "owner" }] })));
  const { run, text, sent } = project(board, { reader });
  const read = await run("read", "--from", "acme");
  assert.equal(read.code, 0, read.out);
  assert.match(read.out, /APP-01, 1, client \(acme, monday\): Asks for a time\.\n {2}1\.1 change: Show the minutes left\. → new\n {2}1\.2 question for owner/);
  assert.match(read.out, /Outside from acme: 1 new and 0 edited\./);
  assert.doesNotMatch(read.out, /SECRET|Dana/);
  // A log starts with the first row; until then a comment is replied to as before.
  const logged = await run("log", "add", "1.1=planned:CH-12");
  assert.match(logged.out, /logged 1\.1 on APP-01: change, planned CH-12\nlogged 1\.2 on APP-01: question, asked Q-001/);
  assert.match(text("docs/log/open-questions.md"), /\| Q-001 \| Is there a limit\? \| owner \| client \(acme, monday\) \| APP-01 \| 2026-12-22 \|/);
  assert.match(text("docs/log/feedback.md"), /\| monday 1\.1 \| 2026-12-22T10:01:00Z \| client \(acme, monday\) \| change \| Show the minutes left\. \| planned \| CH-12 \|/);
  await assert.rejects(run("reply", "2", "--noted"), /2 on APP-01 is not in the feedback log; read it with npx --no wf board read --story APP-01, then log it/);
  assert.equal((await run("reply", "1", "Q-001")).code, 0, "2 is left out, and goes on waiting");
  assert.equal(sent.length, 1);
  const rest = await run("feedback", "--json");
  assert.deepEqual(JSON.parse(rest.out).pending.map(({ id, client, replied }) => [id, client, replied]), [["2", "beta", true]]);
  // Another reply to 1 would make up the count for 2, so that one is refused.
  await assert.rejects(run("reply", "--again", "1", "--noted"), /leaves out 2 on APP-01/);
  await run("read");
  await run("log", "add", "2");
  assert.equal((await run("reply", "2", "--noted")).code, 0, "logged and not answered, so it takes no --again");
  await assert.rejects(run("reply", "2", "--noted"), /2 is logged 2026-12-22: 1 change new, 2 question asked Q-002; to reply to it once more, put --again first/);
  assert.deepEqual(JSON.parse((await run("feedback", "--json")).out).pending, []);
  // An edit waits until it is logged again, and then takes the reply for a change.
  board.items[0].updates[0].edited_at = "2026-12-22T11:00:00.000Z";
  await assert.rejects(run("reply", "1", "--noted"), /was changed on the board after it was logged/);
  await run("read");
  assert.match((await run("log", "add", "1")).out, /logged 1\.3 .*\nlogged 1\.4 .*\nlogged 1\.1 on APP-01: change, planned CH-12/, "the rows it had keep their outcome");
  await run("reply", "1", "--noted");
  assert.match(sent.at(-1).b, /the team has seen your change/);
});

test("a wrong argument logs nothing, and a run stopped at a question goes on without a second one", () => {
  const cfg = config();
  const draft = (id, points, more = {}) => ({ id, story: "APP-01", from: "client (acme, monday)", said: said(1), rows: [], gist: "Asks.", points, ...more });
  const ask = (n) => ({ key: `1.${n}`, type: "question", text: `Is ${n} right?`, story: "APP-01", needs: "owner" });
  const files = new Map([[join("/p", ".cache/board/points.json"), JSON.stringify([draft("1", [ask(1), ask(2)]), draft("3", [{ key: "3.1", type: "change", text: "Do it.", story: "APP-01", same: "1.1" }]), draft("4", [])])], [join("/p", "docs/log/open-questions.md"), ""]]);
  const readText = (path) => {
    if (!files.has(path)) throw Object.assign(new Error("no such file"), { code: "ENOENT" });
    return files.get(path);
  };
  let n = 0;
  const asked = [];
  let stop = true;
  const add = (root, _config, { question, chunk }) => {
    if (stop && asked.length === 1) throw new Error("no network");
    asked.push([question, chunk]);
    return `Q-00${(n += 1)}`;
  };
  const go = (...args) => addToLog({ root: "/p", config: cfg }, args, { log: () => {}, readText, writeFile: (path, text) => files.set(path, text), now: at(20), add, take: () => {} });
  const rows = () => logRows(files.get(join("/p", "docs/log/feedback.md"))).map((each) => [each.key, each.type, each.outcome, each.ledTo]);
  for (const [args, why] of [[["9"], /9 has no checked draft here/], [["1.7=drop"], /1\.7 is no point of that comment; it has 1\.1, 1\.2/], [["1", "3.1=asked"], /3\.1 is a change, so name its open question/], [["3"], /the same as 1\.1, which is not logged/], [["1.1=planned:soon"], /planned names/], [[], /name the comments/]]) assert.throws(() => go(...args), why);
  assert.deepEqual([files.size, asked.length], [2, 0]);
  assert.throws(() => go("1.1=asked:CH-03", "3"), /no network\. 1\.2 and what comes after it are not logged; run the same command again/);
  assert.deepEqual(rows(), [["1.1", "question", "asked", "Q-001"]]);
  assert.equal(readLog(files.get(join("/p", "docs/log/feedback.md"))).of("1")[0].said, UNFINISHED, "so the comment waits still");
  stop = false;
  go("1.1=asked:CH-03", "3");
  go("1.1=asked:CH-03", "3", "4");
  assert.deepEqual(asked, [["Is 1 right?", "CH-03"], ["Is 2 right?", "none"]]);
  assert.deepEqual(rows(), [["1.1", "question", "asked", "Q-001"], ["1.2", "question", "asked", "Q-002"], ["3.1", "change", "same", "1.1"], ["4.1", "note", "noted", "none"]]);
});

test("log lists what matches and set moves an outcome on, with no call to monday", async () => {
  const text = withRows(emptyLog(at(0)), [row("1.1", { outcome: "planned", ledTo: "CH-12" }), row("2.1", { story: "BIL-02", from: "client (beta, monday)", type: "fault", said: "2026-12-24T09:00:00Z" }), row("3.1", { story: "BIL-02", from: "team (monday)" })]);
  const { run, text: read } = project(boardOf(), { more: { "docs/log/feedback.md": text } });
  const keys = async (...args) => (await run("log", ...args)).out.split("\n").flatMap((line) => line.match(/^ {2}(\d+\.\d+) /)?.[1] ?? []).join(" ");
  assert.equal(await keys(), "1.1 2.1 3.1");
  assert.equal(await keys("--from", "beta"), "2.1");
  assert.equal(await keys("--from", "client"), "1.1 2.1");
  assert.equal(await keys("--area", "billing", "--type", "change"), "3.1");
  assert.equal(await keys("--outcome", "planned"), "1.1");
  assert.equal(await keys("--since", "2026-12-23"), "2.1");
  assert.match((await run("log")).out, /3 in all: 1 planned, 2 new\.$/);
  await assert.rejects(run("log", "--type", "wish"), /wish is not a type/);
  assert.match((await run("log", "set", "1.1", "done")).out, /1\.1 on APP-01: planned → done CH-12/, "what it led to is kept");
  assert.match((await run("log", "set", "2.1", "declined", "none:", "not", "in", "scope")).out, /declined none: not in scope/);
  await assert.rejects(run("log", "set", "3.1", "planned"), /planned names the story, chunk, or decision/);
  await assert.rejects(run("log", "set", "9.9", "done"), /9\.9 is no row/);
  assert.deepEqual(logRows(read("docs/log/feedback.md")).map((each) => each.outcome), ["done", "declined", "new"]);
  assert.equal((await run("log", "--json")).code, 2, "flags it does not have are the usage");
  assert.ok(!isBot({ creator_id: ME, text_body: "x" }, ME));
});

test("a client's edit is not lost when another comment in its thread is answered", async () => {
  // 1 was answered before the log began, and edited since; 2 is new.
  const board = boardOf(item("1", "APP-01", [person("1", "One.", 1, { edited_at: at(15), replies: [bot("r1", notedReply("Orbit"), 2), person("2", "Two.", 16)] })]));
  const reader = (brief) => JSON.stringify([...brief.pending, ...brief.edited].map((entry) => ({ id: entry.id, gist: "Asks.", points: [], ...(brief.edited.includes(entry) ? { change: "More." } : {}) })));
  const { run } = project(board, { reader, more: { "docs/log/feedback.md": emptyLog(at(10)) } });
  await run("read");
  await run("log", "add", "2");
  assert.equal((await run("reply", "2", "--noted")).code, 0);
  assert.deepEqual(JSON.parse((await run("feedback", "--json")).out).edited.map((entry) => entry.id), ["1"], "it waits until it is logged");
  // An edit from before the log began has only its thread to wait by, so a reply that would hide it is refused.
  const old = boardOf(item("1", "APP-01", [person("1", "One.", 1, { edited_at: at(5), replies: [bot("r1", notedReply("Orbit"), 2), person("2", "Two.", 16)] })]));
  const before = project(old, { reader, more: { "docs/log/feedback.md": emptyLog(at(10)) } });
  await before.run("read");
  await before.run("log", "add", "2");
  await assert.rejects(before.run("reply", "2", "--noted"), /leaves out 1 on APP-01; read it with npx --no wf board read --story APP-01, log it, and name it in the batch too/);
  await before.run("log", "add", "1");
  assert.equal((await before.run("reply", "2", "--noted", "--", "1", "--noted")).code, 0, "the advice followed clears it");
});

test("a comment answered before the log is replied to again once it is read with the command the refusal gives", async () => {
  const board = boardOf(item("1", "APP-01", [person("1", "One.", 1, { replies: [bot("r1", notedReply("Orbit"), 2)] })]));
  const { run } = project(board, { reader: (brief) => JSON.stringify(brief.handled.map((entry) => ({ id: entry.id, gist: "Asks.", points: [] }))), more: { "docs/log/feedback.md": emptyLog(at(10)) } });
  const refusal = await run("reply", "--again", "1", "--noted").catch((error) => error.message);
  const [, read, log] = refusal.match(/read it with npx --no wf board (.*?), then log it: npx --no wf board (.*)$/);
  assert.equal(read, "read --story APP-01 --again");
  await run(...read.split(" "));
  await run(...log.split(" "));
  assert.equal((await run("reply", "--again", "1", "--noted")).code, 0);
});

test("a point is printed with the outcome it is logged with, and a row that became a question asks it", async () => {
  const board = boardOf(item("1", "APP-01", [person("1", "All new words.", 1, { edited_at: at(9) })]));
  const log = withRows(emptyLog(at(0)), [row("1.1", { type: "note", text: "Thanks.", outcome: "noted" }), row("1.2", { outcome: "declined", ledTo: "D-APP-003" }), row("1.3", { type: "answer", text: "PDF only.", outcome: "noted", ledTo: "Q-027" })]);
  const points = [
    { type: "question", text: "May we?", story: "APP-01", needs: "owner", row: "1.1", changed: true },
    { type: "change", text: "Show the time in red.", story: "APP-01", row: "1.2", changed: true },
    { type: "answer", text: "PDF and CSV.", story: "APP-01", answers: "Q-027", full: true, row: "1.3", changed: true },
  ];
  const { run, text, put } = project(board, { reader: () => JSON.stringify([{ id: "1", gist: "Asks.", change: "All of it.", points }]), more: { "docs/log/feedback.md": log } });
  put("docs/log/open-questions.md", text("docs/log/open-questions.md").replace("None.", "| ID | Question | Needs | From | Story | Raised |\n| --- | --- | --- | --- | --- | --- |\n| Q-027 | Which formats? | owner | developer | APP-01 | 2026-12-01 |"));
  const { out } = await run("read");
  assert.match(out, /1\.1 question for owner: May we\? → asked, changed since it was logged/);
  assert.match(out, /1\.2 change: .* → declined D-APP-003, changed/);
  assert.match(out, /1\.3 answer to Q-027: .* → noted, changed/, "its own question is one it answered, not one made from it");
  await run("log", "add", "1");
  assert.deepEqual(logRows(text("docs/log/feedback.md")).map((each) => [each.type, each.outcome, each.ledTo]), [["question", "asked", "Q-028"], ["change", "declined", "D-APP-003"], ["answer", "noted", "Q-027"]]);
});

/** `log add` on drafts given by hand, with the log and questions it leaves; `go` throws as the command does. */
function adding(points, { log = emptyLog(at(0)), more = {} } = {}) {
  const files = new Map([[join("/p", ".cache/board/points.json"), JSON.stringify([{ id: "1", story: "APP-01", from: "client (monday)", said: said(1), rows: [], gist: "Asks.", points, ...more }])], [join("/p", "docs/log/open-questions.md"), ""], [join("/p", "docs/log/feedback.md"), log]]);
  const asked = [];
  const tool = {};
  const on = {
    log: () => {}, now: at(20), take: () => {}, writeFile: (path, text) => files.set(path, text),
    readText: (path) => files.get(path) ?? assert.fail(Object.assign(new Error("none"), { code: "ENOENT" })),
    add: (_root, _config, { question, needs, chunk }) => (tool.meanwhile?.(), asked.push([question, needs, chunk]), `Q-10${asked.length}`),
  };
  const context = { root: "/p", config: config() };
  return Object.assign(tool, { asked, go: (...args) => runLog(context, args, on), rows: () => logRows(files.get(join("/p", "docs/log/feedback.md"))).map((each) => [each.key, each.type, each.outcome, each.ledTo]), text: () => files.get(join("/p", "docs/log/feedback.md")) });
}
const change = (n, more = {}) => ({ key: `1.${n}`, type: "change", text: `Do ${n}.`, story: "APP-01", ...more });

test("log add takes a point's type, outcome, or place as given, and a point logged already keeps what it led to", () => {
  const a = adding([change(1), change(2), change(3), change(4), { ...change(5), type: "answer", answers: "Q-027", full: true }]);
  a.go("add", "1.1:question", "1.2=planned:CH-12", "1.3=drop", "1.4=declined:none: over 1,000 rows, not now", "1.5=noted");
  assert.deepEqual(a.asked, [["Do 1.", "owner", "none"]]);
  assert.deepEqual(a.rows(), [["1.1", "question", "asked", "Q-101"], ["1.2", "change", "planned", "CH-12"], ["1.4", "change", "declined", "none: over 1,000 rows, not now"], ["1.5", "answer", "noted", "Q-027"]]);
  a.go("add", "1.2=done", "1.3=drop");
  assert.deepEqual(a.rows()[1], ["1.2", "change", "done", "CH-12"], "what it led to stays");
  assert.deepEqual([a.rows()[0], a.asked.length], [["1.1", "question", "asked", "Q-101"], 1], "and a question asked is not asked again, nor a change again");
  a.go("add", "1.2:question");
  assert.deepEqual([a.rows()[1], a.asked.length], [["1.2", "question", "asked", "Q-102"], 2], "a row made a question asks it");
  assert.throws(() => a.go("add", "1.2=drop"), /1\.2 is logged already, so it is not dropped/);
  assert.throws(() => a.go("add", "1.4=same:1.4"), /cannot be the same as itself/);
  a.go("set", "1.4", "declined", "none: over 2,000 rows");
  assert.equal(a.rows()[2][3], "none: over 2,000 rows");
});

test("a comment with every point dropped is a note, dropped again without a fault, and a point named later is its own", () => {
  const a = adding([change(1), change(2)]);
  a.go("add", "1.1=drop", "1.2=drop");
  assert.deepEqual(a.rows(), [["1.1", "note", "noted", "none"]]);
  a.go("add", "1.1=drop", "1.2=drop");
  assert.deepEqual(a.rows(), [["1.1", "note", "noted", "none"]], "run again as it was");
  a.go("add", "1");
  assert.deepEqual(a.rows(), [["1.1", "change", "new", "none"], ["1.2", "change", "new", "none"]]);
});

test("a type corrected keeps what the row led to, and a row taken back takes an outcome with the rest", () => {
  const log = withRows(emptyLog(at(0)), [row("1.1", { text: "Do 1.", outcome: "planned", ledTo: "CH-12" }), row("1.2", { text: "Do 2.", outcome: "asked", ledTo: "Q-009" }), row("1.3", { text: "Do 3." })]);
  const a = adding([{ ...change(1), changed: false }, { ...change(2), changed: false }], { log, more: { rows: [1, 2, 3].map((n) => ({ key: `1.${n}`, text: `Do ${n}.` })) } });
  a.go("add", "1.1:fault", "1.2:question", "1.3=declined:none: the client took it back");
  assert.deepEqual(a.rows(), [["1.1", "fault", "planned", "CH-12"], ["1.2", "question", "asked", "Q-009"], ["1.3", "change", "declined", "none: the client took it back"]]);
  assert.deepEqual(a.asked, []);
});

test("a row changed while a question gets its ID is not put back, and written words wait for the drafted points", () => {
  const a = adding([{ ...change(1), type: "question", needs: "owner" }], { log: withRows(emptyLog(at(0)), [row("5.1")]) });
  assert.throws(() => a.go("write", "1", "change", "Do more."), /1 has points not logged yet; log them first, with npx --no wf board log add 1/);
  a.meanwhile = () => a.go("set", "5.1", "planned", "CH-12");
  a.go("add", "1");
  assert.deepEqual(a.rows(), [["5.1", "change", "planned", "CH-12"], ["1.1", "question", "asked", "Q-101"]]);
  a.go("write", "1", "change", "Do more.");
  assert.deepEqual(a.rows().at(-1), ["1.2", "change", "new", "none"]);
});

test("a question too long for its log is refused before anything is written", () => {
  const long = adding([change(1), change(2, { text: "word ".repeat(35).trim() })]);
  assert.throws(() => long.go("add", "1.2:question"), /1\.2 has 35 words, and a question takes 30; add it in fewer/);
  assert.deepEqual([long.rows(), long.asked], [[], []]);
});

test("a draft from before a comment's rows came in is refused, not laid over another request", () => {
  const merged = withRows(emptyLog(at(0)), [row("1.1", { text: "Remove the page.", outcome: "declined", ledTo: "D-APP-003" })]);
  const a = adding([change(1)], { log: merged });
  assert.throws(() => a.go("add", "1"), /1 has other rows in the log than when it was read; read it again, with npx --no wf board read --again --story APP-01/);
  assert.equal(a.text(), merged);
});

test("a comment the reader could not draft is logged in a person's words", async () => {
  const board = boardOf(item("1", "APP-01", [person("1", "One.", 1)]));
  const { run, text } = project(board, { reader: () => "no json" });
  assert.match((await run("read")).out, /No draft of 1 on APP-01 passed its checks; read it on the board, then log what it asks with npx --no wf board log write\./);
  await assert.rejects(run("log", "add", "1"), /no draft of 1 passed .* wf board log write 1 <type>/);
  await assert.rejects(run("log", "write", "1", "change", "see www.x.example"), /what they ask holds a link/);
  await assert.rejects(run("log", "write", "9", "change", "Do it."), /9 was not read here/);
  await run("log", "write", "1", "change", "Show the time.");
  await run("log", "write", "1", "question", "In red?");
  assert.deepEqual(logRows(text("docs/log/feedback.md")).map((each) => [each.key, each.type, each.text, each.outcome, each.ledTo]), [["1.1", "change", "Show the time.", "new", "none"], ["1.2", "question", "In red?", "asked", "Q-001"]]);
  assert.equal((await run("reply", "1", "--noted")).code, 0);
});

test("a repeat names its first by place or by row, a role may have a specialty, and copied words or the author's name are refused", () => {
  const board = boardOf(item("1", "APP-01", [person("1", "Show a clock. Bold.", 1, { edited_at: at(9) }), person("2", "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty more", 2)]));
  const log = logOf(0, row("1.1", { text: "Make it bold." }));
  const brief = briefOf(board, { log });
  const first = { id: "1", gist: "Asks.", change: "A clock.", points: [{ type: "change", text: "Show the clock.", story: "APP-01" }, { type: "change", text: "Make it bold.", story: "APP-01", row: "1.1", changed: false }] };
  const second = (point, gist = "Asks.") => checkDrafts(brief, [first, { id: "2", gist, points: [{ type: "change", text: "Show it.", story: "APP-01", ...point }] }]);
  // Edited comments come after new ones in the brief, so 2 is read first and may name only rows.
  assert.equal(second({ same: "1.1" }).drafts[0].points[0].same, "1.1");
  const kept = checkDrafts(brief, [{ ...first, points: [{ ...first.points[1], text: "Bold, please." }] }, { id: "2", gist: "Asks.", points: [] }]).drafts[1].points[0];
  assert.equal(kept.text, "Make it bold.", "what is not changed keeps the words its row has");
  assert.match(second({ same: "1#1" }).problems[0].why, /same is the key/);
  const both = briefOf(boardOf(item("1", "APP-01", [person("1", "A clock.", 1), person("2", "A clock too.", 2)])));
  const joined = checkDrafts(both, [{ id: "1", gist: "A.", points: [change(1), change(2)].map(({ type, text, story }) => ({ type, text, story })) }, { id: "2", gist: "B.", points: [{ type: "change", text: "Do 2.", story: "APP-01", same: "1#2" }] }]);
  assert.deepEqual([joined.problems, joined.drafts[1].points[0].ledTo], [[], "1.2"]);
  assert.deepEqual(second({ type: "question", needs: "developer:backend" }).problems, []);
  assert.match(second({ type: "question", needs: "boss:big" }).problems[0].why, /needs is one of/);
  assert.match(second({ text: "One two three, four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty!" }).problems[0].why, /copies 20 words/);
  assert.match(second({}, "Dana Client asks.").problems[0].why, /gist names the comment's author/);
  assert.match(second({ text: "As APP-99 does." }).problems[0].why, /a story that is not in stories/);
});

test("the log is read with Windows line endings and titled headings, and never lost to a file that cannot be read or lies outside", () => {
  const text = withRows(emptyLog(at(0)), [row("5.1")]).replace("## APP-01", "## APP-01 · Sign in");
  const a = adding([change(1)], { log: text.replaceAll("\n", "\r\n") });
  a.go("add", "1");
  assert.equal(a.text().match(/^## /gm).length, 1);
  assert.ok(!a.text().includes("\r"));
  assert.deepEqual(a.rows().map(([key]) => key), ["5.1", "1.1"]);
  const denied = () => { throw Object.assign(new Error("EACCES"), { code: "EACCES" }); };
  assert.throws(() => loadLog({ root: "/p", config: config() }, denied), /EACCES/);
  assert.throws(() => loadLog({ root: "/p", config: merge(config(), { logs: { feedback: "../x.md" } }) }, () => ""), /leads out of the project/);
});

test("a bad board.clients stops the command, and a read asks monday for emails only when a client is named by one", async () => {
  const queries = [];
  const read = async (clients) => {
    queries.length = 0;
    const out = [];
    const cfg = config({ clients });
    const fetch = async (url, init) => {
      queries.push(JSON.parse(init.body).query);
      return { status: 200, text: async () => JSON.stringify({ data: { me: { id: ME }, boards: [{ ...boardOf(), id: "42", items_page: { cursor: null, items: [] } }] } }) };
    };
    const code = await runBoard({ root: mkdtempSync(join(tmpdir(), "wf-clients-")), config: cfg, tracked: [], files: () => "" }, ["read"], { env: { MONDAY_API_TOKEN: "t" }, fetch, git: () => "", log: (line) => out.push(line) });
    return { code, out: out.join("\n"), email: queries.some((query) => query.includes("email")) };
  };
  assert.deepEqual([(await read({ acme: ["50"] })).email, (await read({ acme: ["@acme.example"] })).email], [false, true]);
  const bad = await read({ Acme: ["50"] });
  assert.deepEqual([bad.code, queries.length], [1, 0]);
  assert.match(bad.out, /board\.clients: label 0/);
  let asked = /** @type {any} */ (null);
  claudeReads("MONDAY_API_TOKEN", (what) => ((asked = what), "[]"))({ pending: [], problems: ["x"] });
  assert.deepEqual(asked.without, ["MONDAY_API_TOKEN"]);
  assert.match(asked.ask, /broke the rules its problems list/);
});

test("a read ends with how many requests are finished and not closed", async () => {
  const done = "# Done\n\n| Chunk | Title | Stories | Status | For the client |\n| --- | --- | --- | --- | --- |\n| CH-01 | A | APP-01 | Done | Built. |\n";
  const log = withRows(emptyLog(at(0)), [row("90.1", { outcome: "planned", ledTo: "CH-01" }), row("91.1")]);
  const { run } = project(boardOf(item("1", "APP-01", [])), { more: { "docs/log/feedback.md": log, [config().buildOrder.done]: done } });
  assert.match((await run("read")).out, /^1 request is finished or answered and not closed: npx --no wf board log due lists it\.$/m);
});

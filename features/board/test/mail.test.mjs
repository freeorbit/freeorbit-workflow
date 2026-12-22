import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { emptyOpen } from "../../docs/lib/logs/questions.mjs";
import { dueRows, finishedIn } from "../lib/due.mjs";
import { plan, runBoard } from "../lib/index.mjs";
import { emptyLog, logProblems, logRows, withRows } from "../lib/log.mjs";
import { MAIL_BYTES, plainOfMailHtml, readMail } from "../lib/mail.mjs";
import { mailArgs } from "../lib/mailcommand.mjs";
import { clientQuestions } from "../lib/wanted.mjs";

const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], stories: { files: ["docs/app/user-stories.md"] }, ids: { shared: false }, board: { boardId: "42", clients: { acme: ["@acme.example"], beta: ["sam@beta.example"] } } });
const eml = (...lines) => Buffer.from(lines.join("\r\n"), "latin1");
const HEAD = ["From: \"Dana Client\" <dana@acme.example>", "Date: Tue, 22 Dec 2026 11:05:12 +0100", "Message-ID: <a1@acme.example>", "Subject: The lockout"];

test("an email's words are read from its text part, in any encoding it names", () => {
  for (const [bytes, text, more] of [
    [eml(...HEAD, "", "Show the time."), "Show the time."],
    [eml(...HEAD, "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", Buffer.from("Caf\u00e9 \u2013 yes").toString("base64")), "Caf\u00e9 \u2013 yes"],
    [eml(...HEAD, "Content-Type: text/plain; charset=\"iso-8859-1\"", "Content-Transfer-Encoding: quoted-printable", "", "Caf=E9 is a long=", " line"), "Caf\u00e9 is a long line"],
    [eml(...HEAD, "Content-Type: text/plain; charset=x-unknown", "", "Plain \xe9"), "Plain \u00e9"],
    [eml(...HEAD, "Content-Type: multipart/alternative; boundary=\"b\"", "", "--b", "Content-Type: text/html", "", "<p>As HTML</p>", "--b", "Content-Type: text/plain", "", "As text", "--b--", "after"), "As text"],
    [eml(...HEAD, "Content-Type: multipart/mixed;", " boundary=b", "", "ignored", "--b", "Content-Type: multipart/alternative; boundary=c", "", "--c", "Content-Type: text/html", "", "<style>p{}</style><p>One &amp; two</p><p>Three</p>", "--c--", "--b", "Content-Type: application/pdf; name=x.pdf", "", "%PDF", "--b", "Content-Type: text/plain", "Content-Disposition: attachment; filename=y.txt", "", "hidden", "--b--"), "One & two\n\nThree", { attachments: 2 }],
  ]) {
    const mail = readMail(bytes);
    assert.equal(mail.text.trim(), text);
    if (more) assert.equal(mail.attachments, more.attachments);
  }
  const mail = readMail(eml("From: =?utf-8?Q?Dan=C3=A9?= =?utf-8?B?IENsaWVudA==?= <dana@acme.example>", "Subject: =?iso-8859-1?q?Caf=E9_time?=", "Date: x", "", "Hi"));
  assert.deepEqual([mail.from.name, mail.from.address, mail.subject], ["Dan\u00e9 Client", "dana@acme.example", "Caf\u00e9 time"]);
});

test("an email that is too large, too deep, or none at all is refused, and HTML costs in step with its length", () => {
  assert.throws(() => readMail(Buffer.alloc(MAIL_BYTES + 1)), /over 10 MB/);
  assert.throws(() => readMail(eml("just words", "", "and more")), /not an email with its headers/);
  let deep = eml("Content-Type: text/plain", "", "x").toString("latin1");
  for (let i = 0; i < 12; i += 1) deep = `Content-Type: multipart/mixed; boundary=b${i}\r\n\r\n--b${i}\r\n${deep}\r\n--b${i}--`;
  assert.throws(() => readMail(Buffer.from(`${HEAD.join("\r\n")}\r\n${deep}`)), /too many parts/);
  assert.equal(plainOfMailHtml("a<script>alert('<p>x</p>')</script>b<!-- <p>no</p> -->c &#8211; &#x41; &nope; &#xD800;"), "abc \u2013 A &nope; ");
  assert.equal(plainOfMailHtml("seen<script>never closed <p>hidden"), "seen");
  const began = performance.now();
  for (const piece of ["<style", "<script>", "<!--", "&#", "<p "]) plainOfMailHtml(piece.repeat(80_000));
  assert.ok(performance.now() - began < 5000, "no shape of it is read over and over");
});

test("mail's arguments name a file and who sent it, or an answer", () => {
  assert.deepEqual(mailArgs(["m.eml", "--from", "Acme", "--story", "APP-01", "--again"]), { file: "m.eml", client: "acme", story: "APP-01", again: true });
  assert.deepEqual(mailArgs(["--answer", "m0123456789ab", "--text", "w.txt"]), { answer: "m0123456789ab", text: "w.txt" });
  for (const args of [["m.eml"], ["m.eml", "--from", "a", "--whole"], ["--from", "acme"], ["m.eml", "--from", "a", "--from", "b"], ["--answer", "123", "--text", "w"], ["--answer", "m0123456789ab"], []]) assert.equal(mailArgs(args), null, args.join(" "));
});

/** A project on disk, and `wf board` run on it with no way to monday. */
function project(files = {}, { reader } = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-mail-"));
  const put = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  put(config.logs.openQuestions, emptyOpen({ decisions: "decisions", resolved: "questions-resolved.md" }));
  put("docs/app/user-stories.md", "# App\n\n## Sign in\n\n### APP-01. Lockout\n\nAs a user, I want it.\n\nAcceptance:\n\n- It works.\n\n### APP-02. Export\n\nAs a user, I want it.\n\nAcceptance:\n\n- It works.\n");
  for (const [path, text] of Object.entries(files)) put(path, text);
  const text = (path) => readFileSync(join(root, path), "utf8");
  const run = async (...args) => {
    const out = [];
    const code = await runBoard({ root, config, tracked: [config.logs.openQuestions, "docs/app/user-stories.md"], files: text }, args, { env: {}, fetch: () => assert.fail("monday is never asked"), git: () => "", log: (line) => out.push(line), reader, now: "2026-12-23T09:00:00.000Z" });
    return { code, out: out.join("\n") };
  };
  return { root, put, text, run };
}

test("an email is drafted, logged, and answered by email, and never on the board", async () => {
  const seen = [];
  const reader = (brief) => {
    seen.push(brief);
    return JSON.stringify([...brief.pending, ...brief.handled].map((entry) => ({ id: entry.id, gist: "Wants a time.", points: [{ type: "change", text: "Show the minutes left.", story: "APP-01", ...(entry.rows ? { row: entry.rows[0].key, changed: false } : {}) }, { type: "question", text: "Is there a limit?", story: "none", needs: "owner", ...(entry.rows ? { row: entry.rows[1].key, changed: false } : {}) }] })));
  };
  const { run, put, text } = project({ "in/m.eml": [...HEAD, "", "SECRET: show the time. Mail dana@acme.example.", "", "On Mon, Team wrote:", "> old"].join("\r\n") }, { reader });
  const read = await run("mail", "in/m.eml", "--from", "acme");
  assert.equal(read.code, 0, read.out);
  const id = read.out.match(/\b(m[0-9a-f]{12})\.1 change/)[1];
  assert.match(read.out, new RegExp(`none, ${id}, client \\(acme, email\\): Wants a time\\.\\n  ${id}\\.1 change on APP-01: Show the minutes left\\. → new\\n  ${id}\\.2 question for owner: Is there a limit\\? → asked`));
  assert.match(read.out, /Its From address is one of acme's in board\.clients\. Anyone can write a From line/);
  assert.doesNotMatch(read.out, /SECRET|Dana|dana@/);
  assert.equal(seen[0].titles["APP-02"], "Export");
  assert.deepEqual([seen[0].stories, seen[0].pending[0].text.startsWith("Subject: The lockout\n\nSECRET"), seen[0].pending[0].most], [["APP-01", "APP-02", "none"], true, 20]);
  await run("log", "add", `${id}.1=planned:APP-01`);
  const rows = logRows(text("docs/log/feedback.md"));
  assert.deepEqual(rows.map((row) => [row.source, row.story, row.said, row.from, row.outcome, row.ledTo]), [[`mail ${id}.1`, "APP-01", "2026-12-22T10:05:12Z", "client (acme, email)", "planned", "APP-01"], [`mail ${id}.2`, "none", "2026-12-22T10:05:12Z", "client (acme, email)", "asked", "Q-001"]]);
  assert.deepEqual(logProblems("l", text("docs/log/feedback.md")), []);
  assert.match(text("docs/log/open-questions.md"), /\| client \(acme, email\) \| none \|/);
  assert.match((await run("log", "--from", "acme")).out, /2 in all/);
  // The same email from another file is the same email.
  put("in/copy.eml", text("in/m.eml"));
  assert.match((await run("mail", "in/copy.eml", "--from", "acme")).out, new RegExp(`This email is ${id}, logged already`));
  assert.match((await run("mail", "in/copy.eml", "--from", "acme", "--again")).out, /1 change on APP-01: .* → planned APP-01, as logged/);
  put(".cache/board/words/a.txt", "Thanks. **Next:** we will show the minutes left.");
  const answer = await run("mail", "--answer", id, "--text", ".cache/board/words/a.txt");
  assert.match(answer.out, /to send by email:\n\nThanks\. Next: we will show the minutes left\.\n\nNothing is sent\./);
  put(".cache/board/words/a.txt", "As Q-001 says.");
  await assert.rejects(run("mail", "--answer", id, "--text", ".cache/board/words/a.txt"), /cannot go on the board: it holds Q-001|holds Q-001/);
  await assert.rejects(run("mail", "--answer", "m000000000000", "--text", ".cache/board/words/a.txt"), /no email in the feedback log/);
});

test("an email is taken only from a client that is named, in a file that is one, and says when its sender does not match", async () => {
  const reader = (brief) => JSON.stringify(brief.pending.map((entry) => ({ id: entry.id, gist: "Asks.", points: [] })));
  const { run, put } = project({ "m.eml": [...HEAD, "", "Hi."].join("\n"), "m.msg": "x", "m.pdf": "x", "t.txt": "Show the time.", "e.eml": [...HEAD, "Content-Type: image/png", "", "x"].join("\n") }, { reader });
  assert.match((await run("mail", "m.eml", "--from", "beta")).out, /one of acme's in board\.clients, not beta's: check whose it is/);
  assert.match((await run("mail", "t.txt", "--from", "beta", "--story", "app-02")).out, /^Reading.*\nAPP-02, m[0-9a-f]{12}, client \(beta, email\): Asks\.\n {2}nothing to do → noted\nIt has no From address/s);
  put("n.eml", ["From: x@other.example", "Subject: y", "", "Hi."].join("\n"));
  assert.match((await run("mail", "n.eml", "--from", "beta")).out, /is not in board\.clients, so whose it is rests on you/);
  for (const [args, why] of [[["m.eml", "--from", "nobody"], /"nobody" is no client in board\.clients; .* one of acme, beta/], [["m.msg", "--from", "acme"], /Outlook's own/], [["m.pdf", "--from", "acme"], /\.eml, or its text as \.txt/], [["gone.eml", "--from", "acme"], /cannot read .*gone\.eml/], [["e.eml", "--from", "acme"], /no text to read/], [["m.eml", "--from", "acme", "--story", "APP-09"], /APP-09 is no story/]]) await assert.rejects(run("mail", ...args), why, args.join(" "));
  assert.equal((await run("mail", "m.eml")).code, 2);
});

const ORDER = "# Build order\n\n## In progress\n\n| Chunk | Title | Stories | Status |\n| --- | --- | --- | --- |\n| CH-02-be | B | APP-02 | x |\n| CH-03b2 | C | APP-01 | x |\n";
const DONE = "# Done\n\n| Chunk | Title | Stories | Status | For the client |\n| --- | --- | --- | --- | --- |\n| CH-01 | A | APP-01 | Done | The message shows the minutes left. |\n| CH-02-fe | B | APP-02 | Done | Exports. |\n| CH-03 | C | APP-04 | Done | Half. |\n| CH-03b | C | APP-04 | Done | More. |\n";
const RESOLVED = "# Resolved questions\n\n| ID | Question | Needs | From | Story | Raised | Resolved | Decision |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| Q-004 | Is there a limit? | owner | developer | APP-01 | 2026-12-01 | 2026-12-05 | D-APP-003 |\n";
const row = (key, outcome, ledTo, more = {}) => ({ key, said: "2026-12-14T10:00:00Z", from: "client (acme, monday)", story: "APP-01", type: "change", text: `Do ${key}.`, outcome, ledTo, ...more });

test("a request is due once everything it led to is finished, with whoever asked for the same", async () => {
  const log = withRows(emptyLog("2026-12-01T00:00:00Z"), [
    row("1.1", "planned", "CH-01"), row("2.1", "same", "1.1", { from: "client (beta, monday)", story: "APP-02" }), row("3.1", "same", "2.1", { from: "team (monday)" }),
    row("4.1", "planned", "CH-02"), row("5.1", "planned", "APP-01, D-APP-003"), row("6.1", "asked", "Q-004", { type: "question" }), row("7.1", "asked", "Q-009", { type: "question" }),
    row("8.1", "planned", "D-APP-003"), row("9.1", "done", "CH-01"), row("10.1", "planned", "CH-01, CH-02-be"), row("11.1", "planned", "CH-02-fe"), row("12.1", "new", "none"),
    row("13.1", "planned", "CH-01, CH-99"), row("14.1", "planned", "CH-03"), row("18.1", "planned", "CH-03b"), row("15.1", "planned", "none: a quick fix"), row("16.1", "planned", "CH-01, APP-03"), row("17.1", "planned", "APP-02"),
  ]);
  const { run, text } = project({ "docs/log/feedback.md": log, [config.buildOrder.file]: ORDER, [config.buildOrder.done]: DONE, [config.logs.questionsResolved]: RESOLVED, [config.logs.openQuestions]: "## Not tied to a chunk yet\n\n| ID | Question | Needs | From | Story | Raised |\n| --- | --- | --- | --- | --- | --- |\n| Q-009 | Open? | owner | developer | none | 2026-12-01 |\n" });
  const { out } = await run("log", "due");
  assert.deepEqual([...out.matchAll(/^ {2}(\S+) /gm)].map(([, key]) => key), ["1.1", "6.1", "11.1"], "a chunk waits for each of its lanes, and a story for each of its chunks");
  assert.match(out, /1\.1 2026-12-14 client \(acme, monday\), change: Do 1\.1\.\n {4}CH-01 is done: The message shows the minutes left\.\n {4}asked too: 2\.1 on APP-02, client \(beta, monday\)\n {4}asked too: 3\.1/);
  assert.match(out, /Q-004 is answered: D-APP-003/);
  assert.match(out, /3 to close: tell who asked/);
  assert.match(out, /^Planned with nothing that says when it is finished, so that is for you to say: 8\.1, 15\.1\.$/m);
  assert.match(out, /^Names a story, a chunk, or a question this project does not have: 13\.1 \(CH-01, CH-99\), 16\.1 \(CH-01, APP-03\)\.$/m);
  // One client's list holds what they asked for too, though another asked first.
  assert.deepEqual([...(await run("log", "due", "--from", "beta")).out.matchAll(/^ {2}(\S+) /gm)].map(([, key]) => key), ["1.1"]);
  assert.match((await run("log", "set", "1.1,5.1", "done")).out, /1\.1 on APP-01: planned → done CH-01\n5\.1 on APP-01: planned → done APP-01, D-APP-003/);
  await assert.rejects(run("log", "set", "6.1,99.1", "done"), /99\.1 is no row/);
  assert.deepEqual(logRows(text("docs/log/feedback.md")).filter((each) => each.outcome === "done").map((each) => each.key), ["1.1", "5.1", "9.1"]);
  assert.deepEqual([...(await run("log", "due")).out.matchAll(/^ {2}(\S+) /gm)].map(([, key]) => key), ["6.1", "11.1"], "closed, with those that asked for the same");
  assert.equal((await run("log", "due", "--json")).code, 2);
});

test("rows that are the same as one another do not go round for ever", () => {
  const rows = [row("1.1", "planned", "CH-01"), row("2.1", "same", "3.1"), row("3.1", "same", "2.1"), row("4.1", "same", "1.1")];
  assert.deepEqual(dueRows(rows, () => ({ done: true, says: "" })).due.map((each) => each.too.map((too) => too.key)), [["4.1"]]);
  const none = finishedIn({ root: "/nowhere", config }, () => null);
  assert.deepEqual([none("CH-01").missing, none("Q-001").missing, none("D-APP-003"), none("W-APP-07"), none("APP-01")?.done], [true, true, null, null, false]);
});

test("a change agreed on something already built must say what will take it, or it would read as built at once", async () => {
  const log = withRows(emptyLog("2026-12-01T00:00:00Z"), [row("1.1", "new", "none"), row("2.1", "planned", "CH-01")]);
  const { run, text } = project({ "docs/log/feedback.md": log, [config.buildOrder.file]: "# Build order\n", [config.buildOrder.done]: DONE.replace(/^.*CH-0[23].*\n/gm, "") });
  await assert.rejects(run("log", "set", "1.1", "planned", "APP-01"), /1\.1: APP-01 is finished already, so it cannot say when this is; name the chunk that will take it, or say how it will be done/);
  await assert.rejects(run("log", "set", "1.1", "planned", "CH-01,APP-01"), /CH-01, APP-01 are finished already/);
  await assert.rejects(run("log", "set", "1.1", "planned", "APP-01,D-APP-003"), /APP-01 is finished already/, "the decision that agreed it says nothing of when");
  await run("log", "set", "1.1", "planned", "none: a quick fix");
  await run("log", "set", "1.1", "planned", "CH-07");
  await run("log", "set", "2.1", "planned");
  assert.deepEqual(logRows(text("docs/log/feedback.md")).map((each) => each.ledTo), ["CH-07", "CH-01"], "one planned before its chunk was done stands");
});

test("a From line gives an address only when it holds one, never one written inside a name", () => {
  const from = (line) => readMail(eml(`From: ${line}`, "Subject: x", "", "Hi")).from;
  for (const [line, name, address, several] of [
    ['"Dana <dana@acme.example>" <evil@other.example>', "Dana <dana@acme.example>", "evil@other.example", false],
    ["=?utf-8?Q?Dana_=3Cdana=40acme.example=3E?= <evil@other.example>", "Dana <dana@acme.example>", "evil@other.example", false],
    ["(dana@acme.example) evil@other.example", "dana@acme.example", "evil@other.example", false],
    ["Dana <dana@acme.example>, Sam <sam@beta.example>", "Dana", "", true],
    ['dana@acme.example <"x"@evil.example>', "x", "", false],
    ["dana@acme.example <evil @evil.example>", "", "", false],
    ['dana@acme.example, "x"@evil.example', "x", "", true],
    [`dana@acme.example ${" ".repeat(2000)}<evil@evil.example>`, "", "", false],
    ["DANA@Acme.example", "", "dana@acme.example", false],
    ["Dana Client", "Dana Client", "", false],
    [Buffer.from("Dan\u00e9 <d@acme.example>").toString("latin1"), "Dan\u00e9", "d@acme.example", false],
  ]) assert.deepEqual(from(line), { name, address, several }, line);
});

test("no shape of an email takes long: headers, addresses, threads, and parts", () => {
  const began = performance.now();
  for (const from of ["a".repeat(2_000_000), "<a@".repeat(700_000), '"'.repeat(2_000_000), "=?a?Q?".repeat(300_000)]) readMail(eml(`From: ${from}`, "Subject: x", "", "Hi"));
  readMail(eml(...HEAD, Array.from({ length: 200_000 }, (_, i) => `X-${i}: y`).join("\r\n"), "\r\n folded".repeat(100_000), "", "Hi"));
  readMail(eml(...HEAD, "Content-Type: multipart/mixed; boundary=b", "", "--bb\r\n".repeat(400_000), "--b", "", "Hi"));
  assert.ok(performance.now() - began < 8000, `${Math.round(performance.now() - began)} ms`);
});

test("parts are told apart by whole lines, may have no headers, and a named text is a file", () => {
  const mixed = (...lines) => readMail(eml(...HEAD, "Content-Type: multipart/mixed; boundary=b", "", ...lines));
  assert.equal(mixed("--b", "", "Stop the export.", "", "Thanks.", "--b--").text.trim(), "Stop the export.\n\nThanks.");
  assert.equal(mixed("--b", "Content-Type: multipart/alternative; boundary=b2", "", "--b2", "Content-Type: text/plain", "", "PLAIN", "--b2", "Content-Type: text/html", "", "HTML", "--b2--", "--b", "", "AFTER", "--b--").text.trim(), "PLAIN\n\nAFTER");
  assert.equal(mixed("--b", "Content-Type: multipart/alternative; boundary=b--alt", "", "--b--alt", "", "INNER", "--b--alt--", "--b--").text.trim(), "INNER");
  const file = mixed("--b", "", "Hello.", "--b", "Content-Type: text/plain; name=\"contract.txt\"", "Content-Disposition: inline", "", "SECRET", "--b", "Content-Type: text/plain", "Content-Disposition: inline; filename*0=\"a long name\"; filename*1=\".txt\"", "", "SECRET", "--b--");
  assert.deepEqual([file.text.trim(), file.attachments], ["Hello.", 2]);
  const picture = readMail(eml(...HEAD, "Content-Type: text/html", "", `<p>Hi</p><img src="data:image/png;base64,${"A".repeat(600_000)}"><p>Remove it.</p>`));
  assert.deepEqual([picture.text.trim(), picture.cut], ["Hi\n\nRemove it.", false]);
  assert.equal(readMail(eml(...HEAD, "", "x".repeat(300_000))).cut, true);
});

test("HTML shows as lines: a quote's each after >, a table's cells apart, and letters that change length when lowered", () => {
  const html = (body) => readMail(eml(...HEAD, "Content-Type: text/html; charset=utf-8", "", Buffer.from(body).toString("latin1"))).text.trim();
  assert.equal(html("<div>Yes, \u0130\u0130 PDF.</div><STYLE>p{color:red}</STYLE><div>Team wrote:<br></div><blockquote><div>We will drop\n it.</div><div>Do you want it?</div></blockquote><div>Dana</div>").replace(/\n[> \n]*(?=\n)/g, ""), "Yes, \u0130\u0130 PDF.\nTeam wrote:\n> We will drop it.\n> Do you want it?\nDana");
  assert.match(html("<table><tr><td>Admins</td><td>10</td><td>20</td></tr></table>"), /^Admins \| 10 \| 20 \|$/);
});

test("an email's reader is told the open questions and this client's rows, never another client's email", async () => {
  let brief = /** @type {any} */ (null);
  const reader = (given) => ((brief = given), JSON.stringify(given.pending.map((entry) => ({ id: entry.id, gist: "Asks.", points: Array.from({ length: 12 }, (_, n) => ({ type: "change", text: `Do ${n}.`, story: "APP-01" })) }))));
  const mine = "m00000000000a";
  const theirs = "m00000000000b";
  const log = withRows(emptyLog("2026-12-01T00:00:00Z"), [row("1.1", "new", "none"), row(`${mine}.1`, "new", "none", { from: "client (acme, email)" }), row(`${theirs}.1`, "new", "none", { from: "client (beta, email)", story: "APP-02" })]);
  const asked = "## Not tied to a chunk yet\n\n| ID | Question | Needs | From | Story | Raised |\n| --- | --- | --- | --- | --- | --- |\n| Q-001 | Ours? | owner | developer | APP-02 | 2026-12-01 |\n| Q-002 | Theirs? | owner | client (beta, email) | none | 2026-12-01 |\n";
  const { run } = project({ "docs/log/feedback.md": log, [config.logs.openQuestions]: asked, "m.eml": [...HEAD, "", "Hi. ".repeat(9000), "", "On Mon, Team wrote:", "> old"].join("\n") }, { reader });
  const read = await run("mail", "m.eml", "--from", "acme");
  assert.deepEqual([brief.questions.map((q) => q.id), brief.rows.map((each) => each.key)], [["Q-001"], ["1.1", `${mine}.1`]]);
  assert.deepEqual([brief.pending[0].text.length, brief.pending[0].truncated, (read.out.match(/ change on APP-01: /g) ?? []).length], [30_000, true, 12]);
  assert.match(read.out, /\(cut: read the rest in the email\)/);
});

test("short emails that say the same are told apart by client and story, and a day no email has is now", async () => {
  const reader = (brief) => JSON.stringify(brief.pending.map((entry) => ({ id: entry.id, gist: "Approves.", points: [] })));
  const { run, put, text } = project({ "a.txt": "Approved." }, { reader });
  const idOf = async (...args) => (await run("mail", "a.txt", ...args)).out.match(/m[0-9a-f]{12}/)[0];
  const ids = [await idOf("--from", "acme", "--story", "APP-01"), await idOf("--from", "beta", "--story", "APP-01"), await idOf("--from", "acme", "--story", "APP-02")];
  assert.equal(new Set(ids).size, 3);
  for (const date of ["Thu, 1 Jan 1970 00:00:00 +0000", "Fri, 31 Dec 9999 23:59:59 -1200", "soon"]) {
    put("d.eml", ["From: dana@acme.example", `Date: ${date}`, "Subject: x", "", date].join("\n"));
    const id = (await run("mail", "d.eml", "--from", "acme")).out.match(/m[0-9a-f]{12}/)[0];
    await run("log", "add", id);
  }
  assert.deepEqual([...new Set(logRows(text("docs/log/feedback.md")).map((each) => each.said))], ["2026-12-23T09:00:00Z"]);
});

test("an email the reader cannot draft, or claude cannot be run for, is logged in a person's words", async () => {
  let reader = () => { throw new Error("the reader could not run: claude is not installed"); };
  const { run, text } = project({ "m.eml": [...HEAD, "", "Hi."].join("\n") }, { reader: (brief) => reader(brief) });
  const message = await run("mail", "m.eml", "--from", "acme").catch((error) => error.message);
  const id = message.match(/claude is not installed\. Or read the email yourself, then log what it asks with npx --no wf board log write (m[0-9a-f]{12}) /)[1];
  await assert.rejects(run("log", "add", id), /once a person has read it in the email/);
  await run("log", "write", id, "change", "Show the time.");
  assert.deepEqual(logRows(text("docs/log/feedback.md")).map((each) => [each.source, each.from]), [[`mail ${id}.1`, "client (acme, email)"]]);
  reader = () => "no json";
  assert.equal((await run("mail", "m.eml", "--from", "beta")).code, 1);
  await assert.rejects(run("log", "add", "m000000000000"), /read it first, with npx --no wf board mail <its file> --from <client> --again/);
});

test("a question an email raised is never asked on the board", () => {
  const asked = "## Not tied to a chunk yet\n\n| ID | Question | Needs | From | Story | Raised |\n| --- | --- | --- | --- | --- | --- |\n| Q-001 | A? | client | client (acme, email) | APP-01 | 2026-12-01 |\n| Q-003 | C? | client | client (email) | APP-01 | 2026-12-01 |\n| Q-002 | B? | client | client (acme, monday) | APP-01 | 2026-12-01 |\n";
  const questions = clientQuestions({ config, tracked: [config.logs.openQuestions], files: () => asked });
  assert.deepEqual(questions.map((each) => each.mailed), [true, true, false]);
  const { changes, notes } = plan(config, [], { columns: [], groups: [], views: [], items: [] }, "7", { questions });
  assert.deepEqual(changes.map((change) => change.qid), []);
  assert.match(notes.join("\n"), /Q-001 was raised by a client's email, which others on the board must not read/);
});

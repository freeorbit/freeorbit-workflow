import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { CHOICES, merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { liveStamp, stampOf, withBypass, withLive, withPart, withSentences, withWalks } from "../../docs/lib/logs/proof.mjs";
import { lineWords } from "../../docs/lib/logs/live.mjs";
import { readStories } from "../../docs/lib/stories.mjs";
import { boardProblems } from "../lib/settings.mjs";
import { commentDiff, plainOfHtml } from "../lib/items.mjs";
import { asMondayKeeps } from "./fixtures/monday-keeps.mjs";
import { commentHtml, wanted } from "../lib/wanted.mjs";
import { proofReader, storyProof, unprovenLine } from "../lib/proof.mjs";
import { PROOF_SAID } from "../../proof/lib/said.mjs";
import { deliveredNote } from "../lib/voice.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(join(here, "fixtures", name), "utf8");
/** The area's test-data spec, which decides how its lines are judged; PLAIN takes it out, so the plain rules hold. */
const SPEC = { "docs/app/test-data/README.md": "# Test data\n" };
const PLAIN = { "docs/app/test-data/README.md": "" };
const PEOPLE = [{ name: "Sam", handle: "sam", roles: ["owner"] }];
const config = (proof, more = {}) => merge(DEFAULTS, { people: PEOPLE, areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], stories: { files: ["docs/app/user-stories.md"] }, board: { boardId: "42", proof }, ...more });

const table = (rows) => `Stories: APP-01.\n\n### Story APP-01\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n${rows.map((row) => `| ${row.join(" | ")} |`).join("\n")}`;

// CH-01-fe proved the first two lines and left the rest; CH-01-be, the later lane, proved two of those.
const FE = withWalks(
  withPart("", "CH-01-fe", table([["APP-01.1", "test", '"APP-01.1 redirects to sign-in" in app/test/guard.test.ts:4'], ["APP-01.2", "test", '"matches the email in any case" in app/test/email.test.ts:9; "trims spaces" in app/test/email.test.ts:20'], ["APP-01.3", "walk", "on the sign-off page"], ["APP-01.4", "later", "CH-01-be"], ["APP-01.5", "not checked", "low risk, below testdata.chunkScope"]])),
  "CH-01-fe",
  new Map([["APP-01.3", { chunk: "CH-01-fe", verdict: "done", who: "Sam, owner", date: "2026-12-20", note: "tried a wrong password twice" }]]),
);
const BE = withPart("", "CH-01-be", table([["APP-01.4", "test", '"refuses the sixth try" in api/test/slow.test.ts:3'], ["APP-01.5", "disputed", "G-APP-004"]]));

const LINES = new Map(readStories(fixture("user-stories.md"), ["APP"]).flatMap((story) => story.acceptance.map((line) => [line.id, lineWords(line)])));
/** A proof file with a sentence for the client on each line given, { "APP-01.1": "..." }, stamped for the line as it reads. */
const say = (file, chunk, sentences) => withSentences(file, chunk, new Map(Object.entries(sentences).map(([id, sentence]) => [id, { sentence, stamp: stampOf(LINES.get(id), "its tests") }])));

/** The board's wanted APP-01, with the proof files given, as the client reads its pinned comment. */
function app01(proof, files = { "docs/log/proof/CH-01-fe.md": FE, "docs/log/proof/CH-01-be.md": BE }, more = {}) {
  const all = { ...SPEC, "docs/app/user-stories.md": fixture("user-stories.md"), "docs/log/build-order.md": fixture("build-order.md"), "docs/log/chunks-done.md": fixture("chunks-done.md"), ...files };
  const story = wanted({ root: "/project", config: config(proof, more), tracked: Object.keys(all), files: (path) => all[path] }).find((each) => each.id === "APP-01");
  return { ...story, text: plainOfHtml(story.comment) };
}

/** The default marks of a story's lines, in order, from its pinned comment. */
const marks = (story) => [...story.comment.matchAll(/<li>(?:<span style="color:#\w+">)?([✓…↻–○])(?:<\/span>)? <strong>/g)].map((match) => match[1]).join("");

test("board.proof summary marks each line, the later lane's row winning, and who walked it", () => {
  const story = app01("summary");
  assert.equal(marks(story), "✓✓✓✓↻");
  assert.match(story.text, /✓ Given I am not signed in, when I open any page, then I see the sign-in page instead\.\s*Checked by an automated test\./);
  assert.match(story.text, /✓ Given a wrong password, .*\s*Sam, the owner, checked this by hand on 20 Dec\./, "the walk the sign-off page kept, by name and role");
  assert.match(story.text, /✓ Given 5 failed tries .*\s*Checked by an automated test\./, "CH-01-be's test replaces CH-01-fe's later");
  assert.match(story.text, /↻ My password is never shown .*\s*Being looked at again: a check and the line disagree\./);
  assert.doesNotMatch(story.text, /tried a wrong password|redirects|G-APP|app\/test/, "summary gives no test name, note, or ID");
  assert.equal(story.text.match(/Given I am not signed in/g).length, 2, "among the criteria, and with how it was checked");
  assert.match(story.comment, /<p><strong>Acceptance criteria<\/strong><\/p>/, "the heading sync finds the comment by stays alone on its line");
  assert.match(story.comment, /<\/span> <strong>Given I am not signed in[^<]*<\/strong><ul><li>Checked by an automated test\.<\/li><\/ul>/, "the line in bold, how as its point");
});

test("board.proof steps gives the sentence written for a line's tests and a walk's note, never a test's name", () => {
  const fe = say(FE, "CH-01-fe", { "APP-01.1": "We opened two pages without signing in. Both showed the sign-in page.", "APP-01.4": "An old lane's words." });
  const files = { "docs/log/proof/CH-01-fe.md": fe, "docs/log/proof/CH-01-be.md": BE };
  const text = app01("steps", files).text;
  assert.match(text, /✓ Given I am not signed in, .*\s*Automated test: We opened two pages without signing in\. Both showed the sign-in page\./);
  assert.match(text, /✓ The email is matched .*\s*Checked by an automated test\./, "no sentence written: the plain words, not the test's name");
  assert.match(text, /✓ Given 5 failed tries .*\s*Checked by an automated test\./, "CH-01-be's row won, so CH-01-fe's sentence is not its");
  const reworded = { "docs/app/user-stories.md": fixture("user-stories.md").replace("when I open any page", "when I open the home page"), ...files };
  assert.match(app01("steps", reworded).text, /when I open the home page, .*\s*Checked by an automated test\./, "a sentence written for the line as it was never stands under other words");
  assert.match(text, /Sam, the owner, checked this by hand on 20 Dec: "tried a wrong password twice\."/);
  assert.doesNotMatch(text, /old lane|redirects|matches the email|refuses the sixth|app\/test|APP-01\.1/);
  assert.doesNotMatch(app01("summary", files).text, /We opened two pages/, "summary gives the mark and plain words alone");
});

test("a sentence with code, an ID, a path, or contact details, or one to read again, stays off the board", () => {
  const bad = ["The &lt;LoginForm&gt; was shown.", "We called useAuth.", "REREAD: We used a code twice.", "It holds R-APP-01.", "We mailed kim@agency.io."];
  const rows = bad.map((_, i) => [`APP-01.${i + 1}`, "test", "a test cites it"]);
  const file = say(withPart("", "CH-01-fe", table(rows)), "CH-01-fe", Object.fromEntries(bad.map((words, i) => [`APP-01.${i + 1}`, words])));
  const walked = withWalks(withPart("", "CH-01-fe", table([["APP-01.1", "walk", "on the sign-off page"]])), "CH-01-fe", new Map([["APP-01.1", { chunk: "CH-01-fe", verdict: "done", who: "Sam, owner", date: "2026-12-20", note: "call me on +44 20 7946 0000" }]]));
  const text = app01("steps", { "docs/log/proof/CH-01-fe.md": file }).text;
  assert.doesNotMatch(text, /LoginForm|useAuth|REREAD|R-APP|agency/);
  assert.equal(text.match(/Checked by an automated test\./g).length, 5, "each left out, the plain words kept");
  assert.match(app01("steps", { "docs/log/proof/CH-01-fe.md": walked }).text, /Sam, the owner, checked this by hand on 20 Dec\./, "a note with a phone number is left out");
});

test("a line left to a later chunk is planned while that chunk is open, and only not checked yet once it is done", () => {
  const later = (by) => app01("summary", { "docs/log/proof/CH-01-fe.md": withPart("", "CH-01-fe", table([["APP-01.1", "later", by]])) }).text;
  assert.match(later("CH-02"), /… Given I am not signed in, .*\s*Not checked yet: planned for a later part of the work\./);
  assert.match(later("CH-01-fe"), /○ Given I am not signed in, .*\s*Not checked yet\.(?!:)/, "CH-01-fe is in the done list");
  assert.match(later("CH-09"), /○ Given I am not signed in, .*\s*Not checked yet\.(?!:)/, "CH-09 was dropped, so nothing is planned");
});

test("a walker not in people shows by role, an objection is disputed, and a later chunk is coming", () => {
  const fe = withWalks(withPart("", "CH-01-fe", table([["APP-01.3", "walked", "walked CH-01-fe"], ["APP-01.4", "later", "CH-03"], ["APP-01.5", "walk", "on the sign-off page"]])), "CH-01-fe", new Map([["APP-01.3", { chunk: "CH-01-fe", verdict: "done", who: "Kim, designer", date: "2026-12-19", note: "see docs/app/notes.md" }]]));
  const be = withWalks("", "CH-01-be", new Map([["APP-01.5", { chunk: "CH-01-be", verdict: "object", who: "Sam, owner", date: "2026-12-21", note: "the button stays on" }]]));
  const text = app01("steps", { "docs/log/proof/CH-01-fe.md": fe, "docs/log/proof/CH-01-be.md": be }).text;
  assert.match(text, /The designer checked this by hand on 19 Dec\./, "Kim is not in people, and the note names a path");
  assert.match(text, /… Given 5 failed tries .*\s*Not checked yet: planned for a later part of the work\./);
  assert.match(text, /↻ My password .*\s*Sam, the owner, objected on 21 Dec, so it is being looked at again: "the button stays on\."/, "the walk in the other lane's file counts");
  assert.match(text, /○ Given I am not signed in, .*\s*Not checked on its own\./, "a line no file names");
});

test("an objection as late as the row stands over a test, an older one does not, and nothing proved reads as not yet", () => {
  const fe = withWalks(withPart("", "CH-01-fe", table([["APP-01.1", "test", "a test cites it"], ["APP-01.2", "test", "a test cites it"], ["APP-01.3", "objected", "Sam, owner"], ["APP-01.4", "test of R-APP-01", "a test cites it"], ["APP-01.5", "not proven", "nothing cites it"]])), "CH-01-fe", new Map([
    ["APP-01.1", { chunk: "CH-01-fe", verdict: "object", who: "Sam, owner", date: "2026-12-20", note: "it flickers." }],
    ["APP-01.2", { chunk: "CH-01-fe", verdict: "object", who: "Sam", date: "2026-13-40", note: "" }],
  ]));
  const be = withPart("", "CH-01-be", table([["APP-01.2", "test", "a test cites it"]]));
  const text = app01("steps", { "docs/log/proof/CH-01-fe.md": fe, "docs/log/proof/CH-01-be.md": be }).text;
  assert.match(text, /↻ Given I am not signed in, .*\s*Sam, the owner, objected on 20 Dec, so it is being looked at again: "it flickers\."/, "the note ends with one full stop, inside its quotes");
  assert.match(text, /✓ The email is matched .*\s*Checked by an automated test\./, "CH-01-be's test is later than CH-01-fe's objection");
  assert.match(text, /↻ Given a wrong password, .*\s*A check by hand found a problem, so it is being looked at again\./, "an objected row with no walk kept");
  assert.match(text, /✓ Given 5 failed tries .*\s*Checked by an automated test\./, "a rule's test");
  assert.match(text, /○ My password .*\s*Not checked yet\./);
});

test("an open lane's file is read after the done ones, a walker in people with no role goes by name, and a date that is no date is left out", () => {
  const people = [{ name: "Sam", handle: "sam", roles: [] }];
  const contract = withPart("", "CH-02-contract", "### Story APP-04\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n| APP-04.1 | later | CH-02-be |");
  const be = withWalks(withPart("", "CH-02-be", "### Story APP-04\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n| APP-04.1 | walk | on the sign-off page |"), "CH-02-be", new Map([["APP-04.1", { chunk: "CH-02-be", verdict: "done", who: "Sam", date: "2026-02-30x", note: "" }]]));
  const all = { ...SPEC, "docs/app/user-stories.md": fixture("user-stories.md"), "docs/log/build-order.md": fixture("build-order.md"), "docs/log/chunks-done.md": fixture("chunks-done.md"), "docs/log/proof/CH-02-contract.md": contract, "docs/log/proof/CH-02-be.md": be };
  const story = wanted({ root: "/project", config: config("summary", { people }), tracked: Object.keys(all), files: (path) => all[path] }).find((each) => each.id === "APP-04");
  assert.match(plainOfHtml(story.comment), /✓ The list shows each open job .*\s*Sam checked this by hand\./);
});

/** A proof file with live checks for the client, each stamped for its line as it reads unless it says else. */
const tried = (file, chunk, rows) => withLive(file, chunk, rows.map((row) => { const whole = { where: "test", date: "2026-12-30", source: "docs/run.md#runs", ...row }; return { stamp: liveStamp(LINES.get(whole.id), whole), ...whole }; }), "docs/log/proof");

test("steps gives a line's newest live check under how it was checked, by where it ran and with its year, and it marks nothing", () => {
  const fe = tried(FE, "CH-01-fe", [
    { id: "APP-01.1", said: "We opened a page. The sign-in page came up.", where: "live", date: "2026-12-31" },
    { id: "APP-01.3", said: "An older try." },
    { id: "APP-01.5", said: "It passed." },
  ]);
  const be = tried(withPart("", "CH-01-be", table([["APP-01.2", "later", "CH-03"], ["APP-01.4", "not checked", "low risk"], ["APP-01.5", "disputed", "G-APP-004"]])), "CH-01-be", [
    { id: "APP-01.1", said: "An older page." },
    { id: "APP-01.2", said: "We typed it in capitals.", where: "drill" },
    { id: "APP-01.3", said: "We tried a wrong password." },
    { id: "APP-01.4", said: "We failed five times." },
  ]);
  const files = { "docs/log/proof/CH-01-fe.md": fe, "docs/log/proof/CH-01-be.md": be };
  const story = app01("steps", files);
  assert.match(story.comment, /<\/span> <strong>Given I am not signed in[^<]*<\/strong><ul><li>Checked by an automated test\.<\/li><li>Tried on the live system on 31 Dec 2026: We opened a page\. The sign-in page came up\.<\/li><\/ul>/);
  assert.match(story.text, /… The email is matched .*\s*Not fully checked yet: the rest is planned for a later part of the work\.\s*Tried in a practice run on 30 Dec 2026: We typed it in capitals\./);
  assert.match(story.text, /Sam, the owner, checked this by hand on 20 Dec.*\s*Tried on a test system on 30 Dec 2026: We tried a wrong password\./, "on the same day, the later lane's");
  assert.match(story.text, /– Given 5 failed tries .*\s*No separate check for this one, but we have tried it\.\s*Tried on a test system/);
  assert.doesNotMatch(story.text, /older|It passed|docs\/run|APP-01\./, "one a line, none under a dispute, and never its source");
  assert.equal(marks(story), "✓…✓–↻", "a try changes no mark");
  assert.doesNotMatch(app01("summary", files).text, /Tried|Not fully/, "summary has no words to say how much was tried");
});

test("a live check not held to its source, edited since, on a reworded line, or in words the client must not read stays off the board", () => {
  const good = { id: "APP-01.1", said: "We opened a page." };
  const fe = (row) => ({ "docs/log/proof/CH-01-fe.md": tried(FE, "CH-01-fe", [row]) });
  const text = (row, more = {}) => app01("steps", { ...fe(row), ...more }).text;
  assert.match(text(good), /Tried on a test system/);
  const edited = fe(good);
  for (const files of [fe({ ...good, stamp: "" }), fe({ ...good, said: "Sam opened a page." }), fe({ ...good, where: "dev" }), { "docs/log/proof/CH-01-fe.md": edited["docs/log/proof/CH-01-fe.md"].replace("We opened a page", "We opened two pages") }]) assert.doesNotMatch(app01("steps", files).text, /Tried/);
  assert.doesNotMatch(text(good, { "docs/app/user-stories.md": fixture("user-stories.md").replace("when I open any page", "when I open the home page") }), /Tried/);
  const under = { id: "APP-01.4", said: "Sign in was turned off." };
  const point = fixture("user-stories.md").replace("Sign in is turned off until the wait ends", "Sign in stays on");
  assert.notEqual(point, fixture("user-stories.md"));
  const four = { "docs/log/proof/CH-01-fe.md": tried(withPart("", "CH-01-fe", table([["APP-01.4", "test", "x"]])), "CH-01-fe", [under]) };
  assert.match(app01("steps", four).text, /Sign in was turned off/);
  assert.doesNotMatch(app01("steps", { ...four, "docs/app/user-stories.md": point }).text, /Sign in was turned off/, "a sub-point is part of what the line promises");
  assert.match(app01("steps", { "docs/log/proof/CH-01-fe.md": withBypass(edited["docs/log/proof/CH-01-fe.md"], "CH-01-fe", { who: "@sam", date: "2026-12-22", reason: "CI" }) }).text, /Covered by an automated test\.\s*Tried on a test system/, "a try does not rest on the full check");
});

test("a line the team left without a check reads as a choice; one no file names, or marked high-risk since, does not", () => {
  const rows = [["APP-01.1", "test", "x"], ["APP-01.2", "not checked", "low risk, below testdata.chunkScope"], ["APP-01.3", "not checked", "low risk, below testdata.chunkScope"], ["APP-01.4", "not checked", "low risk, below testdata.chunkScope"]];
  const files = { "docs/log/proof/CH-01-fe.md": tried(withPart("", "CH-01-fe", table(rows)), "CH-01-fe", [{ id: "APP-01.5", said: "We looked for the password in the log." }]) };
  const story = app01("steps", files);
  assert.equal(marks(story), "✓–––○");
  assert.match(story.text, /– The email is matched .*\s*No separate check for this one\. We focus our checks on the points with the most risk\./);
  assert.match(story.text, /○ My password .*\s*Not fully checked\.\s*Tried on a test system/, "no row, so no choice is claimed");
  assert.doesNotMatch(story.text, /low risk|chunkScope/i);
  const line = "surrounding spaces.";
  const since = app01("summary", { ...files, "docs/app/user-stories.md": fixture("user-stories.md").replace(line, `${line} Risk: high (privacy)`) });
  assert.match(since.text, /○ The email is matched .*\s*Not checked yet\./, "the client is not told a high-risk line was left out for its risk");
  assert.equal(marks(since), "✓○––○");
  const whole = app01("summary", { ...files, "docs/app/user-stories.md": fixture("user-stories.md").replace("Acceptance:", "Risk: high (privacy)\n\nAcceptance:") });
  assert.equal(marks(whole), "✓○○○○", "a story marked high marks each line");
});

test("a line not checked so far claims no choice while a chunk of its story is open, and one walked all the same is checked", () => {
  const file = withPart("", "CH-02-contract", "### Story APP-04\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n| APP-04.1 | not checked | low risk, below testdata.chunkScope |");
  const all = { ...SPEC, "docs/app/user-stories.md": fixture("user-stories.md"), "docs/log/build-order.md": fixture("build-order.md"), "docs/log/chunks-done.md": fixture("chunks-done.md"), "docs/log/proof/CH-02-contract.md": file };
  const open = wanted({ root: "/project", config: config("summary"), tracked: Object.keys(all), files: (path) => all[path] }).find((each) => each.id === "APP-04");
  assert.match(plainOfHtml(open.comment), /○ The list shows each open job .*\s*Not checked yet\./, "CH-02-be and CH-02-fe are open");
  assert.equal(marks(open), "○");
  const walk = (at) => new Map([["APP-01.3", { chunk: at, verdict: "done", who: "Sam, owner", date: "2026-12-20", note: "" }]]);
  const row = (chunk) => withPart("", chunk, table([["APP-01.3", "not checked", "low risk, below testdata.chunkScope"]]));
  const walked = app01("summary", { "docs/log/proof/CH-01-fe.md": withWalks(row("CH-01-fe"), "CH-01-fe", walk("CH-01-fe")) });
  assert.match(walked.text, /✓ Given a wrong password, .*\s*Sam, the owner, checked this by hand on 20 Dec\./);
  assert.equal(marks(walked), "○○✓○○");
  const older = app01("summary", { "docs/log/proof/CH-01-fe.md": withWalks("", "CH-01-fe", walk("CH-01-fe")), "docs/log/proof/CH-01-be.md": row("CH-01-be") });
  assert.equal(marks(older), "○○–○○", "a walk from before the row's chunk does not speak for it");
});

test("board.proof off, or no proof file naming the story, leaves the pinned comment and the delivery note as before", () => {
  for (const story of [app01("off"), app01("summary", {}), app01("summary", { "docs/log/proof/CH-01-fe.md": withPart("", "CH-01-fe", table([["APP-09.1", "test", "x"]])) })]) {
    assert.doesNotMatch(story.text, /How it was checked/);
    assert.equal(story.proven, false);
  }
});

test("a proof file git does not track is not read", () => {
  const all = { ...SPEC, "docs/app/user-stories.md": fixture("user-stories.md"), "docs/log/build-order.md": fixture("build-order.md"), "docs/log/chunks-done.md": fixture("chunks-done.md") };
  const story = wanted({ root: "/project", config: config("summary"), tracked: Object.keys(all), files: (path) => all[path] ?? FE }).find((each) => each.id === "APP-01");
  assert.equal(story.proven, false);
});

/** APP-01 on the board where no test-data spec decides, in the steps mode, from CH-01-fe's file and then CH-01-be's. */
const plainly = (fe, be, files = {}) => app01("steps", { ...PLAIN, ...(fe && { "docs/log/proof/CH-01-fe.md": fe }), ...(be && { "docs/log/proof/CH-01-be.md": be }), ...files });
/** What the pinned comment says under each of APP-01's lines, in order. */
const saidUnder = (story) => [...story.comment.matchAll(/<\/strong><ul><li>(.*?)<\/li>/g)].map(([, said]) => said);
const signed = (text, chunk, ...list) => withWalks(text, chunk, new Map(list.map(([n, verdict, date, note = ""]) => [`APP-01.${n}`, { chunk, verdict, who: "Sam, owner", date, note }])));
const NOTHING = [1, 2, 3, 4, 5].map((n) => [`APP-01.${n}`, "not proven", "nothing cites it"]);

test("with no spec, a finished story's line nothing shows reads the neutral words, one marked high-risk or still being built is not checked yet", () => {
  const stories = (words) => ({ "docs/app/user-stories.md": fixture("user-stories.md").replace("written to a log.", `written to a log.${words}`) });
  const risky = stories(" Risk: high (security)");
  assert.deepEqual(saidUnder(plainly(withPart("", "CH-01-fe", table(NOTHING)), null, risky)), [...Array(4).fill("Not checked on its own."), "Not checked yet."]);
  const open = { "docs/log/chunks-done.md": fixture("chunks-done.md").replace(/\| CH-01-be .*\n/, ""), "docs/log/build-order.md": fixture("build-order.md").replace("| CH-03 |", "| CH-01-be | Sign-in service | developer:backend | APP-01 | app | | Not started |\n| CH-03 |") };
  assert.deepEqual(saidUnder(plainly(withPart("", "CH-01-fe", table(NOTHING)), null, open)), Array(5).fill("Not checked yet."), "the other lane may still check it");
  const rows = [["APP-01.1", "later", "CH-09"], ["APP-01.2", "later", "CH-03"], ["APP-01.3", "walk", "on the sign-off page"]];
  assert.deepEqual(saidUnder(plainly(withPart("", "CH-01-fe", table(rows)), null, risky)), ["Not checked on its own.", "Not checked yet: planned for a later part of the work.", "Waiting for someone to check it by hand.", "Not checked on its own.", "Not checked yet."], "a chunk that is dropped plans nothing, and a line added since has no row");
  assert.equal(marks(plainly(withPart("", "CH-01-fe", table(NOTHING)), null)), "○○○○○");
  assert.deepEqual(saidUnder(app01("steps", { "docs/log/proof/CH-01-fe.md": withPart("", "CH-01-fe", table(NOTHING)) })), Array(5).fill("Not checked yet."), "by a spec, as before");
});

test("with no spec, a line's latest sign-off counts whichever chunk of the story has it, and whatever the row says", () => {
  const rows = table([["APP-01.1", "not proven", "nothing cites it"], ["APP-01.2", "objected", "Sam, owner, 2026-12-20"], ["APP-01.3", "test", "a test cites it"], ["APP-01.4", "test", "a test cites it"]]);
  const fe = signed("", "CH-01-fe", [1, "done", "2026-12-21", "kept"], [2, "done", "2026-12-22"], [3, "object", "2026-12-22", "it flickers"], [4, "done", "2026-12-22"], [5, "done", "2026-12-23"]);
  const be = signed(withPart("", "CH-01-be", rows), "CH-01-be", [2, "object", "2026-12-20", "it flickers"]);
  const story = plainly(fe, be);
  assert.deepEqual(saidUnder(story), [
    "Sam, the owner, checked this by hand on 21 Dec: \"kept.\"",
    "Sam, the owner, checked this by hand on 22 Dec.",
    "Sam, the owner, objected on 22 Dec, so it is being looked at again: \"it flickers.\"",
    "Checked by an automated test.",
    "Sam, the owner, checked this by hand on 23 Dec.",
  ]);
  assert.equal(marks(story), "✓✓↻✓✓");
  const reopened = plainly(signed(fe, "CH-01-fe", [2, "object", "2026-12-24"]), be);
  assert.match(saidUnder(reopened)[1], /^Sam, the owner, objected on 24 Dec/, "the last word is an objection again");
});

test("with no spec, a lane's row that shows nothing does not hide another lane's test the code still names", () => {
  const fe = withPart("", "CH-01-fe", table([["APP-01.1", "test", "a test cites it"], ["APP-01.2", "test", "a test cites it"], ["APP-01.3", "test", "a test cites it"]]));
  const be = withPart("", "CH-01-be", table([["APP-01.1", "not proven", "nothing cites it"], ["APP-01.2", "later", "CH-01-fe"], ["APP-01.3", "not proven", "nothing cites it"]]));
  const code = { "e2e/sign-in.sh": "# APP-01.1 APP-01.2\n" };
  assert.deepEqual(saidUnder(plainly(fe, be, code)).slice(0, 3), ["Checked by an automated test.", "Checked by an automated test.", "Not checked on its own."], "the third line's test is gone from the code");
  assert.equal(saidUnder(app01("steps", { ...code, "docs/log/proof/CH-01-fe.md": fe, "docs/log/proof/CH-01-be.md": be }))[0], "Not checked yet.", "by a spec the later lane's row wins, as before");
});

test("with no spec, a walk kept with no proof in any file shows nothing on the board, as before", () => {
  assert.equal(plainly(signed("", "CH-01-fe", [1, "done", "2026-12-21"]), null).proven, false);
});

test("board.proof is off, summary, or steps", () => {
  assert.deepEqual(boardProblems(config("off")), []);
  assert.deepEqual(boardProblems(config("all")), ['board.proof "all" is "off", "summary", or "steps"']);
});

test("a line's own bold is not put inside the bold of how it was checked", () => {
  const files = { "docs/log/proof/CH-01-fe.md": FE, "docs/log/proof/CH-01-be.md": BE, "docs/app/user-stories.md": fixture("user-stories.md").replace("when I open any page", "when I open **any** `page`") };
  const { comment } = app01("summary", files);
  assert.match(comment, /<\/span> <strong>Given I am not signed in, when I open any page, [^<]*<\/strong>/);
  assert.match(comment, /<ul><li>Given I am not signed in, when I open <strong>any<\/strong> page, /, "the criteria above keep it");
});

test("board.proofLayout and board.proofMarks: the criteria alone first, one list, or grey, with coloured, plain, or no marks, in any pairing", () => {
  const files = { "docs/log/proof/CH-01-fe.md": FE, "docs/log/proof/CH-01-be.md": BE };
  const shown = (proofLayout, proofMarks) => app01("summary", files, { board: { boardId: "42", proof: "summary", proofLayout, proofMarks } }).comment;
  assert.equal(shown("after", "color"), app01("summary", files).comment, "the defaults");
  const after = shown("after", "color");
  const alone = app01("off", files).comment;
  assert.ok(after.startsWith(alone), "the criteria are as with no proof, so they copy clean");
  const rest = after.slice(alone.length);
  assert.match(rest, /^<p><strong>How it was checked: 4 of 5<\/strong><\/p><ul><li><span style="color:#00854d">✓<\/span> <strong>Given I am not signed in[^<]*<\/strong><ul><li>Checked by an automated test\.<\/li><\/ul><\/li>/);
  assert.match(rest, /<li><span style="color:#c0314b">↻<\/span> <strong>My password /);
  assert.doesNotMatch(rest, /While that email is slowed down/, "a sub-point is said once");
  assert.match(shown("list", "plain"), /jobs I work on\.<\/p><p><strong>How it was checked: 4 of 5<\/strong><\/p><ul><li>✓ <strong>Given I am not signed in[^<]*<\/strong><ul><li>Checked by an automated test\.<\/li><\/ul><\/li>/);
  assert.match(shown("list", "plain"), /<li>✓ <strong>Given 5 failed tries [^<]*<\/strong><ul><li>While that email is slowed down[^<]*<\/li><li>Checked by an automated test\.<\/li><\/ul><\/li>/);
  assert.match(shown("quoted", "plain"), /How it was checked: 4 of 5<\/strong><\/p><p>✓ [^]*<p>✓ <strong>Given 5 failed tries [^<]*<\/strong><\/p><ul><li>While that email is slowed down[^<]*<\/li><\/ul><blockquote><p>Checked by an automated test\.<\/p><\/blockquote>/);
  for (const layout of Object.keys(CHOICES["board.proofLayout"])) {
    assert.doesNotMatch(shown(layout, "none"), /[✓↻○]|<(?:p|li)> |<span/u, layout);
    assert.doesNotMatch(shown(layout, "plain"), /<span/, layout);
    for (const marks of Object.keys(CHOICES["board.proofMarks"])) {
      const html = shown(layout, marks);
      assert.equal(commentDiff(asMondayKeeps(html), html), null, `${layout}, ${marks}`);
    }
  }
  assert.match(commentDiff(asMondayKeeps(shown("list", "plain")), shown("quoted", "plain")), /^(words|layout) /, "a changed setting edits the comment");
});

test("each of the five marks is drawn in each layout and each kind of marks, with a live check under its line", () => {
  const kinds = ["checked", "coming", "disputed", "chosen", "unchecked"];
  const drawn = { color: "✓…↻–○", plain: "✓…↻–○" };
  const colours = ["#00854d", "#b35c00", "#c0314b"];
  const story = { as: "As a user", acceptance: kinds.map((kind, i) => ({ id: `APP-01.${i + 1}`, text: `Line ${kind}`, sub: [] })) };
  const proof = { lines: kinds.map((mark, i) => ({ id: `APP-01.${i + 1}`, mark, said: `Said ${mark}.`, tried: mark === "chosen" ? "Tried on a test system." : "" })) };
  for (const layout of Object.keys(CHOICES["board.proofLayout"])) for (const marks of Object.keys(CHOICES["board.proofMarks"])) {
    const html = commentHtml(story, "Orbit", null, proof, { layout, marks });
    assert.doesNotMatch(html, /undefined|false/);
    assert.match(html, /<p><strong>How it was checked: 1 of 5<\/strong><\/p>/);
    kinds.forEach((kind, i) => {
      const colour = marks === "color" ? colours[i] : null;
      const mark = drawn[marks] ? [...drawn[marks]][i] : "";
      const before = mark ? `${colour ? `<span style="color:${colour}">${mark}</span>` : mark} ` : "";
      const tag = layout === "quoted" ? "p" : "li";
      assert.ok(html.includes(`<${tag}>${before}<strong>Line ${kind}</strong>`), `${layout}, ${marks}, ${kind}`);
      assert.ok(html.includes(`<${tag}>Said ${kind}.</${tag}>${kind === "chosen" ? `<${tag}>Tried on a test system.</${tag}>` : ""}</${layout === "quoted" ? "blockquote" : "ul"}>`), `${layout}, ${marks}, ${kind}: how`);
    });
  }
});

test("after the criteria, a line goes again in its own words, without the colon its sub-points followed", () => {
  const story = { as: "As a user", acceptance: [{ id: "APP-01.1", text: "The **invoice** shows:", sub: ["the total"] }] };
  const proof = { lines: [{ id: "APP-01.1", mark: "checked", said: "Checked by an automated test.", tried: "" }] };
  const html = commentHtml(story, "Orbit", null, proof, { layout: "after", marks: "none" });
  assert.match(html, /<ul><li>The <strong>invoice<\/strong> shows:<ul><li>the total<\/li><\/ul><\/li><\/ul><p><strong>How it was checked: 1 of 1<\/strong><\/p><ul><li><strong>The invoice shows<\/strong><ul><li>Checked by an automated test\.<\/li><\/ul><\/li><\/ul>$/);
  story.acceptance[0].text = "**The list has:**";
  assert.match(commentHtml(story, "Orbit", null, proof), /<strong>The list has<\/strong><ul>/, "inside its bold too");
});

test("a line waiting for a walk is to come, and says so in a way a live check under it does not argue with", () => {
  const fe = withPart("", "CH-01-fe", table([["APP-01.1", "walk", "on the sign-off page"]]));
  const waiting = app01("steps", { "docs/log/proof/CH-01-fe.md": fe }).text;
  assert.match(waiting, /… Given I am not signed in, .*\s*Waiting for someone to check it by hand\./);
  const live = app01("steps", { "docs/log/proof/CH-01-fe.md": tried(fe, "CH-01-fe", [{ id: "APP-01.1", said: "We opened a page." }]) }).text;
  assert.match(live, /… Given I am not signed in, .*\s*Not fully checked yet: someone still has to check it by hand and sign it off\.\s*Tried on a test system/);
});

test("a walk's note keeps the end it has, and gets one full stop when it has none", () => {
  assert.equal(PROOF_SAID.walked({ date: "22 Dec", note: "Did it work? Yes!" }), 'Checked by hand on 22 Dec: "Did it work? Yes!"');
  for (const [note, said] of [["Works…", "Works…"], ["done;", "done."], ['He asked "why?"', 'He asked "why?"'], ["It says 'done.'", "It says 'done.'"], ["Fine", "Fine."]]) assert.equal(PROOF_SAID.walked({ note }), `Checked by hand: "${said}"`);
  assert.equal(PROOF_SAID.walked({}), "Checked by hand.");
  assert.equal(PROOF_SAID.objected({ name: "Sam", note: "..." }), "Sam objected, so it is being looked at again.");
});

test("the delivery note points to the pinned comment when that says how the lines were checked", () => {
  assert.match(deliveredNote("Orbit", ["You can sign in."], ["CH-01"], { proven: true }), /<p>You can sign in\.<\/p><p>The pinned comment says whether each point was checked, and how\.<\/p><p>Have a look/);
  assert.match(deliveredNote("Orbit", ["x"], ["CH-01"], { short: true, proven: true }), /<p>The pinned comment says .*<\/p><p>Set Client review/);
  assert.doesNotMatch(deliveredNote("Orbit", ["x"], ["CH-01"]), /pinned comment/);
  assert.equal(app01("summary").proven, true);
});

test("a built story no proof file names is said in the run, while board.proof is on; its comment only leaves the part out", () => {
  const walks = withWalks("", "CH-01-fe", new Map([["APP-01.3", { chunk: "CH-01-fe", verdict: "done", who: "Sam, owner", date: "2026-12-20", note: "" }]]));
  const story = app01("summary", { "docs/log/proof/CH-01-fe.md": walks });
  assert.equal(story.unproven, true, "walks and no table");
  assert.match(unprovenLine([story]), /^note {4}1 built story shows no word of how it was checked, since no committed proof file says how its lines were proven: APP-01\. /);
  assert.match(unprovenLine([story]), /npx wf proof --chunk <id> writes a chunk's$/, "a command that runs with testdata off too");
  assert.equal(unprovenLine([app01("summary"), app01("off", {})]), null);
  assert.match(unprovenLine(Array.from({ length: 12 }, (_, i) => ({ id: `APP-${i + 10}`, unproven: true }))), /^note {4}12 built stories show .* APP-19, and 2 more\. /);
});

test("in a chunk whose full check was bypassed, a line a test proves is covered, never said to be checked", () => {
  const bypassed = withBypass(say(FE, "CH-01-fe", { "APP-01.2": "We typed the email in capitals, and it worked." }), "CH-01-fe", { who: "@sam", date: "2026-12-22", reason: "CI alone has gitleaks" });
  const story = app01("steps", { "docs/log/proof/CH-01-fe.md": bypassed, "docs/log/proof/CH-01-be.md": BE });
  assert.match(story.text, /✓ The email is matched .*\s*Covered by an automated test\./);
  assert.match(story.text, /✓ Given 5 failed tries .*\s*Checked by an automated test\./, "the other lane's full check passed");
  assert.doesNotMatch(story.text, /gitleaks|bypass|in capitals/i, "the client reads none of it, nor a sentence that says it passed");
  assert.equal(marks(story), "✓✓✓✓↻");
});

/** A project with no spec and `count` chunks done, each with a story and a file of its own, and a live check in every file: its reader, its stories, and how often a file is asked whether it speaks for a line. */
function chunks(count) {
  const ids = Array.from({ length: count }, (_, i) => String(i + 10));
  const all = {
    "docs/app/user-stories.md": ids.map((n) => `### APP-${n}. A story\n\nAs a user, I want it.\n\nAcceptance:\n\n- It works\n`).join("\n"),
    "docs/log/chunks-done.md": `| Chunk | Title | Who | Stories | Status |\n| --- | --- | --- | --- | --- |\n${ids.map((n) => `| CH-${n} | Built | developer | APP-${n} | Done |\n`).join("")}`,
    ...Object.fromEntries(ids.map((n) => [`docs/log/proof/CH-${n}.md`, `${withPart("", `CH-${n}`, `| Line | How | By |\n| --- | --- | --- |\n| APP-${n}.1 | test | t |`)}\n## Live checks\n\n| Line | What happened | Where | Date | Source | Stamp |\n| --- | --- | --- | --- | --- | --- |\n| APP-${n}.1 | It ran | test | 2026-12-30 | docs/run.md | |\n`])),
  };
  const reader = proofReader(config("steps"), (path) => all[path] ?? "", { plain: true });
  const told = reader.told();
  const { speaks } = told;
  let asked = 0;
  told.speaks = (...args) => (asked++, speaks(...args));
  const stories = readStories(all["docs/app/user-stories.md"], ["APP"]);
  return { run: (mode) => { asked = 0; for (const story of stories) storyProof(reader, story, [], mode); return asked; } };
}

test("with no spec, a story looks up its own files, so a board costs no more a story as chunks are added, and summary looks for no live check", () => {
  for (const count of [20, 80]) {
    const { run } = chunks(count);
    assert.deepEqual([run("steps"), run("summary")], [count, 0], "once for the one live check of each story's line");
  }
});

test("with no spec, a file that speaks for one line of a story gives its live checks of the others too, and one that speaks for none gives none", () => {
  const row = (chunk, id, on) => tried(withPart("", chunk, table([["APP-01.1", "test", "t"]])), chunk, [{ id, said: `We opened it on ${on}. It worked.`, where: "test" }]);
  const said = plainly(row("CH-01-fe", "APP-01.2", "a phone"), null, { "docs/log/proof/CH-02-be.md": row("CH-02-be", "APP-01.3", "a laptop") });
  assert.match(said.comment, /We opened it on a phone\. It worked\./);
  assert.doesNotMatch(said.comment, /a laptop/);
});

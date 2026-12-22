import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { withBypass, withPart, withWalks } from "../../docs/lib/logs/proof.mjs";
import { boardProblems } from "../lib/settings.mjs";
import { plainOfHtml } from "../lib/items.mjs";
import { wanted } from "../lib/wanted.mjs";
import { unprovenLine } from "../lib/proof.mjs";
import { checkedLine, deliveredNote } from "../lib/voice.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(join(here, "fixtures", name), "utf8");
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

/** The board's wanted APP-01, with the proof files given, as the client reads its pinned comment. */
function app01(proof, files = { "docs/log/proof/CH-01-fe.md": FE, "docs/log/proof/CH-01-be.md": BE }, more = {}) {
  const all = { "docs/app/user-stories.md": fixture("user-stories.md"), "docs/log/build-order.md": fixture("build-order.md"), "docs/log/chunks-done.md": fixture("chunks-done.md"), ...files };
  const story = wanted({ root: "/project", config: config(proof, more), tracked: Object.keys(all), files: (path) => all[path] }).find((each) => each.id === "APP-01");
  return { ...story, text: plainOfHtml(story.comment) };
}

test("board.proof summary marks each line, the later lane's row winning, with the count and who walked it", () => {
  const story = app01("summary");
  assert.deepEqual(story.checked, { checked: 4, total: 5 });
  assert.match(story.text, /How it was checked: 4 of 5/);
  assert.match(story.text, /✓ Given I am not signed in, when I open any page, then I see the sign-in page instead\. Checked by a test\./);
  assert.match(story.text, /✓ Given a wrong password, .* Walked by Sam, the owner, on 20 Dec\./, "the walk the sign-off page kept, by name and role");
  assert.match(story.text, /✓ Given 5 failed tries .* Checked by a test\./, "CH-01-be's test replaces CH-01-fe's later");
  assert.match(story.text, /✗ My password is never shown .* Being looked at again: a check and the line disagree\./);
  assert.doesNotMatch(story.text, /tried a wrong password|redirects|G-APP|app\/test/, "summary gives no test name, note, or ID");
  assert.ok(story.text.indexOf("How it was checked") > story.text.indexOf("Acceptance criteria"), "the part follows the lines");
});

test("board.proof steps adds a test's name and a walk's note, each only when it passes the work item check", () => {
  const text = app01("steps").text;
  assert.match(text, /Checked by a test: matches the email in any case\./, "the first name of the list");
  assert.match(text, /instead\. Checked by a test\./, "a name citing the line's ID stays off");
  assert.match(text, /Walked by Sam, the owner, on 20 Dec: "tried a wrong password twice"\./);
  assert.doesNotMatch(text, /app\/test|APP-01\.1/);
});

test("steps keeps code and contact details off: the file's quotes for backticks, camelCase, a call, an email, a phone", () => {
  const by = (name) => `"${name}" in app/test/a.test.ts:1`;
  const names = ["renders '&lt;LoginForm&gt;' with the hook", "calls useAuth on load", "save() refuses an empty form", "keeps the user_id", "mails kim@agency.io"];
  const rows = names.map((name, i) => [`APP-01.${i + 1}`, "test", by(name)]);
  const walked = withWalks(withPart("", "CH-01-fe", table(rows)), "CH-01-fe", new Map([["APP-01.1", { chunk: "CH-01-fe", verdict: "done", who: "Sam, owner", date: "2026-12-20", note: "call me on +44 20 7946 0000" }]]));
  const text = app01("steps", { "docs/log/proof/CH-01-fe.md": walked }).text;
  assert.doesNotMatch(text, /LoginForm|useAuth|save\(|user_id|agency|7946/);
  assert.equal(text.match(/Checked by a test\./g).length, 5, "each name left out, the plain words kept");
  const later = app01("summary", { "docs/log/proof/CH-01-fe.md": withPart("", "CH-01-fe", table([["APP-01.1", "later", "CH-01-be"]])) }).text;
  assert.match(later, /Coming in CH-01-be\./, "a lane of the story's own is named");
});

test("a walker not in people shows by role, an objection is disputed, and a later chunk is coming", () => {
  const fe = withWalks(withPart("", "CH-01-fe", table([["APP-01.3", "walked", "walked CH-01-fe"], ["APP-01.4", "later", "CH-09"], ["APP-01.5", "walk", "on the sign-off page"]])), "CH-01-fe", new Map([["APP-01.3", { chunk: "CH-01-fe", verdict: "done", who: "Kim, designer", date: "2026-12-19", note: "see docs/app/notes.md" }]]));
  const be = withWalks("", "CH-01-be", new Map([["APP-01.5", { chunk: "CH-01-be", verdict: "object", who: "Sam, owner", date: "2026-12-21", note: "the button stays on" }]]));
  const text = app01("steps", { "docs/log/proof/CH-01-fe.md": fe, "docs/log/proof/CH-01-be.md": be }).text;
  assert.match(text, /Walked by the designer on 19 Dec\./, "Kim is not in people, and the note names a path");
  assert.match(text, /… Given 5 failed tries .* Coming in a later chunk\./, "CH-09 is none of the story's chunks");
  assert.match(text, /✗ My password .* Sam, the owner, objected on 21 Dec, so it is being looked at again: "the button stays on"\./, "the walk in the other lane's file counts");
  assert.match(text, /– Given I am not signed in, .* Not checked on its own\./, "a line no file names");
  assert.match(text, /How it was checked: 1 of 5/);
});

test("an objection as late as the row stands over a test, an older one does not, and nothing proved reads as not yet", () => {
  const fe = withWalks(withPart("", "CH-01-fe", table([["APP-01.1", "test", "a test cites it"], ["APP-01.2", "test", "a test cites it"], ["APP-01.3", "objected", "Sam, owner"], ["APP-01.4", "test of R-APP-01", "a test cites it"], ["APP-01.5", "not proven", "nothing cites it"]])), "CH-01-fe", new Map([
    ["APP-01.1", { chunk: "CH-01-fe", verdict: "object", who: "Sam, owner", date: "2026-12-20", note: "it flickers." }],
    ["APP-01.2", { chunk: "CH-01-fe", verdict: "object", who: "Sam", date: "2026-13-40", note: "" }],
  ]));
  const be = withPart("", "CH-01-be", table([["APP-01.2", "test", "a test cites it"]]));
  const text = app01("steps", { "docs/log/proof/CH-01-fe.md": fe, "docs/log/proof/CH-01-be.md": be }).text;
  assert.match(text, /✗ Given I am not signed in, .* Sam, the owner, objected on 20 Dec, so it is being looked at again: "it flickers"\./, "the note's own full stop is dropped");
  assert.match(text, /✓ The email is matched .* Checked by a test\./, "CH-01-be's test is later than CH-01-fe's objection");
  assert.match(text, /✗ Given a wrong password, .* The walk-through found a problem, so it is being looked at again\./, "an objected row with no walk kept");
  assert.match(text, /✓ Given 5 failed tries .* Checked by a test\./, "a rule's test");
  assert.match(text, /– My password .* Not checked yet\./);
  assert.match(text, /How it was checked: 2 of 5/);
});

test("an open lane's file is read after the done ones, a walker in people with no role goes by name, and a date that is no date is left out", () => {
  const people = [{ name: "Sam", handle: "sam", roles: [] }];
  const contract = withPart("", "CH-02-contract", "### Story APP-04\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n| APP-04.1 | later | CH-02-be |");
  const be = withWalks(withPart("", "CH-02-be", "### Story APP-04\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n| APP-04.1 | walk | on the sign-off page |"), "CH-02-be", new Map([["APP-04.1", { chunk: "CH-02-be", verdict: "done", who: "Sam", date: "2026-02-30x", note: "" }]]));
  const all = { "docs/app/user-stories.md": fixture("user-stories.md"), "docs/log/build-order.md": fixture("build-order.md"), "docs/log/chunks-done.md": fixture("chunks-done.md"), "docs/log/proof/CH-02-contract.md": contract, "docs/log/proof/CH-02-be.md": be };
  const story = wanted({ root: "/project", config: config("summary", { people }), tracked: Object.keys(all), files: (path) => all[path] }).find((each) => each.id === "APP-04");
  assert.match(plainOfHtml(story.comment), /✓ The list shows each open job .* Walked by Sam\./);
  assert.equal(checkedLine(story.checked), "Its acceptance criterion was checked; the pinned comment says how.");
});

test("board.proof off, or no proof file naming the story, leaves the pinned comment and the count as before", () => {
  for (const story of [app01("off"), app01("summary", {}), app01("summary", { "docs/log/proof/CH-01-fe.md": withPart("", "CH-01-fe", table([["APP-09.1", "test", "x"]])) })]) {
    assert.doesNotMatch(story.text, /How it was checked/);
    assert.equal(story.checked, null);
  }
});

test("a proof file git does not track is not read", () => {
  const all = { "docs/app/user-stories.md": fixture("user-stories.md"), "docs/log/build-order.md": fixture("build-order.md"), "docs/log/chunks-done.md": fixture("chunks-done.md") };
  const story = wanted({ root: "/project", config: config("summary"), tracked: Object.keys(all), files: (path) => all[path] ?? FE }).find((each) => each.id === "APP-01");
  assert.equal(story.checked, null);
});

test("board.proof is off, summary, or steps", () => {
  assert.deepEqual(boardProblems(config("off")), []);
  assert.deepEqual(boardProblems(config("all")), ['board.proof "all" is "off", "summary", or "steps"']);
});

test("the delivery note says how many lines were checked, when it is given", () => {
  assert.equal(checkedLine({ checked: 1, total: 5 }), "1 of its 5 acceptance criteria was checked; the pinned comment says how.");
  assert.match(deliveredNote("Orbit", ["You can sign in."], ["CH-01"], { count: { checked: 3, total: 5 } }), /<p>You can sign in\.<\/p><p>3 of its 5 acceptance criteria were checked; the pinned comment says how\.<\/p><p>Have a look/);
  assert.match(deliveredNote("Orbit", ["x"], ["CH-01"], { short: true, count: { checked: 3, total: 5 } }), /<p>3 of its 5 .*<\/p><p>Set Client review/);
  assert.equal(deliveredNote("Orbit", ["x"], ["CH-01"], { count: null }), deliveredNote("Orbit", ["x"], ["CH-01"]));
});

test("a built story no proof file names is said in the run, while board.proof is on; its comment only leaves the part out", () => {
  const walks = withWalks("", "CH-01-fe", new Map([["APP-01.3", { chunk: "CH-01-fe", verdict: "done", who: "Sam, owner", date: "2026-12-20", note: "" }]]));
  const story = app01("summary", { "docs/log/proof/CH-01-fe.md": walks });
  assert.equal(story.unproven, true, "walks and no table");
  assert.match(unprovenLine([story]), /^note {4}1 built story shows no word of how it was checked, since no committed proof file says how its lines were proven: APP-01\. /);
  assert.doesNotMatch(unprovenLine([story], { writes: false }), /wf testdata/, "with testdata off, its command is not named");
  assert.equal(unprovenLine([app01("summary"), app01("off", {})]), null);
  assert.match(unprovenLine(Array.from({ length: 12 }, (_, i) => ({ id: `APP-${i + 10}`, unproven: true }))), /^note {4}12 built stories show .* APP-19, and 2 more\. /);
});

test("in a chunk whose full check was bypassed, a line a test proves is covered, never said to be checked", () => {
  const bypassed = withBypass(FE, "CH-01-fe", { who: "@sam", date: "2026-12-22", reason: "CI alone has gitleaks" });
  const story = app01("steps", { "docs/log/proof/CH-01-fe.md": bypassed, "docs/log/proof/CH-01-be.md": BE });
  assert.match(story.text, /Covered by a test: matches the email in any case\./);
  assert.match(story.text, /✓ Given 5 failed tries .* Checked by a test: refuses the sixth try\./, "the other lane's full check passed");
  assert.doesNotMatch(story.text, /gitleaks|bypass/i, "the client reads none of it");
  assert.deepEqual(story.checked, { checked: 4, total: 5 });
});

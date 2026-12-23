// A settings page's rules: what its spec may hold, what turns with what, what
// counts as a change, and what is sent. The page draws by these, and
// `wf config --from` reads its answers by them.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { EXAMPLES } from "../lib/command/build.mjs";
import { answersMarkdown, checkAnswers } from "../lib/life/answers.mjs";
import { RULES } from "../lib/rules.mjs";
import { normalize } from "../lib/spec.mjs";

const RAW = JSON.parse(readFileSync(join(EXAMPLES, "settings.json"), "utf8"));
const plain = (value) => JSON.parse(JSON.stringify(value));
/** The example with one change, checked. */
const built = (change = () => {}) => {
  const raw = structuredClone(RAW);
  change(raw);
  return normalize(raw);
};
const { spec } = built();
const qs = spec.questions;
const row = (id) => qs.find((q) => q.id === id);
const state = (A) => plain(RULES.settingsState(qs, A));
const turn = (A, id, to) => { RULES.setSwitch(qs, A, row(id), to); return A; };

test("the example is right, and a page that is not says what is wrong", () => {
  assert.deepEqual(built().problems, []);
  const wrong = (change) => built(change).problems.join("\n");
  assert.match(wrong((raw) => delete raw.local), /stays on this machine/);
  assert.match(wrong((raw) => { raw.features[2].switch.needs = ["nope"]; }), /e2e: its switch needs nope/);
  assert.match(wrong((raw) => { raw.features[0].fields[0].value = "banana"; }), /value is not a value it can hold: "banana"/);
  assert.match(wrong((raw) => { delete raw.features[0].fields[0].recommended.why; }), /a recommendation says why/);
  assert.match(wrong((raw) => { raw.features[1].fields[1].needs.field = "review.gates.pr"; }), /not another setting of its row/);
  assert.match(wrong((raw) => { raw.features[3].fields[0].id = "app.kind"; }), /settings repeat: app\.kind/);
  assert.match(wrong((raw) => { raw.open = "nope"; }), /open names nope/);
  assert.match(normalize({ id: "x", title: "X", questions: [{ id: "q", text: "Q?", type: "settings", fields: [{ id: "a.b" }] }] }).problems.join("\n"), /settings go on a settings page/);
});

test("asked again it is another page, so what was sent before is not its answer, nor carried to it", () => {
  const [one, two] = ["a", "b"].map((asked) => built((raw) => { raw.asked = asked; }).spec);
  assert.notEqual(one.hash, two.hash);
  assert.deepEqual(plain(RULES.carry({ review: { fields: { "review.gates.pr": "deep" } } }, two.questions)), {});
});

test("nothing picked changes nothing, and every row counts as answered", () => {
  assert.deepEqual(state({}).changes, []);
  assert.ok(qs.every((q) => RULES.answered(undefined, q)));
  assert.deepEqual(plain(RULES.settingsAnswers(qs, {})), {});
});

test("turning a row on turns on what it needs, and turning one off turns off what needs it, each saying why", () => {
  const A = turn({}, "e2e", true);
  assert.deepEqual(state(A).on, { review: true, app: true, e2e: true, git: true });
  assert.deepEqual(state(A).because, { app: "e2e" });
  assert.deepEqual(state(A).changes.map((c) => [c.row, c.now, c.because]), [["app", "on", "e2e"], ["e2e", "on", null]]);
  // The other way: review off takes e2e with it, and e2e's own pick is gone, not waiting to come back.
  turn(A, "review", false);
  assert.deepEqual(state(A).on, { review: false, app: false, e2e: false, git: true });
  assert.deepEqual(state(A).changes.map((c) => c.row), ["review"]);
  // Back on, everything is as it was, with no pick left.
  turn(A, "review", true);
  assert.deepEqual(state(A).changes, []);
  // Undoing the row that was picked undoes the ones it brought.
  assert.deepEqual(state(turn(turn({}, "e2e", true), "e2e", false)).changes, []);
});

test("a setting counts only while its row is on and it is asked, and one set back is no change", () => {
  const A = {};
  RULES.setSetting(A, row("app"), row("app").fields[0], "web");
  assert.deepEqual(state(A).changes, [], "its row is off");
  turn(A, "app", true);
  assert.deepEqual(state(A).changes.map((c) => c.id), ["features.app", "app.kind"]);
  assert.deepEqual(state(A).missing, [{ row: "app", id: "app.web.url" }], "web asks for an address");
  RULES.setSetting(A, row("app"), row("app").fields[1], "http://localhost:3000/");
  assert.deepEqual(state(A).missing, []);
  // Desktop again: the address is not asked, so it is not sent either.
  RULES.setSetting(A, row("app"), row("app").fields[0], "tauri");
  assert.deepEqual(state(A).changes.map((c) => c.id), ["features.app"]);
  assert.deepEqual(plain(RULES.settingsAnswers(qs, A)), { app: { fields: { "features.app": "on" } } });
});

test("an emptied setting goes back to its default, and says so", () => {
  const git = row("git");
  const A = {};
  RULES.setSetting(A, git, git.fields[0], "");
  assert.deepEqual(state(A).changes, [], "it is at its default already");
  const f = { ...git.fields[0], value: "[{scope}] " };
  assert.deepEqual(plain(RULES.settingsState([{ ...git, fields: [f] }], A)).changes.map((c) => c.now), [""]);
  assert.equal(RULES.pickedWords(f, ""), "the default, {scope}: ");
});

test("a wrong value is said and not sent, and a recommendation is offered only where it would change something", () => {
  const A = turn({}, "e2e", true);
  RULES.setSetting(A, row("e2e"), row("e2e").fields[0], 0);
  assert.deepEqual(state(A).wrong, [{ row: "e2e", id: "e2e.journeysPerAgent", problem: "At least 1." }]);
  const minutes = { kind: "number", options: [], min: 0, whole: true };
  assert.deepEqual([RULES.settingProblem(minutes, 1.5), RULES.settingProblem(minutes, -5), RULES.settingProblem(minutes, 0)], ["A whole number.", "At least 0.", ""]);
  assert.deepEqual(plain(RULES.recommendedSettings(qs, {})).map(({ f }) => f.id), ["review.gates.pr"]);
  assert.deepEqual(plain(RULES.recommendedSettings(qs, turn({}, "review", false))), []);
  const taken = {};
  RULES.setSetting(taken, row("review"), row("review").fields[0], "light");
  assert.deepEqual(plain(RULES.recommendedSettings(qs, taken)), []);
});

test("the server keeps what the page may send, and refuses what it could not", () => {
  const send = (answers) => checkAnswers(spec, { id: spec.id, hash: spec.hash, answers }, {});
  const good = send({ review: { fields: { "review.gates.pr": "light" } }, app: { fields: { "features.app": "on" } }, git: { fields: { "commits.subject": "" } } });
  assert.deepEqual(good.problems, undefined);
  assert.equal(good.answers.partial, false);
  assert.deepEqual(good.answers.answers.git, { fields: { "commits.subject": "" } }, "empty clears a setting");
  assert.match(answersMarkdown(spec, good.answers), /- \*\*review\*\* Code review: changed, below\.\n {2}- review\.gates\.pr: Light\n- \*\*app\*\*/);
  assert.match(send({ review: { fields: { "review.gates.pr": "banana" } } }).problems.join(), /review\.gates\.pr: One of the choices/);
  assert.match(send({ review: { fields: { "features.review": "maybe" } } }).problems.join(), /features\.review is not one of its settings/);
  assert.match(send({ review: { fields: { "check.steps": "x" } } }).problems.join(), /check\.steps is not one of its settings/);
});

test("a list of rows is held to its columns, shapes, and roles, and a wrong one is no start", () => {
  const list = { id: "people", kind: "rows", columns: [{ id: "name", must: true, unique: true }, { id: "email", shape: "email" }, { id: "roles", must: true, cover: true, options: ["owner", "developer"] }] };
  const page = (more) => normalize({ ...RAW, open: undefined, features: [{ id: "people", text: "People", fields: [{ ...list, ...more }] }] });
  assert.deepEqual(page({ start: { value: [{ name: "Ana" }] } }).problems, []);
  for (const value of ["abc", 5, [null], [{ nope: "1" }]]) assert.match(page({ start: { value } }).problems.join(), /start is a list of rows/, JSON.stringify(value));
  assert.match(page({ columns: [{ id: "a" }, { id: "a" }] }).problems.join(), /column ids repeat/);
  assert.match(page({ columns: [{ id: "a", shape: "^(a+)+$" }] }).problems.join(), /shape is one of email, /, "a spec brings no pattern of its own");
  const f = page({}).spec.questions[0].fields[0];
  const said = (value) => plain(RULES.rowsProblems(f, value)).map((p) => p.problem);
  assert.deepEqual(said([{ name: "Ana" }]), [], "one alone holds every role");
  assert.deepEqual(said([{ name: "Ana", roles: ["owner"] }, { name: "Ana ", email: "x", roles: ["owner"] }]), ["Used above already.", "An email address.", "Nobody has developer."]);
  assert.deepEqual(said([{ name: "Ana", roles: 5 }, { name: "Fen", roles: ["owner", "developer"] }]), ["Some of the choices."], "a posted value of another kind is named, and throws nothing");
  const named = normalize({ ...RAW, open: undefined, features: [{ id: "p", text: "P", fields: [{ id: "project", label: "Name", must: "always" }] }] }).spec.questions;
  assert.equal(plain(RULES.settingsState(named, { p: { fields: { project: "   " } } })).missing.length, 1, "spaces are no name");
  assert.deepEqual([RULES.derived({ derive: "prefix" }, "web-app"), RULES.derived({ derive: "prefix" }, "shop"), RULES.derived({ derive: "docs" }, "Web App")], ["WA", "SHO", "docs/web-app"]);
});

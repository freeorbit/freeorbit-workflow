// A settings page's rules: what its spec may hold, what each kind of setting
// takes, what turns with what, what counts as a change, and what is sent. The page draws by these, and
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

/** A page of one row with these settings, checked; a setting needs only what the test is of. */
const pageOf = (fields, more = {}) => normalize({ ...RAW, open: undefined, features: [{ id: "row", text: "Row", ...more, fields: fields.map((f) => ({ label: f.id, ...f })) }] });
/** One setting, as a page takes it. */
const settingOf = (raw) => {
  const { spec: page, problems } = pageOf([{ id: "x", ...raw }]);
  assert.deepEqual(problems, []);
  return page.questions[0].fields[0];
};
const ROLES = [{ id: "owner", label: "Owner" }, { id: "developer", label: "Developer" }];
const PEOPLE = { id: "people", kind: "rows", columns: [{ id: "name", label: "Name", must: true, unique: true }, { id: "email", label: "Email", shape: "email" }, { id: "roles", label: "Roles", must: true, cover: true, options: ROLES }] };
const said = (f, value) => plain(RULES.rowsProblems(f, value)).map((p) => p.problem);

test("a list of rows is held to its columns, shapes, and roles, and a wrong one is no value", () => {
  const page = (more) => pageOf([{ ...PEOPLE, ...more }]);
  assert.deepEqual(page({ value: [{ name: "Ana" }] }).problems, []);
  assert.deepEqual(page({ value: [{}] }).problems, [], "one that stands unfinished is there to be finished");
  for (const value of ["abc", 5, [null], [{ nope: "1" }]]) assert.match(page({ value }).problems.join(), /value is a list of rows/, JSON.stringify(value));
  assert.deepEqual(page({ loose: true, value: [{ name: "Ana", nope: "1" }] }).problems, [], "a loose one keeps what it has no column for");
  const f = page({}).spec.questions[0].fields[0];
  assert.deepEqual(said(f, [{ name: "Ana" }]), [], "one alone holds every role");
  assert.deepEqual(said(f, [{ name: "Ana", roles: ["owner"] }, { name: "Ana ", email: "x", roles: ["owner"] }]), ["Used above already.", "An email address.", "Nobody has Developer. Tick it for somebody: one person may have several."]);
  assert.deepEqual(said(f, [{ name: "Ana", roles: 5 }, { name: "Fen", roles: ["owner", "developer"] }]), ["Some of the choices."], "a posted value of another kind is named, and throws nothing");
  assert.deepEqual(said(f, [{ name: "Ana", roles: ["owner"] }, { name: "Fen" }]), ["Needed.", "Nobody has Developer. Tick it for somebody: one person may have several."]);
  assert.equal(RULES.settingProblem(f, [{ name: "Ana" }, { roles: ["owner", "developer"] }]), "1: Roles: Needed.", "said with the number of its row");
  const named = pageOf([{ id: "project", must: "always" }]).spec.questions;
  assert.equal(plain(RULES.settingsState(named, { row: { fields: { project: "   " } } })).missing.length, 1, "spaces are no name");
  assert.deepEqual([RULES.derived({ derive: "prefix" }, "web-app"), RULES.derived({ derive: "prefix" }, "shop"), RULES.derived({ derive: "docs" }, "Web App"), RULES.derived({ derive: "docs" }, "")], ["WA", "SHO", "docs/web-app", ""]);
});

test("a column is one the page can draw, or the spec says what is wrong with it", () => {
  const wrong = (...columns) => pageOf([{ id: "x", kind: "rows", columns }]).problems.join("\n");
  assert.match(wrong(), /a rows setting has columns/);
  assert.match(wrong({ label: "A" }), /a column has an id/);
  assert.match(wrong({ id: "a" }, { id: "a" }), /column ids repeat/);
  assert.match(wrong({ id: "a", shape: "^(a+)+$" }), /shape is one of email, /, "a spec brings no pattern of its own");
  assert.match(wrong({ id: "a", derive: "upper" }), /derive is one of prefix, docs/);
  assert.match(wrong({ id: "a", kind: "date" }), /kind is one, flag, number, or lines/);
  assert.match(wrong({ id: "a", kind: "one" }), /a column of one choice has options/);
  const [column] = pageOf([{ id: "x", kind: "rows", columns: [{ id: "a", kind: "number", rare: true, long: true, min: 1, max: 9, help: "How many", suggest: ["3"], placeholder: "5" }] }]).spec.questions[0].fields[0].columns;
  const { kind, rare, long, min, max, help, suggest, placeholder } = column;
  assert.deepEqual({ kind, rare, long, min, max, help, suggest, placeholder }, { kind: "number", rare: true, long: true, min: 1, max: 9, help: "How many", suggest: ["3"], placeholder: "5" });
});

test("a cell holds what its kind takes, and says so when it does not", () => {
  const cell = (column) => { const f = settingOf({ kind: "rows", columns: [{ id: "a", ...column }] }); return (value) => said(f, [{ a: value }]).join(); };
  const one = cell({ kind: "one", options: ["app", "api"] });
  assert.deepEqual([one("app"), one(undefined), one("web"), one(["app"])], ["", "", "One of the choices.", "One of the choices."]);
  const flag = cell({ kind: "flag" });
  assert.deepEqual([flag(true), flag(false), flag("yes")], ["", "", "On or off."]);
  const number = cell({ kind: "number", min: 1, max: 9 });
  assert.deepEqual([number(1), number(9), number(undefined)], ["", "", ""]);
  for (const value of [0, 10, "abc", "5", [5]]) assert.notEqual(number(value), "", JSON.stringify(value));
  const lines = cell({ kind: "lines" });
  assert.deepEqual([lines(["a", "b c"]), lines([])], ["", ""]);
  for (const value of ["a", ["a\nb"], [" "], [5]]) assert.equal(lines(value), "One on each line.", JSON.stringify(value));
  const many = cell({ options: ["a", "b"] });
  assert.deepEqual([many(["a", "b"]), many([]), many(["c"]), many("a")], ["", "", "Some of the choices.", "Some of the choices."]);
  const text = cell({});
  assert.deepEqual([text("x"), text("a\nb"), text("x".repeat(201)), text(5)], ["", "One line, at most 200 characters.", "One line, at most 200 characters.", "One line, at most 200 characters."]);
  const long = cell({ long: true });
  assert.deepEqual([long("x".repeat(4000)), long("x".repeat(4001))], ["", "One line, at most 4000 characters."]);
  const needed = cell({ kind: "one", options: ["app"], must: true });
  assert.equal(needed(undefined), "Needed.");
});

test("a number keeps to its least and its most, and is whole where it must be", () => {
  const number = (more) => { const f = settingOf({ kind: "number", value: 5, normal: 5, ...more }); return (value) => RULES.settingProblem(f, value); };
  const between = number({ min: 1, max: 9 });
  assert.deepEqual([between(1), between(9), between(2.5), between(""), between(0), between(10), between("abc"), between("7")], ["", "", "", "", "At least 1.", "At most 9.", "A number.", "A number."]);
  assert.equal(number({ whole: true })(2.5), "A whole number.");
  const many = settingOf({ kind: "numbers" });
  assert.deepEqual([RULES.settingProblem(many, [1, 2.5]), RULES.settingProblem(many, []), RULES.settingProblem(many, [1, "x"]), RULES.settingProblem(many, 1)], ["", "", "Numbers, with a comma between.", "Numbers, with a comma between."]);
  assert.match(pageOf([{ id: "x", kind: "number", min: 1, value: 0 }]).problems.join(), /value is not a value it can hold: 0/);
  assert.match(pageOf([{ id: "x", kind: "number", max: 9, normal: 10 }]).problems.join(), /normal is not a value it can hold: 10/);
});

test("a choice is one of its options, and several are some of them", () => {
  const options = [{ id: "a", label: "First" }, { id: "b", label: "Second" }];
  const choice = settingOf({ kind: "choice", options });
  assert.deepEqual([RULES.settingProblem(choice, "a"), RULES.settingProblem(choice, "c"), RULES.settingProblem(choice, ["a"])], ["", "One of the choices.", "One of the choices."]);
  const many = settingOf({ kind: "many", options, must: true, value: ["a"] });
  assert.deepEqual([RULES.settingProblem(many, ["a", "b"]), RULES.settingProblem(many, ["c"]), RULES.settingProblem(many, "a")], ["", "Some of the choices.", "Some of the choices."]);
  assert.equal(RULES.settingWords(many, ["a", "b"]), "First, Second");
  assert.match(pageOf([{ id: "x", kind: "choice", options: ["a"] }]).problems.join(), /a choice setting has at least two options/);
  assert.match(pageOf([{ id: "x", kind: "many" }]).problems.join(), /a many setting has an option/);
  assert.match(pageOf([{ id: "x", kind: "color" }]).problems.join(), /kind is one of choice, many, text, number, numbers, size, command, list, rows, whole/);
});

test("a size is a width and a height, in whole pixels", () => {
  const f = settingOf({ kind: "size", value: [1280, 800], normal: "" });
  assert.deepEqual([[1280, 800], ""].map((value) => RULES.settingProblem(f, value)), ["", ""]);
  for (const value of [[1280], [1280, ""], [1280, 0], [1280.5, 800], ["1280", "800"], [1, 2, 3], "1280x800"]) assert.equal(RULES.settingProblem(f, value), "A width and a height, whole numbers above 0.", JSON.stringify(value));
  assert.equal(RULES.settingWords(f, [1280, 800]), "1280 by 800");
});

test("a command is typed as one line, a word with a space or a quote in quotes, and read back as the same words", () => {
  for (const words of [["pnpm", "dev"], ["node", "my script.mjs"], ["say", "it's \"here\""], ["C:\\tools\\run.exe", "a b"], ["x", ""], []]) assert.deepEqual(plain(RULES.commandWords(RULES.commandLine(words))), words, JSON.stringify(words));
  assert.equal(RULES.commandLine(["node", "my script.mjs"]), 'node "my script.mjs"');
  assert.deepEqual(plain(RULES.commandWords("  node   'my script.mjs' \"a b\" ")), ["node", "my script.mjs", "a b"]);
  const f = settingOf({ kind: "command", value: ["pnpm", "dev"] });
  assert.equal(RULES.settingWords(f, ["node", "a b"]), 'node "a b"');
  assert.deepEqual([RULES.settingProblem(f, ["a", "b"]), RULES.settingProblem(f, "a b"), RULES.settingProblem(f, ["a", 5])], ["", "One line.", "One line."]);
});

test("a quote inside a word of a command keeps the word whole, as in a terminal", () => {
  assert.deepEqual(plain(RULES.commandWords('vite --name="my app" --port 1')), ["vite", "--name=my app", "--port", "1"]);
});

test("a list has one entry on each line, each of the shape it is held to, and a wrong one is named", () => {
  const plainList = settingOf({ kind: "list" });
  assert.deepEqual([["a", "b c"], []].map((value) => RULES.settingProblem(plainList, value)), ["", ""]);
  for (const value of ["a", [" "], ["a\nb"], [5]]) assert.equal(RULES.settingProblem(plainList, value), "One on each line.", JSON.stringify(value));
  const patterns = settingOf({ kind: "list", each: "pattern" });
  assert.equal(RULES.settingProblem(patterns, ["main", "release/.*"]), "");
  assert.equal(RULES.settingProblem(patterns, ["main", "release/("]), "release/(: This pattern cannot be read.");
  const roles = settingOf({ kind: "list", each: "role" });
  assert.equal(RULES.settingProblem(roles, ["owner", "QA Lead"]), "QA Lead: Lowercase words joined by hyphens, such as qa-lead.");
});

test("a line of text is one line, and of the shape it is held to", () => {
  const text = settingOf({});
  assert.deepEqual([RULES.settingProblem(text, "a"), RULES.settingProblem(text, "a\nb"), RULES.settingProblem(text, "x".repeat(4001)), RULES.settingProblem(text, 5)], ["", ...Array(3).fill("One line, at most 4000 characters.")]);
  // For each shape, one that has it, and one a person might type in its place.
  const cases = {
    email: ["ana@example.com", "ana"], handle: ["ana-silva", "@ana"], slug: ["web-app", "Web App"], prefix: ["APP", "app"], role: ["qa-lead", "QA"], branch: ["(?<slug>[a-z-]+)", "^[a-z]+$"], client: ["@acme.com", "acme.com"], clientName: ["acme", "client"], setting: ["PORT=3000", "PORT"], letters: ["fe", "fe1"], word: ["v1.0_a", "a b"],
    hex: ["#0ea5e9", "0ea5e9"], hex6: ["0e8a16", "#0e8a16"], digits: ["123", "12a"], variable: ["MONDAY_API_TOKEN", "monday-token"], server: ["https://ask.example.com", "https://ask.example.com/path"], address: ["http://localhost:3000/", "localhost:3000"],
    slug49: ["acme-notes", "Acme Notes"], repository: ["acme/notes", "notes"], memory: ["1500M", "1500"], age: ["90d", "90"], subject: ["{scope}: ", "feat: "], pattern: ["feat/.*", "feat/("], docs: ["docs/app", "docs/../app"],
  };
  assert.deepEqual(Object.keys(cases).sort(), Object.keys(RULES.SHAPES).sort(), "every shape is tried");
  for (const [shape, [good, bad]] of Object.entries(cases)) {
    const f = settingOf({ shape });
    assert.deepEqual([RULES.settingProblem(f, good), RULES.settingProblem(f, ""), RULES.settingProblem(f, bad)], ["", "", RULES.SHAPES[shape][1]], shape);
  }
});

test("a list that may have no limit keeps none and no limit apart, in what changes, what is said, and what is sent", () => {
  const { spec: page, problems } = pageOf([{ id: "sites", kind: "list", value: null, normal: null, nullable: { unset: "Any website", set: "Only these" } }]);
  assert.deepEqual(problems, []);
  const [q] = page.questions;
  const [f] = q.fields;
  assert.deepEqual([RULES.settingWords(f, ""), RULES.settingWords(f, []), RULES.settingWords(f, ["a.com"])], ["Any website", "none", "a.com"]);
  const A = {};
  RULES.setSetting(A, q, f, []);
  assert.deepEqual(plain(RULES.settingsState(page.questions, A)).changes, [{ row: "row", id: "sites", was: "", now: [], because: null }]);
  assert.deepEqual(checkAnswers(page, { id: page.id, hash: page.hash, answers: plain(RULES.settingsAnswers(page.questions, A)) }, {}).answers.answers, { row: { fields: { sites: [] } } });
  RULES.setSetting(A, q, f, "");
  assert.deepEqual(plain(RULES.settingsState(page.questions, A)).changes, []);
  // And the other way: a list with a limit, set free.
  const limited = { ...f, value: ["a.com"] };
  const to = plain(RULES.settingsState([{ ...q, fields: [limited] }], { row: { fields: { sites: "" } } })).changes;
  assert.deepEqual([to.length, RULES.pickedWords(limited, to[0].now)], [1, "Any website"]);
});

test("an emptied list is a value of its own where the setting may hold none, and the default where it may not", () => {
  const emptied = (more) => {
    const { questions } = pageOf([{ id: "x", kind: "list", value: ["a"], normal: ["a"], ...more }]).spec;
    const { changes } = plain(RULES.settingsState(questions, { row: { fields: { x: [] } } }));
    return [changes.map((c) => c.now), RULES.pickedWords(questions[0].fields[0], [])];
  };
  assert.deepEqual(emptied({ none: true }), [[[]], "none"]);
  assert.deepEqual(emptied({}), [[], "the default, a"]);
});

test("a switch set by hand may follow again, which is a change only where it was set or what it follows is otherwise", () => {
  const changed = (more) => {
    const { spec: page, problems } = pageOf([{ id: "x" }], { switch: { id: "features.row", on: false, auto: false, follows: "On while an address is set.", ...more } });
    assert.deepEqual(problems, []);
    const A = { row: { fields: { "features.row": "auto" } } };
    const sent = plain(RULES.settingsAnswers(page.questions, A));
    const got = checkAnswers(page, { id: page.id, hash: page.hash, answers: sent }, {});
    assert.equal(got.problems, undefined, "the server takes it");
    const { on, changes } = plain(RULES.settingsState(page.questions, A));
    return [on.row, changes.map((c) => [c.was, c.now]), got.answers.answers.row.fields["features.row"]];
  };
  assert.deepEqual(changed({ pinned: true }), [false, [["off", "auto"]], "auto"], "it stays off, and follows from now on");
  assert.deepEqual(changed({ pinned: true, auto: true }), [true, [["off", "on"]], "auto"], "what it follows turns it on");
  assert.deepEqual(changed({}), [false, [], "auto"], "one that follows already changes nothing");
  const kept = pageOf([{ id: "x" }], { switch: { id: "features.row", on: true, auto: true, pinned: true, follows: "On while an address is set.", found: "No app was found.", since: "2.47.0" } }).spec.questions[0].switch;
  assert.deepEqual(kept, { id: "features.row", on: true, needs: [], auto: true, pinned: true, follows: "On while an address is set.", found: "No app was found.", since: "2.47.0" });
});

test("what is said of a setting as it stands comes through the spec's check whole, and what is not there is left out", () => {
  const standing = {
    wanted: "An agent cannot start the app without it.", warn: "Names are saved.", covered: "b", shape: "word", found: "From README.md", mirrors: "b", usual: true, picks: ["haiku", "opus"], order: ["off", "light", "deep"],
    idle: [{ field: "a", is: ["true"] }, { field: "b", not: [0] }, { field: "c" }], then: [{ field: "team", is: "team", over: 1, say: "Each question goes to whoever has the role." }],
  };
  const f = settingOf(standing);
  assert.deepEqual(Object.fromEntries(Object.keys(standing).map((key) => [key, f[key]])), standing);
  const rows = settingOf({ ...PEOPLE, keep: ["Ana"], ordered: true, loose: true, add: "Add a person" });
  assert.deepEqual([rows.keep, rows.ordered, rows.loose, rows.add], [["Ana"], true, true, "Add a person"]);
  const bare = settingOf({});
  for (const key of [...Object.keys(standing), "keep", "ordered", "loose", "nullable", "none", "more", "extra", "since"]) assert.ok(!Object.hasOwn(bare, key), key);
});

test("choices that another setting gives follow it as the page stands, and one taken out is gone but seen", () => {
  const roles = { id: "roles", kind: "list", value: ["owner", "developer"], normal: [], options: [] };
  const people = { id: "people", kind: "rows", value: [{ name: "Ana", roles: ["owner"] }, { name: "Bo", roles: ["developer:backend"] }], normal: [], options: [], columns: [{ id: "name", label: "Name", options: [] }, { id: "roles", label: "Roles", cover: true, live: { field: "roles" }, options: [{ id: "owner", label: "Owner" }, { id: "developer", label: "Developer" }, { id: "developer:backend", label: "Developer, backend" }] }] };
  const plans = { id: "plans", kind: "rows", value: [], normal: [], options: [], columns: [{ id: "area", label: "Part", kind: "one", live: { field: "areas", column: "id" }, options: [] }] };
  const areas = { id: "areas", kind: "rows", value: [{ id: "web" }], normal: [], options: [], columns: [{ id: "id", label: "Name", options: [] }] };
  const qs = [{ id: "a", type: "settings", fields: [roles, areas] }, { id: "b", type: "settings", fields: [people, plans] }];
  const options = (A, f, column) => Array.from(RULES.fieldNow(qs, A, f).columns.find((c) => c.id === column).options, (o) => `${o.id}${o.gone ? " gone" : ""}`);
  const wrong = (A) => Array.from(RULES.settingsState(qs, A).wrong, ({ id, problem }) => `${id}: ${problem}`);
  assert.deepEqual(options({}, people, "roles"), ["owner", "developer", "developer:backend"]);
  assert.deepEqual(wrong({}), []);
  const more = { a: { fields: { roles: ["owner", "developer", "qa-lead"] } } };
  assert.equal(RULES.fieldNow(qs, more, people).columns[1].options.at(-1).label, "Qa lead");
  assert.match(wrong(more).join(), /^people: Nobody has Qa lead\./);
  const less = { a: { fields: { roles: ["owner"] } } };
  assert.deepEqual(options(less, people, "roles"), ["owner", "developer:backend gone"]);
  assert.deepEqual(wrong(less), ["people: 2: Roles: Developer, backend is not there any more."]);
  const plan = { b: { fields: { plans: [{ area: "api" }] } } };
  assert.match(wrong(plan).join(), /^plans: 1: Part: It is not there any more/);
  assert.deepEqual(wrong({ ...plan, a: { fields: { areas: [{ id: "web" }, { id: "api" }] } } }), []);
  // On its own, with no page to ask, such a choice is any word.
  assert.equal(RULES.settingProblem(people, [{ name: "Ana", roles: ["translator"] }, { name: "Bo" }]), "");
});

test("a setting is held to another one: one person where two are listed, and a group no check is in", () => {
  const column = (id) => ({ id, label: id, options: [] });
  const team = { id: "team", kind: "choice", value: "team", normal: "solo", options: [{ id: "solo", label: "One" }, { id: "team", label: "Several" }], agrees: [{ is: ["solo"], field: "people", most: 1, say: "More than one person is listed." }] };
  const people = { id: "people", kind: "rows", value: [{ name: "Ana" }, { name: "Bo" }], normal: [], options: [], columns: [column("name")] };
  const groups = { id: "groups", kind: "rows", value: [], normal: [], options: [], columns: [column("key")], agrees: [{ column: "key", field: "steps", of: "group", blank: "rest", say: "No check is in this group." }] };
  const steps = { id: "steps", kind: "rows", value: [{ name: "a", group: "web" }], normal: [], options: [], columns: [column("name"), column("group")] };
  const qs = [{ id: "r", type: "settings", fields: [team, people, groups, steps] }];
  const wrong = (fields) => Array.from(RULES.settingsState(qs, { r: { fields } }).wrong, ({ id, problem }) => `${id}: ${problem}`);
  assert.deepEqual(wrong({ team: "solo" }), ["team: More than one person is listed."]);
  assert.deepEqual(wrong({ team: "solo", people: [{ name: "Ana" }] }), []);
  assert.deepEqual(wrong({ groups: [{ key: "web" }, { key: "data" }, { key: "rest" }] }), ["groups: data, rest: No check is in this group."]);
  assert.deepEqual(wrong({ groups: [{ key: "data" }, { key: "rest" }], steps: [{ name: "a", group: "data" }, { name: "b" }] }), []);
});

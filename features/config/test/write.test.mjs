import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { checkConfig, placeOf, planEdits, settled, typedValue, writePlan } from "../lib/write.mjs";

const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

/** A folder with this text, or this value as JSON, as its config; none with undefined. */
function project(config) {
  const root = mkdtempSync(join(tmpdir(), "wf-write-"));
  roots.push(root);
  mkdirSync(join(root, ".workflow"));
  const file = join(root, ".workflow", "config.json");
  if (config !== undefined) writeFileSync(file, typeof config === "string" ? config : `${JSON.stringify(config, null, 2)}\n`);
  return { root, file, text: () => readFileSync(file, "utf8"), plan: (...edits) => planEdits(root, edits) };
}
const set = (path, value) => ({ path, value });
const unset = (path) => ({ path, unset: true });
/** The config an edit leaves, read back from the text it would write. */
const left = (plan) => JSON.parse(plan.after.replace(/^\uFEFF/, ""));

test("only what differs from the default is kept, and a group left empty by it goes", () => {
  const { plan } = project({ project: "P", review: { gates: { pr: "light" } }, screens: { sample: 30 } });
  assert.deepEqual(left(plan(set("review.gates.pr", "off"))), { project: "P", screens: { sample: 30 } });
  assert.deepEqual(left(plan(unset("review.gates.pr"))), { project: "P", screens: { sample: 30 } });
  // A whole group: the parts that are the default are left out.
  assert.deepEqual(left(plan(set("review.gates", { pr: "deep", commit: "off" }))).review, { gates: { pr: "deep" } });
  assert.equal(left(plan(set("review.gates", { pr: "off" }))).review, undefined);
  const none = plan(set("docs.blockWords", 60));
  assert.deepEqual([none.changes, none.same, none.after === none.before], [[], [{ path: "docs.blockWords", unset: false }], true]);
});

test("a default that follows another setting is the one compared with", () => {
  const { plan } = project({ logs: { e2eRuns: "notes/e2e.md" } });
  const kits = checkConfig({}).config.docs.union;
  assert.deepEqual(left(plan(set("docs.union", kits))).docs, { union: kits }, "the kit's own list is no longer the default here");
  const followed = checkConfig({ logs: { e2eRuns: "notes/e2e.md" } }).config.docs.union;
  assert.deepEqual(plan(set("docs.union", followed)).same, [{ path: "docs.union", unset: false }]);
});

test("a setting a person may set for themself is written even at the default, as left out it is theirs", () => {
  const { plan } = project({ project: "P" });
  assert.deepEqual(left(plan(set("ask.notify", true))).ask, { notify: true });
  assert.deepEqual(left(plan(set("ask", { notify: true, keep: 30 }))).ask, { notify: true });
});

test("the file keeps its layout: only the lines of the setting change", () => {
  const text = '{\r\n\t"project": "P",\r\n\r\n\t"scopes": ["app",   "web"],\r\n\t"docs": { "blockWords": 50 }\r\n}\r\n';
  const { plan } = project(text);
  assert.equal(plan(set("docs.blockWords", 40)).after, text.replace("50", "40"));
  assert.equal(plan(set("team", "solo"), unset("docs.blockWords")).after, text.replace(',\r\n\t"docs": { "blockWords": 50 }', ""));
});

test("an edit that does not read back as what was asked is not trusted: the file is written whole", () => {
  assert.equal(settled('{ "a": 1 }', [{ path: ["a"], value: 2 }], { a: 2 }), '{ "a": 2 }');
  assert.equal(settled('\uFEFF{ "a": 1 }\r\n', [{ path: ["a"], value: 2 }], { a: 3 }), '\uFEFF{\r\n  "a": 3\r\n}\r\n');
  assert.equal(settled("{ broken", [{ path: ["a"], value: 2 }], { a: 2 }), '{\n  "a": 2\n}\n');
  assert.throws(() => settled('{ "a": 1 }', [{ path: ["a"], value: Infinity }], { a: Infinity }), /cannot write back/, "whole, it is read back too");
});

test("a key written twice is set where it counts, and a value where a group goes gives way", () => {
  const { plan } = project('{ "docs": { "blockWords": 1 }, "docs": { "blockWords": 2 } }');
  assert.equal(plan(set("docs.blockWords", 3)).after, '{ "docs": { "blockWords": 1 }, "docs": { "blockWords": 3 } }');
  const scalar = project({ project: "P", review: "deep" });
  const mended = scalar.plan(set("review.performance", "always"));
  assert.deepEqual([mended.problems, mended.left, left(mended)], [[], [], { project: "P", review: { performance: "always" } }]);
});

test("every problem is said at once, of every kind", () => {
  const { plan } = project({ project: "P" });
  const { problems } = plan(set("nope.x", 1), set("team", "crew"), set("docs.blockWords", "many"), set("screens.sample", 900), set("people", [{ name: "Ana", roles: ["king"] }]), set("features.review", "off"), set("features.e2e", "on"));
  for (const part of [/^no setting nope\.x$/, /^team is solo, team, not "crew"$/, /^docs\.blockWords is a number, not text$/, /^screens\.sample is a whole number from 1 to 200/, /^people: Ana holds king/, /^e2e is on but needs review/]) assert.ok(problems.some((line) => part.test(line)), `${part} in\n${problems.join("\n")}`);
});

test("a config the kit refuses is mended a setting at a time: what was wrong before does not stop it, and is said", () => {
  const { plan } = project({ tema: "solo", "a.b": 1, screens: { sample: 900 }, docs: { blockWords: "60" } });
  const first = plan(unset("tema"));
  assert.deepEqual(first.problems, []);
  assert.deepEqual(first.left.map((line) => line.split(" is ")[0]), ["unknown key a.b", "docs.blockWords", "screens.sample"]);
  assert.deepEqual(left(plan(unset("a.b")))["a.b"], undefined, "an unknown key with a dot in it is found as written");
  // A setting named in the call is held to its value, whatever was wrong with it before.
  assert.deepEqual(plan(set("docs.blockWords", "50")).problems, ["docs.blockWords is a number, not text"]);
  const all = plan(unset("tema"), unset("a.b"), unset("screens.sample"), set("docs.blockWords", 50));
  assert.deepEqual([all.problems, all.left, left(all)], [[], [], { docs: { blockWords: 50 } }]);
});

test("two settings that need each other pass in one call", () => {
  const { plan } = project({ people: [{ name: "Ana", roles: ["owner"] }] });
  const two = set("people", [{ name: "Ana", roles: ["owner", "designer"] }, { name: "Bo", roles: ["developer", "reviewer"] }]);
  assert.ok(plan(set("team", "team")).problems.length);
  assert.ok(plan(two).problems.length);
  assert.deepEqual(plan(set("team", "team"), two).problems, []);
});

test("a path is a setting's, or a name in a map the project fills, dots and all", () => {
  assert.deepEqual(placeOf("testdata.limits.allow.docs/app/test-data/a.md").keys, ["testdata", "limits", "allow", "docs/app/test-data/a.md"]);
  assert.deepEqual(placeOf("github.check.groups.rust.setup").keys, ["github", "check", "groups", "rust", "setup"]);
  assert.deepEqual(placeOf("decisions.plans").shape, "text|list:text");
  assert.match(placeOf("tracks.check.more").problem, /tracks\.check is text, so nothing is under it/);
  assert.match(placeOf("review.gates.push").problem, /no setting review\.gates\.push; review\.gates has pr, commit, chunk/);
  assert.match(placeOf("screens.headless").problem, /is retired/);
  for (const bad of ["", "docs.", "__proto__", "github.check.groups.__proto__.x", "constructor"]) assert.match(placeOf(bad).problem, /no setting/, bad);
});

test("a name with a dot in it is found as the file has it, where a dot would else start a setting in the group", () => {
  const { plan } = project({ github: { check: { groups: { "node.js": { timeout: 5 } } } }, design: { kinds: { "to.do": { color: "#123456", word: "to do", use: "left" } } } });
  assert.deepEqual(left(plan(set("design.kinds.to.do.word", "later"))).design.kinds, { "to.do": { color: "#123456", word: "later", use: "left" } });
  assert.deepEqual(left(plan(unset("github.check.groups.node.js"))).github, undefined);
  const none = plan(unset("github.check.groups.rust"));
  assert.deepEqual(none.same, [{ path: "github.check.groups.rust", unset: true }]);
  // A setting written as one dotted key is not the setting, and can be taken out.
  assert.deepEqual(left(project({ "docs.blockWords": 50, project: "P" }).plan(unset("docs.blockWords"))), { project: "P" });
});

test("what the parts read of their settings is checked too: areas, check groups, kinds of mark, and the board while it is on", () => {
  const { plan } = project({ project: "P", areas: [{ id: "Old One", prefix: "O" }], check: { steps: [{ name: "a", command: "a", group: "web" }] } });
  const says = (part, ...edits) => {
    const { problems } = plan(...edits);
    assert.ok(problems.length && problems.every((line) => part.test(line)), `${part} in\n${problems.join("\n")}`);
  };
  says(/timeout is whole minutes/, set("github.check.groups.web.timeout", "abc"));
  says(/cach is not a group setting/, set("github.check.groups.web.cach", "x"));
  says(/a kind has a color, a word, and a use/, set("design.kinds.idea", { word: "idea" }));
  says(/board\.branch "a b" is not a plain branch name/, set("board.boardId", "123"), set("board.branch", "a b"));
  assert.deepEqual(plan(set("board.branch", "a b")).problems, [], "not while no board is set, as doc:check");
  says(/areas: area x (needs|has)/, set("areas", [{ id: "Old One", prefix: "O" }, { id: "x", prefix: "X", docs: "../out", kind: "foo" }]));
  assert.deepEqual(plan(set("areas", [{ id: "Old One", prefix: "O" }, { id: "web", prefix: "WEB" }])).problems, [], "an area that was wrong before does not stop a new one");
});

test("a key that names an object's own machinery is taken out, and nothing is put in its place", () => {
  const { plan } = project('{ "github": { "check": { "groups": { "__proto__": { "apt": ["x"] }, "rust": {} } } } }');
  const out = plan(unset("github.check.groups.__proto__"));
  assert.deepEqual(out.problems, []);
  assert.equal(out.after, '{ "github": { "check": { "groups": { "rust": {} } } } }');
});

test("a typed word is read as the kind its setting takes", () => {
  const typed = (path, word) => typedValue(path, word).value;
  assert.equal(typed("board.boardId", "123"), "123", "digits are text where text goes");
  assert.equal(typed("project", '"Quoted"'), "Quoted");
  assert.equal(typed("project", "true"), "true");
  assert.equal(typed("docs.blockWords", "50"), 50);
  assert.equal(typed("ids.shared", "false"), false);
  assert.equal(typed("docs.synced", "null"), null);
  assert.deepEqual(typed("decisions.plans", '["owner"]'), ["owner"]);
  assert.equal(typed("decisions.plans", "owner"), "owner");
  assert.deepEqual(typed("github.check.groups.rust.timeout", "5"), 5);
  assert.match(typedValue("docs.blockWords", "1e999").problem, /too large to write as JSON/);
  assert.match(typedValue("design.size", "[1280, 1e999]").problem, /too large to write as JSON/);
  // Where a list or a group could go, a word that starts as one and is not is a slip; where only text goes it is text.
  assert.match(typedValue("board.workItems.plans.app", '{"aws":"docs/a.md"').problem, /is not valid JSON/);
  assert.match(typedValue("decisions.plans", '["owner"').problem, /is not valid JSON/);
  assert.equal(typed("commits.subject", "[{scope}] "), "[{scope}] ");
  assert.match(typedValue("scopes", "app,web").problem, /^scopes is a list of text, written as JSON, such as '\["a", "b"\]', not "app,web"$/);
});

test("the file is written whole, keeps its permissions, and not at all when it changed meanwhile or is a link out", () => {
  const { root, file, text, plan } = project({ project: "P" });
  // A mode the umask would cut from a new file, as a config a group shares has.
  if (process.platform !== "win32") chmodSync(file, 0o666);
  const asked = plan(set("docs.blockWords", 50));
  writePlan(asked);
  assert.deepEqual(JSON.parse(text()), { project: "P", docs: { blockWords: 50 } });
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o666);
  assert.throws(() => writePlan(asked), /changed while this ran, so nothing was written/);
  // None there yet: it is made.
  const fresh = project();
  writePlan(fresh.plan(set("project", "New")));
  assert.deepEqual(JSON.parse(fresh.text()), { project: "New" });
  for (const [bad, why] of [["{ nope", /not valid JSON/], ["[]", /not a JSON object/]]) assert.throws(() => project(bad).plan(set("project", "x")), why);
  const latin = project();
  writeFileSync(latin.file, Buffer.from('{ "project": "caf\xe9" }', "latin1"));
  assert.throws(() => latin.plan(set("docs.blockWords", 50)), /is not UTF-8; save it as UTF-8 first/, "its other text would be lost");
  if (process.platform === "win32") return;
  const out = project({ project: "P" });
  rmSync(out.file);
  symlinkSync(file, out.file);
  assert.throws(() => out.plan(set("project", "x")), /leads out of the project/);
  assert.ok(existsSync(join(root, ".workflow", "config.json")));
});

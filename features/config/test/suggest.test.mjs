// What the agent recommends on an open settings page: held to real settings,
// values, and reasons before it is shown, and carried out like any other pick.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { withMore } from "../../ask/lib/life/more.mjs";
import { RULES } from "../../ask/lib/rules.mjs";
import { readSpec } from "../../ask/lib/life/store.mjs";
import { OPEN } from "../lib/config.mjs";
import { DEFAULTS } from "../lib/defaults.mjs";
import { DESCRIPTIONS, settingPaths } from "../lib/descriptions.mjs";
import { rowOwning } from "../lib/settingspage.mjs";
import { care } from "../lib/suggest.mjs";

const WF = fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url));
const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));
const plain = (value) => JSON.parse(JSON.stringify(value));
const DOCS = { name: "docs", command: "npx --no wf doc:check" };
const TEST = { name: "test", command: "npm test" };

/** The answers that take what is recommended for a setting. */
const take = (...ids) => (A, qs) => {
  for (const id of ids) {
    const q = qs.find((each) => each.fields.some((f) => f.id === id));
    const f = q.fields.find((each) => each.id === id);
    RULES.setSetting(A, q, f, plain(f.recommended.value));
  }
};

/** A project with its settings page built by wf ask page, with no server; `more` recommends on it, and `send` answers it. */
function project(config = { project: "demo", check: { steps: [DOCS] } }) {
  const root = mkdtempSync(join(tmpdir(), "wf-suggest-"));
  roots.push(root);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow", "config.json"), JSON.stringify(config, null, 2));
  const env = { ...process.env, WF_ASK_NO_SERVER: "1", WF_STATE_DIR: join(root, ".cache", "state") };
  const wf = (args, input) => spawnSync(process.execPath, [WF, ...args], { cwd: root, encoding: "utf8", env, input });
  const view = join(root, ".cache", "view");
  assert.equal(wf(["ask", "page", "-"], wf(["config", "--ask"]).stdout).status, 0);
  const spec = () => withMore(view, readSpec(view, "settings"));
  const more = (wanted, where = "--page") => wf(["ask", "more", "settings", where, "--recommend", "-"], JSON.stringify(wanted));
  const send = (change) => {
    const A = {};
    change(A, spec().questions);
    mkdirSync(join(view, "answers"), { recursive: true });
    writeFileSync(join(view, "answers", "settings.json"), JSON.stringify({ hash: spec().hash, answers: plain(RULES.settingsAnswers(spec().questions, A)) }));
  };
  const field = (id) => plain(spec().questions.flatMap((q) => q.fields).find((f) => f.id === id) ?? null);
  return { wf, more, send, spec, field, read: () => JSON.parse(readFileSync(join(root, ".workflow", "config.json"), "utf8")), write: (value) => writeFileSync(join(root, ".workflow", "config.json"), JSON.stringify(value)) };
}

test("a recommendation goes to its setting, its switch, or as a setting the page did not have, and picks nothing", () => {
  const { more, spec, field } = project();
  const sent = more([{ setting: "review.prComment", value: true, why: "Two of you read them." }, { setting: "features.release", value: "off", why: "Nothing is released yet." }, { setting: "check.steps", value: [DOCS, TEST], why: "package.json has a test script." }], "review");
  assert.equal(sent.status, 0, sent.stdout + sent.stderr);
  assert.match(sent.stdout, /under review, with 3 recommendations/);
  assert.deepEqual(field("review.prComment").recommended, { value: "true", why: "Two of you read them.", from: "The agent suggests this", by: "agent" });
  assert.deepEqual(plain(spec().questions.find((q) => q.id === "release").switch.recommended), { on: false, why: "Nothing is released yet." });
  const steps = field("check.steps");
  assert.deepEqual([steps.label, steps.kind, Boolean(steps.care), steps.value], ["Checks the agent runs on your code", "whole", true, [DOCS]]);
  assert.ok(steps.offers[0].diff.some((line) => line.startsWith("+") && line.includes("npm test")));
  assert.deepEqual(plain(RULES.settingsState(spec().questions, {})).changes, []);
  // All at once leaves out what runs commands.
  assert.ok(!plain(RULES.recommendedSettings(spec().questions, {})).some(({ f }) => f.id === "check.steps"));
});

test("a wrong one is named, and nothing of the reply is sent; one that needs another is sent with a word of it", () => {
  const { more, field } = project();
  const refused = (each) => {
    const { status, stdout } = more([{ setting: "review.prComment", value: true, why: "Fine." }, each]);
    assert.equal(status, 1, stdout);
    return stdout;
  };
  assert.match(refused({ setting: "review.gates.pr", value: "banana", why: "x" }), /"banana" is no value for it: .*It takes off, light, deep/);
  assert.match(refused({ setting: "nope.x", value: 1, why: "x" }), /no setting nope\.x/);
  assert.match(refused({ setting: "check.steps", value: "npm test", why: "x" }), /it is a list of/);
  assert.match(refused({ setting: "check.steps", value: [DOCS], why: "x" }), /it is that already/);
  assert.match(refused({ setting: "review.gates.pr", value: "light" }), /it says why/);
  assert.match(refused({ setting: "review.gates.pr", value: "light", why: "w".repeat(300) }), /at most 240/);
  assert.match(refused({ setting: "features.review", value: "auto", why: "x" }), /on or off/);
  assert.match(refused({ setting: "review.gates.pr", value: "", why: "x" }), /a value, not none/);
  assert.match(refused({ path: "review.gates.pr", value: "light", why: "x" }), /not path/);
  assert.equal(field("review.prComment").recommended ?? null, null);
  const alone = more({ setting: "screens.runs.review.show", value: "headless", why: "It runs in CI." });
  assert.equal(alone.status, 0);
  assert.match(alone.stdout, /on its own, would be refused: .*headless/);
});

test("what is taken is written, a whole value and an empty one too, and one changed in the file since is a clash", () => {
  const { wf, more, send, read, write, field, spec } = project();
  more([{ setting: "check.steps", value: [DOCS, TEST], why: "x" }, { setting: "docs.notHeld", value: ["docs/old/**"], why: "x" }]);
  send(take("check.steps"));
  assert.equal(wf(["config", "--from", "settings", "--write"]).status, 0);
  assert.deepEqual(read().check.steps, [DOCS, TEST]);
  assert.match(wf(["config", "--from", "settings"]).stdout, /Nothing to change/, "run again, it is done");
  write({ project: "demo", check: { steps: [TEST] } });
  const clash = wf(["config", "--from", "settings", "--write"]);
  assert.equal(clash.status, 2, clash.stdout);
  assert.match(clash.stdout, /check\.steps: the page picks what the agent suggested, but the config changed/);
  // A later suggestion replaces the one shown, and the earlier stays one that may be picked.
  write({ project: "demo", check: { steps: [DOCS] } });
  more({ setting: "check.steps", value: [], why: "The checks run elsewhere." });
  assert.deepEqual(field("check.steps").offers.map((o) => o.value), [[DOCS, TEST], []]);
  assert.deepEqual([[DOCS, TEST], [], [TEST]].map((value) => RULES.settingProblem(spec().questions.flatMap((q) => q.fields).find((f) => f.id === "check.steps"), value) === ""), [true, true, false]);
});

test("every setting has a row to be shown in, and only a settings page takes a recommendation", () => {
  assert.deepEqual(["review.scans.full", "teamServer.tokenEnv", "disk.leftovers", "hooks.chain", "tracks.check", "logs.ledger"].map(rowOwning), ["review", "team", "app", "git", "checks", "review"]);
  const { wf } = project();
  wf(["ask", "page", "-"], JSON.stringify({ id: "plain", title: "Plain", local: true, questions: [{ id: "q", text: "Q?" }] }));
  const { status, stdout } = wf(["ask", "more", "plain", "q", "--recommend", '{"setting":"review.prComment","value":true,"why":"x"}']);
  assert.equal(status, 1);
  assert.match(stdout, /no settings page/);
});

test("what runs something, or loosens a protection, says so on a control the page has too, and is never taken at once", () => {
  const { more, spec, field } = project({ project: "demo", features: { app: "on" }, app: { kind: "tauri" } });
  const sent = more([{ setting: "app.build", value: "npm run tauri build", why: "x" }, { setting: "hooks.chain", value: ".husky", why: "x" }, { setting: "hooks.blindness", value: false, why: "x" }, { setting: "review.prComment", value: true, why: "x" }]);
  assert.equal(sent.status, 0, sent.stdout + sent.stderr);
  for (const id of ["app.build", "hooks.chain"]) assert.match(field(id).care, /runs commands or scripts on your computer/, id);
  assert.match(field("hooks.blindness").care, /safety limit/);
  const took = plain(RULES.takeRecommended(spec().questions, {})).map((each) => each.f?.id ?? each.q.switch.id);
  assert.ok(took.includes("review.prComment"));
  for (const id of ["app.build", "hooks.chain", "hooks.blindness"]) assert.ok(!took.includes(id), id);
  // A setting that comes to hold a command must be named in suggest.mjs, or here with why it runs none.
  const runsNone = ["app.sources", "buildOrder.stepWords"];
  const unmarked = settingPaths(DEFAULTS, OPEN).filter((path) => /\b(commands?|scripts?|programs?|executable|binary|modules?)\b/i.test(DESCRIPTIONS[path] ?? "") && !care(path));
  assert.deepEqual(unmarked.sort(), runsNone);
});

test("a group, a change too long to read, and an entry the page's field would part are refused with what to do", () => {
  const { more } = project();
  const refused = (setting, value) => { const { status, stdout } = more({ setting, value, why: "x" }); assert.equal(status, 1, stdout); return stdout; };
  assert.match(refused("review.gates", { pr: "light" }), /it is a group: name the settings in it, such as review\.gates\./);
  assert.match(refused("features", { app: "on" }), /it is a group/);
  assert.match(refused("check.steps", Array.from({ length: 150 }, (_, i) => ({ name: `s${i}`, command: "true" }))), /over 400 lines/);
  assert.match(refused("e2e.reads", ["docs/{a,b}.md"]), /holds a comma/);
  assert.match(refused("logs.ledgerKeep", "banana"), /"banana" is no value for it: .*It takes drop, archive/);
  // A map and an entry of it, both picked, would write over each other.
  assert.equal(more({ setting: "docs.words.B", value: "b", why: "x" }).status, 0);
  assert.match(refused("docs.words", { C: "c" }), /docs\.words\.B is suggested already/);
});

test("none is a value to take whole, a map's name may hold a dot, and a map in another order is done once written", () => {
  const { wf, more, send, read } = project({ project: "demo", docs: { synced: [], words: { "Node.js": "old" } } });
  const sent = more([{ setting: "docs.synced", value: null, why: "x" }, { setting: "docs.words.Node.js", value: "new", why: "x" }, { setting: "app.web.sizes", value: { mobile: [391, 845], desktop: [1440, 901] }, why: "x" }]);
  assert.equal(sent.status, 0, sent.stdout + sent.stderr);
  send(take("docs.synced", "docs.words.Node.js", "app.web.sizes"));
  const wrote = wf(["config", "--from", "settings", "--write"]);
  assert.equal(wrote.status, 0, wrote.stdout + wrote.stderr);
  assert.equal(read().docs.words["Node.js"], "new");
  assert.equal(read().docs.synced ?? null, null);
  assert.deepEqual(read().app.web.sizes.mobile, [391, 845]);
  const again = wf(["config", "--from", "settings"]);
  assert.equal(again.status, 0, again.stdout);
  assert.match(again.stdout, /Nothing to change/);
});

test("a pick is held to what it was suggested against, and one the page now shows as set is not taken back", () => {
  const { wf, more, send, read, write } = project();
  more({ setting: "check.steps", value: [DOCS, TEST], why: "x" });
  send(take("check.steps"));
  // The file changes, and another suggestion is made against that: the earlier pick was never shown beside it.
  const other = [{ name: "lint", command: "npm run lint" }];
  write({ project: "demo", check: { steps: other } });
  more({ setting: "check.steps", value: [TEST], why: "x" });
  const clash = wf(["config", "--from", "settings", "--write"]);
  assert.equal(clash.status, 2, clash.stdout);
  assert.deepEqual(read().check.steps, other);
  // Written, then suggested again: what was picked is what the setting is, so a later send leaves it out.
  write({ project: "demo", check: { steps: [DOCS] } });
  assert.equal(wf(["config", "--from", "settings", "--write"]).status, 0);
  more([{ setting: "check.steps", value: [TEST], why: "x" }, { setting: "review.gates.chunk", value: "light", why: "x" }]);
  send(take("review.gates.chunk"));
  const later = wf(["config", "--from", "settings", "--write"]);
  assert.equal(later.status, 0, later.stdout);
  assert.deepEqual([read().check.steps, read().review.gates.chunk], [[DOCS, TEST], "light"]);
});

test("on a set-up page, who decides follows from the people, and a dotted name lands whole", async () => {
  const { suggestions } = await import("../lib/suggest.mjs");
  const root = mkdtempSync(join(tmpdir(), "wf-suggest-"));
  roots.push(root);
  execFileSync("git", ["init", "-q", "-b", "master"], { cwd: root });
  execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@example.com", "commit", "-q", "--allow-empty", "-m", "start"], { cwd: root });
  const { setupSpec } = await import("../../setup/lib/setuppage.mjs");
  const { normalize } = await import("../../ask/lib/spec.mjs");
  const { spec } = normalize(setupSpec(root));
  for (const setting of ["team", "github.adminBypass"]) assert.match(suggestions(root, spec, [{ setting, value: setting === "team" ? "team" : false, why: "x" }]).problems[0], /follows from the people/);
  // Shown against what the set-up writes, not the kit's defaults: the docs check, and the branch found here, are seen to go.
  const { recommend, problems } = suggestions(root, spec, [{ setting: "check.steps", value: [TEST], why: "x" }, { setting: "branches.protected", value: ["main"], why: "x" }]);
  assert.deepEqual(problems, [], "one settled after a set-up is shown with the project");
  assert.deepEqual([recommend[0].row, plain(recommend[0].field.value)], ["project", [DOCS]]);
  assert.ok(recommend[1].field.value.includes("master"));
  assert.ok(recommend[1].diff.some((line) => line.startsWith("-") && line.includes("master")));
  // Empty, taken there, is written: it is the value suggested, not a field left empty.
  const { initAnswers } = await import("../../setup/lib/setuppage.mjs");
  const [tag] = suggestions(root, spec, [{ setting: "release.tagPrefix", value: "", why: "x" }]).recommend;
  const q = spec.questions.find((each) => each.id === tag.row);
  RULES.takeSuggestions(q, [tag]);
  assert.equal(initAnswers(spec, { release: { fields: { "features.release": "on", "release.tagPrefix": "" } } }, "").answers.config.release.tagPrefix, "");
  // One the page has a control for, left empty on purpose, is written so, not as the set-up would have it.
  const [threat] = suggestions(root, spec, [{ setting: "review.threatModel", value: "", why: "x" }]).recommend;
  RULES.takeSuggestions(spec.questions.find((each) => each.id === "review"), [threat]);
  assert.equal(initAnswers(spec, { review: { fields: { "review.threatModel": "" } } }, "").answers.config.review.threatModel, "");
  assert.deepEqual(suggestions(root, spec, [{ setting: "docs.words.Node.js", value: "Node", why: "x" }]).recommend[0].field.keys, ["docs", "words", "Node.js"]);
});

test("what an agent may read, where pages go, and what is deleted are read first, a feature's switch too", () => {
  const { more, spec } = project({ project: "demo", teamServer: { url: "https://a.example.com", project: "demo" }, features: { team: "off", board: "off" } });
  const sent = more([{ setting: "e2e.reads", value: ["**"], why: "x" }, { setting: "testdata.reads", value: ["**"], why: "x" }, { setting: "teamServer.tokenEnv", value: "OTHER", why: "x" }, { setting: "ask.keep", value: 1, why: "x" }, { setting: "features.team", value: "on", why: "x" }, { setting: "features.board", value: "on", why: "x" }]);
  assert.equal(sent.status, 0, sent.stdout + sent.stderr);
  assert.match(spec().questions.find((q) => q.id === "team").switch.recommended.care, /sent to the team server/);
  assert.deepEqual(plain(RULES.takeRecommended(spec().questions, {})).filter((each) => (each.f ?? each.q.switch.recommended).by === "agent" || each.on !== undefined), []);
});

test("a pick written and then changed by hand holds nothing else up, a name like an object's own is a name, and the same choices are no change", () => {
  const { wf, more, send, read, write, field } = project({ project: "demo", check: { steps: [DOCS] }, ai: { tools: ["opencode", "claude"] } });
  more({ setting: "check.steps", value: [DOCS, TEST], why: "x" });
  send(take("check.steps"));
  assert.equal(wf(["config", "--from", "settings", "--write"]).status, 0);
  const other = [{ name: "lint", command: "npm run lint" }];
  write({ ...read(), check: { steps: other } });
  const sent = more([{ setting: "check.steps", value: [...other, TEST], why: "x" }, { setting: "docs.words.toString", value: "text", why: "x" }, { setting: "ai.tools", value: ["claude", "opencode"], why: "x" }]);
  assert.equal(sent.status, 0, sent.stdout + sent.stderr);
  assert.deepEqual(field("ai.tools").recommended.value, field("ai.tools").value);
  send(take("docs.words.toString"));
  const wrote = wf(["config", "--from", "settings", "--write"]);
  assert.equal(wrote.status, 0, wrote.stdout);
  assert.deepEqual([read().check.steps, Object.entries(read().docs.words)], [other, [["toString", "text"]]]);
});

test("a check made less is read first, one made more is not, and what the client sees is", () => {
  const { more, spec, field } = project({ project: "demo", review: { gates: { pr: "light" } }, board: { boardId: "1" } });
  const sent = more([{ setting: "review.gates.pr", value: "off", why: "x" }, { setting: "review.gates.chunk", value: "deep", why: "x" }, { setting: "features.review", value: "off", why: "x" }, { setting: "board.show.frames", value: true, why: "x" }, { setting: "board.workItems.group", value: "Work", why: "x" }]);
  assert.equal(sent.status, 0, sent.stdout + sent.stderr);
  assert.match(field("review.gates.pr").care, /turns some checking off/);
  assert.equal(field("review.gates.chunk").care, "");
  assert.match(field("board.show.frames").care, /your client is sent/);
  assert.match(spec().questions.find((q) => q.id === "review").switch.recommended.care, /turns some checking off/);
  const took = plain(RULES.takeRecommended(spec().questions, {})).map((each) => each.f?.id ?? each.q.switch.id);
  assert.deepEqual(took.filter((id) => /^(review\.gates|features|board)/.test(id)), ["review.gates.chunk"]);
  // Suggested the other way after, it is no longer one to read first.
  more({ setting: "review.gates.pr", value: "deep", why: "x" });
  assert.equal(field("review.gates.pr").care, "");
});

test("none is suggested where it is the default, words for true are taken with no false warning, and a wrong entry is named", () => {
  const { more, field } = project({ project: "demo", e2e: { reads: ["docs/**"] } });
  const sent = more([{ setting: "e2e.reads", value: [], why: "x" }, { setting: "review.prComment", value: "true", why: "x" }]);
  assert.equal(sent.status, 0, sent.stdout + sent.stderr);
  assert.doesNotMatch(sent.stdout, /would be refused/);
  assert.deepEqual(field("e2e.reads").recommended.value, []);
  const wrong = more({ setting: "e2e.reads", value: [1], why: "x" });
  assert.equal(wrong.status, 1);
  assert.match(wrong.stdout, /recommendation 1 \(e2e\.reads\)/);
});

test("a setting takes the control that holds what is suggested, and comes whole where none does", () => {
  const { more, field, spec, wf, send } = project({ project: "demo", board: { boardId: 18012345678 } });
  const sent = more([{ setting: "logs.ledgerKeep", value: "archive", why: "x" }, { setting: "app.runner", value: "auto", why: "x" }, { setting: "board.proof", value: "steps", why: "x" }, { setting: "decisions.merge", value: ["owner", "reviewer"], why: "x" }, { setting: "tracks.check", value: `npm test && ${"x".repeat(310)}`, why: "x" }].filter(({ setting }) => setting !== "app.runner"));
  assert.equal(sent.status, 0, sent.stdout + sent.stderr);
  assert.deepEqual(["logs.ledgerKeep", "decisions.merge", "tracks.check"].map((id) => field(id).kind), ["choice", "whole", "whole"]);
  assert.deepEqual(field("logs.ledgerKeep").options.map(({ label }) => label), ["Delete the record", "Move to a closed list"]);
  assert.equal(field("board.proof").needs, null, "one shown without the setting it needs asks for nothing that is not there");
  assert.doesNotThrow(() => RULES.settingsState(spec().questions, {}));
  assert.equal(more({ setting: "decisions", value: { naming: "owner" }, why: "x" }).status, 1, "a map and its entry are not both suggested");
  // Whole once, it stays so, for each proposal to be one to pick.
  assert.equal(more({ setting: "tracks.check", value: "npm test", why: "x" }).status, 0);
  assert.deepEqual([field("tracks.check").kind, field("tracks.check").offers.length], ["whole", 2]);
  send(take("logs.ledgerKeep", "tracks.check"));
  assert.match(wf(["config", "--from", "settings"]).stdout, /logs\.ledgerKeep: "drop" to "archive"[^]*tracks\.check: .*"npm test"/);
});

test("an entry added to a list is the only line shown as changed, and a feature turned off is said to send nothing", () => {
  const { more, field, spec } = project({ project: "demo", features: { team: "on" }, teamServer: { url: "https://a.example.com", project: "demo" }, testdata: { chunkScope: "all" } });
  const sent = more([{ setting: "branches.protected", value: ["main", "release/\\d+\\.\\d+", "production"], why: "x" }, { setting: "features.team", value: "off", why: "x" }, { setting: "testdata.chunkScope", value: "high", why: "x" }, { setting: "review.diffExclude", value: ["**"], why: "x" }]);
  assert.equal(sent.status, 0, sent.stdout + sent.stderr);
  assert.deepEqual(field("branches.protected").recommended.diff.filter((each) => /^[+-]/.test(each)), ["+ production"]);
  assert.equal(spec().questions.find((q) => q.id === "team").switch.recommended.care ?? "", "");
  assert.match(field("testdata.chunkScope").care, /turns some checking off/);
  assert.match(field("review.diffExclude").care, /merged with no review/);
});

test("a less common setting takes what its control holds, and comes whole in its place for what it does not", () => {
  const { more, field, spec, send, wf, read } = project();
  assert.deepEqual([field("branches.protected").kind, field("branches.protected").more, field("check.steps").more ?? false], ["list", true, false]);
  assert.equal(more({ setting: "branches.protected", value: ["main", "live"], why: "x" }).status, 0);
  assert.equal(field("branches.protected").kind, "list");
  // None is a value here, which an empty field cannot say, so both proposals are shown whole.
  assert.equal(more([{ setting: "branches.protected", value: [], why: "x" }, { setting: "release.tagPrefix", value: "", why: "x" }]).status, 0);
  assert.deepEqual([field("branches.protected").kind, field("branches.protected").more, field("release.tagPrefix").kind], ["whole", true, "whole"]);
  assert.equal(spec().questions.flatMap((q) => q.fields).filter((f) => f.id === "branches.protected").length, 1, "in its place, never beside it");
  send(take("branches.protected"));
  assert.equal(wf(["config", "--from", "settings", "--write"]).status, 0);
  assert.deepEqual(read().branches.protected, []);
  assert.equal(more({ setting: "docs.words.B", value: "b", why: "x" }).status, 0, "an entry of a map the page shows");
});

test("what the person gave a setting stays theirs when it comes whole, and two proposals in one reply are both ones to pick", () => {
  const { more, spec, field, wf, send, read } = project();
  assert.equal(more([{ setting: "branches.protected", value: [], why: "x" }, { setting: "branches.protected", value: ["main"], why: "x" }]).status, 0);
  assert.deepEqual(field("branches.protected").offers.map(({ value }) => value), [[], ["main"]]);
  const mine = (A, qs) => RULES.setSetting(A, qs.find((q) => q.id === "git"), qs.find((q) => q.id === "git").fields.find((f) => f.id === "branches.protected"), ["main", "live"]);
  const A = {};
  mine(A, spec().questions);
  assert.deepEqual(plain(RULES.settingsState(spec().questions, A)).wrong, []);
  send(mine);
  assert.equal(wf(["config", "--from", "settings", "--write"]).status, 0);
  assert.deepEqual(read().branches.protected, ["main", "live"]);
  // Too many for a field, or with a line break: whole, never refused.
  const long = more([{ setting: "docs.notHeld", value: Array.from({ length: 55 }, (_, i) => `docs/${i}.md`), why: "x" }]);
  assert.equal(long.status, 0, long.stdout);
  assert.equal(field("docs.notHeld").kind, "whole");
});

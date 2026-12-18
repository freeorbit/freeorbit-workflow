import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { merge } from "../lib/config/config.mjs";
import { DEFAULTS } from "../lib/config/defaults.mjs";
import { FEATURE_IDS, FEATURES, featureStates } from "../lib/features.mjs";
import { commandNeeds, refusal } from "../lib/switches.mjs";
import { CHECKS, steps } from "../lib/tracks.mjs";
import { problems } from "../lib/docs/check.mjs";
import { project as loadProject } from "../lib/config/config.mjs";
import { plan, reconcile } from "../lib/setup/ai.mjs";
import { doctorSteps } from "../lib/setup/doctor.mjs";

const KIT = fileURLToPath(new URL("../", import.meta.url));
const WF = join(KIT, "bin", "wf.mjs");
const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

/** A git project in a temp folder with a config and, when given, Claude Code settings. */
function project(config = {}, settings = null) {
  const root = mkdtempSync(join(tmpdir(), "wf-switch-"));
  roots.push(root);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow", "config.json"), JSON.stringify({ project: "demo", ...config }));
  if (settings) {
    mkdirSync(join(root, ".claude"));
    writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify(settings));
  }
  return root;
}

const allOn = () => featureStates(merge(DEFAULTS, { features: Object.fromEntries(FEATURE_IDS.map((id) => [id, "on"])) }), null);
const withOff = (...ids) => allOn().map((state) => (ids.includes(state.id) ? { ...state, on: false, why: `features.${state.id} is off` } : state));

test("each feature's commands refuse while it is off, and run while it is on", () => {
  for (const feature of FEATURES) {
    // wf view refuses only for its ask-only parts, below.
    for (const name of feature.parts.commands.filter((each) => each !== "view")) {
      assert.equal(refusal(name, [], allOn()), null, `${name} with every feature on`);
      const line = refusal(name, [], withOff(feature.id));
      assert.match(line ?? "", new RegExp(`^wf ${name}: ${feature.id} is off \\(features\\.${feature.id} is off\\), so it does nothing\\.`), name);
    }
  }
  assert.equal(refusal("doc:check", [], withOff(...FEATURE_IDS)), null, "an always-on command never refuses");
  const rows = [
    // [command and arguments, the feature off, refused]
    [["question", "inbox"], "team", true],
    [["question", "publish", "Q-01"], "team", true],
    [["question", "add", "none"], "team", false],
    [["view", "setup"], "ask", true],
    [["view", "serve"], "ask", false],
    [["view", "stop"], "ask", false],
    [["docs", "languages"], "review", true],
    [["docs", "sync"], "review", false],
  ];
  for (const [[name, ...args], off, refused] of rows) assert.equal(refusal(name, args, withOff(off)) !== null, refused, `${name} ${args.join(" ")} with ${off} off`);
});

test("a choice page needs ask pages and the feature it chooses for", () => {
  const rows = [
    // [choice, features it needs]
    ["chunk", ["ask"]],
    ["review", ["ask", "review"]],
    ["screens", ["ask", "screens"]],
    ["e2e", ["ask", "e2e"]],
    ["release", ["ask", "release"]],
  ];
  for (const [choice, needs] of rows) assert.deepEqual(commandNeeds("choose", [choice]), needs, choice);
  assert.match(refusal("choose", ["review"], withOff("review")), /review is off/);
  assert.equal(refusal("choose", ["chunk"], withOff("review")), null);
});

test("the CLI refuses before the command runs, and outside a project refuses nothing", () => {
  const root = project({ features: { release: "off" } });
  const run = spawnSync(process.execPath, [WF, "release", "next"], { cwd: root, encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /^wf release: release is off \(features\.release is off\), so it does nothing\./);
  const outside = mkdtempSync(join(tmpdir(), "wf-switch-outside-"));
  roots.push(outside);
  // Not a project, so no switch can be read: the command runs and says its own usage, and prints nothing of git's
  // asking whether it is in one (GIT_CEILING_DIRECTORIES keeps git from finding a repository above the temp folder).
  const loose = spawnSync(process.execPath, [WF, "release"], { cwd: outside, encoding: "utf8", env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() } });
  assert.match(loose.stdout, /^Usage: wf release /);
  assert.equal(loose.stderr, "");
  assert.equal(loose.status, 2);
});

test("a feature's track gates skip while it is off, and every other gate still runs", () => {
  const root = project();
  const config = merge(DEFAULTS, {});
  // The always-on gates' own commands are stubbed: the test asks only which gates skip.
  const io = { wf: () => ({ status: 0, stdout: "" }), sh: () => ({ status: 0, stdout: "" }), branch: () => "app/x", head: () => "abc" };
  const gates = (featuresOn) => Object.fromEntries(steps(root, config, "chunk", "done", "CH-01", { ...io, featuresOn }).filter((item) => Array.isArray(item)).map(([label, run]) => [label, run]));
  const skippedWith = (on) => Object.entries(gates(on)).filter(([, run]) => run().note?.endsWith(" is off")).map(([label]) => label).sort();
  const featureGates = ["reviewed", "checksProven", "screenGate", "modelMatches"].map((gate) => CHECKS[gate][0]).sort();
  assert.deepEqual(skippedWith(new Set()), featureGates, "all off: exactly the four feature gates skip");
  assert.deepEqual(skippedWith(new Set(FEATURE_IDS)), [], "all on: none skips");
  // A question about an off feature goes too.
  const asks = (on) => steps(root, config, "chunk", "done", "CH-01", { featuresOn: on }).filter((item) => typeof item === "string");
  assert.ok(asks(new Set(FEATURE_IDS)).some((line) => line.includes("the screen review")));
  assert.ok(!asks(new Set()).some((line) => line.includes("the screen review") || line.includes("`wf testdata")));
});

test("ai:sync leaves out an off feature's agents and Codex stubs, denies its skills in Claude Code, and lifts the denial once it is on", async () => {
  const settings = { enabledPlugins: { "wf@freeorbit-workflow": true } };
  const root = project({ features: { review: "off" }, ai: { tools: ["claude", "opencode", "codex"] } }, settings);
  writeFileSync(join(root, "opencode.json"), "{}");
  const planned = await plan(root, KIT);
  assert.ok(!planned.agents.has("code-reviewer.md"), "the off feature's agent is not written");
  assert.ok(!planned.stubs.has("code-review-ledger"), "nor its Codex stub");
  assert.ok(planned.stubs.has("commit"), "an always-on skill keeps its stub");
  assert.ok(!planned.commands.has("board-feedback.md"), "nor the slash command of an off feature's skill");
  assert.ok(planned.commands.has("workflow-init.md"), "an always-on one keeps its slash command");
  // The board is off too, as its boardId is empty.
  // With one plugin, every off feature's skill is denied: the board, the screen check (no screens.scope), review, and
  // the web stack's, since app.kind is tauri by default.
  assert.deepEqual([...planned.skillDeny].sort(), ["Skill(wf:board-feedback)", "Skill(wf:code-review-ledger)", "Skill(wf:screen-review)", "Skill(wf:web-app-testing)"]);
  await reconcile(root, { write: true, kitRoot: KIT, tools: ["claude", "opencode", "codex"] });
  const deny = () => JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8")).permissions.deny;
  assert.ok(deny().includes("Skill(wf:code-review-ledger)"));
  // OpenCode reads a skills folder whole, so the same skills are denied there by id, which hides them from the model.
  const ocDenied = () => (JSON.parse(readFileSync(join(root, "opencode.json"), "utf8")).permissions ?? []).filter((rule) => rule.action === "skill" && rule.effect === "deny").map((rule) => rule.resource);
  assert.deepEqual(ocDenied().sort(), ["board-feedback", "code-review-ledger", "screen-review", "web-app-testing"]);
  // A rule of the project's own in OpenCode.
  const oc = JSON.parse(readFileSync(join(root, "opencode.json"), "utf8"));
  writeFileSync(join(root, "opencode.json"), JSON.stringify({ ...oc, permissions: [...oc.permissions, { action: "skill", resource: "commit", effect: "deny" }] }));
  // A deny rule of the project's own, which ai:sync never takes out.
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify({ ...settings, permissions: { deny: [...deny(), "Skill(mine)"] } }));
  writeFileSync(join(root, ".workflow", "config.json"), JSON.stringify({ project: "demo", ai: { tools: ["claude", "opencode", "codex"] } }));
  await reconcile(root, { write: true, kitRoot: KIT, tools: ["claude", "opencode", "codex"] });
  assert.ok(!deny().includes("Skill(wf:code-review-ledger)"), "on again, the denial is lifted");
  assert.ok(deny().includes("Skill(wf:board-feedback)"), "while the board stays off");
  assert.ok(deny().includes("Skill(mine)"), "the project's own rule stays");
  assert.ok(!ocDenied().includes("code-review-ledger"), "lifted in OpenCode too");
  assert.ok(ocDenied().includes("commit"), "and the project's own OpenCode rule stays");
  assert.deepEqual((await reconcile(root, { kitRoot: KIT, tools: ["claude", "opencode", "codex"] })).problems, []);
});

test("every skill of a switchable feature checks its switch first", () => {
  // A skill is in plugins/<part>/skills/ or, once its feature has moved, features/<id>/skills/.
  const skillFile = (skill) => ["plugins", "features"].flatMap((top) => readdirSync(join(KIT, top)).map((part) => join(KIT, top, part, "skills", skill, "SKILL.md"))).find((file) => existsSync(file));
  for (const feature of FEATURES) {
    for (const skill of feature.parts.skills) {
      const text = readFileSync(skillFile(skill), "utf8");
      // The first line of the body, after the frontmatter and the title.
      const body = text.split(/^---$/m)[2].split("\n").filter((line) => line.trim() && !line.startsWith("# "));
      assert.match(body[0], new RegExp(`^\\*\\*First, check the switch:\\*\\* run \`npx wf features check ${feature.id}\`\\. If it exits 1`), skill);
    }
  }
});

test("the doctor warns of a feature turned off with items still open", () => {
  const root = project();
  mkdirSync(join(root, ".cache", "view", "ask", "pick-a-colour"), { recursive: true });
  writeFileSync(join(root, ".cache", "view", "ask", "pick-a-colour", "spec.json"), JSON.stringify({ id: "pick-a-colour", title: "Colour", questions: [{ id: "q1", type: "text", title: "Which colour?" }] }));
  const config = merge(DEFAULTS, { features: { ask: "off" } });
  const step = doctorSteps(root, { config }).find(([label]) => label === "a feature turned off leaves nothing open")[1]();
  assert.equal(step.status, "WARN");
  assert.match(step.note, /^ask is off with 1 unanswered ask page: pick-a-colour; settle them/);
  assert.equal(doctorSteps(root, { config: merge(DEFAULTS, {}) }).find(([label]) => label === "a feature turned off leaves nothing open")[1]().status, "OK");
});

test("a project's own skill deny rule stays, even one shaped like a kit skill's", async () => {
  const settings = { enabledPlugins: { "wf@freeorbit-workflow": true }, permissions: { deny: ["Skill(wf:release)"] } };
  const root = project({ features: { board: "on", release: "off" } }, settings);
  await reconcile(root, { write: true, kitRoot: KIT, tools: ["claude"] });
  const deny = () => JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8")).permissions.deny;
  // The rule was the project's before release went off, so ai:sync never records it as its own.
  const record = join(root, ".workflow", "denied-skills.json");
  assert.ok(!existsSync(record) || !JSON.parse(readFileSync(record, "utf8")).rules.includes("Skill(wf:release)"));
  writeFileSync(join(root, ".workflow", "config.json"), JSON.stringify({ project: "demo", features: { board: "on" } }));
  await reconcile(root, { write: true, kitRoot: KIT, tools: ["claude"] });
  assert.ok(deny().includes("Skill(wf:release)"), "release on again, and the project's rule stays");
});

test("with the switches unreadable, ai:sync stops rather than lift a denial, and wf board still refuses", async () => {
  const root = project({ features: { board: "off" }, board: { boardId: "42" } }, { enabledPlugins: { "wf@freeorbit-workflow": true } });
  writeFileSync(join(root, ".claude", "settings.json"), "{ not json");
  const board = spawnSync(process.execPath, [WF, "board", "sync"], { cwd: root, encoding: "utf8" });
  assert.equal(board.status, 1);
  assert.match(board.stdout, /board is off/);
  writeFileSync(join(root, ".workflow", "config.json"), JSON.stringify({ project: "demo", features: { board: "Off" } }));
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify({ enabledPlugins: { "wf@freeorbit-workflow": true }, permissions: { deny: ["Skill(wf:board-feedback)"] } }));
  await assert.rejects(() => reconcile(root, { write: true, kitRoot: KIT, tools: ["claude"] }), /features\.board is auto, on, off/);
  assert.ok(JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8")).permissions.deny.includes("Skill(wf:board-feedback)"));
});

test("the doctor lists only ask pages by their ID, and none through a link out of the project", () => {
  const root = project();
  const outside = mkdtempSync(join(tmpdir(), "wf-switch-away-"));
  roots.push(outside);
  mkdirSync(join(outside, "not-ours"), { recursive: true });
  mkdirSync(join(root, ".cache", "view"), { recursive: true });
  symlinkSync(outside, join(root, ".cache", "view", "ask"));
  const config = merge(DEFAULTS, { features: { ask: "off" } });
  assert.equal(doctorSteps(root, { config }).find(([label]) => label === "a feature turned off leaves nothing open")[1]().status, "OK");
  rmSync(join(root, ".cache", "view", "ask"));
  // Not a page ID: a space and capitals, which Windows allows in a folder name, unlike a control character.
  mkdirSync(join(root, ".cache", "view", "ask", "Bad Name"), { recursive: true });
  assert.equal(doctorSteps(root, { config }).find(([label]) => label === "a feature turned off leaves nothing open")[1]().status, "OK");
});

test("doc:check holds an off feature's settings to nothing", async () => {
  for (const [what, features, flagged] of [["board on", {}, true], ["board off", { board: "off" }, false]]) {
    const root = project({ features, board: { boardId: "42", tokenEnv: "not a name" } });
    const found = (await problems(loadProject(root))).filter((line) => line.includes("board.tokenEnv"));
    assert.equal(found.length > 0, flagged, what);
  }
});

test("auto follows the one wf plugin, and wf turned off says so rather than naming a 1.x plugin", () => {
  const review = (plugins) => featureStates(merge(DEFAULTS, {}), plugins).find((state) => state.id === "review");
  assert.deepEqual([review(["wf"]).on, review(["wf"]).why], [true, "the wf plugin is enabled"]);
  assert.deepEqual([review([]).on, review([]).why], [false, "the wf plugin is off in .claude/settings.json"]);
  assert.deepEqual([review(["core"]).on, review(["core"]).why], [false, "no review plugin is enabled"], "a project not yet moved keeps its 1.x reading");
});

test("the doctor wants the wf plugin on, and names 1.x keys in either settings file", () => {
  const step = (settings, local) => {
    const root = project({}, settings);
    if (local) writeFileSync(join(root, ".claude", "settings.local.json"), JSON.stringify(local));
    return doctorSteps(root, { config: merge(DEFAULTS, {}) }).find(([label]) => label === "Claude Code loads the kit's plugin at the same tag")[1]();
  };
  const rows = [
    // [what it shows, settings, local settings, failing with]
    ["the 1.x keys in the project's settings", { enabledPlugins: { "core@freeorbit-workflow": true } }, null, /names the 1\.x kit plugins; install wf@freeorbit-workflow, then npx wf ai:sync/],
    ["a 1.x key left in local settings", { enabledPlugins: { "wf@freeorbit-workflow": true } }, { enabledPlugins: { "e2e@freeorbit-workflow": true } }, /settings\.local\.json names the 1\.x kit plugins/],
    ["wf not on", { enabledPlugins: { "wf@freeorbit-workflow": false } }, null, /does not turn on wf@freeorbit-workflow/],
  ];
  for (const [what, settings, local, failing] of rows) {
    const result = step(settings, local);
    assert.equal(result.status, "FAIL", what);
    assert.match(result.note, failing, what);
  }
});

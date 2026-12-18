import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { ALWAYS_ON, checkFeature, FEATURE_IDS, FEATURES, featureOf, featureStates, featuresReport, hook, HOOKS, hooks, names, requireProblems } from "../../index.mjs";
import { merge, unknownKeys, valueProblems } from "../lib/config.mjs";
import { DEFAULTS } from "../lib/defaults.mjs";
import { KIT_DOCS, kitDocs, shipped as shippedDocs } from "../../docs/lib/sync/sync.mjs";
import { doctorSteps } from "../../setup/lib/doctor.mjs";
import { CHECKS, GATE_OWNERS } from "../../tracks/lib/tracks.mjs";
import { teamFor } from "../../team/lib/client.mjs";
import { keepsBuilt } from "../../screens/lib/built.mjs";
import { githubFiles } from "../../git/lib/github.mjs";

const KIT = fileURLToPath(new URL("../../../", import.meta.url));
const WF = join(KIT, "bin", "wf.mjs");
const folders = (dir) => readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

/** What the kit ships, by kind of part, read from where each lives. */
function shipped() {
  // Skills and agents in each features/<id>/, and the commands in its commands.mjs.
  const ids = folders(join(KIT, "features"));
  const parts = ids.map((id) => join(KIT, "features", id));
  const inFeatures = (kind, pick) => parts.flatMap((dir) => {
    try {
      return pick(readdirSync(join(dir, kind), { withFileTypes: true }));
    } catch {
      return [];
    }
  });
  const named = (text) => [...text.matchAll(/^ {2}(?:async )?"?([a-z:]+)"?\(/gm)].map((match) => match[1]);
  const commands = ids.flatMap((id) => (existsSync(join(KIT, "features", id, "commands.mjs")) ? named(readFileSync(join(KIT, "features", id, "commands.mjs"), "utf8")) : []));
  return {
    commands,
    skills: inFeatures("skills", (entries) => entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)),
    agents: inFeatures("agents", (entries) => entries.filter((entry) => entry.name.endsWith(".md")).map((entry) => entry.name.slice(0, -3))),
    docs: [...kitDocs(), ...["languages", "data-engines"].flatMap((folder) => shippedDocs(KIT_DOCS, folder).map((name) => `${folder}/${name}`))],
    gates: Object.keys(CHECKS),
    config: Object.keys(DEFAULTS),
  };
}

test("every command, skill, agent, kit doc, gate, and config key the kit ships belongs to one feature, or is always on", () => {
  for (const [kind, kitHas] of Object.entries(shipped())) {
    assert.ok(kitHas.length, `the kit ships some ${kind}`);
    const owns = (list, name) => list.some((entry) => names(entry, name));
    const owners = (name) => [...FEATURES.filter((feature) => owns(feature.parts[kind], name)).map((feature) => feature.id), ...(owns(ALWAYS_ON[kind], name) ? ["always on"] : [])];
    for (const name of kitHas) assert.equal(owners(name).length, 1, `${kind} ${name} belongs to ${owners(name).join(" and ") || "nothing"}`);
    // A part named that the kit no longer ships would leave the registry claiming what is not there.
    const listed = [...FEATURES.flatMap((feature) => feature.parts[kind]), ...ALWAYS_ON[kind]];
    for (const entry of listed) assert.ok(kitHas.some((name) => names(entry, name)), `${kind} ${entry} is in the registry but the kit has none`);
  }
});

test("each feature requires only features the registry has, never itself, and no requires edge loops", () => {
  for (const feature of FEATURES) {
    for (const need of feature.requires) {
      assert.ok(featureOf(need), `${feature.id} requires ${need}, which is no feature`);
      assert.notEqual(need, feature.id);
    }
  }
  const visit = (id, path) => {
    assert.ok(!path.includes(id), `requires loop: ${[...path, id].join(" > ")}`);
    for (const need of featureOf(id).requires) visit(need, [...path, id]);
  };
  for (const id of FEATURE_IDS) visit(id, []);
  assert.deepEqual(Object.keys(DEFAULTS.features), FEATURE_IDS, "the defaults hold a switch for each feature, in the registry's order");
});

test("a switch decides, and auto follows the plugins enabled or the feature's setting", () => {
  const config = (features = {}, more = {}) => merge(DEFAULTS, { ...more, features });
  const state = (states, id) => states.find((each) => each.id === id);
  const rows = [
    // [what it shows, config, plugins enabled, feature, on, why]
    ["auto with its plugin enabled is on", config(), ["core", "review"], "review", true, /the review plugin is enabled/],
    ["auto without its plugin is off", config(), ["core"], "review", false, /no review plugin is enabled/],
    ["auto with no kit plugin named is on, as Claude Code loads them all", config(), null, "release", true, /names no kit plugin/],
    ["auto for the app is on with either stack plugin", config(), ["core", "stack-web"], "app", true, /stack-web plugin/],
    ["auto for the board follows board.boardId, not plugins", config(), null, "board", false, /board\.boardId is empty/],
    ["auto for the board is on once board.boardId is set", config({}, { board: { boardId: "123" } }), ["core"], "board", true, /board\.boardId is set/],
    ["auto for the team server follows teamServer.url", config({}, { teamServer: { url: "https://team.example.test" } }), [], "team", true, /teamServer\.url is set/],
    ["on is on without its plugin", config({ review: "on" }), ["core"], "review", true, /features\.review is on/],
    ["off is off with its plugin", config({ review: "off" }), ["core", "review"], "review", false, /features\.review is off/],
  ];
  for (const [what, cfg, plugins, id, on, why] of rows) {
    const found = state(featureStates(cfg, plugins), id);
    assert.equal(found.on, on, what);
    assert.match(found.why, why, what);
  }
});

test("a feature on without one it requires is a problem that says what to do, and the report shows it", () => {
  const states = featureStates(merge(DEFAULTS, { features: { e2e: "on", app: "off" } }), ["core", "review", "testdata"]);
  const problems = requireProblems(states);
  assert.deepEqual(problems, ["e2e is on but needs app, which is off; turn app on, or e2e off, in features"]);
  const report = featuresReport(states);
  assert.match(report.join("\n"), /^off\s+app\s+features\.app is off$/m);
  assert.equal(report.at(-1), `FAIL ${problems[0]}`);
  assert.deepEqual(requireProblems(featureStates(merge(DEFAULTS, {}), null)), [], "the defaults, with every plugin, need nothing more");
});

test("checking one feature says on, off with what to do, or no such feature, by its exit code", () => {
  const states = featureStates(merge(DEFAULTS, { features: { release: "off" } }), null);
  assert.deepEqual(checkFeature(states, "review"), { code: 0, line: "review is on: .claude/settings.json names no kit plugin, which loads them all" });
  const off = checkFeature(states, "release");
  assert.equal(off.code, 1);
  assert.match(off.line, /^release is off: features\.release is off\. Skip this step/);
  assert.equal(checkFeature(states, "nope").code, 2);
  // A skill from before ask pages were always on still checks ask, and goes on.
  assert.deepEqual(checkFeature(states, "ask"), { code: 0, line: "ask is always on: it is no longer a feature to switch" });
});

test("a switch is auto, on, or off, and a feature the kit does not know is an unknown key", () => {
  const problems = valueProblems(merge(DEFAULTS, { features: { review: true } }));
  assert.ok(problems.includes("features.review is auto, on, off, not true"), problems.join("\n"));
  assert.deepEqual(unknownKeys({ features: { reviews: "off" } }), ["features.reviews"]);
  assert.deepEqual(valueProblems(merge(DEFAULTS, { features: { review: "off" } })).filter((line) => line.startsWith("features")), []);
});

/** A project in a temp folder, with its config and Claude Code settings. */
function project(config, settings) {
  const root = mkdtempSync(join(tmpdir(), "wf-features-"));
  roots.push(root);
  execFileSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow", "config.json"), JSON.stringify({ project: "demo", ...config }));
  if (settings) {
    mkdirSync(join(root, ".claude"));
    writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify(settings));
  }
  return root;
}

test("the doctor fails a feature left on without one it requires, and names what is off", () => {
  const step = (root, config) => doctorSteps(root, { config: merge(DEFAULTS, config) }).find(([label]) => label.startsWith("every feature that is on"))[1]();
  const failed = step(project({}, { enabledPlugins: { "core@freeorbit-workflow": true } }), { features: { e2e: "on" } });
  assert.equal(failed.status, "FAIL");
  assert.match(failed.note, /^e2e is on but needs testdata/);
  const fine = step(project({}, { enabledPlugins: { "core@freeorbit-workflow": true, "release@freeorbit-workflow": true } }), {});
  assert.equal(fine.status, "OK");
  assert.equal(fine.note, "off: review, testdata, design, screens, app, e2e, team, board");
});

test("wf features prints each feature, check's exit code reaches the shell, and a config it cannot read is 2, never off", () => {
  const root = project({ features: { release: "off" } }, { enabledPlugins: { "core@freeorbit-workflow": true, "release@freeorbit-workflow": true } });
  const wf = (cwd, ...args) => spawnSync(process.execPath, [WF, ...args], { cwd, encoding: "utf8" });
  const all = wf(root, "features");
  assert.equal(all.status, 0);
  assert.match(all.stdout, /^off\s+release\s+features\.release is off$/m);
  assert.equal(wf(root, "features", "check", "release").status, 1);
  assert.equal(wf(root, "features", "list").status, 2);
  const broken = project({ features: { review: "maybe" } }, null);
  const unreadable = wf(broken, "features", "check", "review");
  assert.equal(unreadable.status, 2);
  assert.match(unreadable.stdout, /^wf features: .*features\.review is auto, on, off, not "maybe"/m);
});

test("team or board switched off sends nothing to its host, whatever its address says", () => {
  const withBoth = (features) => merge(DEFAULTS, { features, teamServer: { url: "https://asks.example.test", project: "demo" }, board: { boardId: "42" } });
  const env = { WF_TEAM_TOKEN: "t".repeat(40) };
  const boardSync = (config) => {
    const root = mkdtempSync(join(tmpdir(), "wf-features-gh-"));
    roots.push(root);
    return githubFiles(root, config).find(([file]) => file.endsWith("board-sync.yml"))[1];
  };
  const rows = [
    // [what it shows, features, a team server, built screens kept, the board-sync workflow wanted]
    ["auto with both set sends to both", {}, true, true, true],
    ["team off keeps ask pages on the machine", { team: "off" }, false, true, true],
    ["board off keeps no built screens and wants no board-sync workflow", { board: "off" }, true, false, false],
  ];
  for (const [what, features, team, kept, sync] of rows) {
    const config = withBoth(features);
    assert.equal(teamFor(config, env) !== null, team, `${what}: team server`);
    assert.equal(keepsBuilt(config), kept, `${what}: built screens`);
    assert.equal(boardSync(config), sync, `${what}: board-sync workflow`);
  }
  const root = project({ features: { board: "off" }, board: { boardId: "42" } }, null);
  const refused = spawnSync(process.execPath, [WF, "board", "sync"], { cwd: root, encoding: "utf8" });
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /^wf board: board is off \(features\.board is off\), so it does nothing\./);
});

test("every switch check in the kit's code names a feature there is, so none can be off for good", () => {
  // A check of an id that is no feature, such as ask once it was always on, is never on, and skips its work for good.
  const kit = fileURLToPath(new URL("../../..", import.meta.url));
  const files = execFileSync("git", ["ls-files", "bin", "features", "shared"], { cwd: kit, encoding: "utf8" }).split("\n").filter((file) => /\.m?js$/.test(file) && !file.includes("/test/"));
  const checks = [/featuresOn\([^)]*\)\.has\("([^"]+)"\)/g, /\bon\.has\("([^"]+)"\)/g, /switchedOff\([^;]*?,\s*"([^"]+)"\s*\)/g];
  const named = files.flatMap((file) => {
    const text = readFileSync(join(kit, file), "utf8");
    return checks.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => [file, match[1]]));
  });
  assert.ok(named.length > 5, "the patterns still find the kit's checks");
  assert.deepEqual(named.filter(([, id]) => !FEATURE_IDS.includes(id)), []);
});

test("the doctor's ask-pages server check runs, now ask pages are always on", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-doctor-view-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  const config = merge(DEFAULTS, { ai: { tools: ["claude"] } });
  const [, run] = doctorSteps(root, { config }).find(([label]) => label === "the ask-pages server takes ask pages' answers");
  const step = run();
  assert.notEqual(step.status, "SKIP", step.note);
  assert.doesNotMatch(step.note ?? "", /ask is off/);
  rmSync(root, { recursive: true, force: true });
});

test("a feature's hook file is loaded by its name while the feature is on, exporting only the names HOOKS gives it", () => {
  const all = new Set(FEATURE_IDS);
  assert.equal(typeof hook("review", "gates", all).gates.reviewed[1], "function");
  assert.equal(hook("review", "gates", new Set()), null, "a feature that is off is skipped where it is called");
  assert.throws(() => hook("app", "doctor", all), /features\/app\/doctor\.mjs is missing, though app is on/, "a feature on without its file is the kit's error");
  assert.throws(() => hook("../config", "commands", all), /no hook/, "only a feature the registry has");
  assert.throws(() => hook("review", "../index", all), /no hook/, "only a hook HOOKS names");
  assert.deepEqual(hooks("docchecks", new Set(["board", "testdata", "design", "app"])).map((feature) => feature.id), ["testdata", "design", "board"]);
  assert.deepEqual(hooks("docchecks", new Set()), []);
  // Each file at a feature's root is its commands, its choice point, or a hook; each hook loads, and exports only its names.
  for (const id of FEATURE_IDS) {
    for (const file of readdirSync(join(KIT, "features", id)).filter((name) => name.endsWith(".mjs"))) {
      const name = file.slice(0, -4);
      if (name === "commands" || name === "choose") continue;
      assert.ok(Object.hasOwn(HOOKS, name), `features/${id}/${file} is a hook HOOKS does not name`);
      const exported = Object.keys(hook(id, name, all));
      assert.ok(exported.length, `features/${id}/${file} exports nothing`);
      assert.deepEqual(exported.filter((each) => !HOOKS[name].includes(each)), [], `features/${id}/${file} exports what its callers never read`);
    }
  }
  // Each feature's gates are its own: named in its feature.json, and owned by it in the tracks.
  for (const [gate, owner] of Object.entries(GATE_OWNERS)) assert.ok(featureOf(owner).parts.gates.includes(gate), `${owner}'s gates.mjs has ${gate}, which its feature.json does not list`);
});


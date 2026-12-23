import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { merge } from "../lib/config.mjs";
import { DEFAULTS } from "../lib/defaults.mjs";
import { FEATURE_IDS, featureStates } from "../../index.mjs";
import { chosenSwitches, featuresSpec, planSwitches, switchEdits } from "../lib/featurespage.mjs";
import { RULES } from "../../ask/lib/rules.mjs";
import { normalize } from "../../ask/lib/spec.mjs";
import { adviceProblems, groupingAdvice, lengthProblems } from "../../ask/lib/advice.mjs";

const WF = fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url));
const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

test("the page is one grid, a row per feature, each set to its switch as it is now", () => {
  const config = merge(DEFAULTS, { features: { release: "off" } });
  const spec = featuresSpec(featureStates(config, null));
  assert.equal(spec.questions.length, 1);
  const [grid] = spec.questions;
  assert.equal(grid.type, "grid");
  assert.equal(spec.local, true, "never published to a team server, where any member could answer it");
  assert.deepEqual(grid.rows.map((row) => row.id), FEATURE_IDS);
  assert.deepEqual(grid.options.map((option) => option.id), ["auto", "on", "off"]);
  assert.equal(grid.recommended.release, "off");
  assert.equal(grid.recommended.review, "auto");
  assert.match(grid.rows.find((row) => row.id === "release").label, /^release, off now$/);
  // The ask pages take it as it is: no problem, and no advice about lengths, advised parts, or grouping.
  const { spec: page, problems } = normalize(spec);
  assert.deepEqual(problems, []);
  assert.deepEqual([...lengthProblems(page.questions), ...adviceProblems(page.questions), ...groupingAdvice(page)], []);
});

test("the picks become switches, a feature left unpicked keeps its own, and a pick that leaves a need off stops the write", () => {
  const config = merge(DEFAULTS, { features: { release: "off" } });
  const answers = { answers: { switches: { rows: { review: "off", design: "on", e2e: "nonsense" } } } };
  const switches = chosenSwitches(answers, config);
  assert.equal(switches.review, "off");
  assert.equal(switches.design, "on");
  assert.equal(switches.release, "off", "unpicked keeps its switch");
  assert.equal(switches.e2e, "auto", "a value that is no switch is not taken");
  const { changes, problems } = planSwitches(config, null, switches);
  assert.deepEqual(changes, ["review: auto to off, on to off", "design: auto to on, on to on"]);
  // The sentence is requireProblems' own, tested where it lives; here only that the pick is stopped.
  assert.ok(problems.length && problems.every((line) => line.startsWith("e2e is on but needs review")));
  assert.deepEqual(planSwitches(config, null, { ...switches, review: "auto" }).problems, []);
});

test("only the switches that move are edits, so the config writer leaves every other setting as it is", () => {
  const config = merge(DEFAULTS, { features: { release: "off", team: "on" } });
  assert.deepEqual(switchEdits(config, { ...config.features, design: "off", release: "auto" }), [{ path: "features.design", value: "off" }, { path: "features.release", value: "auto" }]);
});

test("wf features --ask prints the page, and --from applies its answers, refusing a pick that leaves a need off", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-features-page-"));
  roots.push(root);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow", "config.json"), JSON.stringify({ project: "demo", features: { release: "off" } }));
  const wf = (...args) => spawnSync(process.execPath, [WF, ...args], { cwd: root, encoding: "utf8" });
  // The page as wf ask page keeps it, with the hash its answers name.
  const { spec } = normalize(JSON.parse(wf("features", "--ask").stdout));
  mkdirSync(join(root, ".cache", "view", "ask", "features"), { recursive: true });
  writeFileSync(join(root, ".cache", "view", "ask", "features", "spec.json"), JSON.stringify(spec));
  assert.equal(wf("features", "--from", "features").status, 2, "no answers yet");
  const answers = (rows, hash = spec.hash) => {
    mkdirSync(join(root, ".cache", "view", "answers"), { recursive: true });
    writeFileSync(join(root, ".cache", "view", "answers", "features.json"), JSON.stringify({ hash, answers: { [spec.questions[0].id]: { rows } } }));
  };
  answers({ design: "off" }, "an-older-page");
  const stale = wf("features", "--from", "features", "--write");
  assert.equal(stale.status, 2, "answers to an older round are never applied");
  assert.match(stale.stdout, /answer the page as it is now/);
  assert.equal(wf("features", "--from", "../../elsewhere").status, 2, "the id is a page id, never a path");
  answers({ review: "off" });
  const refused = wf("features", "--from", "features", "--write");
  assert.equal(refused.status, 1);
  assert.deepEqual(JSON.parse(readFileSync(join(root, ".workflow", "config.json"), "utf8")).features, { release: "off" }, "nothing written");
  answers({ design: "off" });
  const dry = wf("features", "--from", "features");
  assert.equal(dry.status, 0);
  assert.match(dry.stdout, /^design: auto to off, on to off$/m);
  assert.match(dry.stdout, /A dry run/);
  const applied = wf("features", "--from", "features", "--write");
  assert.equal(applied.status, 0, applied.stdout + applied.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(root, ".workflow", "config.json"), "utf8")).features, { design: "off", release: "off" });
  // What only the new switch can do: ai:sync denies design's skill, and the docs drop design's lines.
  const deny = JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8")).permissions.deny;
  assert.ok(deny.includes("Skill(wf:design-frames)"), deny.join("\n"));
  assert.doesNotMatch(readFileSync(join(root, "AGENTS.md"), "utf8"), /npx wf design annotate/);
  // Run again, it changes nothing in the config, and syncs anyway, so a sync a failure stopped can be finished.
  const again = wf("features", "--from", "features", "--write");
  assert.equal(again.status, 0);
  assert.match(again.stdout, /synced to it anyway/);
  assert.equal(wf("features", "--from", "features", "--force").status, 2, "a word it does not take says how to use it");
});

/** The kit installed and locked at a commit, which a generated workflow installs it at. */
function pinKit(root) {
  writeFileSync(join(root, "package.json"), JSON.stringify({ devDependencies: { "freeorbit-workflow": "github:freeorbit/freeorbit-workflow#v2.27.0" } }));
  writeFileSync(join(root, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: { "node_modules/freeorbit-workflow": { version: "2.27.0", resolved: `git+ssh://git@github.com/freeorbit/freeorbit-workflow.git#${"a".repeat(40)}` } } }));
  mkdirSync(join(root, "node_modules", "freeorbit-workflow"), { recursive: true });
  writeFileSync(join(root, "node_modules", "freeorbit-workflow", "package.json"), JSON.stringify({ version: "2.27.0" }));
}

/** A git project with this config, its features page built and answered with `rows`, and wf run in it. */
function answered(config, rows) {
  const root = mkdtempSync(join(tmpdir(), "wf-features-page-"));
  roots.push(root);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  mkdirSync(join(root, ".workflow"));
  const write = (value) => writeFileSync(join(root, ".workflow", "config.json"), JSON.stringify(value));
  write(config);
  const wf = (...args) => spawnSync(process.execPath, [WF, ...args], { cwd: root, encoding: "utf8" });
  const { spec } = normalize(JSON.parse(wf("features", "--ask").stdout));
  mkdirSync(join(root, ".cache", "view", "ask", "features"), { recursive: true });
  writeFileSync(join(root, ".cache", "view", "ask", "features", "spec.json"), JSON.stringify(spec));
  mkdirSync(join(root, ".cache", "view", "answers"), { recursive: true });
  // A sent page names every row, the ones left as they were too.
  const all = { ...spec.questions[0].recommended, ...rows };
  writeFileSync(join(root, ".cache", "view", "answers", "features.json"), JSON.stringify({ hash: spec.hash, answers: { [spec.questions[0].id]: { rows: all } } }));
  return { root, wf, write, features: () => JSON.parse(readFileSync(join(root, ".workflow", "config.json"), "utf8")).features };
}

test("each features page asks a new question, so a page built again never starts from picks sent before a hand edit", () => {
  const { wf } = answered({ project: "demo" }, {});
  const ask = () => normalize(JSON.parse(wf("features", "--ask").stdout));
  const [one, two] = [ask(), ask()];
  assert.deepEqual([...one.problems, ...two.problems], []);
  assert.notEqual(one.spec.hash, two.spec.hash, "answers to the first are not the second's");
  const sent = { [one.spec.questions[0].id]: { rows: { design: "off" } } };
  assert.deepEqual({ ...RULES.carry(sent, two.spec.questions) }, {}, "nor are they carried to it");
  assert.equal(chosenSwitches(sent, { features: {} }).design, "off", "and they are read from the page they were sent on");
});

test("a switch changed in the config after the page was built is kept, and said, when the page left it alone", () => {
  const { wf, write, features } = answered({ project: "demo" }, { release: "off" });
  write({ project: "demo", features: { design: "off" } });
  const dry = wf("features", "--from", "features");
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^design: kept off, as the config has it now; the page was built with auto$/m);
  assert.doesNotMatch(dry.stdout, /design: off to auto/);
  assert.equal(wf("features", "--from", "features", "--write").status, 0);
  assert.deepEqual(features(), { design: "off", release: "off" });
});

test("a switch changed both in the config and on the page stops the write, naming both", () => {
  const { wf, write, features } = answered({ project: "demo", features: { design: "off" } }, { design: "on" });
  write({ project: "demo" });
  const found = wf("features", "--from", "features", "--write");
  assert.equal(found.status, 2, found.stdout + found.stderr);
  assert.match(found.stdout, /design: the page picks on, but the config changed from off to auto after the page was built/);
  assert.equal(features(), undefined, "nothing written");
  // The same change made in both places is no clash.
  write({ project: "demo", features: { design: "on" } });
  assert.equal(wf("features", "--from", "features").status, 0);
});

test("--write brings the GitHub files in step too, and says when the ruleset no longer fits", () => {
  const { root, wf } = answered({ project: "demo", github: { public: true }, review: { gates: { pr: "light" } } }, { review: "off", e2e: "off" });
  pinKit(root);
  const synced = wf("github", "sync");
  assert.equal(synced.status, 0, synced.stderr);
  const workflow = join(root, ".github", "workflows", "review.yml");
  assert.ok(existsSync(workflow));
  const applied = wf("features", "--from", "features", "--write");
  assert.equal(applied.status, 0, applied.stdout + applied.stderr);
  assert.ok(!existsSync(workflow), "review's workflow goes with review");
  assert.equal(wf("github", "check").status, 0);
  assert.match(applied.stdout, /Docs, agent files, and GitHub files are in step/);
  assert.match(applied.stdout, /wf github ruleset/, "a ruleset applied before still requires the check that went");
  assert.match(applied.stdout, /wf doc:check/);
});

test("the ruleset is spoken of when a feature with a required check was turned off by hand after the page was built", () => {
  const config = { project: "demo", github: { public: true }, review: { gates: { pr: "light" } } };
  const { wf, write } = answered(config, { release: "off" });
  write({ ...config, features: { review: "off", e2e: "off" } });
  const applied = wf("features", "--from", "features", "--write");
  assert.equal(applied.status, 0, applied.stdout + applied.stderr);
  assert.match(applied.stdout, /^review: kept off/m);
  assert.match(applied.stdout, /wf github ruleset/);
});

test("an action the project's own workflow names by a tag is said, and does not fail the switch", () => {
  const { root, wf } = answered({ project: "demo" }, { release: "off" });
  mkdirSync(join(root, ".github", "workflows"), { recursive: true });
  writeFileSync(join(root, ".github", "workflows", "ci.yml"), "jobs:\n  test:\n    steps:\n      - uses: actions/checkout@v4\n");
  const applied = wf("features", "--from", "features", "--write");
  assert.equal(applied.status, 0, applied.stdout + applied.stderr);
  assert.match(applied.stdout, /ci\.yml:4: actions\/checkout@v4 is not pinned/);
  assert.match(applied.stdout, /are in step/);
});

test("a feature turned on from the page is offered its starter files, by a command that makes them", () => {
  const { root, wf } = answered({ project: "demo", areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], features: { design: "off" } }, { design: "auto" });
  const applied = wf("features", "--from", "features", "--write");
  assert.equal(applied.status, 0, applied.stdout + applied.stderr);
  const [, command] = /docs\/app\/design\/screens\.md\. To have it made: npx wf (.+)$/m.exec(applied.stdout);
  assert.equal(command, "config set features.design auto --starters --write");
  assert.equal(wf(...command.split(" ")).status, 0);
  assert.ok(existsSync(join(root, "docs/app/design/screens.md")));
});

test("a project still on the 1.x plugins gets no workflow for a feature the move switches off", () => {
  const { root, wf } = answered({ project: "demo", review: { prComment: true } }, {});
  mkdirSync(join(root, ".claude"), { recursive: true });
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify({ enabledPlugins: { "core@freeorbit-workflow": true, "design@freeorbit-workflow": true } }));
  pinKit(root);
  const applied = wf("features", "--from", "features", "--write");
  assert.equal(applied.status, 0, applied.stdout + applied.stderr);
  assert.ok(!existsSync(join(root, ".github", "workflows", "review.yml")));
  assert.equal(wf("github", "check").status, 0);
});

test("what --ask and --from cannot do says so with exit 2, never 1, which means a pick was refused", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-features-page-err-"));
  roots.push(root);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  mkdirSync(join(root, ".workflow"));
  const config = (text) => writeFileSync(join(root, ".workflow", "config.json"), text);
  const wf = (...args) => spawnSync(process.execPath, [WF, ...args], { cwd: root, encoding: "utf8" });
  config(JSON.stringify({ project: "demo" }));
  // Another page id is carried into the page's own instructions.
  assert.match(JSON.parse(wf("features", "--ask", "switch-round-2").stdout).intro, /--from switch-round-2/);
  // Answers that cannot be read.
  const { spec } = normalize(JSON.parse(wf("features", "--ask").stdout));
  mkdirSync(join(root, ".cache", "view", "ask", "features"), { recursive: true });
  writeFileSync(join(root, ".cache", "view", "ask", "features", "spec.json"), JSON.stringify(spec));
  mkdirSync(join(root, ".cache", "view", "answers"), { recursive: true });
  writeFileSync(join(root, ".cache", "view", "answers", "features.json"), "{ not json");
  const broken = wf("features", "--from", "features");
  assert.equal(broken.status, 2);
  assert.match(broken.stdout, /\.cache\/view\/answers\/features\.json/);
  // A config that cannot be read.
  config('{ "project": "demo", "features": { "review": "maybe" } }');
  assert.equal(wf("features", "--ask").status, 2);
});

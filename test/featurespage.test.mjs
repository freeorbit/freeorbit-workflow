import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { merge } from "../lib/config/config.mjs";
import { DEFAULTS } from "../lib/config/defaults.mjs";
import { FEATURE_IDS, featureStates } from "../lib/features.mjs";
import { chosenSwitches, featuresSpec, planSwitches, withSwitches } from "../lib/featurespage.mjs";
import { normalize } from "../lib/ask/spec.mjs";
import { adviceProblems, groupingAdvice, lengthProblems } from "../lib/ask/advice.mjs";

const WF = fileURLToPath(new URL("../bin/wf.mjs", import.meta.url));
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

test("the config keeps its other settings, and writes only the switches that are not auto", () => {
  const raw = { project: "demo", features: { release: "off" }, team: "solo" };
  assert.deepEqual(JSON.parse(withSwitches(raw, { review: "auto", design: "off", release: "auto" })), { project: "demo", features: { design: "off" }, team: "solo" });
  assert.deepEqual(JSON.parse(withSwitches(raw, Object.fromEntries(FEATURE_IDS.map((id) => [id, "auto"])))), { project: "demo", team: "solo" });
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
    writeFileSync(join(root, ".cache", "view", "answers", "features.json"), JSON.stringify({ hash, answers: { switches: { rows } } }));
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
  assert.ok(deny.includes("Skill(design:design-frames)"), deny.join("\n"));
  assert.doesNotMatch(readFileSync(join(root, "AGENTS.md"), "utf8"), /npx wf design annotate/);
  // Run again, it changes nothing in the config, and syncs anyway, so a sync a failure stopped can be finished.
  const again = wf("features", "--from", "features", "--write");
  assert.equal(again.status, 0);
  assert.match(again.stdout, /synced to it anyway/);
  assert.equal(wf("features", "--from", "features", "--force").status, 2, "a word it does not take says how to use it");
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
  // With ask pages off, the page is refused where it is made.
  config(JSON.stringify({ project: "demo", features: { ask: "off" } }));
  const off = wf("features", "--ask");
  assert.equal(off.status, 1);
  assert.match(off.stdout, /^wf features: ask is off/);
});

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { doctorSteps, pinnedTag, runDoctor } from "../lib/doctor.mjs";
import { answerProblems, configFrom, starterFiles, withIgnore, withPackage, withSettings, writeStarter } from "../lib/init.mjs";

const ANSWERS = {
  project: "Demo",
  team: "team",
  people: [
    { name: "Ana", handle: "ana", email: "ana@example.com", roles: ["owner", "designer", "developer", "reviewer"] },
    { name: "Fen", handle: "fen", email: "fen@example.com", roles: ["developer:frontend"] },
  ],
  areas: [{ id: "app", prefix: "APP", docs: "docs/app" }, { id: "review", prefix: "REV", docs: "docs/review" }],
  plugins: ["core", "review", "design"],
  kit: { tag: "v9.9.9" },
  config: { design: { source: "png" }, ai: { tools: ["claude"] } },
};

test("answers are checked before anything is written", () => {
  assert.deepEqual(answerProblems(ANSWERS), []);
  const bad = answerProblems({ ...ANSWERS, plugins: ["review", "nope"], areas: [{ id: "App", prefix: "a", docs: "x" }], kit: {} });
  assert.ok(bad.includes("answers: no kit plugin nope; one of core, review, testdata, design, e2e, release, stack-tauri-rust, stack-web"));
  assert.ok(bad.includes("answers: plugins must include core"));
  assert.ok(bad.some((line) => line.includes("kit.tag")));
  assert.ok(bad.some((line) => line.includes("story prefix")));
  assert.ok(answerProblems({ ...ANSWERS, config: { nope: 1 } }).includes("answers: config has nope, which the kit does not know"));
});

test("answers that leave a feature on without one it needs are refused, unless they turn that one on", () => {
  const e2e = { ...ANSWERS, plugins: ["core", "review", "testdata", "design", "e2e"] };
  const found = answerProblems(e2e);
  assert.equal(found.length, 1, found.join("\n"));
  assert.match(found[0], /^answers: e2e is on but needs app, which is off; /);
  assert.deepEqual(answerProblems({ ...e2e, plugins: [...e2e.plugins, "stack-web"] }), []);
  assert.deepEqual(answerProblems({ ...e2e, config: { ...e2e.config, features: { app: "on" } } }), [], "a switch in the answers' config turns it on too");
  assert.deepEqual(answerProblems(e2e, { kept: true }), [], "a config the project already has is the one kept, whatever the answers say");
  // A setting that turns a feature on is held to the same rule.
  assert.match(answerProblems({ ...ANSWERS, config: { screens: { scope: "docs/app" } } })[0] ?? "", /screens is on but needs app/);
});

test("the config carries the areas as scopes and story files, and the starter files fit the kit's checks", () => {
  const config = configFrom(ANSWERS);
  assert.deepEqual(config.scopes, ["app", "review", "workflow"]);
  assert.deepEqual(config.stories.files, ["docs/app/user-stories.md", "docs/review/user-stories.md"]);
  assert.equal(config.review.threatModel, "docs/app/threat-model.md");
  assert.equal(config.review.hotPaths, "docs/app/hot-paths.md");
  const files = starterFiles(merge(DEFAULTS, config), ANSWERS.plugins);
  assert.match(files.get("docs/log/build-order.md"), /\| \[review\]\(build-order\/review\.md\) \| Not started \| Not started \| Not started \| Not started \|/);
  const area = files.get("docs/log/build-order/review.md");
  assert.match(area, /^## Chunk notes$/m);
  assert.doesNotMatch(area, /History|Map|Why this order/, "the area file holds only chunk notes");
  assert.match(area, /\]\(\.\.\/build-order\.md\)/);
  assert.ok(files.has("docs/log/decisions/workflow.md"));
  assert.ok(files.has("docs/review/design/screens.md"));
  assert.ok(!files.has("docs/log/e2e-runs.md"));
  assert.match(files.get("docs/README.md"), /<!-- wf:index logs -->/);
});

test("package.json, settings, and .gitignore keep the project's own entries, a prepare among them", () => {
  const pkg = JSON.parse(withPackage('{"name":"x","scripts":{"check":"mine"}}', configFrom(ANSWERS), "v9.9.9"));
  assert.equal(pkg.scripts.check, "mine");
  assert.equal(pkg.scripts.prepare, "wf hooks install");
  // A project's own prepare runs first, and the kit's hooks install after it, once.
  assert.equal(JSON.parse(withPackage('{"scripts":{"prepare":"husky"}}', { project: "Demo" }, "v1.0.0")).scripts.prepare, "husky && wf hooks install");
  assert.equal(JSON.parse(withPackage('{"scripts":{"prepare":"husky && wf hooks install"}}', { project: "Demo" }, "v1.0.0")).scripts.prepare, "husky && wf hooks install");
  assert.equal(pinnedTag(pkg), "v9.9.9");
  assert.equal(pinnedTag({ dependencies: { "freeorbit-workflow": "github:freeorbit/freeorbit-workflow#v9.9.9" } }), "v9.9.9", "the doctor reads the pin where the stale-kit hint does");
  const settings = JSON.parse(withSettings('{"enabledPlugins":{"x@y":true}}', "v9.9.9"));
  assert.deepEqual(Object.keys(settings.enabledPlugins), ["x@y", "wf@freeorbit-workflow"]);
  assert.equal(settings.extraKnownMarketplaces["freeorbit-workflow"].source.ref, "v9.9.9");
  assert.equal(withIgnore("dist/\n"), "dist/\n\n# The workflow kit's working folders.\nnode_modules/\n.cache/\n");
  assert.equal(withIgnore("node_modules/\n.cache/\n"), "node_modules/\n.cache/\n");
});

test("init never overwrites a file the project already has", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-init-"));
  writeFileSync(join(root, "AGENTS.md"), "ours");
  const report = writeStarter(root, ANSWERS, { templates: { "threat-model": "TEMPLATE", "hot-paths": "HOT" } });
  assert.ok(report.some(([file, what]) => file === ".workflow/config.json" && what === "written"));
  assert.equal(readFileSync(join(root, "docs/app/threat-model.md"), "utf8"), "TEMPLATE");
  assert.equal(readFileSync(join(root, "docs/app/hot-paths.md"), "utf8"), "HOT");
  const again = writeStarter(root, ANSWERS, { templates: { "threat-model": "TEMPLATE", "hot-paths": "HOT" } });
  assert.ok(again.some(([file, what]) => file === "docs/log/build-order.md" && what === "kept, already there"));
  assert.equal(readFileSync(join(root, "AGENTS.md"), "utf8"), "ours");
});

test("wf init sets up a project whose docs check passes, and the doctor names what is left", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-init-e2e-"));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  writeFileSync(join(root, "answers.json"), JSON.stringify(ANSWERS));
  const wf = fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url));
  execFileSync(process.execPath, [wf, "init", "answers.json"], { cwd: root, encoding: "utf8" });
  assert.ok(existsSync(join(root, "AGENTS.md")) && existsSync(join(root, "CLAUDE.md")));
  assert.ok(!existsSync(join(root, ".opencode")));
  assert.match(execFileSync(process.execPath, [wf, "doc:check"], { cwd: root, encoding: "utf8" }), /Docs are in step/);
});

test("the doctor reports each check", async () => {
  const root = mkdtempSync(join(tmpdir(), "wf-doctor-"));
  const out = [];
  const project = { root, config: merge(DEFAULTS, {}), tracked: [], files: () => "" };
  const code = await runDoctor(root, project, { gh: () => ({ status: 1, stdout: "" }), kitVersion: () => null, hooksPath: "" }, (line) => out.push(line));
  assert.equal(code, 1);
  assert.match(out[0], /^FAIL the config names only known keys: no .workflow\/config.json/);
  assert.ok(out.some((line) => line.startsWith("FAIL the branch hooks are on")));
});

test("answers and config paths outside the project are refused before anything is written", async () => {
  assert.ok(answerProblems({ ...ANSWERS, areas: [{ id: "app", prefix: "APP", docs: "docs/../../x" }] }).some((line) => line.includes("docs folder under docs/")));
  assert.ok(answerProblems({ ...ANSWERS, config: { ...ANSWERS.config, logs: { ledger: "../ledger.md" } } }).includes("answers: ../ledger.md is not a path inside the project"));
  // A drive, which Windows reads from that drive's own current folder, is refused on every platform.
  assert.ok(answerProblems({ ...ANSWERS, config: { ...ANSWERS.config, logs: { ledger: "C:ledger.md" } } }).includes("answers: C:ledger.md is not a path inside the project"));
  assert.ok(answerProblems({ ...ANSWERS, areas: [{ id: "app", prefix: "APP", docs: "docs/.../app" }] }).some((line) => line.includes("docs folder under docs/")));
  assert.ok(answerProblems({ ...ANSWERS, config: { ai: { tools: ["cursor"] } } }).some((line) => line.includes("ai.tools has cursor")));
});

test("a bad JSON file stops init before the first write, and a kept config wins", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-init-bad-"));
  writeFileSync(join(root, "package.json"), "{ not json");
  assert.throws(() => writeStarter(root, ANSWERS, { templates: { "threat-model": "T", "hot-paths": "T" } }), /package.json is not valid JSON/);
  assert.equal(existsSync(join(root, "docs")), false);
  const again = mkdtempSync(join(tmpdir(), "wf-init-kept-"));
  execFileSync("mkdir", ["-p", join(again, ".workflow")]);
  writeFileSync(join(again, ".workflow/config.json"), JSON.stringify({ ...configFrom(ANSWERS), areas: [{ id: "only", prefix: "ONL", docs: "docs/only" }] }));
  writeFileSync(join(again, "package.json"), '{"name":"x"}');
  const report = writeStarter(again, ANSWERS, { templates: { "threat-model": "T", "hot-paths": "T" } });
  assert.ok(existsSync(join(again, "docs/only/user-stories.md")));
  assert.ok(!existsSync(join(again, "docs/review/user-stories.md")));
  assert.ok(report.some(([file, what]) => file === "package.json" && what === "merged"));
  assert.equal(withIgnore("/node_modules\n.cache\n"), "/node_modules\n.cache\n");
});

test("init gives a docs check step, turns on the admin bypass for a sole reviewer, and writes the GitHub files", async () => {
  const config = configFrom(ANSWERS);
  assert.deepEqual(config.check.steps, [{ name: "docs", command: "npx --no wf doc:check" }]);
  // npx --no never fetches the registry's wf, another project's, when the kit is not installed.
  assert.deepEqual(config.tracks, { ...config.tracks, check: "npx --no wf check", fullCheck: "npx --no wf check --all" });
  assert.equal(config.github.adminBypass, true);
  const two = configFrom({ ...ANSWERS, people: [...ANSWERS.people, { name: "Rae", handle: "rae", email: "rae@example.com", roles: ["reviewer"] }] });
  assert.equal(two.github, undefined);
  const { ruleset } = await import("../../git/lib/github.mjs");
  const set = ruleset(merge(DEFAULTS, config), new Set());
  assert.deepEqual(set.bypass_actors, [{ actor_id: 1, actor_type: "OrganizationAdmin", bypass_mode: "pull_request" }]);
  assert.equal(configFrom({ ...ANSWERS, team: "solo" }).github, undefined);
  assert.deepEqual(set.rules.find((rule) => rule.type === "pull_request").parameters.allowed_merge_methods, ["squash"]);
  assert.equal(ruleset(merge(DEFAULTS, {}), new Set()).bypass_actors, undefined);
  const root = mkdtempSync(join(tmpdir(), "wf-init-gh-"));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  writeFileSync(join(root, "answers.json"), JSON.stringify({ ...ANSWERS, config: { ...ANSWERS.config, github: { prTemplate: true } } }));
  execFileSync(process.execPath, [fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url)), "init", "answers.json"], { cwd: root, encoding: "utf8" });
  assert.ok(existsSync(join(root, ".github/pull_request_template.md")));
});

test("someone with no GitHub handle is named by email in Who decides", async () => {
  const { rolesBlock } = await import("../../config/lib/roles.mjs");
  const block = rolesBlock(merge(DEFAULTS, configFrom({ ...ANSWERS, people: [...ANSWERS.people, { name: "Dee", email: "dee@example.com", roles: ["designer"] }] })));
  assert.match(block, /- \*\*Dee\.\*\* They work outside the repo; their email is `dee@example.com`\./);
  assert.ok(!block.includes("` <"));
  const bare = rolesBlock(merge(DEFAULTS, configFrom({ ...ANSWERS, people: [...ANSWERS.people, { name: "Hal", handle: "hal", roles: ["designer"] }, { name: "Nia", roles: ["designer"] }] })));
  assert.match(bare, /- \*\*Hal\.\*\* Their git identity is `hal`\./);
  assert.ok(!bare.includes("**Nia.**"));
});

test("init fails when the GitHub files cannot be written, after saying what is wrong", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-init-gh-bad-"));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  writeFileSync(join(root, "answers.json"), JSON.stringify({ ...ANSWERS, config: { ...ANSWERS.config, github: { checkWorkflow: true } } }));
  const wf = fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [wf, "init", "answers.json"], { cwd: root, encoding: "utf8" });
  assert.match(result.stderr, /github.check.command is empty/);
  assert.equal(result.status, 1);
});

test("init writes the ask-pages server, keeping the project's own", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-init-view-"));
  execFileSync("mkdir", ["-p", join(root, ".claude")]);
  writeFileSync(join(root, ".claude/launch.json"), JSON.stringify({ version: "0.0.1", configurations: [{ name: "api", port: 3000 }] }));
  writeStarter(root, ANSWERS, { templates: { "threat-model": "T", "hot-paths": "T" } });
  const launch = JSON.parse(readFileSync(join(root, ".claude/launch.json"), "utf8"));
  assert.deepEqual(launch.configurations.map((c) => c.name), ["api", "ask-pages"]);
  const core = mkdtempSync(join(tmpdir(), "wf-init-coreview-"));
  writeStarter(core, { ...ANSWERS, plugins: ["core"] }, { templates: { "threat-model": "T", "hot-paths": "T" } });
  assert.deepEqual(JSON.parse(readFileSync(join(core, ".claude/launch.json"), "utf8")).configurations.map((c) => c.runtimeArgs), [["node_modules/freeorbit-workflow/bin/wf.mjs", "view", "serve"]]);
});

test("a bad launch.json stops init before anything is written", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-init-badlaunch-"));
  execFileSync("mkdir", ["-p", join(root, ".claude")]);
  writeFileSync(join(root, ".claude/launch.json"), "{ not json");
  assert.throws(() => writeStarter(root, ANSWERS, { templates: { "threat-model": "T", "hot-paths": "T" } }), /launch.json is not valid JSON/);
  assert.equal(existsSync(join(root, ".workflow")), false);
  assert.equal(existsSync(join(root, "docs")), false);
});

test("a project with the release plugin gets the release scope its prepare branch is named with", () => {
  assert.ok(configFrom({ ...ANSWERS, plugins: ["core", "release"] }).scopes.includes("release"));
  assert.ok(!configFrom({ ...ANSWERS, plugins: ["core"] }).scopes.includes("release"));
});

test("an existing repository's answers: a bad pattern stops init, codex is a tool, and buildOrder.ref is no setting", () => {
  const own = { ...ANSWERS, config: { ai: { tools: ["claude", "codex"] }, commits: { subject: "{scope}: " } } };
  assert.deepEqual(answerProblems(own), []);
  assert.deepEqual(answerProblems({ ...ANSWERS, config: { branches: { pattern: "^(?<slug>[a-z" } } }).map((p) => p.slice(0, 48)), ["answers: branches.pattern is not a valid pattern"]);
  assert.match(answerProblems({ ...ANSWERS, config: { buildOrder: { ref: "\\d{10}" } } }).join(), /buildOrder\.ref/);
  const config = merge(DEFAULTS, configFrom(own));
  assert.doesNotMatch(starterFiles(config, own.plugins).get(config.buildOrder.done), /\| Ref \|/);
});

test("a repository whose base branch is not main keeps it: the hooks protect it, and the checks and the board compare with it", async () => {
  const { configFrom } = await import("../lib/init.mjs");
  const answers = { project: "Demo", people: [{ name: "Ana", handle: "ana", roles: ["owner"] }], areas: [] };
  assert.equal(configFrom(answers).design?.base, undefined);
  const master = configFrom({ ...answers, base: "origin/master" });
  assert.equal(master.design.base, "master");
  assert.deepEqual(master.branches.protected, ["master", "release/\\d+\\.\\d+"]);
  assert.equal(master.board.branch, "master");
  assert.equal(configFrom({ ...answers, base: "main" }).branches, undefined);
});

test("the parts picked at init become switches: what was not picked starts off", () => {
  const config = configFrom({ project: "demo", people: [], areas: [], plugins: ["core", "review", "stack-web"] });
  assert.deepEqual(config.features, { testdata: "off", design: "off", e2e: "off", release: "off" });
  assert.equal(configFrom({ project: "demo", people: [], areas: [], plugins: ["core", "review", "testdata", "design", "stack-web", "e2e", "release"] }).features, undefined, "every part picked: no switch written");
});

test("the doctor does not want review's rubrics, nor its ledger moved, while review is off", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-doctor-"));
  const step = (features) => doctorSteps(root, { config: merge(DEFAULTS, { features }) }).find(([label]) => label === "the code review's rubrics are there")[1]();
  assert.deepEqual(step({ review: "off" }), { status: "SKIP", note: "review is off; npx wf features says why" });
  assert.equal(step({ review: "on" }).status, "FAIL", "on, a missing rubric still fails");
  const ledger = (features) => doctorSteps(root, { config: merge(DEFAULTS, { features }) }).find(([label]) => label === "the review ledger is in its folder")[1]();
  assert.deepEqual(ledger({ review: "off" }), { status: "SKIP", note: "review is off; npx wf features says why" });
  assert.equal(ledger({ review: "on" }).status, "OK", "on, a ledger in place passes");
});

test("the threat model and the hot paths doc start with the review: from its own starters while it is picked, and not at all while it starts off", () => {
  const picked = mkdtempSync(join(tmpdir(), "wf-init-review-"));
  writeStarter(picked, ANSWERS);
  const config = JSON.parse(readFileSync(join(picked, ".workflow/config.json"), "utf8"));
  assert.equal(config.$schema, "./config.schema.json");
  assert.match(readFileSync(join(picked, config.review.threatModel), "utf8"), /^<!-- wf:template threat-model:/, "the review's own starter, read through its hook");
  assert.ok(existsSync(join(picked, config.review.hotPaths)));
  const off = mkdtempSync(join(tmpdir(), "wf-init-noreview-"));
  const answers = { ...ANSWERS, plugins: ["core"] };
  const report = writeStarter(off, answers);
  const written = JSON.parse(readFileSync(join(off, ".workflow/config.json"), "utf8"));
  assert.equal(written.features.review, "off");
  assert.equal(written.review, undefined, "no review settings name its docs");
  assert.deepEqual(report.map(([file]) => file).filter((file) => /threat-model|hot-paths/.test(file)), []);
  assert.doesNotMatch(readFileSync(join(off, merge(DEFAULTS, written).docs.index), "utf8"), /threat-model|hot-paths/, "the docs index names neither");
});

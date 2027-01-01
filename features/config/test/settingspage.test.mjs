// The settings page: its words, what it shows of a project, what it
// recommends and from what, and its answers carried out by `wf config --from`.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { FEATURE_IDS, featureStates } from "../../index.mjs";
import { lengthProblems } from "../../ask/lib/advice.mjs";
import { RULES } from "../../ask/lib/rules.mjs";
import { normalize } from "../../ask/lib/spec.mjs";
import { CHOICES, merge } from "../lib/config.mjs";
import { DEFAULTS } from "../lib/defaults.mjs";
import { MORE } from "../lib/morewords.mjs";
import { checkConfig } from "../lib/write.mjs";
import { ROWS } from "../lib/presentation.mjs";
import { fromRows } from "../lib/entries.mjs";
import { pageRefusals } from "../lib/pagerefusals.mjs";
import { lacksIn, recommendations } from "../lib/recommend.mjs";
import { kindOf, pageEdits, rowNamed, settingsSpec } from "../lib/settingspage.mjs";

const WF = fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url));
const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));
const at = (value, path) => path.split(".").reduce((node, key) => node?.[key], value);
const settings = ROWS.flatMap((row) => row.settings.map((each) => ({ row, ...each })));
const specOf = (given = {}, plugins = null, more = {}) => {
  const config = merge(DEFAULTS, given);
  return settingsSpec(config, featureStates(config, plugins), more);
};
const field = (spec, path) => spec.features.flatMap((row) => row.fields).find((each) => each.id === path);

/** A git project with these files, `.workflow/config.json` as JSON, and wf run in it. */
function project(config, files = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-settings-page-"));
  roots.push(root);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  for (const [file, text] of Object.entries({ ".workflow/config.json": JSON.stringify(config, null, 2), ...files })) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  const wf = (...args) => spawnSync(process.execPath, [WF, ...args], { cwd: root, encoding: "utf8" });
  const read = () => JSON.parse(readFileSync(join(root, ".workflow", "config.json"), "utf8"));
  /** Build the page as wf ask page keeps it, and send these answers on it. */
  const send = (answers) => {
    const { spec, problems } = normalize(JSON.parse(wf("config", "--ask").stdout));
    assert.deepEqual(problems, []);
    for (const [file, value] of [[".cache/view/ask/settings/spec.json", spec], [".cache/view/answers/settings.json", { hash: spec.hash, answers }]]) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), JSON.stringify(value));
    }
  };
  return { root, wf, read, send, write: (value) => writeFileSync(join(root, ".workflow", "config.json"), JSON.stringify(value, null, 2)) };
}

test("every row and setting is real, has every value it takes, and keeps to the page's room", () => {
  assert.deepEqual(FEATURE_IDS.filter((id) => !ROWS.some((row) => row.id === id)), [], "each feature has a row");
  assert.equal(new Set(settings.map(({ path }) => path)).size, settings.length, "no setting is on two rows");
  for (const row of ROWS) {
    assert.ok(row.name.length <= 24 && row.line.length <= 90, `${row.id}: name or line too long`);
    assert.ok((row.settings.length || MORE.some((each) => each.row === row.id && each.top)) && row.settings.length <= 7, `${row.id} has ${row.settings.length} settings`);
  }
  for (const { row, path, label, line, options, needs } of settings) {
    assert.notEqual(at(DEFAULTS, path), undefined, `${path} is no setting`);
    assert.ok(kindOf(path, options), `${path} is of a kind no control holds`);
    assert.ok(label.length <= 42 && !label.endsWith("."), `${path}: label`);
    assert.ok(line.length <= 140 && line.endsWith("."), `${path}: line`);
    const takes = CHOICES[path] ? Object.keys(CHOICES[path]) : typeof at(DEFAULTS, path) === "boolean" ? ["true", "false"] : null;
    if (takes) assert.deepEqual(Object.keys(options).sort(), [...takes].sort(), `${path}: a value with no words, or words for none`);
    for (const each of Object.values(options ?? {})) assert.ok(each.label.length <= 22 && each.line.length <= 75, `${path}: ${each.label}`);
    if (needs) assert.ok(row.settings.some((each) => each.path === needs.field), `${path} needs ${needs.field}, not on its row`);
  }
});

test("the page is right for a bare project and one with values of its own, and shows now apart from the default", () => {
  const spec = specOf({ project: "demo", review: { gates: { pr: "light" } }, design: { size: [1440, 900] }, github: { plan: "gold" } });
  const { spec: page, problems } = normalize(spec);
  assert.deepEqual(problems, []);
  assert.deepEqual(lengthProblems(page.questions), []);
  assert.deepEqual([field(spec, "review.gates.pr").value, field(spec, "review.gates.pr").normal], ["light", "off"]);
  assert.deepEqual(field(spec, "design.size").value, [1440, 900]);
  assert.deepEqual([field(spec, "review.prComment").kind, field(spec, "review.prComment").value], ["choice", "false"]);
  assert.ok(field(spec, "github.plan").options.some((each) => each.id === "gold" && each.why === "As it is set now"), "a value with no words still shows");
  assert.deepEqual(spec.features.slice(0, FEATURE_IDS.length).map((row) => row.id), FEATURE_IDS, "the features first");
  assert.equal(field(spec, "board.boardId").must, true, "what turns a feature on under auto must be filled in");
  assert.deepEqual(normalize(specOf()).problems, []);
});

test("a row is opened by its id, or a setting's path or part of one", () => {
  assert.deepEqual(["review", "review.gates", "review.gates.pr", "commits.subject", "team", "check.steps", "features.board", "decisions.merge", "features", ""].map(rowNamed), ["review", "review", "review", "git", "team", "checks", "board", "project", "", ""]);
});

test("a feature turned on or off takes auto where that is enough, and a setting goes as its own kind", () => {
  const given = { project: "demo", features: { release: "off" } };
  const { spec } = normalize(specOf(given));
  const edits = (answers, config = given) => pageEdits(spec, answers, merge(DEFAULTS, config), null).edits;
  assert.deepEqual(edits({ release: { fields: { "features.release": "on" } } }), [{ path: "features.release", value: "auto" }]);
  assert.deepEqual(edits({ design: { fields: { "features.design": "off" } } }), [{ path: "features.design", value: "off" }]);
  // Its setting alone turns the board on, so no switch is pinned.
  assert.deepEqual(edits({ board: { fields: { "features.board": "on", "board.boardId": "123" } } }), [{ path: "board.boardId", value: "123" }]);
  assert.deepEqual(edits({ review: { fields: { "review.prComment": "true", "review.dataEngines": ["postgres"] } } }), [{ path: "review.prComment", value: true }, { path: "review.dataEngines", value: ["postgres"] }]);
  // Emptied, a setting goes back to its default; one that is there already asks nothing.
  assert.deepEqual(edits({ git: { fields: { "commits.subject": "" } } }), []);
  const own = { ...given, commits: { subject: "[{scope}] " } };
  assert.deepEqual(pageEdits(normalize(specOf(own)).spec, { git: { fields: { "commits.subject": "" } } }, merge(DEFAULTS, own), null).edits, [{ path: "commits.subject", unset: true }]);
  // A feature that is as picked by now, turned on by hand since, keeps the word it was given.
  assert.deepEqual(edits({ release: { fields: { "features.release": "on" } } }, { project: "demo", features: { release: "on" } }), []);
  assert.match(pageEdits(normalize(specOf({ ai: { tools: ["claude"] } })).spec, { project: { fields: { "ai.tools": [] } } }, merge(DEFAULTS, { ai: { tools: ["claude"] } }), null).gaps.join(), /ai\.tools must be filled in/, "no agent tool at all is no pick, and never brings the default's back");
  // A list that may hold none is kept as none when it is emptied, never brought back to its default.
  const full = (fields, config = given) => pageEdits(normalize(specOf(config)).spec, { checks: { fields } }, merge(DEFAULTS, config), null).edits;
  assert.deepEqual(full({ "tracks.evidence.full": [] }), [{ path: "tracks.evidence.full", value: [] }]);
  assert.deepEqual(full({ "tracks.evidence.full": [] }, { tracks: { evidence: { full: ["runs"] } } }), [{ path: "tracks.evidence.full", value: [] }]);
  assert.deepEqual(full({ "tracks.evidence.full": ["runs", "review"] }, { tracks: { evidence: { full: [] } } }), [{ path: "tracks.evidence.full", value: ["runs", "review"] }]);
  assert.deepEqual(full({ "tracks.evidence.leaveOut": [] }, { tracks: { evidence: { leaveOut: ["plan"] } } }), [{ path: "tracks.evidence.leaveOut", value: [] }]);
  assert.match(pageEdits(spec, { board: { fields: { "features.board": "on" } } }, merge(DEFAULTS, given), null).gaps.join(), /board\.boardId must be filled in/);
});

test("what is recommended comes from the project's own files and people, and never asks for less", () => {
  const people = [{ name: "Ana", handle: "ana", roles: ["owner", "reviewer"] }, { name: "Fen", handle: "fen", roles: ["developer", "reviewer"] }];
  const { root } = project({}, { "package.json": JSON.stringify({ dependencies: { pg: "8", next: "16" }, scripts: { dev: "next dev" } }), ".husky/pre-commit": "" });
  const found = recommendations(root, merge(DEFAULTS, { team: "team", people, github: { public: true } }));
  assert.deepEqual(found["review.dataEngines"], { value: ["postgres"], why: found["review.dataEngines"].why, from: "Seen in package.json" });
  assert.equal(found["hooks.chain"].value, ".husky");
  assert.equal(found["app.kind"].value, "web");
  assert.equal(found["app.web.url"].value, "http://localhost:3000");
  assert.equal(found["github.codeowners"].value, true);
  // Each is a value its setting can hold, with a reason that fits the page.
  assert.deepEqual(normalize(specOf({ team: "team", people }, null, { recommended: found })).problems, []);
  for (const [path, each] of Object.entries(found)) assert.ok(each.why.length <= 160 && [...settings, ...MORE].some((one) => one.path === path), path);
  assert.equal(recommendations(root, merge(DEFAULTS, { team: "team", people, review: { gates: { pr: "deep" } } }))["review.gates.pr"], undefined, "deep already asks for more");
  // Nothing to go on, nothing said; a port the dev script names is not guessed at.
  const bare = project({}, { "package.json": JSON.stringify({ dependencies: { next: "16" }, scripts: { dev: "next dev -p 4000" } }) });
  assert.deepEqual(Object.keys(recommendations(bare.root, DEFAULTS)).sort(), ["ai.tools", "app.kind", "scopes"]);
  assert.deepEqual(recommendations(bare.root, DEFAULTS).scopes.value, [...DEFAULTS.scopes, "release"], "the release branch starts with a word git must take");
  assert.equal(recommendations(bare.root, merge(DEFAULTS, { features: { release: "off" } })).scopes, undefined);
});

test("a project's own scripts are offered as its checks, while it runs only the one for docs", () => {
  const steps = (files, config = {}) => recommendations(project({}, files).root, merge(DEFAULTS, { check: { steps: [{ name: "docs", command: "npx --no wf doc:check" }] }, ...config }))["check.steps"]?.value.map(({ command }) => command);
  const scripts = (each) => ({ "package.json": JSON.stringify({ scripts: each }) });
  assert.deepEqual(steps(scripts({ test: "vitest run", lint: "eslint .", dev: "vite" })), ["npx --no wf doc:check", "npm run test", "npm run lint"]);
  assert.deepEqual(steps({ ...scripts({ test: "vitest run" }), "pnpm-lock.yaml": "" }), ["npx --no wf doc:check", "pnpm test"]);
  assert.equal(steps(scripts({ test: 'echo "Error: no test specified" && exit 1' })), undefined);
  assert.equal(steps(scripts({ test: "vitest run" }), { check: { steps: [{ name: "unit", command: "npm test" }] } }), undefined, "one that has its own is left alone");
});

test("what a project does not have yet is said at the setting that does nothing without it", () => {
  const bare = lacksIn(project({}, {}).root);
  assert.match(bare.settings["review.gates.pr"], /lockfile/);
  assert.equal(bare.cargo, true);
  const full = lacksIn(project({}, { "Cargo.toml": "", "package-lock.json": '"resolved": "git+ssh://git@github.com/acme/freeorbit-workflow.git#abc"' }).root);
  assert.deepEqual(full, { settings: {}, cargo: false });
  const spec = normalize(specOf({ github: { check: { groups: {} } } }, null, { lacks: bare })).spec;
  const at = (id) => spec.questions.flatMap((q) => q.fields).find((f) => f.id === id);
  assert.equal(at("review.gates.pr").lacks, bare.settings["review.gates.pr"]);
  assert.ok(!at("github.check.groups").columns.some(({ id }) => id === "cache"), "no Cargo cache to tick where there is no Cargo.toml");
});

test("a value its control cannot hold is shown whole, for the agent to change, and the rest of the page is there", () => {
  for (const [given, left] of [[{ app: { kind: "tauri", build: "x".repeat(5000) } }, "app.build"], [{ board: { boardId: 1234567890 } }, "board.boardId"]]) {
    const spec = specOf(given);
    assert.deepEqual(normalize(spec).problems, [], left);
    assert.equal(field(spec, left).kind, "whole", left);
  }
  // A long command, a pattern with a comma, and a name of the project's own are values like any other.
  for (const [given, path] of [[{ app: { kind: "tauri", build: "x".repeat(400) } }, "app.build"], [{ review: { dataEngines: ["sql server"] } }, "review.dataEngines"], [{ e2e: { reads: ["docs/{a,b}/**"] } }, "e2e.reads"]]) assert.notEqual(field(specOf(given), path).kind, "whole", path);
});

test("a list longer than the page draws is shown whole, and the page still opens", () => {
  const words = (many) => ({ docs: { words: Object.fromEntries(Array.from({ length: many }, (_, i) => [`Word${i}`, "What it means."])) } });
  const people = (many) => ({ team: "team", people: Array.from({ length: many }, (_, i) => ({ name: `Ana ${i}`, roles: ["owner", "designer", "developer", "reviewer"] })) });
  for (const [id, config] of [["docs.words", words], ["people", people]]) for (const [many, kind] of [[RULES.MOST_ROWS, "rows"], [RULES.MOST_ROWS + 1, "whole"]]) {
    const spec = specOf(config(many));
    assert.deepEqual(normalize(spec).problems, [], `${many} of ${id}`);
    assert.equal(field(spec, id).kind, kind, `${many} of ${id}`);
  }
});

test("what the config refuses is said before the page is sent, for a pair no rule of the page has", async () => {
  const { root } = project({ project: "Acme", people: [{ name: "Ana" }] });
  const spec = normalize(specOf({ project: "Acme", people: [{ name: "Ana" }] })).spec;
  const row = (id) => spec.questions.find((q) => q.fields.some((f) => f.id === id)).id;
  const refusals = async (fields) => (await pageRefusals(root, spec, Object.entries(fields).reduce((A, [id, value]) => { ((A[row(id)] ??= { fields: {} }).fields)[id] = value; return A; }, {}))).problems;
  assert.deepEqual(await refusals({ "branches.slugMax": 30 }), []);
  assert.match((await refusals({ "logs.ledgerKeepFor": "90d" })).join(), /logs\.ledgerKeep is "drop"/);
  assert.match((await refusals({ "github.labels": [{ name: "x".repeat(51), color: "0e8a16" }] })).join(), /github\.labels/);
});

test("a page the config moved on from, or that would undo what it did before, is to be opened again", async () => {
  const given = { project: "Acme", people: [{ name: "Ana" }], branches: { slugMax: 30 } };
  const { root } = project(given);
  const spec = normalize(specOf({ ...given, branches: {} })).spec;
  const row = spec.questions.find((q) => q.fields.some((f) => f.id === "branches.slugMax")).id;
  const { problems, stale } = await pageRefusals(root, spec, { [row]: { fields: { "branches.slugMax": 50 } } });
  assert.equal(stale, true);
  assert.match(problems.join(), /changed somewhere else since this page was built.*Ask the agent to open it again/);
});

test("a plan named as its part is no map key, so a change to another plan of the part is kept", () => {
  const was = { app: { app: "a.md", move: "b.md" } };
  assert.deepEqual(fromRows("board.workItems.plans", [{ area: "app", key: "app", path: "a.md" }, { area: "app", key: "move", path: "new.md" }], was, {}), { app: { app: "a.md", move: "new.md" } });
});

test("two plans of one part, a variable set twice, and a person in two clients are each said, and none is lost", () => {
  const spec = normalize(specOf({ areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], board: { boardId: "1" }, app: { kind: "web" } })).spec;
  const all = spec.questions.flatMap((q) => q.fields);
  const wrong = (id, value) => RULES.settingProblem(all.find((f) => f.id === id), value);
  const plans = (...rows) => rows.map(([key, path]) => ({ area: "app", ...(key ? { key } : {}), path }));
  assert.match(wrong("board.workItems.plans", plans(["move", "a.md"], ["move", "b.md"])), /Used above already/);
  assert.equal(wrong("board.workItems.plans", [...plans(["move", "a.md"]), { area: "web", key: "move", path: "b.md" }]), "");
  assert.deepEqual(fromRows("board.workItems.plans", plans(["plan2", "a.md"], ["", "b.md"], ["", "c.md"]), null, {}), { app: { plan2: "a.md", plan1: "b.md", plan3: "c.md" } });
  const server = (env) => [{ name: "web", command: "npm start", env }];
  assert.match(wrong("app.web.servers", server(["PORT=1", "PORT=2"])), /PORT is there twice/);
  assert.equal(wrong("app.web.servers", [...server(["PORT=1"]), { name: "api", command: "npm run api", env: ["PORT=2"] }]), "");
  assert.match(wrong("board.clients", [{ key: "acme", people: ["ana@acme.com"] }, { key: "other", people: ["Ana@acme.com"] }]), /in one above already/);
  assert.deepEqual(fromRows("screens.stress", [{ key: "a", value: "NaN" }, { key: "b", value: "1.5" }, { key: "c", value: "Infinity" }], null, {}), { a: "NaN", b: 1.5, c: "Infinity" });
});

test("a config with a value of the wrong kind still has its page, which is where it can be put right", () => {
  for (const given of [{ decisions: { merge: "" } }, { people: [{ name: "Ana", roles: [":backend"] }] }, { people: [{ name: "Ana", roles: "owner" }] }, { areas: {} }, { areas: [null] }, { areas: [{ id: 1 }] }, { decisionTopics: {} }, { roles: "owner" }, { roles: ["owner", 5] }, { people: {} }, { people: null }, { decisions: { merge: { a: 1 } } }, { decisions: Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`kind-${i}`, "owner"])) }]) {
    const { problems } = normalize(specOf(given));
    assert.deepEqual(problems, [], JSON.stringify(given));
  }
});

test("an unclosed string in a manifest is read at once", () => {
  const started = Date.now();
  recommendations(project({}, { "pyproject.toml": `[project]\ndependencies = ["${"a".repeat(100000)}` }).root, DEFAULTS);
  assert.ok(Date.now() - started < 3000);
  assert.deepEqual(recommendations(project({}, { "pyproject.toml": '[project]\ndependencies = ["psycopg[binary]>=3", \'redis\']\n' }).root, DEFAULTS)["review.dataEngines"].value.includes("postgres"), true);
});

test("a driver is one the manifest depends on, not a word in it", () => {
  const engines = (files) => recommendations(project({}, files).root, DEFAULTS)["review.dataEngines"]?.value ?? [];
  assert.deepEqual(engines({ "package.json": JSON.stringify({ description: "Tools for a motor", keywords: ["postgres"], scripts: { db: "docker compose up mysql" } }) }), []);
  assert.deepEqual(engines({ "requirements.txt": "# moved off psycopg2 in 2024\nflask==3\n" }), []);
  assert.deepEqual(engines({ "requirements.txt": "flask==3\npsycopg2-binary>=2.9  # the driver\n" }), ["postgres"]);
  assert.deepEqual(engines({ "pyproject.toml": '[project]\nname = "x"\ndescription = "Controls a motor over CAN"\ndependencies = [\n  "flask>=3",\n]\n' }), []);
  assert.deepEqual(engines({ "pyproject.toml": '[project]\ndependencies = ["flask>=3", "psycopg[binary]>=3"]\n' }), ["postgres"]);
  assert.deepEqual(engines({ "Cargo.toml": '[dependencies]\nrusqlite.workspace = true\ndb = { package = "tokio-postgres", version = "1" }\n' }), ["postgres", "sqlite"]);
  assert.deepEqual(engines({ "Cargo.toml": '[dependencies.sea-orm]\nfeatures = ["mysql"]\n\n[dependencies]\nsqlx = { version = "0.8", features = [\n  "sqlite3",\n] }\n' }), [], "a feature is no driver");
  assert.deepEqual(engines({ "pyproject.toml": '[tool.uv]\ndev-dependencies = ["pymongo>=4"]\n\n[project.optional-dependencies]\ndb = [\n  "pymysql",\n]\n' }), ["mysql", "mongodb"]);
  assert.deepEqual(engines({ "Cargo.toml": '[package]\nname = "sqlite3"\n\n[dependencies]\nserde = "1"\nrusqlite = { version = "0.32", features = ["bundled"] }\n' }), ["sqlite"]);
});

test("a desktop app is never told to be a website, a Vite address is, and files a project has already are left to it", () => {
  const vite = { "package.json": JSON.stringify({ devDependencies: { vite: "7" }, scripts: { dev: "vite" } }), "vite.config.ts": 'import { defineConfig } from "vite";\nexport default defineConfig({ plugins: [] });\n' };
  const found = (files, given = {}) => recommendations(project({}, files).root, merge(DEFAULTS, given));
  assert.equal(found(vite)["app.kind"].value, "web");
  assert.equal(found(vite)["app.web.url"].value, "http://localhost:5173");
  assert.equal(found({ ...vite, "vite.config.ts": "export default { server: { port: 4000 } };" })["app.web.url"], undefined);
  assert.equal(found({ ...vite, "apps/desktop/src-tauri/tauri.conf.json": "{}" })["app.kind"], undefined);
  assert.equal(found(vite, { app: { binary: "target/debug/a" } })["app.kind"], undefined);
  const people = [{ name: "Ana", handle: "ana", roles: ["reviewer"] }, { name: "Fen", handle: "fen", roles: ["reviewer"] }];
  const files = { ".github/workflows/ci.yml": "", ".github/CODEOWNERS": "", ".github/PULL_REQUEST_TEMPLATE.md": "", "renovate.json": "{}" };
  assert.deepEqual(Object.keys(found(files, { team: "team", people, github: { public: true } })).filter((path) => /codeowners|prTemplate|dependabot/.test(path)), []);
  for (const odd of [{ people: [null] }, { ai: null }, { app: { web: null } }, { app: { doc: "docs/a.md" }, e2e: { reads: null } }]) assert.doesNotThrow(() => found({}, odd), JSON.stringify(odd));
  assert.doesNotThrow(() => found({ docs: "a file, no folder" }, { team: "team" }));
  assert.equal(found({ "package.json": JSON.stringify({ dependencies: { next: "16" }, scripts: { dev: "next dev --experimental-https" } }) })["app.web.url"], undefined);
});

test("wf config --ask, then --from, a dry run and then --write, changes only what was picked and syncs", () => {
  const { root, wf, read, send } = project({ project: "demo", features: { release: "off" }, stories: { files: [] } });
  assert.equal(JSON.parse(wf("config", "--ask", "review.gates.pr").stdout).open, "review.gates.pr");
  assert.equal(wf("config", "--ask", "nope").status, 2);
  assert.equal(wf("config", "--from", "settings").status, 2, "no answers yet");
  send({ review: { fields: { "review.gates.chunk": "light" } }, e2e: { fields: { "features.e2e": "off" } } });
  const dry = wf("config", "--from", "settings");
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /review\.gates\.chunk: "choose" to "light"/);
  assert.match(dry.stdout, /A dry run/);
  assert.equal(read().review, undefined, "nothing written");
  const applied = wf("config", "--from", "settings", "--write");
  assert.equal(applied.status, 0, applied.stdout + applied.stderr);
  assert.deepEqual(read(), { project: "demo", features: { release: "off", e2e: "off" }, stories: { files: [] }, review: { gates: { chunk: "light" } } });
  assert.ok(existsSync(join(root, "AGENTS.md")), "the docs are synced");
  // Run again, there is nothing left to change.
  assert.match(wf("config", "--from", "settings").stdout, /Nothing to change/);
});

test("a setting changed in the file since the page was built stops the write, and one left alone keeps the file's", () => {
  const { wf, read, send, write } = project({ project: "demo" });
  send({ review: { fields: { "review.gates.chunk": "light" } } });
  write({ project: "demo", review: { gates: { chunk: "deep" } } });
  const clash = wf("config", "--from", "settings", "--write");
  assert.equal(clash.status, 2, clash.stdout + clash.stderr);
  assert.match(clash.stdout, /review\.gates\.chunk: the page picks "light", but the config changed from "choose" to "deep"/);
  write({ project: "demo", commits: { subject: "[{scope}] " } });
  assert.equal(wf("config", "--from", "settings", "--write").status, 0);
  assert.deepEqual(read(), { project: "demo", commits: { subject: "[{scope}] " }, review: { gates: { chunk: "light" } } });
});

test("a pick the config does not allow is refused with nothing written", () => {
  const { wf, read, send } = project({ project: "demo" });
  send({ screens: { fields: { "features.screens": "on", "screens.scope": "tools/scope.mjs", "screens.runs.review.show": "headless" } } });
  const refused = wf("config", "--from", "settings", "--write");
  assert.equal(refused.status, 1, refused.stdout + refused.stderr);
  assert.match(refused.stdout, /^FAIL .*headless/m);
  assert.deepEqual(read(), { project: "demo" });
});

test("starter files offered after a write are made by the command that offers them", () => {
  const { root, wf, send } = project({ project: "demo", areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], features: { review: "off", e2e: "off" } });
  send({ review: { fields: { "features.review": "on" } } });
  const applied = wf("config", "--from", "settings", "--write");
  assert.match(applied.stdout, /To have them made: npx wf config --from settings --starters --write/);
  assert.ok(!existsSync(join(root, "docs/app/threat-model.md")));
  wf("config", "--from", "settings", "--starters", "--write");
  assert.ok(existsSync(join(root, "docs/app/threat-model.md")));
});

test("a change undone on a page already carried out is said, not taken for no change; one more is carried out", () => {
  const { wf, read, send, root } = project({ project: "demo" });
  send({ review: { fields: { "review.gates.chunk": "light" } } });
  assert.equal(wf("config", "--from", "settings", "--write").status, 0);
  const answer = (answers) => {
    const file = join(root, ".cache/view/answers/settings.json");
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), answers }));
  };
  answer({});
  const back = wf("config", "--from", "settings", "--write");
  assert.equal(back.status, 2);
  assert.match(back.stdout, /leave out review\.gates\.chunk, which the config has since/);
  answer({ review: { fields: { "review.gates.chunk": "light" } }, e2e: { fields: { "features.e2e": "off" } } });
  assert.equal(wf("config", "--from", "settings", "--write").status, 0);
  assert.deepEqual(read().features, { e2e: "off" });
});

test("the advice to mend the config is given only where that can help", () => {
  const { root, wf } = project({ project: "demo", nope: 1 });
  const refused = wf("config", "--ask");
  assert.match(refused.stderr, /wf config set mends/, "beside the pipe the page is built through, so it is seen");
  assert.equal(refused.stdout, "");
  writeFileSync(join(root, ".workflow", "config.json"), "{ not json");
  assert.doesNotMatch(wf("config", "--ask").stderr, /wf config set mends/);
});

test("answers carried out can be run again, and changed on the same page, an emptied setting too", () => {
  const { root, wf, read, send } = project({ project: "demo", commits: { subject: "[{scope}] " } });
  const answer = (answers) => {
    const file = join(root, ".cache/view/answers/settings.json");
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), answers }));
  };
  const from = () => wf("config", "--from", "settings", "--write");
  const emptied = { git: { fields: { "commits.subject": "" } } };
  send({ ...emptied, review: { fields: { "review.gates.chunk": "light" } } });
  for (const run of ["first", "again"]) {
    const { status, stdout } = from();
    assert.equal(status, 0, `${run}: ${stdout}`);
  }
  assert.equal(read().commits, undefined);
  // The page's own value in the file is no clash; one a person put there since is.
  answer({ ...emptied, review: { fields: { "review.gates.chunk": "deep" } } });
  assert.equal(from().status, 0);
  assert.deepEqual(read().review, { gates: { chunk: "deep" } });
  writeFileSync(join(root, ".workflow", "config.json"), JSON.stringify({ ...read(), review: { gates: { chunk: "choose" } }, commits: { subject: "{scope} - " } }));
  answer({ git: { fields: { "commits.subject": "x {scope}" } }, review: { fields: { "review.gates.chunk": "deep" } } });
  assert.match(from().stdout, /FAIL commits\.subject: the page picks "x \{scope\}"/);
  // A record that cannot be read is none.
  writeFileSync(join(root, ".cache/view/ask/settings/applied.json"), "{ not json");
  assert.equal(wf("config", "--from", "settings").status, 2, "a clash still, and no crash");
});

test("a value set by hand to empty goes back to its default when that is picked, and a word that stops every ask page is refused", () => {
  const given = { project: "demo", branches: { protected: [] }, release: { tagPrefix: "" }, features: { release: "on" } };
  const { spec } = normalize(specOf(given));
  const { edits, clashes } = pageEdits(spec, { git: { fields: { "branches.protected": DEFAULTS.branches.protected } }, release: { fields: { "release.tagPrefix": "v" } } }, merge(DEFAULTS, given), null);
  assert.deepEqual(clashes, []);
  assert.deepEqual(edits.map(({ path }) => path).sort(), ["branches.protected", "release.tagPrefix"]);
  assert.equal(spec.questions.find((q) => q.id === "asking").fields.find((f) => f.id === "ask.off").kind, "many");
  assert.ok(checkConfig({ project: "demo", ask: { off: ["tables"] } }).problems.some((line) => /ask\.off: "tables" is not/.test(line)));
  assert.deepEqual(checkConfig({ project: "demo", ask: { off: ["table"] } }).problems.filter((line) => line.includes("ask.off")), []);
});

/** A value of the page's rules, which run in a context of their own, as plain data. */
const plain = (value) => JSON.parse(JSON.stringify(value));

/** A project whose page is built, changed as a person would change it, sent, and carried out with --write; each step gives the file as it is after. */
function roundTrip(config) {
  const made = project(config);
  const page = () => normalize(JSON.parse(made.wf("config", "--ask").stdout)).spec;
  const step = (change) => {
    const spec = page();
    const answers = {};
    change({
      set: (id, value) => {
        const q = spec.questions.find((each) => each.fields.some((f) => f.id === id));
        RULES.setSetting(answers, q, q.fields.find((f) => f.id === id), typeof value === "function" ? value(plain(q.fields.find((f) => f.id === id).value)) : value);
      },
      follow: (row) => { answers[row] = { fields: { [`features.${row}`]: "auto" } }; },
    });
    const state = plain(RULES.settingsState(spec.questions, answers));
    assert.deepEqual([state.missing, state.wrong], [[], []], "the page lets it be sent");
    made.send(plain(RULES.settingsAnswers(spec.questions, answers)));
    const { status, stdout, stderr } = made.wf("config", "--from", "settings", "--write");
    assert.equal(status, 0, stdout + stderr);
    const again = made.wf("config", "--from", "settings", "--write");
    assert.equal(again.status, 0, `run again: ${again.stdout}`);
    assert.match(again.stdout, /Nothing to change/);
    return made.read();
  };
  return { ...made, page, step, shown: (id) => plain(page().questions.flatMap((q) => q.fields).find((f) => f.id === id)) };
}

const AREAS = [{ id: "app", prefix: "APP", docs: "docs/app" }];
const CHECK = { name: "docs", command: "npx --no wf doc:check" };

test("a part added with its own kind is written beside the others, which stay as they were", () => {
  const given = { project: "demo", areas: [{ ...AREAS[0], code: ["apps/web"] }] };
  const { step, shown } = roundTrip(given);
  const pipeline = { id: "feed", prefix: "FEED", docs: "docs/feed", kind: "data-pipeline" };
  assert.deepEqual(step(({ set }) => set("areas", (now) => [...now, { ...pipeline, code: [] }])), { ...given, areas: [...given.areas, pipeline] }, "a field left empty is left out");
  assert.deepEqual(shown("areas").value, [...given.areas, pipeline], "and the page built again shows it");
  // The same as the project again: its kind is taken out of the file.
  assert.deepEqual(step(({ set }) => set("areas", (now) => now.map(({ kind: _, ...area }) => area))).areas[1], { id: "feed", prefix: "FEED", docs: "docs/feed" });
});

test("a check added, moved, and taken out changes only the list of checks", () => {
  const { step } = roundTrip({ project: "demo", check: { steps: [CHECK] }, commits: { subject: "[{scope}] " } });
  const added = { name: "test", group: "web", slow: true, command: "npm test -- --grep 'a b'", paths: ["apps/web/**", "src/{a,b}/**"] };
  const kept = { project: "demo", commits: { subject: "[{scope}] " } };
  assert.deepEqual(step(({ set }) => set("check.steps", (now) => [...now, added])), { ...kept, check: { steps: [CHECK, added] } });
  assert.deepEqual(step(({ set }) => set("check.steps", (now) => [...now].reverse())), { ...kept, check: { steps: [added, CHECK] } }, "their order is the order they run in");
  assert.deepEqual(step(({ set }) => set("check.steps", (now) => now.slice(1))), { ...kept, check: { steps: [CHECK] } });
});

test("a project's own kind of decision is added, changed, and taken out, and the kit's own are not touched", () => {
  const { step, shown } = roundTrip({ project: "demo", decisions: { merge: ["owner", "reviewer"] } });
  const own = (list) => ({ set }) => set("decisions", list);
  assert.deepEqual(step(own([{ key: "pricing", roles: ["owner"] }, { key: "copy", roles: ["designer", "owner"] }])), { project: "demo", decisions: { merge: ["owner", "reviewer"], pricing: "owner", copy: ["designer", "owner"] } });
  assert.deepEqual(shown("decisions").value, [{ key: "pricing", roles: ["owner"] }, { key: "copy", roles: ["designer", "owner"] }], "only the project's own are in the list");
  assert.deepEqual(step(({ set }) => set("decisions", (now) => now.map((each) => (each.key === "pricing" ? { ...each, roles: ["owner", "developer"] } : each)))).decisions, { merge: ["owner", "reviewer"], pricing: ["owner", "developer"], copy: ["designer", "owner"] });
  assert.deepEqual(step(({ set }) => set("decisions", (now) => now.filter(({ key }) => key !== "pricing"))).decisions, { merge: ["owner", "reviewer"], copy: ["designer", "owner"] });
  assert.deepEqual(step(own([])), { project: "demo", decisions: { merge: ["owner", "reviewer"] } });
});

test("a decision given to two roles and back to one leaves nothing in the file once it is the default", () => {
  const { step } = roundTrip({ project: "demo" });
  assert.deepEqual(step(({ set }) => set("decisions.merge", ["owner", "reviewer"])), { project: "demo", decisions: { merge: ["owner", "reviewer"] } });
  assert.deepEqual(step(({ set }) => set("decisions.merge", ["reviewer"])), { project: "demo", decisions: { merge: "reviewer" } }, "one role is written as the config has always held it");
  assert.deepEqual(step(({ set }) => set("decisions.merge", ["owner"])), { project: "demo" });
});

test("a list of files emptied is kept as none, not taken for its default, and filled again", () => {
  const { step, shown } = roundTrip({ project: "demo", docs: { notHeld: ["docs/old/**"] } });
  assert.ok(DEFAULTS.review.depFiles.length, "its default holds some");
  assert.deepEqual(step(({ set }) => set("review.depFiles", [])), { project: "demo", docs: { notHeld: ["docs/old/**"] }, review: { depFiles: [] } });
  assert.deepEqual(shown("review.depFiles").value, []);
  assert.deepEqual(step(({ set }) => set("review.depFiles", DEFAULTS.review.depFiles)), { project: "demo", docs: { notHeld: ["docs/old/**"] } });
});

test("a notification set for everyone, and left to each person again, leaves the file", () => {
  const { step, shown } = roundTrip({ project: "demo" });
  assert.equal(shown("ask.notify").value, "person");
  // The same as the kit's default, yet written: here it means everyone, and not whoever has chosen nothing.
  assert.equal(DEFAULTS.ask.notify, true);
  assert.deepEqual(step(({ set }) => { set("ask.notify", "true"); set("ask.remind", DEFAULTS.ask.remind); }), { project: "demo", ask: { notify: true, remind: DEFAULTS.ask.remind } });
  assert.deepEqual(step(({ set }) => set("ask.notify", "false")).ask.notify, false);
  assert.equal(shown("ask.notify").value, "false");
  const left = step(({ set }) => set("ask.notify", "person"));
  assert.ok(!Object.hasOwn(left.ask ?? {}, "notify"), JSON.stringify(left));
  assert.equal(shown("ask.notify").value, "person");
});

test("a reminder set for everyone is left to each person again by emptying it", () => {
  const { step, shown } = roundTrip({ project: "demo", ask: { notify: true, remind: 5 } });
  assert.deepEqual(step(({ set }) => set("ask.remind", "")), { project: "demo", ask: { notify: true } });
  assert.equal(shown("ask.remind").value, "");
});

test("a feature set by hand goes back to following what it follows, with the file's other features kept", () => {
  const { step, page } = roundTrip({ project: "demo", features: { release: "off", testdata: "on", board: "off" } });
  const state = (id) => { const { on, pinned } = plain(page().questions.find((q) => q.id === id).switch); return { on, pinned }; };
  assert.deepEqual([state("release"), state("testdata"), state("design").pinned], [{ on: false, pinned: true }, { on: true, pinned: true }, false]);
  // One that changes with it, and one that stays as it is now.
  assert.deepEqual(step(({ follow }) => { follow("release"); follow("testdata"); }), { project: "demo", features: { board: "off" } });
  assert.deepEqual([state("release"), state("testdata")], [{ on: true, pinned: false }, { on: true, pinned: false }]);
  assert.deepEqual(step(({ follow }) => follow("board")), { project: "demo" });
});

test("the kit's docs go from all to some, to none, and back to all of them, which the file does not name", () => {
  const { step, shown } = roundTrip({ project: "demo" });
  assert.equal(shown("docs.synced").value, "", "all of them");
  assert.deepEqual(step(({ set }) => set("docs.synced", ["overview", "root/AGENTS"])), { project: "demo", docs: { synced: ["overview", "root/AGENTS"] } });
  assert.deepEqual(step(({ set }) => set("docs.synced", [])), { project: "demo", docs: { synced: [] } }, "none is not all");
  assert.deepEqual(step(({ set }) => set("docs.synced", "")), { project: "demo" });
});

test("a server's command with a word in quotes, and its variables, are written word by word and shown as typed", () => {
  const { step, shown } = roundTrip({ project: "demo", features: { app: "on" }, app: { kind: "web" } });
  const typed = { name: "web", url: "http://localhost:3000", command: 'node -e "serve(\\"a b\\")" --title "My app"', env: ["PORT=3000", "QUERY=a=b"] };
  const file = { name: "web", url: "http://localhost:3000", command: ["node", "-e", 'serve("a b")', "--title", "My app"], env: { PORT: "3000", QUERY: "a=b" } };
  assert.deepEqual(step(({ set }) => set("app.web.servers", [typed])), { project: "demo", features: { app: "on" }, app: { kind: "web", web: { servers: [file] } } });
  assert.deepEqual(shown("app.web.servers").value, [typed]);
  const api = { name: "api", command: "pnpm --filter api dev" };
  assert.deepEqual(step(({ set }) => set("app.web.servers", (now) => [{ ...api }, ...now])).app.web.servers, [{ name: "api", command: ["pnpm", "--filter", "api", "dev"] }, file], "the one left alone is just as it was");
});

test("several changes at once are all written, and a list changed in the file since stops every one of them", () => {
  const given = { project: "demo", check: { steps: [CHECK] } };
  const { step, send, wf, write, read } = roundTrip(given);
  const extra = { name: "lint", command: "npm run lint" };
  assert.deepEqual(step(({ set }) => { set("check.steps", (now) => [...now, extra]); set("decisions", [{ key: "pricing", roles: ["owner"] }]); set("review.gates.chunk", "light"); }), { ...given, check: { steps: [CHECK, extra] }, decisions: { pricing: "owner" }, review: { gates: { chunk: "light" } } });
  send({ checks: { fields: { "check.steps": [CHECK] } }, project: { fields: { decisions: [{ key: "pricing", roles: ["designer"] }] } }, review: { fields: { "review.gates.chunk": "deep" } } });
  const since = { ...given, check: { steps: [extra] }, decisions: { pricing: "developer" }, review: { gates: { chunk: "light" } } };
  write(since);
  const clash = wf("config", "--from", "settings", "--write");
  assert.equal(clash.status, 2, clash.stdout);
  assert.match(clash.stdout, /FAIL check\.steps: [^\n]*the config changed/);
  assert.match(clash.stdout, /FAIL decisions\.pricing: the config changed/);
  assert.deepEqual(read(), since, "nothing written");
});

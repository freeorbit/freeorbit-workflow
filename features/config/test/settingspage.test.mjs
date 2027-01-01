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
import { normalize } from "../../ask/lib/spec.mjs";
import { CHOICES, merge } from "../lib/config.mjs";
import { DEFAULTS } from "../lib/defaults.mjs";
import { MORE } from "../lib/morewords.mjs";
import { checkConfig } from "../lib/write.mjs";
import { ROWS } from "../lib/presentation.mjs";
import { recommendations } from "../lib/recommend.mjs";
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
  for (const [path, each] of Object.entries(found)) assert.ok(each.why.length <= 160 && settings.some((one) => one.path === path), path);
  assert.equal(recommendations(root, merge(DEFAULTS, { team: "team", people, review: { gates: { pr: "deep" } } }))["review.gates.pr"], undefined, "deep already asks for more");
  // Nothing to go on, nothing said; a port the dev script names is not guessed at.
  const bare = project({}, { "package.json": JSON.stringify({ dependencies: { next: "16" }, scripts: { dev: "next dev -p 4000" } }) });
  assert.deepEqual(Object.keys(recommendations(bare.root, DEFAULTS)).sort(), ["ai.tools", "app.kind"]);
});

test("a value the page cannot hold leaves out its setting and says so, and the rest of the page is there", () => {
  for (const [given, left] of [[{ app: { kind: "tauri", build: "x".repeat(400) } }, "app.build"], [{ board: { boardId: 1234567890 } }, "board.boardId"], [{ review: { dataEngines: ["sql server"] } }, "review.dataEngines"], [{ ai: { tools: "claude" } }, "ai.tools"], [{ e2e: { reads: ["docs/{a,b}/**"] } }, "e2e.reads"]]) {
    const spec = specOf(given);
    assert.deepEqual(normalize(spec).problems, [], left);
    assert.equal(field(spec, left), undefined);
    assert.ok(spec.features.some((row) => row.detail.includes(`Not shown, as set by hand: ${left}`)), left);
  }
  // What needs it is left out too, since it could never be asked.
  assert.equal(field(specOf({ board: { boardId: 1 } }), "board.proof"), undefined);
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
  assert.equal(JSON.parse(wf("config", "--ask", "review.gates.pr").stdout).open, "review");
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
  assert.match(wf("config", "--ask").stdout, /wf config set mends/);
  writeFileSync(join(root, ".workflow", "config.json"), "{ not json");
  assert.doesNotMatch(wf("config", "--ask").stdout, /wf config set mends/);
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
  assert.equal(spec.questions.find((q) => q.id === "asking").fields.find((f) => f.id === "ask.off").kind, "whole");
  assert.ok(checkConfig({ project: "demo", ask: { off: ["tables"] } }).problems.some((line) => /ask\.off: "tables" is not/.test(line)));
  assert.deepEqual(checkConfig({ project: "demo", ask: { off: ["table"] } }).problems.filter((line) => line.includes("ask.off")), []);
});

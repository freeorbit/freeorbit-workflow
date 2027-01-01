// The settings an upgrade brings: each has the version it arrived in, wf docs
// sync says which are new to a project, wf config new explains them, and the
// settings page marks them.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { brought } from "../../../dev/since.mjs";
import { CHOICES } from "../lib/config.mjs";
import { configSchema } from "../lib/doc.mjs";
import { MORE } from "../lib/morewords.mjs";
import { ROWS } from "../lib/presentation.mjs";
import { wordsOf } from "../lib/settingspage.mjs";
import { ARRIVED, arrivedAfter, leaves, syncLine, versionBehind, versionOf } from "../lib/fresh.mjs";

const WF = fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url));
const VERSION = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")).version;
const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

/** The schema a kit wrote before it had these settings. */
const without = (...paths) => {
  const schema = configSchema();
  for (const path of paths) {
    const keys = path.split(".");
    delete keys.slice(0, -1).reduce((node, key) => node.properties[key], schema).properties[keys.at(-1)];
  }
  return `${JSON.stringify(schema, null, 2)}\n`;
};
/** A project on an older kit, its schema committed; `wf` runs in it. */
function project(schema, config = { project: "demo", people: [{ name: "Ana", roles: ["owner", "designer", "developer", "reviewer"] }] }) {
  const root = mkdtempSync(join(tmpdir(), "wf-fresh-"));
  roots.push(root);
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow", "config.json"), JSON.stringify(config));
  if (schema) writeFileSync(join(root, ".workflow", "config.schema.json"), schema);
  const git = (...args) => execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@example.com", ...args], { cwd: root });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "old");
  return { root, git, wf: (...args) => spawnSync(process.execPath, [WF, ...args], { cwd: root, encoding: "utf8" }) };
}

test("every setting has the one version it arrived in, none after this one", () => {
  const recorded = Object.values(ARRIVED).flat();
  assert.deepEqual(recorded.toSorted(), leaves().toSorted(), "run node dev/since.mjs, once the version is bumped");
  const order = (version) => version.split(".").reduce((sum, part) => sum * 1e4 + Number(part), 0);
  for (const version of Object.keys(ARRIVED)) assert.ok(versionOf(version) === version && order(version) <= order(VERSION.split("-")[0]), version);
});

test("a setting the kit gains is recorded at the version given, and one it lost goes", () => {
  assert.deepEqual(brought({ "1.0.0": ["a", "b"], "2.0.0": ["c"] }, ["a", "d", "b2"], "2.1.0"), { "1.0.0": ["a"], "2.1.0": ["b2", "d"] });
  assert.deepEqual(brought({ "1.0.0": ["b"] }, ["b", "a"], "1.0.0"), { "1.0.0": ["a", "b"] });
});

test("the schema a project has says how far behind it is, and one that is none of the kit's says nothing", () => {
  assert.equal(versionBehind(without()), "");
  assert.equal(versionBehind(without("ids", "logs.feedback", "board.clients")), "2.20.0");
  assert.deepEqual(["", "{}", "[1", "null"].map(versionBehind), ["", "", "", ""]);
  const line = syncLine(without("ids", "logs.feedback", "board.clients"), new Set(), new Set());
  assert.match(line, /^This upgrade brought 6 settings the project did not have: Evidence page: parts shown in full; Evidence page: parts left out; When a test has no plain sentence; When nothing shows a requirement works; and 2 more\. Each is at its default, so nothing needs doing\. To read what each does: npx wf config new 2\.20\.0$/, "the board's log is not named while the board is off");
  assert.equal(syncLine(without("board.clients", "logs.feedback"), new Set(["board"]), new Set()).startsWith("This upgrade brought 9 settings"), true);
  assert.equal(syncLine(without("e2e.evals"), new Set(["review"]), new Set()).includes("JavaScript"), false, "one of a feature that is off is not named");
  assert.equal(syncLine(null, new Set(), new Set()), "", "a first sync has nothing new to say");
  assert.deepEqual(arrivedAfter("2.21.0", new Set(), new Set()).map(({ path, on }) => [path, on]).filter(([path]) => ["board.clients", "logs.feedback"].includes(path)).toSorted(), [["board.clients", false], ["logs.feedback", false]]);
});

test("an upgrade is told of once by sync, explained until it is committed, and by its version after", () => {
  const { git, wf } = project(without("ids", "logs.feedback", "board.clients"));
  assert.match(wf("docs", "sync").stdout, /This upgrade brought 8 settings/);
  assert.doesNotMatch(wf("docs", "sync").stdout, /This upgrade/);
  const said = wf("config", "new");
  assert.equal(said.status, 0, said.stderr);
  assert.match(said.stdout, /8 settings are new after v2\.20\.0/);
  assert.match(said.stdout, /Reserve ID numbers on GitHub\n {2}ids\.shared, new in v2\.21\.0\n[^\n]*\n {2}- true: On\.[^\n]*\n {2}- false: Off\.[^\n]*\n {2}Default: true\./);
  assert.match(said.stdout, /4 more belong to a feature that is off: [^\n]*Who your clients are/);
  git("add", "-A");
  git("commit", "-q", "-m", "upgraded");
  assert.match(wf("config", "new").stdout, /No setting is new since the last commit/);
  assert.match(wf("config", "new", "v2.20.0").stdout, /ids\.shared/);
  assert.equal(wf("config", "new", "soon").status, 2);
  assert.equal(wf("config", "new", "2.1.0", "x").status, 2);
});

test("a setting for a project with no test-data spec is new to one that has none, and never named where a spec decides", () => {
  const old = without("tracks.proof");
  for (const [what, testdata, spec, told] of [["test data off", "off", "", true], ["a spec left from before it was off", "off", "# Test data\n", true], ["test data on, and no spec", "on", "", true], ["a spec", "on", "# Test data\n", false]]) {
    const { root, wf } = project(old, { project: "demo", areas: [{ id: "uplink", prefix: "GM", docs: "docs/uplink" }], features: { testdata } });
    mkdirSync(join(root, "docs/uplink/test-data"), { recursive: true });
    writeFileSync(join(root, "docs/uplink/test-data/README.md"), spec);
    const page = JSON.parse(wf("config", "--ask", "checks", "--new", "2.43.0").stdout);
    assert.equal(page.features.flatMap(({ fields }) => fields).find(({ id }) => id === "tracks.proof").since, told ? "2.44.0" : undefined, what);
    const said = [wf("config", "new").stdout, wf("docs", "sync").stdout].join("\n");
    if (told) assert.match(said, /\n {2}tracks\.proof, new in v2\.44\.0\n[^]*Default: "warn"\.[^]*This upgrade brought [^\n]*: [^\n]*When nothing shows a requirement works/, what);
    else assert.doesNotMatch(said, /When nothing shows|tracks\.proof/, what);
  }
});

test("the words for tracks.proof at fail allow what the chunk end does: a line left for a person, or to a later chunk", () => {
  const { options } = MORE.find(({ path }) => path === "tracks.proof");
  assert.match(options.fail.line, /left for a person or a later chunk$/);
});

test("the page marks what is new, opens on it, and shows one it has no control for as it is", () => {
  const { wf } = project(null);
  const page = (...args) => JSON.parse(wf("config", "--ask", ...args).stdout);
  const plain = page();
  assert.equal(JSON.stringify(plain).includes('"since"'), false);
  const spec = page("--new", "2.12.0");
  const fields = Object.fromEntries(spec.features.flatMap((row) => row.fields.map((field) => [field.id, { ...field, row: row.id }])));
  assert.equal(fields["review.gates.pr"].since, "2.13.0");
  assert.deepEqual([fields["ids.shared"].kind, fields["ids.shared"].value, fields["ids.shared"].row, fields["ids.shared"].since], ["choice", "true", "project", "2.21.0"]);
  assert.deepEqual(fields["ids.shared"].options.map(({ label }) => label), ["On", "Off"]);
  assert.equal(fields["board.clients"].since, undefined, "one of a feature that is off is not marked");
  assert.equal(spec.features.find(({ id }) => id === spec.open).fields.some(({ since }) => since), true);
  assert.equal(page("git", "--new", "2.12.0").open, "git");
  assert.equal(wf("config", "--ask", "--new").status, 2);
});

test("the page is built from any version, however much is new, through the pipe it is asked by", () => {
  const on = { features: Object.fromEntries(["review", "testdata", "design", "screens", "app", "e2e", "release"].map((id) => [id, "on"])), board: { boardId: "1" }, app: { kind: "web", web: { url: "http://localhost:3000" } } };
  const { root } = project(null, { project: "demo", ...on });
  for (const version of ["2.20.0", "2.12.0", "0.0.0"]) {
    const { status, stdout, stderr } = spawnSync("sh", ["-c", `"$NODE" "$WF" config --ask --new ${version} | "$NODE" "$WF" ask page - --replace`], { cwd: root, encoding: "utf8", env: { ...process.env, NODE: process.execPath, WF, WF_ASK_NO_SERVER: "1", WF_STATE_DIR: join(root, ".cache", "state") } });
    assert.equal(status, 0, `${version}: ${stdout}${stderr}`);
  }
});

test("every setting has words written for a person, short enough to read at a glance", () => {
  const shown = new Map([...ROWS.flatMap((row) => row.settings), ...MORE].map((each) => [each.path, each]));
  for (const path of leaves()) if (!path.startsWith("features.")) assert.ok(shown.has(path), `${path}: give it a label and a line in features/config/lib/morewords.mjs`);
  assert.equal(shown.size, ROWS.flatMap((row) => row.settings).length + MORE.length, "no setting has its words twice");
  assert.equal(wordsOf("review.gates.pr").label, shown.get("review.gates.pr").label, "the terminal says a setting's name as the page does");
  for (const { path, row, label, line, options } of MORE) {
    assert.ok(leaves().includes(path) && ROWS.some(({ id }) => id === row), path);
    assert.ok(label.length <= 42 && !label.endsWith("."), `${path}: label`);
    assert.ok(line.length <= 140 && line.endsWith("."), `${path}: line`);
    const takes = CHOICES[path] ? Object.keys(CHOICES[path]) : null;
    if (takes) assert.deepEqual(Object.keys(options ?? {}).sort(), [...takes].sort(), `${path}: a value with no words, or words for none`);
    for (const each of Object.values(options ?? {})) assert.ok(each.label.length <= 22 && each.line.length <= 75, `${path}: ${each.label}`);
  }
});

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { merge, project } from "../../config/lib/config.mjs";
import { problems } from "../lib/check.mjs";
import { BY_HAND } from "../lib/logs/proof.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { ALL_ON, withFeatures } from "../lib/sync/featureblocks.mjs";
import { fromDisk, planDocs, syncDocs } from "../lib/sync/sync.mjs";
import { FEATURE_IDS } from "../../index.mjs";

const KIT = fileURLToPath(new URL("../../../", import.meta.url));
const WF = join(KIT, "bin", "wf.mjs");
const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));
const temp = (prefix) => {
  const root = mkdtempSync(join(tmpdir(), prefix));
  roots.push(root);
  return root;
};

test("a feature's lines are kept while it is on and dropped while off, and every marker goes", () => {
  const text = [
    "Always.",
    "<!-- wf:feature review -->",
    "Review block.",
    "<!-- wf:feature team -->",
    "Review and team.",
    "<!-- /wf:feature team -->",
    "<!-- /wf:feature review -->",
    "<!-- wf:feature !team -->",
    "Only without team.",
    "<!-- /wf:feature !team -->",
    "| row | board cell <!-- wf:feature board --> |",
    "Two at once. <!-- wf:feature review --> <!-- wf:feature team -->",
  ].join("\n");
  const rows = [
    // [what it shows, features on, the text written]
    ["all on gives the text without its markers", ALL_ON, "Always.\nReview block.\nReview and team.\n| row | board cell |\nTwo at once."],
    ["all off keeps only what no feature owns, and the off-only block", new Set(), "Always.\nOnly without team."],
    ["a nested block needs both", new Set(["review", "board"]), "Always.\nReview block.\nOnly without team.\n| row | board cell |"],
  ];
  for (const [what, on, want] of rows) assert.equal(withFeatures(text, on), want, what);
});

test("a marker out of place stops the doc, naming what is wrong", () => {
  const rows = [
    ["<!-- wf:feature nope -->\nx\n<!-- /wf:feature nope -->", /names nope, which is no feature/],
    ["x <!-- wf:feature nope -->", /names nope, which is no feature/],
    ["<!-- wf:feature review -->\nx", /wf:feature review --> is never closed/],
    ["<!-- wf:feature review -->\nx\n<!-- /wf:feature team -->", /closes no open block/],
    ["<!-- /wf:feature review -->", /closes no open block/],
    ["<!-- wf:feature review -->\n<!-- wf:local mine -->\n<!-- /wf:feature review -->", /wf:local slot sits inside the wf:feature review block/],
  ];
  for (const [text, error] of rows) assert.throws(() => withFeatures(text, ALL_ON), error, text);
});

test("every kit doc's markers are in place, with every feature on and with every one off", () => {
  for (const folder of ["root", "workflow", "languages", "data-engines"]) {
    for (const file of readdirSync(join(KIT, "sync", folder))) {
      const text = readFileSync(join(KIT, "sync", folder, file), "utf8");
      for (const on of [ALL_ON, new Set()]) assert.doesNotMatch(withFeatures(text, on), /wf:feature/, `${folder}/${file}`);
      // With every feature on, only the markers and the off-only lines go.
      assert.equal(withFeatures(text, ALL_ON), withoutMarkers(text), `${folder}/${file}`);
    }
  }
});

/** A kit doc as it reads with every feature on, the markers taken out by hand rather than by withFeatures. */
function withoutMarkers(text) {
  return text
    .replace(/^<!-- wf:feature !([a-z0-9|-]+) -->\n[\s\S]*?^<!-- \/wf:feature !\1 -->\n/gm, "")
    .replace(/^.* <!-- wf:feature ![a-z0-9|-]+ -->.*\n/gm, "")
    .replace(/^<!-- \/?wf:feature [a-z0-9|-]+ -->\n/gm, "")
    .replace(/ <!-- wf:feature [a-z0-9|-]+ -->/g, "");
}

/** A project set up by wf init with every plugin, made once and copied for each test, whose features the test then switches. */
let template = null;
function initProject() {
  if (!template) template = initOnce();
  const root = temp("wf-featuredocs-");
  cpSync(template, root, { recursive: true });
  return root;
}

function initOnce() {
  const root = temp("wf-featuredocs-template-");
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  const answers = {
    project: "Demo",
    team: "solo",
    people: [{ name: "Ana", handle: "ana", email: "ana@example.com", roles: ["owner", "designer", "developer", "reviewer"] }],
    areas: [{ id: "app", prefix: "APP", docs: "docs/app" }],
    plugins: ["core", "review", "testdata", "design", "e2e", "release", "stack-web"],
    kit: { tag: "v9.9.9" },
    config: { ai: { tools: ["claude"] }, review: { languages: { rust: ["**/*.rs"] } } },
  };
  writeFileSync(join(root, "answers.json"), JSON.stringify(answers));
  execFileSync(process.execPath, [WF, "init", "answers.json"], { cwd: root, encoding: "utf8" });
  return root;
}

const setFeatures = (root, features) => {
  const file = join(root, ".workflow", "config.json");
  const config = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...config, features }, null, 2));
};

test("with all features off, or any one off, the synced docs link only to docs that are there", async () => {
  const root = initProject();
  // The starter threat model and hot paths are the project's own once init writes them, and cite review's rubric.
  for (const file of ["docs/app/threat-model.md", "docs/app/hot-paths.md"]) writeFileSync(join(root, file), "# The project's own\n\nNo link to the kit's rubric.\n");
  const allOff = Object.fromEntries(FEATURE_IDS.map((id) => [id, "off"]));
  // Once through the commands, which read the switches and the plugins from the project's own files.
  setFeatures(root, allOff);
  const wf = (...args) => spawnSync(process.execPath, [WF, ...args], { cwd: root, encoding: "utf8" });
  assert.equal(wf("docs", "sync").status, 0);
  assert.match(wf("doc:check").stdout, /Docs are in step/);
  // Then each feature off alone, in this process.
  for (const id of FEATURE_IDS) {
    setFeatures(root, { [id]: "off" });
    syncDocs(root, project(root).config);
    assert.deepEqual(await problems(project(root)), [], `${id} off`);
  }
});

test("turning review off removes its docs and rubrics, but keeps one holding the project's own part, and says which", async () => {
  const root = initProject();
  const standards = join(root, "docs/workflow/code-standards.md");
  const data = join(root, "docs/workflow/data-standards.md");
  const rust = join(root, "docs/workflow/languages/rust.md");
  assert.ok(existsSync(standards) && existsSync(data) && existsSync(rust));
  // The project's own text in one of review's docs.
  const text = readFileSync(standards, "utf8");
  const slot = text.match(/<!-- wf:local ([a-z0-9-]+) -->\n<!-- \/wf:local \1 -->/);
  writeFileSync(standards, text.replace(slot[0], `<!-- wf:local ${slot[1]} -->\nOur own rule.\n<!-- /wf:local ${slot[1]} -->`));
  const notes = [];
  setFeatures(root, { review: "off" });
  syncDocs(root, project(root).config, undefined, { note: (line) => notes.push(line) });
  assert.ok(!existsSync(data) && !existsSync(rust), "a copy with no part of the project's own is removed");
  assert.ok(existsSync(standards), "a copy holding the project's own part is kept");
  assert.ok(notes.includes("docs/workflow/data-standards.md: removed, since review is off; npx wf features says why"), notes.join("\n"));
  assert.ok(notes.some((line) => line.startsWith("docs/workflow/code-standards.md: kept, since it holds this project's own text")), notes.join("\n"));
  // The kept copy keeps its index row; what doc:check still wants is the project's: its links to the removed docs.
  const left = await problems(project(root));
  assert.ok(left.length && left.every((line) => line.startsWith("docs/workflow/code-standards.md: no file")), left.join("\n"));
  // Turned on again, sync writes them back, the kept part in place.
  setFeatures(root, {});
  syncDocs(root, project(root).config);
  assert.ok(existsSync(data) && existsSync(rust));
  assert.match(readFileSync(standards, "utf8"), /Our own rule\./);
});

test("a project with every feature on plans the docs it planned before the markers, as the kit's own docs show", () => {
  const root = initProject();
  const config = merge(DEFAULTS, JSON.parse(readFileSync(join(root, ".workflow", "config.json"), "utf8")));
  // The kit's docs with their markers removed by hand stand for the kit before them.
  const bare = temp("wf-bare-kit-");
  for (const folder of ["root", "workflow", "languages", "data-engines"]) {
    mkdirSync(join(bare, folder));
    for (const file of readdirSync(join(KIT, "sync", folder))) {
      const text = readFileSync(join(KIT, "sync", folder, file), "utf8");
      writeFileSync(join(bare, folder, file), withoutMarkers(text));
    }
  }
  const before = planDocs(config, fromDisk(root), bare).docs;
  const now = planDocs(config, fromDisk(root), join(KIT, "sync"), ALL_ON).docs;
  assert.deepEqual([...now.keys()].sort(), [...before.keys()].sort());
  for (const [file, text] of now) assert.equal(text, before.get(file), file);
});

test("with testdata off the chunk end says what shows an acceptance line without naming wf testdata, and with it on it says both ways", () => {
  const doc = (name, on) => withFeatures(readFileSync(join(KIT, "sync", "workflow", `${name}.md`), "utf8"), on);
  const off = new Set(FEATURE_IDS.filter((id) => id !== "testdata"));
  for (const name of ["four-steps", "writing-docs", "code-standards"]) assert.doesNotMatch(doc(name, off), /wf testdata|its test data|#with-no-test-data-spec/, name);
  const rows = [
    // [the features on, what the chunk end points at, the heading the plain rules are under]
    [off, "[Acceptance lines proven](#acceptance-lines-proven)", "### Acceptance lines proven\n\n`npx wf evidence"],
    [ALL_ON, "[With no test-data spec](#with-no-test-data-spec)", "#### With no test-data spec\n\n`npx wf evidence"],
  ];
  for (const [on, link, heading] of rows) {
    const text = doc("four-steps", on);
    for (const part of [link, heading, "`tracks.proof` says", `\`## ${BY_HAND}\``]) assert.ok(text.includes(part), part);
  }
});

test("a numbered step dropped with its feature leaves the rest counted from 1", () => {
  const text = "1. Gate. <!-- wf:feature screens -->\n2. Check.\n\n   More on the check.\n3. Review. <!-- wf:feature review -->\n4. Done.\n\nAfter.\n\n1. Again.";
  assert.equal(withFeatures(text, new Set(["review"])), "1. Check.\n\n   More on the check.\n2. Review.\n3. Done.\n\nAfter.\n\n1. Again.");
});

test("sync removes only a kit doc the project takes that is exactly the kit's, never one the project has made its own", () => {
  const root = initProject();
  const base = JSON.parse(readFileSync(join(root, ".workflow", "config.json"), "utf8"));
  const off = new Set(FEATURE_IDS.filter((id) => id !== "review"));
  const rows = [
    // [what it shows, docs config, a file, how the project changed it, kept]
    ["a copy edited outside its parts is the project's", {}, "docs/workflow/performance-standards.md", (text) => `${text}\nOurs, outside any part.\n`, true],
    ["with docs.synced [] the rubrics are the project's own", { synced: [] }, "docs/workflow/languages/rust.md", (text) => text, true],
    ["a docs.synced name the kit does not ship is never a path to remove", { synced: ["languages/CLAUDE"] }, "CLAUDE.md", (text) => text, true],
  ];
  for (const [what, docs, file, change, kept] of rows) {
    const copy = initProject();
    writeFileSync(join(copy, file), change(readFileSync(join(root, file), "utf8")));
    const config = merge(DEFAULTS, { ...base, docs: { ...base.docs, ...docs }, features: { review: "off" } });
    // A name the kit does not ship stops sync before it writes or removes anything.
    if (docs.synced?.includes("languages/CLAUDE")) assert.throws(() => syncDocs(copy, config, undefined, { on: off }), /which the kit does not ship/);
    else syncDocs(copy, config, undefined, { on: off });
    assert.equal(existsSync(join(copy, file)), kept, what);
  }
  const unknown = merge(DEFAULTS, { ...base, docs: { ...base.docs, synced: ["languages/CLAUDE"] } });
  assert.throws(() => syncDocs(root, unknown, undefined, { on: off }), /docs\.synced names languages\/CLAUDE, which the kit does not ship/);
});

test("a line either of two features needs stays while any of them is on", () => {
  const text = "| `chromium` | frames and the web driver <!-- wf:feature design|app --> |\n- Ask in the chat. <!-- wf:feature !team|board -->";
  assert.equal(withFeatures(text, new Set(["app"])), "| `chromium` | frames and the web driver |\n- Ask in the chat.");
  assert.equal(withFeatures(text, new Set(["board"])), "");
  assert.throws(() => withFeatures("x <!-- wf:feature design|nope -->", ALL_ON), /names nope/);
});

test("the logs table leaves out a log git ignores, as doc:check does, and lists one that is tracked all the same", async () => {
  const root = initProject();
  const git = (...args) => execFileSync("git", args, { cwd: root });
  const index = () => readFileSync(join(root, "docs/README.md"), "utf8");
  mkdirSync(join(root, "docs/log/review"), { recursive: true });
  for (const name of ["findings.md", "closed.md"]) writeFileSync(join(root, "docs/log/review", name), "# Findings\n\nNone yet.\n");
  syncDocs(root, project(root).config);
  assert.match(index(), /log\/review\/findings\.md/, "listed while git takes it");
  // As a public repository does, whose open findings are its weaknesses.
  appendFileSync(join(root, ".gitignore"), "\n/docs/log/review/\n");
  assert.deepEqual(syncDocs(root, project(root).config), ["docs/README.md"]);
  assert.doesNotMatch(index(), /log\/review\/(findings|closed)\.md/);
  assert.match(index(), /log\/build-order\.md/, "the other logs stay");
  assert.deepEqual(await problems(project(root)), []);
  assert.deepEqual(syncDocs(root, project(root).config), [], "a second sync has nothing to write");
  git("add", "-f", "docs/log/review/findings.md");
  syncDocs(root, project(root).config);
  assert.match(index(), /log\/review\/findings\.md/, "a tracked file is in the repository, whatever .gitignore says");
  assert.doesNotMatch(index(), /log\/review\/closed\.md/);
  assert.deepEqual(await problems(project(root)), []);
  const { config } = project(root);
  const before = index();
  writeFileSync(join(root, ".git", "index"), "broken");
  assert.throws(() => syncDocs(root, config), /git ls-files failed/, "with no listing, it stops rather than list what git ignores");
  assert.equal(index(), before);
});

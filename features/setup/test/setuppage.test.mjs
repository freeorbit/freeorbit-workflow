// Setting a project up on a page: what the page starts from in an empty folder
// and in a repository with a history, and its answers carried out by
// `wf init --from`, first said and then written.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { lengthProblems } from "../../ask/lib/advice.mjs";
import { RULES } from "../../ask/lib/rules.mjs";
import { normalize } from "../../ask/lib/spec.mjs";
import { answerProblems, configFrom } from "../lib/init.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { settingsSpec, statesOf } from "../../config/lib/settingspage.mjs";
import { initAnswers, setupSpec } from "../lib/setuppage.mjs";

const WF = fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url));
const VERSION = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")).version;
const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));
const plain = (value) => JSON.parse(JSON.stringify(value));

/** A git folder with these files, wf run in it, the page as it starts there, and `send`, which answers it with what it starts from and these changes. */
function folder(files = {}, { commits = [], branch = "main", hooks = "" } = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-setup-"));
  roots.push(root);
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe", encoding: "utf8" });
  git("init", "-q", "-b", branch);
  git("config", "user.name", "Ana Silva");
  git("config", "user.email", "ana@example.com");
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  if (hooks) git("config", "core.hooksPath", hooks);
  for (const subject of commits) git("commit", "-q", "--allow-empty", "-m", subject);
  const wf = (...args) => spawnSync(process.execPath, [WF, ...args], { cwd: root, encoding: "utf8" });
  const asked = wf("init", "--ask");
  const { spec, problems } = asked.status === 0 ? normalize(JSON.parse(asked.stdout)) : { spec: null, problems: [asked.stdout] };
  const send = (change = () => {}) => {
    const A = {};
    change(A);
    for (const [file, value] of [[".cache/view/ask/settings/spec.json", spec], [".cache/view/answers/settings.json", { hash: spec.hash, answers: plain(A) }]]) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), JSON.stringify(value));
    }
  };
  /** What the page starts a setting with, and where it was seen. */
  const start = (id) => { const { value, found } = spec.questions.flatMap((q) => q.fields).find((field) => field.id === id); return plain({ value, from: found }); };
  return { root, git, wf, spec, problems, send, start, read: (file) => readFileSync(join(root, file), "utf8") };
}

test("in an empty folder the page starts with the person, one part, and no app, and is right as it stands", () => {
  const { spec, problems, start } = folder();
  assert.deepEqual(problems, []);
  assert.deepEqual(lengthProblems(spec.questions), []);
  assert.deepEqual(start("people").value, [{ name: "Ana Silva", email: "ana@example.com" }]);
  assert.deepEqual(start("areas").value, [{ id: "app", prefix: "APP", docs: "docs/app" }]);
  const state = plain(RULES.settingsState(spec.questions, {}));
  assert.deepEqual([state.missing, state.wrong], [[], []], "nothing has to be typed to go on");
  assert.deepEqual([state.on.review, state.on.app, state.on.e2e], [true, false, false]);
  assert.deepEqual(spec.setup.first, ["project", "people", "areas", "kind", "ai.tools"], "the few things to check first");
  assert.deepEqual(spec.topics.map(({ id }) => id), normalize(settingsSpec(DEFAULTS, statesOf(DEFAULTS, null))).spec.topics.map(({ id }) => id), "the same pages as the settings have later");
});

test("in a repository it starts from what is there, each said with where it was seen", () => {
  const { spec, start, problems } = folder({ "README.md": "# **Acme** Notes\n\nText.\n", "package.json": JSON.stringify({ name: "x", dependencies: { "react-dom": "19", pg: "8" } }), "apps/web/a": "", "apps/api/a": "", ".husky/pre-commit": "", "AGENTS.md": "our rules" });
  assert.deepEqual(problems, []);
  assert.deepEqual(start("project"), { value: "Acme Notes", from: "From README.md" });
  assert.deepEqual(start("areas"), { value: [{ id: "api", prefix: "API", docs: "docs/api" }, { id: "web", prefix: "WEB", docs: "docs/web" }], from: "From the folders in apps/" });
  assert.equal(start("hooks.chain").value, ".husky");
  assert.deepEqual(start("review.dataEngines"), { value: ["postgres"], from: "Seen in package.json" });
  assert.equal(start("app.kind").value, "web");
  assert.equal(RULES.settingsState(spec.questions, {}).on.app, true);
  assert.ok(spec.setup.notes.some((line) => line.startsWith("Your AGENTS.md, written by hand, is replaced")));
});

test("what the page starts from is a set-up init takes, and more people, a board, and a feature off go through", () => {
  const { spec } = folder();
  const answers = (change = () => {}) => {
    const A = {};
    change(A);
    return initAnswers(spec, A, "v9.9.9");
  };
  const first = answers();
  assert.deepEqual(first.gaps, []);
  assert.deepEqual(answerProblems(first.answers), []);
  assert.deepEqual(first.answers.people[0].roles, ["owner", "designer", "developer", "reviewer"], "one person holds every role");
  assert.deepEqual(first.answers.plugins, ["core", "review", "testdata", "design", "release"]);
  const more = answers((A) => {
    A.project = { fields: { people: [{ name: "Ana ", roles: ["owner", "designer", "reviewer"], handle: "" }, { name: "Fen", roles: ["developer"] }] } };
    A.board = { fields: { "features.board": "on", "board.boardId": "123" } };
    RULES.setSwitch(spec.questions, A, spec.questions.find((q) => q.id === "release"), false);
  }).answers;
  assert.deepEqual(answerProblems(more), []);
  assert.deepEqual(more.people, [{ name: "Ana", roles: ["owner", "designer", "reviewer"] }, { name: "Fen", roles: ["developer"] }]);
  assert.deepEqual([more.config.board, more.config.features, more.plugins.includes("release")], [{ boardId: "123" }, undefined, false], "its setting alone turns the board on");
  // What the page would not have sent is refused, not guessed at.
  const gaps = (people) => answers((A) => { A.project = { fields: { people } }; }).gaps.join();
  assert.match(gaps([]), /people must be filled in/);
  assert.match(gaps([{ name: "Ana", roles: ["owner"] }, { name: "Fen", roles: ["developer"] }]), /Nobody has Designer, Reviewer/);
  assert.match(gaps([{ name: "Ana", email: "nope" }]), /1: Email: An email address/);
});

test("what is recommended builds on what the page shows, so taking it loses neither the docs check nor the project's own scopes", () => {
  const { spec } = folder({ "package.json": JSON.stringify({ name: "acme", scripts: { test: "vitest run", lint: "eslint ." } }), "apps/web/a": "", "apps/api/a": "" });
  const at = (id) => spec.questions.flatMap((q) => q.fields).find((f) => f.id === id);
  assert.deepEqual(plain(at("check.steps").recommended.value).map(({ name }) => name), ["docs", "test", "lint"]);
  assert.equal(at("scopes").recommended, null, "release is there already");
  assert.ok(["api", "web", "release"].every((word) => at("scopes").value.includes(word)));
});

test("a README line of any length is read at once", () => {
  const started = Date.now();
  const { start } = folder({ "README.md": `# a${" ".repeat(20000)}b\n` });
  assert.ok(Date.now() - started < 10000, "the command itself takes a fraction of a second");
  assert.equal(start("project").value, "a");
  assert.equal(folder({ "README.md": `# Acme Notes [![CI](https://img.example.com/${"x".repeat(150)})](https://example.com/ci) ![npm](https://img.example.com/npm)\n` }).start("project").value, "Acme Notes", "its badges are no part of a name");
  assert.equal(folder({ "README.md": "# Acme *Notes* ##\n" }).start("project").value, "Acme Notes");
});

test("admins may merge past the rules only where the page shows it, with one reviewer among several people", () => {
  const { root } = folder({ "README.md": "# Acme Notes\n" });
  const { spec } = normalize(setupSpec(root));
  const people = [{ name: "Ana", roles: ["owner", "designer", "reviewer"] }, { name: "Fen", roles: ["developer"] }];
  const row = (id) => spec.questions.find((q) => q.fields.some((f) => f.id === id)).id;
  const written = (bypass) => {
    const A = { [row("people")]: { fields: { people, team: "team" } }, ...(bypass ? { [row("github.adminBypass")]: { fields: { "github.adminBypass": bypass } } } : {}) };
    const { answers, gaps } = initAnswers(spec, A, "v1.0.0");
    assert.deepEqual(gaps, []);
    return configFrom(answers).github?.adminBypass;
  };
  assert.equal(written(), false, "left as the page shows it, off");
  assert.equal(written("true"), true, "turned on there");
});

test("--from says what it would write and writes nothing, then --write sets the project up", () => {
  const { root, wf, send, read } = folder({ "README.md": "# Acme Notes\n", "package.json": '{ "name": "acme", "scripts": { "check": "mine" } }' });
  assert.equal(wf("init", "--from", "settings").status, 2, "no answers yet");
  send();
  const dry = wf("init", "--from", "settings");
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /"project": "Acme Notes"/);
  assert.match(dry.stdout, /Would be written \(\d+\): \.workflow\/config\.json, /);
  assert.match(dry.stdout, /Would be merged \(1\): package\.json/);
  assert.ok(!existsSync(join(root, ".workflow")) && !existsSync(join(root, "docs")), "nothing is written");
  const done = wf("init", "--from", "settings", "--write");
  assert.equal(done.status, 0, done.stdout + done.stderr);
  const config = JSON.parse(read(".workflow/config.json"));
  assert.deepEqual([config.project, config.team, config.features], ["Acme Notes", "solo", { app: "off", e2e: "off" }]);
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.scripts.check, "mine");
  assert.match(pkg.devDependencies["freeorbit-workflow"], new RegExp(`#v${VERSION.replaceAll(".", "\\.")}$`), "pinned to the kit that set it up");
  assert.match(read("AGENTS.md"), /Ana Silva/);
  assert.equal(wf("doc:check").status, 0);
  // Set up once: asked again, it says where settings are changed.
  const again = wf("init", "--ask");
  assert.equal(again.status, 2);
  assert.match(again.stdout, /npx wf config --ask/);
});

test("a page that is not a set-up, a wrong call, and answers to an older page are refused with nothing written", () => {
  const { root, wf, send } = folder();
  assert.equal(wf("init", "--ask", "more").status, 2);
  assert.equal(wf("init", "--form", "settings").status, 2);
  assert.equal(wf("init", "--from", "../x").status, 2);
  send();
  writeFileSync(join(root, ".cache/view/answers/settings.json"), JSON.stringify({ hash: "older", answers: {} }));
  assert.match(wf("init", "--from", "settings", "--write").stdout, /older page/);
  assert.ok(!existsSync(join(root, ".workflow")));
});

test("what the dry run lists is what --write writes, and what it would replace or leave is said", () => {
  const { root, git, wf, send, read, spec } = folder({ "docs/workflow/releasing.md": "ours", ".gitattributes": "*.png binary\n", "AGENTS.md": "our rules", ".gitignore": ".cache/\n", "opencode.json": "{}", "package.json": "{}" });
  assert.ok(spec.setup.notes.some((line) => line.startsWith("Overwritten, with no copy kept: docs/workflow/releasing.md.")));
  git("add", "-A");
  git("commit", "-q", "-m", "one");
  send((A) => { A.github = { fields: { "github.prTemplate": "true", "github.dependabot": "true" } }; });
  const said = wf("init", "--from", "settings").stdout;
  assert.match(said, /Would be replaced by the kit's, with no copy kept \(1\): docs\/workflow\/releasing\.md\n/);
  assert.match(said, /Would be copied to docs\/archive, then replaced \(1\): AGENTS\.md\n/);
  const listed = [...said.matchAll(/^Would be (?!left|kept)[^:]*: (.*)$/gm)].flatMap(([, files]) => files.split(", "));
  const { status, stdout } = wf("init", "--from", "settings", "--write");
  assert.equal(status, 0, stdout);
  const changed = git("status", "--porcelain", "-uall").split("\n").filter(Boolean).map((line) => line.slice(3));
  // The hooks, the skills denied, OpenCode's files, and the copies are said in words.
  assert.deepEqual(changed.filter((file) => !/^(?:\.workflow\/(?:hooks|denied-skills\.json$)|\.opencode|docs\/archive)(?:\/|$)/.test(file)).sort(), listed.sort());
  assert.ok(existsSync(join(root, "docs/archive")) && read(".gitattributes").startsWith("*.png binary\n"));
});

test("a file of the project's own that a switch would write is said before, not after", () => {
  const { wf, send } = folder({ ".github/pull_request_template.md": "ours" });
  send((A) => { A.github = { fields: { "github.prTemplate": "true" } }; });
  assert.match(wf("init", "--from", "settings").stdout, /Would be left, and set-up ends with exit 1: \.github\/pull_request_template\.md: hand-written/);
});

test("work that lands on master is set up on master, with or without a remote, and one of main on main", () => {
  assert.match(folder({ "a.txt": "a" }).wf("init", "--from", "settings", "--base").stdout, /Usage/);
  for (const [branch, base] of [["master", "master"], ["trunk", "trunk"], ["main", undefined]]) {
    const { wf, send, read, spec, git } = folder({ "a.txt": "a" }, { branch });
    assert.ok(spec.setup.notes.some((line) => line.startsWith(`Finished work goes into your ${branch} branch`)));
    assert.ok(spec.setup.notes.some((line) => /git hooks are switched on\.$/.test(line)), "what set-up changes on this computer is said, and no hook of theirs where there is none");
    git("add", "a.txt");
    git("commit", "-q", "-m", "one");
    if (branch === "main") git("switch", "-q", "-c", "app/x");
    send();
    assert.equal(wf("init", "--from", "settings", "--write").status, 0);
    assert.equal(JSON.parse(read(".workflow/config.json")).design?.base, base);
  }
});

test("the project's own hooks folder, an app in a subfolder, and a README's real name are found", () => {
  const { start, spec } = folder({ ".githooks/pre-commit": "", "apps/desktop/src-tauri/tauri.conf.json": "{}", "README.md": "Acme\n====\n\n```sh\n# install deps\n```\n", "package.json": '{ "name": "@acme/my_notes" }' }, { hooks: ".githooks" });
  assert.deepEqual(start("hooks.chain"), { value: ".githooks", from: "Found core.hooksPath .githooks" });
  assert.equal(RULES.settingsState(spec.questions, {}).on.app, true);
  assert.deepEqual(start("project"), { value: "my_notes", from: "From package.json" });
  assert.equal(folder({ "README.md": "# my_app_name\n" }).start("project").value, "my_app_name");
  assert.equal(folder({ "README.md": "#\n\nA paragraph\n\n# _Acme_ `Notes`\n" }).start("project").value, "Acme Notes");
});

test("wrong answers are named, with how the page is asked again; a folder with only a space after docs/ is one", () => {
  const { wf, send, root, spec } = folder();
  const sent = {};
  sent.project = { fields: { areas: [{ id: "app", prefix: "APP", docs: "docs/ " }] } };
  assert.match(initAnswers(spec, sent, "v9.9.9").gaps.join(), /areas: 1: Docs folder: A folder under docs\//);
  send((A) => { A.git = { fields: { "branches.pattern": "feature/(" } }; });
  const found = wf("init", "--from", "settings", "--write");
  assert.equal(found.status, 1);
  assert.match(found.stdout, /branches\.pattern/);
  assert.match(found.stdout, /wf ask reply settings <row>/);
  assert.ok(!existsSync(join(root, ".workflow")));
});

test("answers in a file can be said first too", () => {
  const { root, wf } = folder();
  writeFileSync(join(root, "answers.json"), JSON.stringify({ project: "Acme", people: [{ name: "Ana", roles: ["owner"] }], areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], plugins: ["core"], kit: { tag: "v9.9.9" } }));
  assert.match(wf("init", "answers.json", "--dry-run").stdout, /Would be written \(\d+\): \.workflow\/config\.json/);
  assert.ok(!existsSync(join(root, ".workflow")));
});

test("a branch in hand among others is not taken for the one work lands on, and --base says which it is", () => {
  const { wf, send, git, read } = folder({ "a.txt": "a" }, { branch: "trunk", commits: ["one"] });
  git("switch", "-q", "-c", "feat/y");
  const { spec } = normalize(JSON.parse(wf("init", "--ask").stdout));
  assert.ok(spec.setup.notes.some((line) => line.startsWith("Your main branch was not found, so main is used")));
  send();
  assert.match(wf("init", "--from", "settings").stdout, /^Work lands on main,/m);
  assert.match(wf("init", "--from", "settings", "--base", "trunk").stdout, /^Work lands on trunk,/m);
  assert.equal(wf("init", "--from", "settings", "--base", "trunk", "--write").status, 0);
  assert.equal(JSON.parse(read(".workflow/config.json")).design.base, "trunk");
});

test("what would stop a set-up part way stops it before it starts, and a setting that writes no GitHub file lists none", () => {
  for (const [files, said] of [[{ docs: "a file" }, /a file stands where its folder goes/], [{ "opencode.json": "{ // mine\n}" }, /opencode\.json is not valid JSON/]]) {
    const { root, wf, send } = folder(files);
    send();
    const dry = wf("init", "--from", "settings");
    assert.equal(dry.status, 1);
    assert.match(dry.stdout, said);
    const written = wf("init", "--from", "settings", "--write");
    assert.equal(written.status, 1);
    assert.match(written.stdout, said);
    assert.ok(!existsSync(join(root, ".workflow")), "nothing is written");
  }
  const answers = { project: "Acme", people: [{ name: "Ana", roles: ["owner"] }], areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], plugins: ["core"], kit: { tag: "v9.9.9" }, config: { github: { checkWorkflow: true, prTemplate: true } } };
  const { wf } = folder({ "answers.json": JSON.stringify(answers) });
  const { stdout } = wf("init", "answers.json", "--dry-run");
  assert.match(stdout, /Would be left, and set-up ends with exit 1: github\.check\.command is empty/);
  assert.doesNotMatch(stdout, /pull_request_template/);
});

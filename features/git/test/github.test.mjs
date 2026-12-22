import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge, valueProblems } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { featuresOn } from "../../config/lib/switches.mjs";
import { doctorSteps } from "../../setup/lib/doctor.mjs";
import { ecosystems, holders, ruleset, rulesetBlocked, syncGithub, trackWorkflowState } from "../lib/github.mjs";
import { syncLabels } from "../lib/github-issues.mjs";

const PEOPLE = [
  { name: "Ana", handle: "ana", roles: ["owner", "reviewer"] },
  { name: "Bo", handle: "bo", roles: ["designer", "developer:frontend"] },
];
const config = (github = {}, more = {}) => merge(DEFAULTS, { people: PEOPLE, team: "team", github, ...more });
/** The ruleset with the features on as a project with no .claude/settings.json has them. */
const rulesetOf = (settings) => ruleset(settings, featuresOn(settings, "/nowhere"));
/** wf doctor's review workflow line, as { level, note }. */
function reviewWorkflowState(root, settings) {
  const [, run] = doctorSteps(root, { config: settings }).find(([label]) => label === "the review workflow is in step");
  const { status, note } = run();
  return status === "OK" ? { level: "ok" } : { level: status.toLowerCase(), note };
}

test("sync writes only the files switched on, check finds drift, and a switch turned off removes its file", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-github-"));
  writeFileSync(join(root, "package.json"), "{}");
  const on = config({ prTemplate: true, codeowners: true, dependabot: true });
  assert.deepEqual(syncGithub(root, on).problems.sort(), [
    ".github/CODEOWNERS: missing, run wf github sync",
    ".github/dependabot.yml: missing, run wf github sync",
    ".github/pull_request_template.md: missing, run wf github sync",
  ]);
  assert.equal(syncGithub(root, on, { write: true }).changed, 3);
  assert.deepEqual(syncGithub(root, on).problems, []);
  assert.match(readFileSync(join(root, ".github/CODEOWNERS"), "utf8"), /^\* @ana$/m);
  assert.match(readFileSync(join(root, ".github/CODEOWNERS"), "utf8"), /^\/docs\/design\/frames\/ @bo$/m);
  assert.match(readFileSync(join(root, ".github/pull_request_template.md"), "utf8"), /needs designer/);
  assert.match(readFileSync(join(root, ".github/dependabot.yml"), "utf8"), /package-ecosystem: npm/);
  const off = config({ prTemplate: true });
  assert.deepEqual(syncGithub(root, off).problems.sort(), [
    ".github/CODEOWNERS: its github switch is off, run wf github sync to remove it",
    ".github/dependabot.yml: its github switch is off, run wf github sync to remove it",
  ]);
  syncGithub(root, off, { write: true });
  assert.equal(existsSync(join(root, ".github/CODEOWNERS")), false);
  assert.equal(existsSync(join(root, ".github/pull_request_template.md")), true);
});

test("a hand-written file is never overwritten, and the check workflow needs its command", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-github-"));
  mkdirSync(join(root, ".github"), { recursive: true });
  writeFileSync(join(root, ".github/pull_request_template.md"), "mine");
  assert.deepEqual(syncGithub(root, config({ prTemplate: true }), { write: true }).problems, [".github/pull_request_template.md: hand-written; delete it or turn its github switch off"]);
  assert.equal(readFileSync(join(root, ".github/pull_request_template.md"), "utf8"), "mine");
  assert.match(syncGithub(root, config({ checkWorkflow: true })).problems[0], /needs the command/);
  syncGithub(root, config({ checkWorkflow: true, check: { command: "npm test", setup: ["npm ci"] } }), { write: true });
  assert.match(readFileSync(join(root, ".github/workflows/check.yml"), "utf8"), /- run: npm ci\n {6}- run: npm test\n$/);
  assert.match(readFileSync(join(root, ".github/workflows/check.yml"), "utf8"), /fetch-depth: 0\n/);
});

test("the ruleset follows the team and the switches, and a free private repository gets none", () => {
  assert.match(rulesetBlocked(config()), /no rulesets/);
  assert.equal(rulesetBlocked(config({ public: true })), null);
  assert.equal(rulesetBlocked(config({ plan: "team" })), null);
  const team = rulesetOf(config({ plan: "team", codeowners: true, checkWorkflow: true }));
  assert.equal(team.rules.find((rule) => rule.type === "pull_request").parameters.required_approving_review_count, 1);
  assert.equal(team.rules.find((rule) => rule.type === "pull_request").parameters.require_code_owner_review, true);
  assert.ok(team.rules.some((rule) => rule.type === "required_status_checks"));
  assert.equal(rulesetOf(config({}, { team: "solo" })).rules.find((rule) => rule.type === "pull_request").parameters.required_approving_review_count, 0);
  assert.deepEqual(holders(config(), "developer"), ["@bo"]);
});

test("Dependabot covers the ecosystems the project holds", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-github-"));
  for (const file of ["package.json", "Cargo.toml"]) writeFileSync(join(root, file), "");
  mkdirSync(join(root, ".github/workflows"), { recursive: true });
  assert.deepEqual(ecosystems(root), ["npm", "cargo", "github-actions"]);
});

test("generated workflows pin every action by commit, and check flags a workflow that does not (SEC-080)", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-github-pins-"));
  writeFileSync(join(root, "package.json"), "{}");
  const on = config(GROUPED, { ...STEPS, board: { boardId: "42" } });
  syncGithub(root, on, { write: true });
  for (const file of ["check.yml", "board-sync.yml"]) {
    const uses = readFileSync(join(root, ".github/workflows", file), "utf8").match(/uses: .*/g);
    assert.ok(uses.length > 0, file);
    for (const line of uses) assert.match(line, /^uses: [\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/, `${file}: ${line}`);
  }
  assert.deepEqual(syncGithub(root, on).problems, []);
  writeFileSync(join(root, ".github/workflows/mine.yml"), "jobs:\n  a:\n    steps:\n      - uses: actions/checkout@v4\n      - uses: ./local\n      - uses: docker://alpine@sha256:" + "a".repeat(64) + "\n      - uses: \"actions/cache@" + "b".repeat(40) + "\"\n");
  assert.deepEqual(syncGithub(root, on).problems, [".github/workflows/mine.yml:4: actions/checkout@v4 is not pinned to a commit; use its full SHA with the version as a comment"]);
});

test("a pnpm project's workflow installs the pnpm its packageManager names, and none is a problem (SEC-080)", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-github-pnpm-"));
  writeFileSync(join(root, "pnpm-lock.yaml"), "");
  writeFileSync(join(root, "package.json"), JSON.stringify({ packageManager: "pnpm@12.15.0+sha512.abc" }));
  const board = config({}, { board: { boardId: "42" } });
  syncGithub(root, board, { write: true });
  assert.match(readFileSync(join(root, ".github/workflows/board-sync.yml"), "utf8"), /- run: npm install --global pnpm@12\.15\.0\n/);
  writeFileSync(join(root, "package.json"), "{}");
  assert.deepEqual(syncGithub(root, board, { write: true }).problems, ["package.json: a pnpm project needs packageManager, such as \"pnpm@10.0.0\", so the board-sync workflow installs that pnpm and no other"]);
  // With the board switched off there is no workflow to install for, so nothing stops sync.
  const off = merge(board, { features: { board: "off" } });
  assert.deepEqual(syncGithub(root, off, { write: true }).problems, []);
  assert.ok(!existsSync(join(root, ".github/workflows/board-sync.yml")), "the workflow written while the board was on is removed");
});

test("with no check groups, the check workflow is the one job it always was", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-github-single-"));
  syncGithub(root, config({ checkWorkflow: true, check: { command: "npx wf check", setup: ["npm ci"] } }), { write: true });
  assert.equal(readFileSync(join(root, ".github/workflows/check.yml"), "utf8"), `# Generated by wf github sync from .workflow/config.json; change the config, not this file.
name: Check
on:
  pull_request:
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          # A check step with paths runs only when the branch changes them, found from its merge-base with the base.
          fetch-depth: 0
          # No later step pushes, so the token is not kept in .git/config for them.
          persist-credentials: false
      - run: npm ci
      - run: npx wf check
`);
});

const GROUPED = {
  checkWorkflow: true,
  check: {
    command: "npx wf check",
    setup: ["pnpm install --frozen-lockfile"],
    groups: { web: { setup: ["npx playwright install chromium"] }, analysis: { apt: ["tesseract-ocr", "qpdf"], aptCache: true, timeout: 30 } },
  },
};
const STEPS = { check: { steps: [{ name: "docs", command: "a" }, { name: "web", command: "b", group: "web" }, { name: "analysis", command: "c", group: "analysis" }] } };

test("with check groups, the workflow runs a job for each group, and one job named check needs them all", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-github-groups-"));
  assert.deepEqual(syncGithub(root, config(GROUPED, STEPS), { write: true }).problems, []);
  const text = readFileSync(join(root, ".github/workflows/check.yml"), "utf8");
  const job = (id) => text.split(new RegExp(`^  ${id}:\\n`, "m"))[1]?.split(/^ {2}\S/m)[0] ?? "";
  assert.match(text, /^concurrency:\n {2}group: \$\{\{ github\.workflow \}\}-\$\{\{ github\.event\.pull_request\.number \|\| github\.ref \}\}\n {2}cancel-in-progress: true$/m, "a newer push cancels the run still going");
  for (const [id, name, minutes] of [["group-web", "web", 20], ["group-analysis", "analysis", 30], ["group-rest", "rest", 20]]) {
    assert.match(job(id), new RegExp(`^ {4}name: check \\(${name}\\)\\n {4}runs-on: ubuntu-24\\.04\\n {4}timeout-minutes: ${minutes}\\n`), id);
    assert.match(job(id), /persist-credentials: false\n {6}- run: "pnpm install --frozen-lockfile"\n/, `${id}: the shared setup`);
    assert.match(job(id), new RegExp(`- run: "npx wf check --group ${name}"\\n$`), `${id}: runs its group`);
  }
  assert.match(job("group-web"), /- run: "npx playwright install chromium"\n/, "a group's own setup");
  assert.doesNotMatch(job("group-web"), /fetch-depth/, "a group with no step that has paths clones only the last commit");
  const pathed = config({ ...GROUPED, check: { ...GROUPED.check, groups: {} } }, { check: { steps: [{ name: "web", command: "b", group: "web", paths: ["web/**"] }] } });
  assert.deepEqual(syncGithub(root, pathed, { write: true }).problems, []);
  assert.match(readFileSync(join(root, ".github/workflows/check.yml"), "utf8"), /fetch-depth: 2/, "one with paths reads the pull request's merge commit and its base");
  const slowOnly = config({ ...GROUPED, check: { ...GROUPED.check, groups: {} } }, { check: { steps: [{ name: "web", command: "b", group: "web" }, { name: "e2e", command: "c", group: "web", slow: true, paths: ["web/**"] }] } });
  assert.deepEqual(syncGithub(root, slowOnly, { write: true }).problems, []);
  assert.doesNotMatch(readFileSync(join(root, ".github/workflows/check.yml"), "utf8"), /fetch-depth/, "a slow step with paths does not run on a pull request, so nothing reads the history");
  const docs = config({ ...GROUPED, check: { ...GROUPED.check, groups: {} } }, { check: { steps: [{ name: "docs", command: "npx --no wf doc:check" }, { name: "web", command: "b", group: "web" }] } });
  assert.deepEqual(syncGithub(root, docs, { write: true }).problems, []);
  assert.equal(readFileSync(join(root, ".github/workflows/check.yml"), "utf8").match(/wf doc:check finds the chunks .*\n {10}fetch-depth: 2\n/g)?.length, 1, "the group that runs wf doc:check reads the base's done list, and no other does");
  assert.doesNotMatch(job("group-rest"), /playwright|apt-get/, "only the group that needs a toolchain installs it");
  const analysis = job("group-analysis");
  assert.match(analysis, /uses: actions\/cache@[0-9a-f]{40} # v\d+\.\d+\.\d+\n {8}env:\n {10}SEGMENT_DOWNLOAD_TIMEOUT_MINS: "3"\n {8}with:\n {10}path: ~\/\.cache\/wf-apt\n {10}key: apt-\$\{\{ runner\.os \}\}-\$\{\{ steps\.image\.outputs\.image \}\}-[0-9a-f]{12}\n/, "the packages kept, keyed on the runner image and the list");
  assert.match(analysis, /sudo env DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1 NEEDRESTART_MODE=l apt-get install --yes --no-install-recommends -o Dir::Cache::Archives="\$HOME\/\.cache\/wf-apt" qpdf tesseract-ocr\n/, "the packages, sorted, with no service restarts, past sudo's reset of the env, and output kept in the log");
  assert.ok(analysis.indexOf("apt-get install") < analysis.indexOf("wf check --group analysis"));
  assert.match(analysis, /- run: "npx wf check --group analysis"\n$/);
  const check = job("check");
  assert.match(check, /^ {4}needs: \[group-web, group-analysis, group-rest\]\n {4}if: always\(\)\n/);
  assert.match(check, /WEB_RESULT: \$\{\{ needs\['group-web'\]\.result \}\}\n/);
  assert.doesNotMatch(check, /^ {4}name:/m, "its context stays check, as the ruleset requires");
  const key = (list) => {
    syncGithub(root, config({ ...GROUPED, check: { ...GROUPED.check, groups: { analysis: { apt: list, aptCache: true } } } }, STEPS), { write: true });
    return readFileSync(join(root, ".github/workflows/check.yml"), "utf8").match(/key: apt-.*-([0-9a-f]{12})/)[1];
  };
  assert.equal(key(["qpdf", "tesseract-ocr"]), key(["tesseract-ocr", "qpdf"]), "the order of the list is not a new cache");
  assert.notEqual(key(["qpdf"]), key(["qpdf", "tesseract-ocr"]), "a new package is");
  syncGithub(root, config({ ...GROUPED, check: { ...GROUPED.check, groups: { analysis: { apt: ["qpdf"] } } } }, STEPS), { write: true });
  const uncached = readFileSync(join(root, ".github/workflows/check.yml"), "utf8");
  assert.doesNotMatch(uncached, /actions\/cache|Dir::Cache/, "without aptCache, apt installs with no cache");
  assert.match(uncached, /apt-get install --yes --no-install-recommends qpdf\n/);
});

// A pull request's own cache serves only that pull request, so a cache is saved on the base branch, which every pull request reads.
test("a group's cargo cache is brought back on a pull request and saved only by a push to the base branch", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-github-cargo-"));
  const steps = { check: { steps: [{ name: "docs", command: "a" }, { name: "lint", command: "b", group: "lint", paths: ["src/**"] }, { name: "tests", command: "c", group: "tests", paths: ["src/**"] }] } };
  const cached = config({ ...GROUPED, check: { ...GROUPED.check, groups: { lint: { apt: ["libssl-dev"], setup: ["rustup component add clippy"], cache: ["cargo"] }, tests: { cache: ["cargo"] } } } }, steps);
  assert.deepEqual(syncGithub(root, cached, { write: true }).problems, ["github.check.groups: lint, tests keep a cargo cache, which is for a Cargo workspace at the project's root, and there is no Cargo.toml there"], "with no workspace at the root, the cache would find nothing and only say so in its log");
  writeFileSync(join(root, "Cargo.toml"), "[workspace]\n");
  assert.deepEqual(syncGithub(root, cached, { write: true }).problems, []);
  const text = readFileSync(join(root, ".github/workflows/check.yml"), "utf8");
  const job = (id) => text.split(new RegExp(`^  ${id}:\\n`, "m"))[1]?.split(/^ {2}\S/m)[0] ?? "";
  assert.match(text, /^on:\n {2}pull_request:\n {2}push:\n {4}branches: \["main"\]\npermissions:/m, "a push to the base branch runs it, to save the caches");
  assert.match(text, /^concurrency:\n {2}group: \$\{\{ github\.workflow \}\}-\$\{\{ github\.event\.pull_request\.number \|\| github\.sha \}\}\n {2}cancel-in-progress: true$/m, "each push to the base is its own group, so none is cancelled or left waiting; a pull request's newer push still cancels its run");
  const lint = job("group-lint");
  assert.match(lint, /- run: "rustup component add clippy"\n {6}- name: Bring back the Rust build\n {8}uses: Swatinem\/rust-cache@[0-9a-f]{40} # v\d+\.\d+\.\d+\n {8}with:\n(?: {10}#.*\n)* {10}save-if: \$\{\{ github\.event_name == 'push' \}\}\n(?: {10}#.*\n)* {10}cache-bin: false\n {6}- run: "npx wf check --group lint"\n$/, "after the toolchain and its setup, before the steps, saved only on a push");
  assert.ok(lint.indexOf("apt-get install") < lint.indexOf("rust-cache"), "after the system packages too");
  assert.match(job("group-tests"), /rust-cache@/);
  assert.doesNotMatch(job("group-rest"), /rust-cache/, "only a group that asks keeps a cache");
  assert.doesNotMatch(lint, /shared-key|key:/, "each group's job keys its own cache, by its job id, so clippy's build and the tests' do not overwrite each other");
  const plain = config(GROUPED, STEPS);
  syncGithub(root, plain, { write: true });
  const uncached = readFileSync(join(root, ".github/workflows/check.yml"), "utf8");
  assert.match(uncached, /^on:\n {2}pull_request:\npermissions:/m, "with no cache, a pull request alone runs it, as before");
  assert.match(uncached, /^ {2}group: \$\{\{ github\.workflow \}\}-\$\{\{ github\.event\.pull_request\.number \|\| github\.ref \}\}\n {2}cancel-in-progress: true$/m);
});

test("sync refuses check groups that drifted from the steps, and writes nothing", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-github-drift-"));
  const drifted = config({ ...GROUPED, check: { ...GROUPED.check, groups: { ...GROUPED.check.groups, gone: {} } } }, STEPS);
  assert.deepEqual(syncGithub(root, drifted, { write: true }).problems, ["github.check.groups names gone, which no check step is in; give a step \"group\": \"gone\", or remove it"]);
  assert.equal(existsSync(join(root, ".github/workflows/check.yml")), false);
});

test("the issue forms carry the areas and the chooser's links, and replace the kit's old markdown templates", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-github-"));
  mkdirSync(join(root, ".github/ISSUE_TEMPLATE"), { recursive: true });
  writeFileSync(join(root, ".github/ISSUE_TEMPLATE/story.md"), "---\nname: Story\n---\n<!-- Generated by wf github sync from .workflow/config.json; change the config, not this file. -->\n");
  writeFileSync(join(root, ".github/ISSUE_TEMPLATE/bug.md"), "mine");
  const areas = [{ id: "app", prefix: "APP", docs: "docs/app" }, { id: "uplink", prefix: "GM", docs: "docs/uplink" }];
  const on = config({ issueTemplates: true, public: true, discussions: true }, { areas });
  assert.deepEqual(syncGithub(root, on).problems, ['github.repo is empty: the issue forms\' links to Discussions and private security reports need the repository, such as "owner/name"']);
  const named = config({ issueTemplates: true, public: true, discussions: true, repo: "acme/shop" }, { areas });
  assert.deepEqual(syncGithub(root, named).problems.sort(), [
    ".github/ISSUE_TEMPLATE/bug.yml: missing, run wf github sync",
    ".github/ISSUE_TEMPLATE/config.yml: missing, run wf github sync",
    ".github/ISSUE_TEMPLATE/story.md: replaced by .github/ISSUE_TEMPLATE/story.yml, run wf github sync to remove it",
    ".github/ISSUE_TEMPLATE/story.yml: missing, run wf github sync",
  ]);
  assert.equal(syncGithub(root, named, { write: true }).changed, 4);
  assert.deepEqual(syncGithub(root, named).problems, []);
  const read = (name) => readFileSync(join(root, ".github/ISSUE_TEMPLATE", name), "utf8");
  assert.equal(existsSync(join(root, ".github/ISSUE_TEMPLATE/story.md")), false);
  // A hand-written file at an old path is the project's own.
  assert.equal(read("bug.md"), "mine");
  assert.match(read("story.yml"), /^labels: \["story"\]$/m);
  assert.match(read("bug.yml"), /- "app \(APP\)"\n {8}- "uplink \(GM\)"\n {8}- "Not sure"\n/);
  assert.match(read("bug.yml"), /such as APP-01/);
  assert.match(read("bug.yml"), /An issue is public/);
  assert.match(read("config.yml"), /^blank_issues_enabled: false$/m);
  assert.match(read("config.yml"), /url: "https:\/\/github.com\/acme\/shop\/discussions"/);
  assert.match(read("config.yml"), /url: "https:\/\/github.com\/acme\/shop\/security\/advisories\/new"/);
  // A private repository with no Discussions and no areas: no links, so no repo needed, and no area field.
  const quiet = config({ issueTemplates: true, blankIssues: true });
  syncGithub(root, quiet, { write: true });
  assert.equal(read("config.yml").split("\n").slice(1).join("\n"), "blank_issues_enabled: true\n");
  assert.doesNotMatch(read("bug.yml"), /id: area/);
  assert.doesNotMatch(read("bug.yml"), /An issue is public/);
  // A chooser config the project wrote is kept, and with the switch off an old template is removed as switched off.
  writeFileSync(join(root, ".github/ISSUE_TEMPLATE/config.yml"), "blank_issues_enabled: false\n");
  writeFileSync(join(root, ".github/ISSUE_TEMPLATE/bug.md"), "<!-- Generated by wf github sync from .workflow/config.json; change the config, not this file. -->\n");
  assert.deepEqual(syncGithub(root, quiet).problems, ['.github/ISSUE_TEMPLATE/bug.md: replaced by .github/ISSUE_TEMPLATE/bug.yml, run wf github sync to remove it']);
  assert.ok(syncGithub(root, config()).problems.includes(".github/ISSUE_TEMPLATE/bug.md: its github switch is off, run wf github sync to remove it"));
  assert.equal(read("config.yml"), "blank_issues_enabled: false\n");
});

test("github.repo and github.labels hold only what the forms' links and gh's arguments can take", () => {
  const problems = (github) => valueProblems(config(github)).filter((problem) => problem.startsWith("github."));
  assert.deepEqual(problems({ repo: "acme/shop.web", labels: [{ name: "good first issue", color: "7057FF", description: "Good for newcomers" }, { name: "x", color: "000000" }] }), []);
  for (const repo of ["acme", "acme/shop/x", "https://github.com/acme/shop", 7]) assert.match(problems({ repo }).join(), /github.repo is the repository as owner\/name/, String(repo));
  const bad = [{ name: "-x", color: "000000" }, { name: " x", color: "000000" }, { name: "x".repeat(51), color: "000000" }, { name: "a,b", color: "000000" }, { name: "a\u0000b", color: "000000" }, { name: "x", color: "#fff" }, { name: "x", color: "000000", description: "d".repeat(101) }, { name: "x", color: "000000", description: "a\nb" }, "bug"];
  for (const label of bad) assert.equal(problems({ labels: [label] }).length, 1, JSON.stringify(label));
  assert.match(problems({ labels: "bug" })[0], /github.labels is a list/);
});

test("labels: the forms' and the config's, made or edited through gh, and none deleted", () => {
  const calls = [];
  const gh = (labels) => (args) => {
    calls.push(args);
    return args[1] === "list" ? { status: 0, stdout: JSON.stringify(labels) } : { status: 0, stdout: "" };
  };
  assert.deepEqual(syncLabels(config(), gh([])), { problems: [], changed: 0, wanted: 0 });
  assert.equal(calls.length, 0);
  const on = config({ issueTemplates: true, labels: [{ name: "data", color: "0E8A16", description: "Wrong data" }, { name: "Bug", color: "ff0000" }] });
  const have = [
    { name: "bug", color: "d73a4a", description: "Something isn't working" },
    { name: "story", color: "a2eeef", description: "Something a user should be able to do" },
    { name: "wontfix", color: "ffffff", description: "" },
  ];
  assert.deepEqual(syncLabels(on, gh(have)).problems, ["label Bug: its name, colour, or description differs, run wf github labels --write", "label data: missing, run wf github labels --write"]);
  calls.length = 0;
  assert.deepEqual(syncLabels(on, gh(have), { write: true }), { problems: [], changed: 2, wanted: 3 });
  // The config's Bug wins over the form's, is edited by the name GitHub holds, and keeps the description it has.
  assert.deepEqual(calls.slice(1), [
    ["label", "edit", "bug", "--name", "Bug", "--color", "ff0000"],
    ["label", "create", "data", "--color", "0e8a16", "--description", "Wrong data"],
  ]);
  // With github.repo set, every call names it, so gh never picks another remote.
  calls.length = 0;
  syncLabels(config({ issueTemplates: true, repo: "acme/shop" }), gh([]), { write: true });
  assert.ok(calls.every((args) => args.join(" ").includes("--repo acme/shop")));
  assert.match(syncLabels(on, () => ({ error: new Error("ENOENT") })).problems[0], /gh is not installed/);
  assert.deepEqual(syncLabels(on, () => ({ status: 0, stdout: "<html>" })).problems, ["gh label list did not answer with JSON"]);
  const refused = (args) => (args[1] === "list" ? { status: 0, stdout: "[]" } : { status: 1, stderr: "HTTP 403: Must have admin rights\n" });
  assert.deepEqual(syncLabels(on, refused, { write: true }).problems, ["label Bug: HTTP 403: Must have admin rights", "label story: HTTP 403: Must have admin rights", "label data: HTTP 403: Must have admin rights"]);
  assert.match(syncLabels(on, () => ({ error: Object.assign(new Error("timed out"), { code: "ETIMEDOUT" }) })).problems[0], /gh timed out/);
  assert.match(syncLabels(on, () => ({ status: 1, stderr: "no git remotes found\n" })).problems[0], /no git remotes found/);
});

test("doctor warns of a hand-written check workflow, and fails one the kit writes that drifted", async () => {
  const { doctorSteps } = await import("../../setup/lib/doctor.mjs");
  const root = mkdtempSync(join(tmpdir(), "wf-doctor-check-"));
  // Steps in groups, so the kit could write the check workflow.
  const grouped = merge(DEFAULTS, { check: { steps: [{ name: "docs", command: "a" }, { name: "web", command: "d", group: "web" }] }, github: { check: { command: "npx wf check", groups: {} } } });
  const step = (config) => doctorSteps(root, { config }).find(([label]) => label === "the check workflow is in step")[1]();
  assert.equal(step(grouped).status, "SKIP", "no workflow, and the kit writes none");
  mkdirSync(join(root, ".github/workflows"), { recursive: true });
  writeFileSync(join(root, ".github/workflows/check.yml"), "name: Check\n");
  assert.deepEqual(step(grouped), { status: "WARN", note: "check.yml is hand-written while github.checkWorkflow is off; check groups can write it: give each step its group in check.steps, turn github.checkWorkflow on, and run npx wf github sync", lines: [] });
  const on = merge(grouped, { github: { checkWorkflow: true } });
  assert.equal(step(on).status, "FAIL");
  assert.equal(step(on).note, ".github/workflows/check.yml: hand-written; delete it or turn its github switch off");
  writeFileSync(join(root, ".github/workflows/check.yml"), "# Generated by wf github sync from .workflow/config.json; change the config, not this file.\nname: Check\n");
  assert.deepEqual(step(grouped), { status: "FAIL", note: ".github/workflows/check.yml: its github switch is off, run wf github sync to remove it", lines: [] }, "a generated file left behind");
  assert.equal(step(on).note, ".github/workflows/check.yml: out of date, run wf github sync");
  const boardBroken = merge(on, { board: { boardId: "42", tokenEnv: "bad name" } });
  assert.doesNotMatch(step(boardBroken).note ?? "", /board|tokenEnv/, "a board problem is not this line's");
});

test("the track workflow installs the kit at the lockfile's commit, skips a bot, is required by the ruleset, and waits alone for a pin", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-github-track-"));
  const both = config({ prTemplate: true, checkWorkflow: true, check: { command: "npx wf check" } });
  const kit = (version) => {
    mkdirSync(join(root, "node_modules/freeorbit-workflow"), { recursive: true });
    writeFileSync(join(root, "node_modules/freeorbit-workflow/package.json"), JSON.stringify({ version }));
  };
  writeFileSync(join(root, "package.json"), JSON.stringify({ devDependencies: { "freeorbit-workflow": "github:freeorbit/freeorbit-workflow#v2.8.0" } }));
  // No lockfile: every other file is written, and only the track workflow waits.
  const waiting = syncGithub(root, both, { write: true });
  assert.deepEqual(waiting.problems, [".github/workflows/track.yml: the track workflow installs the kit at the commit the lockfile holds, and no lockfile names one: pin freeorbit-workflow to a tag of its repository in package.json, and run the package install"]);
  assert.ok(existsSync(join(root, ".github/pull_request_template.md")) && existsSync(join(root, ".github/workflows/check.yml")));
  // npm's lockfile, and a kit before the check: refused.
  writeFileSync(join(root, "package-lock.json"), JSON.stringify({ packages: { "node_modules/freeorbit-workflow": { resolved: "git+ssh://git@github.com/freeorbit/freeorbit-workflow.git#8941425a4ee228c84f202e9111efedb8f71988b2" } } }));
  kit("2.7.1");
  assert.match(syncGithub(root, both).problems[0], /the kit installed here \(2\.7\.1\) does not have/);
  kit("2.8.0");
  syncGithub(root, both, { write: true });
  const track = readFileSync(join(root, ".github/workflows/track.yml"), "utf8");
  assert.match(track, /types: \[opened, edited, synchronize, reopened\]/);
  assert.match(track, /if: github\.event\.pull_request\.user\.type != 'Bot'/);
  assert.match(track, /--ignore-scripts --no-audit --no-fund "github:freeorbit\/freeorbit-workflow#8941425a4ee228c84f202e9111efedb8f71988b2"/, "the commit, never the tag");
  assert.match(track, /node "\$RUNNER_TEMP\/kit\/node_modules\/freeorbit-workflow\/bin\/wf\.mjs" github track/);
  assert.doesNotMatch(track, /github\.event\.pull_request\.body|secrets\./, "the body comes from the event file, and no secret is near it");
  assert.deepEqual(syncGithub(root, both).problems, []);
  assert.deepEqual(trackWorkflowState(root, both), { level: "ok" });
  // pnpm's lockfile names the kit by its tarball; a new commit leaves the workflow behind until a sync.
  rmSync(join(root, "package-lock.json"));
  writeFileSync(join(root, "pnpm-lock.yaml"), "  freeorbit-workflow@https://codeload.github.com/freeorbit/freeorbit-workflow/tar.gz/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:\n");
  assert.match(trackWorkflowState(root, both).note, /track\.yml: out of date, run wf github sync/);
  syncGithub(root, both, { write: true });
  assert.match(readFileSync(join(root, ".github/workflows/track.yml"), "utf8"), /#aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"/);
  assert.deepEqual(rulesetOf(merge(both, { github: { plan: "team" } })).rules.find((rule) => rule.type === "required_status_checks").parameters.required_status_checks, [{ context: "check" }, { context: "track" }]);
  // With the template off, the workflow goes, and the ruleset asks only for the check.
  const noTemplate = config({ checkWorkflow: true, check: { command: "npx wf check" } });
  assert.deepEqual(syncGithub(root, noTemplate).problems.filter((p) => p.includes("track.yml")), [".github/workflows/track.yml: its github switch is off, run wf github sync to remove it"]);
  assert.deepEqual(rulesetOf(noTemplate).rules.find((rule) => rule.type === "required_status_checks").parameters.required_status_checks, [{ context: "check" }]);
  assert.equal(trackWorkflowState(root, noTemplate).level, "skip");
});

test("doctor warns while a squash merged on GitHub's page drops the pull request's description", async () => {
  const { doctorSteps } = await import("../../setup/lib/doctor.mjs");
  const root = mkdtempSync(join(tmpdir(), "wf-doctor-squash-"));
  const step = (github, gh) => doctorSteps(root, { config: config(github) }, { gh }).find(([label]) => label.startsWith("a squash merge keeps"))[1]();
  const answer = (stdout) => () => ({ status: 0, stdout });
  assert.equal(step({}, answer("")).status, "SKIP", "no template, no Track: line to keep");
  assert.equal(step({ prTemplate: true }, answer("PR_TITLE PR_BODY\n")).status, "OK");
  const warned = step({ prTemplate: true }, answer("COMMIT_OR_PR_TITLE COMMIT_MESSAGES\n"));
  assert.equal(warned.status, "WARN");
  assert.match(warned.note, /squash_merge_commit_message=PR_BODY/);
  assert.equal(step({ prTemplate: true }, () => ({ status: 1 })).status, "SKIP");
  assert.match(step({ prTemplate: true }, answer(" \n")).note, /only its admins and maintainers see/, "a setting gh is not shown is not a wrong one");
  assert.match(step({ prTemplate: true }, () => ({ error: Object.assign(new Error("timed out"), { code: "ETIMEDOUT" }) })).note, /did not answer in 15 seconds/);
});

test("the review workflow checks the pull request's own head with all its history, is required by the ruleset, and goes with its gate or its feature", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-github-review-"));
  const gated = (pr, more = {}) => config({}, { review: { gates: { pr } }, ...more });
  writeFileSync(join(root, "package.json"), JSON.stringify({ devDependencies: { "freeorbit-workflow": "github:freeorbit/freeorbit-workflow#v2.13.0" } }));
  writeFileSync(join(root, "package-lock.json"), JSON.stringify({ packages: { "node_modules/freeorbit-workflow": { resolved: "git+ssh://git@github.com/freeorbit/freeorbit-workflow.git#8941425a4ee228c84f202e9111efedb8f71988b2" } } }));
  mkdirSync(join(root, "node_modules/freeorbit-workflow"), { recursive: true });
  writeFileSync(join(root, "node_modules/freeorbit-workflow/package.json"), JSON.stringify({ version: "2.12.0" }));
  assert.deepEqual(syncGithub(root, gated("deep")).problems, [".github/workflows/review.yml: the review workflow runs wf review check, which the kit installed here (2.12.0) does not have; install v2.13.0 or later first"]);
  assert.match(reviewWorkflowState(root, gated("deep")).note, /install v2\.13\.0 or later first/);
  writeFileSync(join(root, "node_modules/freeorbit-workflow/package.json"), JSON.stringify({ version: "2.13.0" }));
  syncGithub(root, gated("deep"), { write: true });
  const review = readFileSync(join(root, ".github/workflows/review.yml"), "utf8");
  assert.match(review, /types: \[opened, edited, synchronize, reopened\]/, "a base changed by an edit is checked again");
  assert.doesNotMatch(review, /github\.event\.action|changes\.base/, "no job is skipped for an edit: a skipped required check counts as passed");
  assert.match(review, /ref: \$\{\{ github\.event\.pull_request\.head\.sha \}\}\n {10}fetch-depth: 0\n/, "the head itself, with its whole history");
  assert.doesNotMatch(review, /filter: blob:none/, "the check merges the head with the base, which reads what both sides' files hold");
  assert.match(review, /permissions:\n {2}contents: read\n/);
  assert.match(review, /if: github\.event\.pull_request\.user\.type != 'Bot'/);
  assert.match(review, /"github:freeorbit\/freeorbit-workflow#8941425a4ee228c84f202e9111efedb8f71988b2"/);
  const tip = /- name: The base branch's tip\n {8}id: base\n {8}env:\n {10}PR: \$\{\{ github\.event\.pull_request\.number \}\}\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n {8}run: \|\n {10}BASE_REF=\$\(gh api "repos\/\$GITHUB_REPOSITORY\/pulls\/\$PR" --jq \.base\.ref\)\n {10}BASE=\$\(git rev-parse --verify "refs\/remotes\/origin\/\$BASE_REF\^\{commit\}"\)\n {10}echo "sha=\$BASE" >> "\$GITHUB_OUTPUT"\n/;
  assert.match(review, tip, "the tip of the base the pull request has when the job runs, asked of GitHub, its name through the environment, never ${{ }} in a run line");
  assert.match(review, /^ {2}review:\n(?: {4}.*\n)*? {4}permissions:\n {6}contents: read\n {6}pull-requests: read\n/m, "the review job reads the pull request, and writes nothing");
  assert.match(review, /env:\n {10}BASE: \$\{\{ steps\.base\.outputs\.sha \}\}\n {8}run: node "[^"]+bin\/wf\.mjs" review check --base "\$BASE"\n/, "the check gets the tip, and no token");
  assert.doesNotMatch(review, /base\.sha/, "never the event's base.sha, which GitHub does not move when the base branch does");
  assert.doesNotMatch(review, /secrets\.|pull_request\.body/);
  assert.deepEqual(reviewWorkflowState(root, gated("deep")), { level: "ok" });
  assert.deepEqual(reviewWorkflowState(root, gated("light")), { level: "ok" }, "the depth is read from the base's config, not written into the file");
  assert.deepEqual(rulesetOf(gated("light", { github: { checkWorkflow: true, check: { command: "npx wf check" } } })).rules.find((rule) => rule.type === "required_status_checks").parameters.required_status_checks, [{ context: "check" }, { context: "review" }]);
  assert.deepEqual(rulesetOf(gated("light")).rules.find((rule) => rule.type === "required_status_checks").parameters.required_status_checks, [{ context: "review" }], "the review alone, with no check workflow");
  assert.equal(rulesetOf(gated("off")).rules.find((rule) => rule.type === "required_status_checks"), undefined);
  for (const [off, why] of [[gated("off"), "its github switch is off"], [gated("deep", { features: { review: "off" } }), "review is off, as npx wf features says"]]) {
    assert.deepEqual(syncGithub(root, off).problems.filter((p) => p.includes("review.yml")), [`.github/workflows/review.yml: ${why}, run wf github sync to remove it`]);
    assert.equal(reviewWorkflowState(root, off).level, "skip");
  }
  assert.equal(reviewWorkflowState(root, gated("deep", { features: { review: "off" } })).note, "review is off; npx wf features says why");
});

test("with review.prComment, the review workflow's comment job posts from the base's ledger, may write pull requests alone, and skips a fork", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-github-comment-"));
  writeFileSync(join(root, "package-lock.json"), JSON.stringify({ packages: { "node_modules/freeorbit-workflow": { resolved: "git+ssh://git@github.com/freeorbit/freeorbit-workflow.git#8941425a4ee228c84f202e9111efedb8f71988b2" } } }));
  mkdirSync(join(root, "node_modules/freeorbit-workflow"), { recursive: true });
  writeFileSync(join(root, "node_modules/freeorbit-workflow/package.json"), JSON.stringify({ version: "2.14.0" }));
  const both = config({}, { review: { gates: { pr: "light" }, prComment: true } });
  writeFileSync(join(root, "node_modules/freeorbit-workflow/package.json"), JSON.stringify({ version: "2.13.0" }));
  assert.match(syncGithub(root, both).problems.join("\n"), /runs wf review comment, which the kit installed here \(2\.13\.0\) does not have; install v2\.14\.0/, "the comment needs the kit that has it");
  writeFileSync(join(root, "node_modules/freeorbit-workflow/package.json"), JSON.stringify({ version: "2.14.0" }));
  syncGithub(root, both, { write: true });
  const file = readFileSync(join(root, ".github/workflows/review.yml"), "utf8");
  assert.match(file, /^permissions:\n {2}contents: read\n/m, "the workflow reads only");
  const comment = file.slice(file.indexOf("  comment:"));
  assert.match(comment, /if: github\.event\.pull_request\.user\.type != 'Bot' && github\.event\.pull_request\.head\.repo\.full_name == github\.repository\n/);
  assert.match(comment, /permissions:\n {6}contents: read\n {6}pull-requests: write\n/);
  assert.match(comment, /- name: The base branch's tip\n {8}id: base\n/, "the comment compares with the same tip");
  assert.match(comment, /BASE: \$\{\{ steps\.base\.outputs\.sha \}\}\n {10}PR: \$\{\{ github\.event\.pull_request\.number \}\}\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n {8}run: node "[^"]+" review comment --base "\$BASE" --post --pr "\$PR"\n$/);
  assert.doesNotMatch(comment, /filter: blob:none/, "the base's ledger is read, so its files are fetched");
  assert.match(file.slice(0, file.indexOf("  comment:")), /^ {2}review:\n/m);
  assert.deepEqual(rulesetOf(both).rules.find((rule) => rule.type === "required_status_checks").parameters.required_status_checks, [{ context: "review" }], "the comment is never required");
  const alone = config({}, { review: { prComment: true } });
  assert.match(syncGithub(root, alone).problems.join("\n"), /review\.yml: out of date/);
  syncGithub(root, alone, { write: true });
  assert.doesNotMatch(readFileSync(join(root, ".github/workflows/review.yml"), "utf8"), /^ {2}review:$/m, "the comment alone, with no gate");
  assert.equal(rulesetOf(alone).rules.find((rule) => rule.type === "required_status_checks"), undefined);
  assert.match(valueProblems(config({}, { review: { prComment: "yes" } })).join("\n"), /review\.prComment is true or false/);
});

test("with the wf plugin off in .claude/settings.json, review is off as wf reads it, so sync writes no review workflow and the ruleset requires no review", () => {
  // The workflow runs wf review check, which wf refuses while review is off, so a review.yml written then would fail every pull request.
  const root = mkdtempSync(join(tmpdir(), "wf-github-plugin-off-"));
  writeFileSync(join(root, "package-lock.json"), JSON.stringify({ packages: { "node_modules/freeorbit-workflow": { resolved: "git+ssh://git@github.com/freeorbit/freeorbit-workflow.git#8941425a4ee228c84f202e9111efedb8f71988b2" } } }));
  mkdirSync(join(root, "node_modules/freeorbit-workflow"), { recursive: true });
  writeFileSync(join(root, "node_modules/freeorbit-workflow/package.json"), JSON.stringify({ version: "2.14.0" }));
  const gated = config({}, { review: { gates: { pr: "deep" } } });
  syncGithub(root, gated, { write: true });
  assert.ok(existsSync(join(root, ".github/workflows/review.yml")), "written while the plugin is on");
  mkdirSync(join(root, ".claude"), { recursive: true });
  writeFileSync(join(root, ".claude/settings.json"), JSON.stringify({ enabledPlugins: { "wf@freeorbit-workflow": false } }));
  assert.equal(featuresOn(gated, root).has("review"), false);
  assert.deepEqual(syncGithub(root, gated).problems, [".github/workflows/review.yml: review is off, as npx wf features says, run wf github sync to remove it"]);
  syncGithub(root, gated, { write: true });
  assert.ok(!existsSync(join(root, ".github/workflows/review.yml")), "removed once review is off");
  assert.equal(ruleset(gated, featuresOn(gated, root)).rules.find((rule) => rule.type === "required_status_checks"), undefined);
  assert.deepEqual(reviewWorkflowState(root, gated), { level: "skip", note: "review is off; npx wf features says why" });
});

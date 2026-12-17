import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge, valueProblems } from "../lib/config/config.mjs";
import { DEFAULTS } from "../lib/config/defaults.mjs";
import { ecosystems, holders, installSteps, ruleset, rulesetBlocked, syncGithub } from "../lib/setup/github.mjs";
import { syncLabels } from "../lib/setup/github-issues.mjs";
import { bypassLine, bypassLines, openNeeds, PR_BODY, signoffs } from "../lib/logs/signoffs.mjs";

const PEOPLE = [
  { name: "Ana", handle: "ana", roles: ["owner", "reviewer"] },
  { name: "Bo", handle: "bo", roles: ["designer", "developer:frontend"] },
];
const config = (github = {}, more = {}) => merge(DEFAULTS, { people: PEOPLE, team: "team", github, ...more });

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
  const team = ruleset(config({ plan: "team", codeowners: true, checkWorkflow: true }));
  assert.equal(team.rules.find((rule) => rule.type === "pull_request").parameters.required_approving_review_count, 1);
  assert.equal(team.rules.find((rule) => rule.type === "pull_request").parameters.require_code_owner_review, true);
  assert.ok(team.rules.some((rule) => rule.type === "required_status_checks"));
  assert.equal(ruleset(config({}, { team: "solo" })).rules.find((rule) => rule.type === "pull_request").parameters.required_approving_review_count, 0);
  assert.deepEqual(holders(config(), "developer"), ["@bo"]);
});

test("Dependabot covers the ecosystems the project holds", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-github-"));
  for (const file of ["package.json", "Cargo.toml"]) writeFileSync(join(root, file), "");
  mkdirSync(join(root, ".github/workflows"), { recursive: true });
  assert.deepEqual(ecosystems(root), ["npm", "cargo", "github-actions"]);
});

test("signoffs list the open needs lines with who holds each role, and solo has none", () => {
  const text = "- [ ] needs designer: Is the empty state a frame?\n- [x] needs owner: Ship it?\n- [ ] needs developer:backend: Which store?\nnot a needs line";
  assert.deepEqual(openNeeds(text, "q.md").map((need) => need.role), ["designer", "developer:backend"]);
  const { lines, code } = signoffs(config(), [["q.md", text]]);
  assert.equal(code, 1);
  assert.match(lines[0], /needs designer \(Bo\): Is the empty state a frame\?/);
  assert.match(lines[1], /needs developer:backend \(nobody holds it\)/);
  assert.equal(signoffs(config({}, { team: "solo" }), [["q.md", text]]).code, 0);
  assert.deepEqual(signoffs(config(), [["q.md", "- [x] needs owner: done"]]), { lines: ["No open sign-offs."], code: 0 });
});

test("signoffs count each question row under a chunk's heading, and none under Not tied to a chunk yet", () => {
  const head = "| ID | Question | Needs | From | Story | Raised |\n| --- | --- | --- | --- | --- | --- |";
  const text = `## CH-01: Sign-in\n\n${head}\n| Q-001 | Is the empty state a frame? | designer | developer | none | 2026-11-10 |\n\n## Not tied to a chunk yet\n\n${head}\n| Q-002 | Invite users? | owner | client (monday) | none | 2026-11-10 |\n`;
  assert.deepEqual(openNeeds(text, "q.md").map((need) => `${need.role} ${need.question}`), ["designer Q-001 Is the empty state a frame? (CH-01: Sign-in)"]);
  const { lines, code } = signoffs(config(), [["q.md", text]]);
  assert.equal(code, 1);
  assert.match(lines[0], /needs designer \(Bo\): Q-001/);
});

const QHEAD = "| ID | Question | Needs | From | Story | Raised |\n| --- | --- | --- | --- | --- | --- |";
const QLOG = `## CH-01: Sign-in\n\n${QHEAD}\n| Q-001 | Is the empty state a frame? | designer | developer | none | 2026-11-10 |\n| Q-002 | Which store? | owner | developer | none | 2026-11-10 |\n`;
const BYPASS = "- [x] bypassed by @bo on 2026-11-10: the client signed off by phone (Q-001, Q-002)";

/** A fake gh: who is signed in, and who is an admin; `null` is no gh at all. */
function fakeGh({ login = "bo", admins = ["bo"] } = {}, calls = []) {
  return (args) => {
    calls.push(args.join(" "));
    if (login === null) return { error: new Error("spawn gh ENOENT"), status: null, stdout: "" };
    if (args[1] === "user") return { status: 0, stdout: `${login}\n` };
    const handle = args[1].match(/collaborators\/([^/]+)\/permission/)?.[1];
    return { status: 0, stdout: admins.includes(handle) ? "admin\n" : "write\n" };
  };
}

test("a bypass line covers the chunk questions it names while gh confirms its admin", () => {
  assert.deepEqual(bypassLines(`text\n${BYPASS}`).map((line) => `${line.handle} ${line.ids.join(",")}`), ["bo Q-001,Q-002"]);
  const calls = [];
  const { lines, code } = signoffs(config(), [["q.md", QLOG], [PR_BODY, BYPASS]], { gh: fakeGh({}, calls) });
  assert.equal(code, 0, lines.join("\n"));
  assert.equal(lines.filter((line) => line.startsWith("BYPASSED by @bo")).length, 2);
  assert.ok(calls.some((call) => call.includes("collaborators/bo/permission")), "the admin is checked on each read");
});

test("a bypass line does not count with no gh, for a non-admin, or for someone not in people", () => {
  for (const [gh, why] of [
    [fakeGh({ login: null }), /no gh, no sign-in, or not an admin/],
    [fakeGh({ admins: [] }), /not an admin/],
  ]) {
    const { lines, code } = signoffs(config(), [["q.md", QLOG], [PR_BODY, BYPASS]], { gh });
    assert.equal(code, 1);
    assert.ok(lines.some((line) => why.test(line)), lines.join("\n"));
  }
  const stranger = BYPASS.replace("@bo", "@mallory");
  const { lines, code } = signoffs(config(), [["q.md", QLOG], [PR_BODY, stranger]], { gh: fakeGh({ admins: ["mallory"] }) });
  assert.equal(code, 1);
  assert.ok(lines.some((line) => /@mallory is not one of the project's people/.test(line)));
});

test("a stale bypass leaves a question it does not name open, and one in the log itself never counts", () => {
  const stale = "- [x] bypassed by @bo on 2026-11-09: earlier sign-off (Q-001, Q-007)";
  const { lines, code } = signoffs(config(), [["q.md", QLOG], [PR_BODY, stale]], { gh: fakeGh() });
  assert.equal(code, 1);
  assert.ok(lines.some((line) => /needs owner .*Q-002 Which store\?/.test(line)), "Q-002 still blocks");
  assert.ok(lines.some((line) => /names Q-007, which no chunk waits on/.test(line)));
  assert.equal(signoffs(config(), [["q.md", `${QLOG}\n${BYPASS}\n`]], { gh: fakeGh() }).code, 1, "only the pull request's body holds a bypass");
});

test("--bypass writes a line for the signed-in admin, and refuses anyone else", () => {
  const texts = [["q.md", QLOG], [PR_BODY, "Track: chunk"]];
  assert.equal(bypassLine(config(), texts, "the client signed off by phone", "2026-11-10", fakeGh()), BYPASS);
  assert.throws(() => bypassLine(config(), texts, "why", "2026-11-10", fakeGh({ login: null })), /not installed or not signed in/);
  assert.throws(() => bypassLine(config(), texts, "why", "2026-11-10", fakeGh({ admins: [] })), /not an admin/);
  assert.throws(() => bypassLine(config(), texts, "why", "2026-11-10", fakeGh({ login: "mallory", admins: ["mallory"] })), /@mallory is not one of/);
  assert.throws(() => bypassLine(config(), texts, " ", "2026-11-10", fakeGh()), /needs a reason/);
  assert.throws(() => bypassLine(config(), texts, "a (bracketed) reason", "2026-11-10", fakeGh()), /no brackets or line breaks/);
  assert.throws(() => bypassLine(config(), texts, Array(31).fill("word").join(" "), "2026-11-10", fakeGh()), /keep it to 30/);
  assert.throws(() => bypassLine(config(), [[PR_BODY, "- [ ] needs owner: ship?"]], "why", "2026-11-10", fakeGh()), /no open chunk question/);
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
  assert.deepEqual(installSteps(root), ["npm install --global pnpm@12.15.0", "pnpm install --frozen-lockfile"]);
  const board = config({}, { board: { boardId: "42" } });
  syncGithub(root, board, { write: true });
  assert.match(readFileSync(join(root, ".github/workflows/board-sync.yml"), "utf8"), /- run: npm install --global pnpm@12\.15\.0\n/);
  writeFileSync(join(root, "package.json"), "{}");
  assert.deepEqual(syncGithub(root, board, { write: true }).problems, ["package.json: a pnpm project needs packageManager, such as \"pnpm@10.0.0\", so the board-sync workflow installs that pnpm and no other"]);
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

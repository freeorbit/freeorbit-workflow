// `wf github sync | check | track | ruleset | labels`: the project's GitHub files, from
// the `github` key in its config (audit W-12). What a plan can enforce differs,
// so each file has its own switch; a solo project on a free private repository
// turns on only what helps one person. `sync` writes the files that are on and
// removes generated ones that are off, `check` fails on any that drifted, and
// `ruleset` prints the ruleset to apply with gh, since a ruleset is a setting,
// not a file. `track` checks a pull request's Track: line (track.mjs). `labels` compares the repository's labels with the ones the issue
// forms and `github.labels` name, through gh, and with --write makes them so.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { cachesOn, groupProblems, groupsOf, prSteps, runsAll, SETS_EVERY_STEP } from "../../checks/lib/checkgroups.mjs";
import { globRegex, parseJson, readText } from "../../config/lib/config.mjs";
import { hook, switchedOff } from "../../index.mjs";
import { bugForm, issueConfig, issueSettingsProblems, storyForm } from "./github-issues.mjs";
import { MARK, quoted } from "./github-text.mjs";

/** Where the check workflow is written. */
const CHECK_FILE = ".github/workflows/check.yml";

/** Where the track workflow is written: the pull request's Track: line, checked on each change to it. */
const TRACK_FILE = ".github/workflows/track.yml";
const REVIEW_FILE = ".github/workflows/review.yml";

/** Whether a file's text is one wf github sync wrote. */
const isGenerated = (text) => text.includes(MARK);

/**
 * The actions the generated workflows use, pinned by commit with the version
 * as a comment, as the kit's own check.yml is (SEC-080): a tag can be moved to
 * other code, a commit cannot. Bump both together, from the action's release.
 */
export const ACTIONS = {
  checkout: "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1",
  setupNode: "actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0",
  cache: "actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0",
  rustCache: "Swatinem/rust-cache@d1527c8f67ef9af357290475d4af4b0fab8f12e0 # v2.9.3",
};

/** Who holds a role, as GitHub handles with @. */
export function holders(config, role) {
  return (config.people ?? []).filter((person) => (person.roles ?? []).some((held) => held === role || held.startsWith(`${role}:`))).map((person) => `@${person.handle}`).filter((handle) => handle !== "@undefined");
}

function prTemplate(config) {
  return `<!-- ${MARK} -->
<!-- The title is the commit subject: "<scope>: <what changed>". The body is the commit body: one bullet per ID, ID first. -->

Track: <!-- quick; chunk CH-12, or chunk CH-12 (follow-up) once it is done; or area GM. \`npx wf github track\` checks it. -->

- <ID>: <what changed and why>

## Questions asked in this chunk

<!-- A chunk's pull request: replace this part with what \`npx wf question table\` prints, the questions this branch logged with their answers and decisions. A quick change leaves it out. -->

## Needs an answer

<!-- One line per question or answer waiting on someone who holds a role, ticked when they answer: such as an answer given in their place while they were away, to confirm. \`npx wf signoffs\` lists the open ones, and the pull-request skill will not propose a merge while any are open. -->
<!-- - [ ] needs designer: <question> -->
`;
}

function codeowners(config) {
  const line = (pattern, roles) => {
    const handles = [...new Set(roles.flatMap((role) => holders(config, role)))];
    return handles.length ? `${pattern} ${handles.join(" ")}` : null;
  };
  const design = config.design ?? {};
  return [
    `# ${MARK}`,
    "# The last matching line wins. Owners come from people and their roles.",
    line("*", ["reviewer"]),
    design.frames ? line(`/${design.frames}/`, ["designer"]) : null,
    design.review ? line(`/${design.review}/`, ["designer"]) : null,
    line("/.workflow/", ["owner"]),
    line(`/${config.docs?.workflow ?? "docs/workflow"}/`, ["owner"]),
    "",
  ]
    .filter((entry) => entry !== null)
    .join("\n");
}

const DEPTH = {
  // The one-job workflow reads the history to the merge-base, as it always has.
  all: "          # A check step with paths runs only when the branch changes them, found from its merge-base with the base.\n          fetch-depth: 0\n",
  // A group's job reads the pull request's merge commit and the base it merges into, as the changes job does.
  pr: "          # A check step with paths runs only when the pull request changes them, found from its merge commit and its base.\n          fetch-depth: 2\n",
};

/** The checkout step, with `depth` all, pr, or none: how much history a check step with paths reads. */
const checkout = (depth) => `      - uses: ${ACTIONS.checkout}
        with:
${DEPTH[depth] ?? ""}          # No later step pushes, so the token is not kept in .git/config for them.
          persist-credentials: false
`;
// Where apt keeps a group's downloaded packages, under the runner's home.
const APT_DIR = ".cache/wf-apt";

/**
 * A group's system packages, installed with apt. needrestart, which restarts
 * services after an install, is held off, and apt's output stays in the log.
 * sudo drops the workflow's env, so the settings go on its command line. With
 * `cache`, the downloaded packages are kept, keyed on the runner's image and
 * the sorted list, so apt downloads only what is new; a stuck download gives up
 * after 3 minutes, not 10. The cache saves only the download, and a pull
 * request's cache is its own, so it is off unless a group asks for it.
 */
function aptSteps(packages, cache) {
  const list = [...packages].sort();
  const hash = createHash("sha256").update(list.join("\n")).digest("hex").slice(0, 12);
  const sudo = "sudo env DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1 NEEDRESTART_MODE=l apt-get";
  const keep = cache ? ` -o Dir::Cache::Archives="$HOME/${APT_DIR}"` : "";
  const restore = cache
    ? `      - name: Name the runner's image
        id: image
        run: echo "image=$ImageOS" >> "$GITHUB_OUTPUT"
      - name: Bring back the system packages
        uses: ${ACTIONS.cache}
        env:
          SEGMENT_DOWNLOAD_TIMEOUT_MINS: "3"
        with:
          path: ~/${APT_DIR}
          key: apt-\${{ runner.os }}-\${{ steps.image.outputs.image }}-${hash}
`
    : "";
  const tidy = cache
    ? `          # apt leaves its lock and partial folder as root's; the cache saves the folder as the runner's user.
          sudo rm -rf "$HOME/${APT_DIR}/partial" "$HOME/${APT_DIR}/lock"
          sudo chown -R "$(id -u):$(id -g)" "$HOME/${APT_DIR}"
`
    : "";
  return `${restore}      - name: Install the system packages
        run: |
${cache ? `          mkdir -p "$HOME/${APT_DIR}/partial"\n` : ""}          ${sudo} update
          ${sudo} install --yes --no-install-recommends${keep} ${list.join(" ")}
${tidy}`;
}

/**
 * A group's build caches, after its toolchain and setup, before its steps.
 * cargo's is rust-cache, for the Cargo workspace at the project's root: it
 * keys on the job, so each group's build is its own, and on the toolchain and
 * the lockfiles; it keeps the crates and the dependencies' builds, not the
 * workspace's own, nor ~/.cargo/bin, which the group's setup filled. A pull
 * request only reads it; a push to the base branch saves it, which every pull
 * request then reads.
 */
const cacheSteps = (caches) =>
  caches.includes("cargo")
    ? `      - name: Bring back the Rust build
        uses: ${ACTIONS.rustCache}
        with:
          # Saved by a push to the base branch only: a pull request's cache would serve that pull request alone.
          save-if: \${{ github.event_name == 'push' }}
          # The group's setup ran before it, so a tool that setup installed is not swapped for the base's.
          cache-bin: false
`
    : "";

/** Shell steps, each a run line; `quote` writes each as a quoted scalar. */
const runs = (steps, quote = false) => steps.map((step) => `      - run: ${quote ? quoted(step) : step}\n`).join("");

/**
 * A glob as an extended regular expression for grep -E, matching what wf
 * check's globs match, quoted for the shell. Each character the glob's regular
 * expression escapes is written as a bracket expression, such as [.], which
 * every grep reads as that character, where GNU grep warns of a stray backslash.
 */
function globPattern(glob) {
  const literal = (char) => (char === "/" ? "/" : char === "]" ? "[]]" : char === "^" ? "[\\^]" : char === "\\" ? "[\\]" : `[${char}]`);
  const pattern = globRegex(glob).source.replaceAll("(?:", "(").replace(/\\(.)/g, (_, char) => literal(char));
  return `'${pattern.replaceAll("'", "'\\''")}'`;
}

/**
 * The paths a group runs for, or null when it always runs: a group skips only
 * when every step wf check would run on a pull request has paths. With --all,
 * wf check runs each step whatever changed, so none skips.
 */
function watchedPaths(steps, command) {
  if (runsAll(command)) return null;
  const quick = prSteps(steps, command);
  if (!quick.length || quick.some((step) => !step.paths?.length)) return null;
  return [...new Set(quick.flatMap((step) => step.paths))];
}

/**
 * The job that names the groups a pull request touches (or, on a push to the
 * base branch, with a build cache, every group), from the files its
 * merge commit changes against the base, read whole: unquoted, NUL-separated,
 * and a move as both its paths. Each group's output is true when a changed file
 * matches one of its paths, and every group's is when the config, the check
 * workflow, or the packages change. A grep that fails, not one that finds
 * nothing, counts as touched; with no base to compare, every group runs, as wf
 * check runs a step with paths in a clone with no base.
 */
function changesJob(watched, pushed) {
  const out = (name, value) => `echo "${name}=${value}" >> "$GITHUB_OUTPUT"`;
  const patterns = (globs) => globs.map((glob) => `-e ${globPattern(glob)}`).join(" ");
  const every = watched.map(({ name }) => `            ${out(name, "true")}\n`).join("");
  return `  changes:
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    outputs:
${watched.map(({ name }) => `      ${name}: \${{ steps.groups.outputs.${name} }}\n`).join("")}    steps:
      - uses: ${ACTIONS.checkout}
        with:
          # The pull request's merge commit and the base it merges into.
          fetch-depth: 2
          persist-credentials: false
      - name: Name the groups this pull request touches
        id: groups
        run: |
          changed="$RUNNER_TEMP/changed"
          # Untouched only when grep finds nothing; an error in it runs the group.
          touched() { grep -qzE "$@" "$changed" && return 0; [ $? -eq 1 ] && return 1; return 0; }
${pushed ? "          # A push to the base branch saves each group's cache, so every group runs.\n" : ""}          if ${pushed ? '[ "$GITHUB_EVENT_NAME" = push ] || ' : ""}! git -c core.quotePath=false diff --name-only --no-renames -z HEAD^1 HEAD > "$changed" || touched ${patterns(SETS_EVERY_STEP)}; then
${every}            exit 0
          fi
${watched.map(({ name, paths }) => `          if touched ${patterns(paths)}; then ${out(name, "true")}; else ${out(name, "false")}; fi\n`).join("")}`;
}

/**
 * The check workflow with groups: a job for each group, each with the shared
 * setup, then its own packages and setup, then its steps; and a job named
 * check that needs them all, the one context the ruleset requires. A group
 * whose steps all have paths waits on the changes job and skips, before any
 * setup, when the pull request touches none of them. The check job passes
 * when each group passed, or skipped because it was not touched; a skip for
 * any other reason fails it, since GitHub counts a skipped required job as
 * passing. A newer push to a pull request cancels its run still going. With a
 * build cache, a push to the base branch runs every group, to save the caches.
 */
function groupedWorkflow(config) {
  const { command, setup, timeout } = config.github.check;
  const groups = groupsOf(config).map((group) => ({ ...group, paths: watchedPaths(group.steps, command) }));
  const watched = groups.filter((group) => group.paths);
  const id = (name) => `group-${name}`;
  const env = (name) => name.toUpperCase().replaceAll("-", "_");
  // Only a group with a step that runs on a pull request and has paths reads history, and not when the command runs every step.
  const history = (steps) => (!runsAll(command) && prSteps(steps, command).some((step) => step.paths?.length) ? "pr" : null);
  const jobs = groups.map(({ name, steps, settings, paths }) => `  ${id(name)}:
    name: check (${name})
${paths ? `    needs: changes\n    if: needs.changes.outputs.${name} == 'true'\n` : ""}    runs-on: ubuntu-24.04
    timeout-minutes: ${settings.timeout ?? timeout}
    steps:
${checkout(history(steps))}${runs(setup, true)}${settings.apt?.length ? aptSteps(settings.apt, settings.aptCache === true) : ""}${runs(settings.setup ?? [], true)}${cacheSteps(settings.cache ?? [])}${runs([`${command} --group ${name}`], true)}`);
  const needs = [...(watched.length ? ["changes"] : []), ...groups.map(({ name }) => id(name))];
  const vars = [
    ...(watched.length ? ["          CHANGES: ${{ needs.changes.result }}\n"] : []),
    ...groups.flatMap(({ name, paths }) => [`          ${env(name)}_RESULT: \${{ needs['${id(name)}'].result }}\n`, ...(paths ? [`          ${env(name)}_RAN: \${{ needs.changes.outputs.${name} }}\n`] : [])]),
  ];
  const checks = groups.map(({ name, paths }) => (paths ? `          passed "$${env(name)}_RESULT" "$${env(name)}_RAN" || exit 1\n` : `          [ "$${env(name)}_RESULT" = success ] || exit 1\n`));
  const passed = watched.length
    ? `          [ "$CHANGES" = success ] || exit 1
          # A group passed, or skipped because the pull request touched none of its paths.
          passed() { [ "$1" = success ] || { [ "$1" = skipped ] && [ "$2" = false ]; }; }
`
    : "";
  // A group's cache is saved by a push to the base branch. Each push is its own concurrency group, by its commit, so none is
  // cancelled or left waiting for the next; a newer push to a pull request still cancels that pull request's run.
  const push = cachesOn(config) ? `  push:\n    branches: [${quoted(config.design.base)}]\n` : "";
  return `# ${MARK}
name: Check
on:
  pull_request:
${push}permissions:
  contents: read
concurrency:
  group: \${{ github.workflow }}-\${{ github.event.pull_request.number || ${push ? "github.sha" : "github.ref"} }}
  cancel-in-progress: true
jobs:
${watched.length ? changesJob(watched, Boolean(push)) : ""}${jobs.join("")}  check:
    needs: [${needs.join(", ")}]
    if: always()
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    steps:
      - name: Every group passed
        env:
${vars.join("")}        run: |
${passed}${checks.join("")}`;
}

function checkWorkflow(config) {
  if (groupsOf(config).length) return groupedWorkflow(config);
  const { command, setup } = config.github.check;
  return `# ${MARK}
name: Check
on:
  pull_request:
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-24.04
    steps:
${checkout("all")}${runs(setup)}      - run: ${command}
`;
}

/** The pnpm version package.json's packageManager names, such as "10.0.0", or null. */
export function pnpmVersion(root) {
  try {
    const field = parseJson(readFileSync(join(root, "package.json"), "utf8")).packageManager;
    return String(field ?? "").match(/^pnpm@(\d+\.\d+\.\d+)(?:[+-]|$)/)?.[1] ?? null;
  } catch {
    return null;
  }
}

const NO_PNPM = 'package.json: a pnpm project needs packageManager, such as "pnpm@10.0.0", so the board-sync workflow installs that pnpm and no other';

/**
 * The steps that install a project's packages, from its lockfile, for a
 * workflow with no `github.check.setup`: `npm ci` needs a package-lock.json,
 * which a pnpm project such as Atlas NX has none of (2026-11-11). pnpm is the
 * version packageManager names, never the newest (SEC-080).
 */
export function installSteps(root) {
  const has = (file) => existsSync(join(root, file));
  if (has("pnpm-lock.yaml")) {
    const version = pnpmVersion(root);
    if (!version) throw new Error(NO_PNPM);
    return [`npm install --global pnpm@${version}`, "pnpm install --frozen-lockfile"];
  }
  if (has("yarn.lock")) return ["corepack enable", "yarn install --frozen-lockfile"];
  if (has("package-lock.json") || has("npm-shrinkwrap.json")) return ["npm ci"];
  return ["npm install"];
}

/** The board-sync workflow: `wf board sync` on each push to board.branch, with the token only from the board environment, only in its step. */
function boardWorkflow(config, root) {
  const { branch, environment, tokenEnv } = config.board;
  const pulls = config.board.show.pullRequests;
  const setup = config.github.check.setup.length ? config.github.check.setup : installSteps(root);
  const missing = `Add ${tokenEnv} to the ${environment} environment (Settings → Environments), with its deployment branches limited to ${branch}`;
  return `# ${MARK}
# Shows the stories on the client's board after each merge. The token is in the
# ${environment} environment, which only ${branch} may use, so no other branch can read it.
name: Board sync
on:
  push:
    branches: [${JSON.stringify(branch)}]
  workflow_dispatch:
permissions:
  contents: read
${pulls ? "  # The pull requests merged before the Track: line, found by branch name.\n  pull-requests: read\n" : ""}concurrency:
  group: board-sync
  cancel-in-progress: false
jobs:
  sync:
    runs-on: ubuntu-24.04
    environment: ${environment}
    steps:
      - uses: ${ACTIONS.checkout}
        with:
          # The pull request links come from the done list's history.
          fetch-depth: 0
          # No later step pushes, so the token is not kept in .git/config for them.
          persist-credentials: false
      - uses: ${ACTIONS.setupNode}
        with:
          node-version: 24
${runs(setup)}      - name: Sync the stories to the board
        env:
          ${tokenEnv}: \${{ secrets.${tokenEnv} }}${pulls ? "\n          GH_TOKEN: \${{ github.token }}" : ""}
        run: |
          test -n "$${tokenEnv}" || { echo "::error::${missing}"; exit 1; }
          npx --no wf board sync
`;
}

/** Dependabot's ecosystems, from the files the project holds. */
export function ecosystems(root) {
  const found = [];
  if (existsSync(join(root, "package.json"))) found.push("npm");
  if (existsSync(join(root, "Cargo.toml"))) found.push("cargo");
  if (existsSync(join(root, "pyproject.toml")) || existsSync(join(root, "requirements.txt"))) found.push("pip");
  if (existsSync(join(root, ".github/workflows"))) found.push("github-actions");
  return found;
}

function dependabot(root) {
  return `# ${MARK}
version: 2
updates:
${ecosystems(root).map((name) => `  - package-ecosystem: ${name}\n    directory: /\n    schedule:\n      interval: weekly\n`).join("")}`;
}

/** Files an earlier kit wrote that a newer one replaced, with what replaced each: sync removes them while they are the kit's. */
const REPLACED = [
  [".github/ISSUE_TEMPLATE/story.md", ".github/ISSUE_TEMPLATE/story.yml"],
  [".github/ISSUE_TEMPLATE/bug.md", ".github/ISSUE_TEMPLATE/bug.yml"],
];

/** Whether the track workflow is written: with the template that holds the line, and the workflows on. */
const trackOn = (config) => Boolean(config.github.prTemplate && config.github.checkWorkflow);
/** Whether a pull request's head must be reviewed, checked in CI: review.gates.pr on, and the review feature on. */
const reviewOn = (config) => ["light", "deep"].includes(config.review?.gates?.pr) && !switchedOff(config, "review");
/** Whether the review workflow posts the review comment on each pull request: review.prComment, and the review feature on. */
const commentOn = (config) => config.review?.prComment === true && !switchedOff(config, "review");
/** Whether the review workflow is written: for its gate, its comment, or both. */
const reviewFileOn = (config) => reviewOn(config) || commentOn(config);

const LOCKS = ["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock"];
// The kit's commit as a lockfile records it: npm's "github.com/<owner>/freeorbit-workflow.git#<sha>", pnpm's and yarn's
// "codeload.github.com/<owner>/freeorbit-workflow/tar.gz/<sha>". The owner and commit go into a shell step, so both are plain.
const LOCKED = /(?:github\.com[/:]|codeload\.github\.com\/)([A-Za-z0-9_.-]+)\/freeorbit-workflow(?:\.git)?(?:#|\/tar\.gz\/)([0-9a-f]{40})\b/;
// The first kit with `wf github track`, and with `wf review check` and `wf review comment`.
const TRACK_SINCE = [2, 8, 0];
const REVIEW_SINCE = [2, 13, 0];
const COMMENT_SINCE = [2, 14, 0];

const older = (version, than) => {
  const parts = String(version).split(/[.+-]/).slice(0, 3).map(Number);
  const at = parts.findIndex((part, i) => part !== than[i]);
  return at !== -1 && parts[at] < than[at];
};

/**
 * The kit a workflow installs, as { spec } or { problem }: the commit the lockfile
 * holds, never a tag, which can be moved; and a kit that has the workflow's
 * `command`, from version `since` on.
 */
export function kitPin(root, { since = TRACK_SINCE, name = "track", command = "wf github track" } = {}) {
  const lock = LOCKS.map((file) => join(root, file)).find((file) => existsSync(file));
  const match = lock ? readText(lock).match(LOCKED) : null;
  if (!match) return { problem: `the ${name} workflow installs the kit at the commit the lockfile holds, and no lockfile names one: pin freeorbit-workflow to a tag of its repository in package.json, and run the package install` };
  let version = null;
  try {
    version = parseJson(readText(join(root, "node_modules", "freeorbit-workflow", "package.json"))).version;
  } catch {
    version = null;
  }
  if (!version || older(version, since)) return { problem: `the ${name} workflow runs ${command}, which the kit installed here ${version ? `(${version}) does not have` : "cannot show, as none is installed"}; install v${since.join(".")} or later first` };
  return { spec: `github:${match[1]}/freeorbit-workflow#${match[2]}` };
}

/**
 * The track workflow: `wf github track` on a pull request each time it opens,
 * its body is edited, it is pushed to, or it reopens, so a body fixed after a
 * failing check is checked again. The body is read from the event file, never
 * put into a step, as anyone may write it; the kit alone is installed, at the
 * commit the lockfile holds, so the check takes seconds, not the project's whole
 * install. A bot's pull request skips the job, which a required check counts as passed.
 */
function trackWorkflow(root) {
  const { spec, problem } = kitPin(root);
  if (problem) throw new Error(problem);
  return `# ${MARK}
# Each pull request says its track on a Track: line, so a chunk's pull requests can be read from main's history.
name: Track
on:
  pull_request:
    types: [opened, edited, synchronize, reopened]
permissions:
  contents: read
concurrency:
  group: \${{ github.workflow }}-\${{ github.event.pull_request.number }}
  cancel-in-progress: true
jobs:
  track:
    if: github.event.pull_request.user.type != 'Bot'
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    steps:
${checkout()}      - uses: ${ACTIONS.setupNode}
        with:
          node-version: 24
      - name: Install the kit alone, at the lockfile's commit
        run: npm install --prefix "$RUNNER_TEMP/kit" --no-save --ignore-scripts --no-audit --no-fund ${quoted(spec)}
      - name: The pull request names its track
        run: node "$RUNNER_TEMP/kit/node_modules/freeorbit-workflow/bin/wf.mjs" github track
`;
}

/** The kit the review workflow installs: one with `wf review comment` while the comment is on, else `wf review check`. */
const reviewPin = (root, config) => kitPin(root, commentOn(config) ? { since: COMMENT_SINCE, name: "review", command: "wf review comment" } : { since: REVIEW_SINCE, name: "review", command: "wf review check" });

/**
 * The review workflow, on a pull request each time it opens, is edited, is pushed to, or
 * reopens, so a base changed by an edit is checked again. Its `review` job, while
 * review.gates.pr is on, runs `wf review check`, so a push after the review fails until a
 * run covers it. Its `comment` job, while review.prComment is, runs `wf review comment
 * --post`, the only job that may write pull requests, never required, and skipped for a
 * fork. Each checks out the pull request's own head, not GitHub's merge commit, with all
 * its history, and takes the base as the tip of the branch the pull request targets when
 * the job runs, never the event's base.sha, which GitHub does not move each time the base
 * branch moves. A step asks GitHub for that branch, so the `review` job may read pull
 * requests. No model runs, and only the kit is installed, at the lockfile's commit. A
 * bot's pull request skips both. No job is skipped for an edit that leaves the base alone: a skipped
 * required check counts as passed, and its run would cancel the one before it.
 */
function reviewWorkflow(root, config) {
  const { spec, problem } = reviewPin(root, config);
  if (problem) throw new Error(problem);
  const kit = `      - uses: ${ACTIONS.setupNode}
        with:
          node-version: 24
      - name: Install the kit alone, at the lockfile's commit
        run: npm install --prefix "$RUNNER_TEMP/kit" --no-save --ignore-scripts --no-audit --no-fund ${quoted(spec)}
`;
  const head = (why) => `      - uses: ${ACTIONS.checkout}
        with:
          # The pull request's own head, with the history back to the run its ledger names and the base, ${why}.
          ref: \${{ github.event.pull_request.head.sha }}
          fetch-depth: 0
          # No later step pushes, so the token is not kept in .git/config for them.
          persist-credentials: false
`;
  // The base as the pull request has it when the job runs, asked of GitHub, not the event's, which a run queued
  // behind a later change of base would carry; then that branch's tip, which checkout fetched with every branch.
  // Its own step, so of the steps written here only its gh gets the token; a failed call or an unknown branch fails the job.
  const base = `      - name: The base branch's tip
        id: base
        env:
          PR: \${{ github.event.pull_request.number }}
          GH_TOKEN: \${{ github.token }}
        run: |
          BASE_REF=$(gh api "repos/$GITHUB_REPOSITORY/pulls/$PR" --jq .base.ref)
          BASE=$(git rev-parse --verify "refs/remotes/origin/$BASE_REF^{commit}")
          echo "sha=$BASE" >> "$GITHUB_OUTPUT"
`;
  const check = `  review:
    if: github.event.pull_request.user.type != 'Bot'
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    permissions:
      contents: read
      pull-requests: read
    steps:
${head("files and all,\n          # since the check merges the head with the base, and each merge after the run with its parents, as git would")}${base}${kit}      - name: A review covers the head
        # The gate's settings are the base's config, so a pull request that changes its own config does not change its check.
        env:
          BASE: \${{ steps.base.outputs.sha }}
        run: node "$RUNNER_TEMP/kit/node_modules/freeorbit-workflow/bin/wf.mjs" review check --base "$BASE"
`;
  // Its own job, not required: a fork's pull request has a read-only token, so it is skipped, and a failed post fails no check.
  const comment = `  comment:
    if: github.event.pull_request.user.type != 'Bot' && github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    permissions:
      contents: read
      pull-requests: write
    steps:
${head("whose ledger the comment compares")}${base}${kit}      - name: The review comment, posted or edited
        env:
          BASE: \${{ steps.base.outputs.sha }}
          PR: \${{ github.event.pull_request.number }}
          GH_TOKEN: \${{ github.token }}
        run: node "$RUNNER_TEMP/kit/node_modules/freeorbit-workflow/bin/wf.mjs" review comment --base "$BASE" --post --pr "$PR"
`;
  return `# ${MARK}
# ${[reviewOn(config) && "Each pull request's head is covered by a code review of review.gates.pr's depth, read from the committed ledger and the base's config.", commentOn(config) && "Each pull request has one comment with what the review found and what was done, from the ledger, edited on each push."].filter(Boolean).join("\n# ")}
name: Review
on:
  pull_request:
    types: [opened, edited, synchronize, reopened]
permissions:
  contents: read
concurrency:
  group: \${{ github.workflow }}-\${{ github.event.pull_request.number }}
  cancel-in-progress: true
jobs:
${reviewOn(config) ? check : ""}${commentOn(config) ? comment : ""}`;
}

/** The review workflow's state, for wf doctor, as { level, note }. */
export function reviewWorkflowState(root, config) {
  if (!reviewFileOn(config)) return { level: "skip", note: "review.gates.pr is off and review.prComment is false" };
  const { problem } = reviewPin(root, config);
  if (problem) return { level: "fail", note: problem };
  const file = join(root, REVIEW_FILE);
  const state = fileState(REVIEW_FILE, existsSync(file) ? readText(file) : null, true, () => reviewWorkflow(root, config));
  return state ? { level: "fail", note: state.problem } : { level: "ok" };
}

/** The track workflow's state, for wf doctor, as { level, note }, so a kit upgrade's new commit is not left behind. */
export function trackWorkflowState(root, config) {
  if (!trackOn(config)) return { level: "skip", note: "github.prTemplate or github.checkWorkflow is off" };
  const { problem } = kitPin(root);
  if (problem) return { level: "fail", note: problem };
  const file = join(root, TRACK_FILE);
  const state = fileState(TRACK_FILE, existsSync(file) ? readText(file) : null, true, () => trackWorkflow(root));
  return state ? { level: "fail", note: state.problem } : { level: "ok" };
}

/** Every file the kit can generate, with its switch and its text. */
export function githubFiles(root, config) {
  const on = config.github;
  return [
    [".github/pull_request_template.md", on.prTemplate, () => prTemplate(config)],
    [".github/ISSUE_TEMPLATE/story.yml", on.issueTemplates, () => storyForm(config)],
    [".github/ISSUE_TEMPLATE/bug.yml", on.issueTemplates, () => bugForm(config)],
    // A chooser config the project wrote itself is its own: it may hold links the kit does not know.
    [".github/ISSUE_TEMPLATE/config.yml", on.issueTemplates, () => issueConfig(config), { keepOwn: true }],
    [".github/CODEOWNERS", on.codeowners, () => codeowners(config)],
    [CHECK_FILE, on.checkWorkflow, () => checkWorkflow(config)],
    [TRACK_FILE, trackOn(config), () => trackWorkflow(root)],
    [REVIEW_FILE, reviewFileOn(config), () => reviewWorkflow(root, config)],
    [".github/workflows/board-sync.yml", Boolean(config.board?.boardId) && !switchedOff(config, "board"), () => boardWorkflow(config, root)],
    [".github/dependabot.yml", on.dependabot, () => dependabot(root)],
  ];
}

/** How a generated file stands against the config: null when in step, else its problem and whether sync writes or removes it. */
function fileState(path, current, enabled, want, { replacedBy, keepOwn } = {}) {
  if (replacedBy) return current !== null && isGenerated(current) ? { problem: `${path}: replaced by ${replacedBy}, run wf github sync to remove it`, remove: true } : null;
  const generated = current !== null && isGenerated(current);
  if (enabled) {
    if (current === want()) return null;
    if (current !== null && !generated) return keepOwn ? null : { problem: `${path}: hand-written; delete it or turn its github switch off` };
    return { problem: `${path}: ${current === null ? "missing" : "out of date"}, run wf github sync`, write: true };
  }
  // A hand-written file with its switch off is the project's own.
  return generated ? { problem: `${path}: its github switch is off, run wf github sync to remove it`, remove: true } : null;
}

/**
 * What blocks the check workflow's settings: an empty command, the group
 * problems, which hold a line break too, and a cargo cache with no Cargo
 * workspace at the root, where rust-cache would find nothing and say so only in its log.
 */
function checkSettingsProblems(config, root) {
  if (!config.github.checkWorkflow) return [];
  if (!config.github.check.command) return ["github.check.command is empty: the check workflow needs the command it runs"];
  const problems = groupProblems(config);
  const cargo = groupsOf(config).filter((group) => Array.isArray(group.settings.cache) && group.settings.cache.includes("cargo"));
  if (cargo.length && !existsSync(join(root, "Cargo.toml"))) problems.push(`github.check.groups: ${cargo.map((group) => group.name).join(", ")} keep${cargo.length === 1 ? "s" : ""} a cargo cache, which is for a Cargo workspace at the project's root, and there is no Cargo.toml there`);
  return problems;
}

/**
 * The check workflow's state, for wf doctor, as { level, note }: fail when its
 * settings or the kit's file is wrong, warn when the project wrote its own
 * while the switch is off, as groups could write it, and skip when there is none.
 */
export function checkWorkflowState(root, config) {
  const settings = checkSettingsProblems(config, root);
  if (settings.length) return { level: "fail", note: settings.join("; ") };
  const file = join(root, CHECK_FILE);
  const current = existsSync(file) ? readText(file) : null;
  const state = fileState(CHECK_FILE, current, config.github.checkWorkflow, () => checkWorkflow(config));
  if (state) return { level: "fail", note: state.problem };
  if (config.github.checkWorkflow) return { level: "ok" };
  if (current === null) return { level: "skip", note: "github.checkWorkflow is off" };
  return { level: "warn", note: "check.yml is hand-written while github.checkWorkflow is off; check groups can write it: give each step its group in check.steps, turn github.checkWorkflow on, and run npx wf github sync" };
}

/** Compare, or with `write` bring in step, every generated file. Returns the problems and how many changed. */
export function syncGithub(root, config, { write = false } = {}) {
  // A group's names, packages, and setup lines go into the workflow and its shell steps, so settings with a problem write nothing.
  // The repository's name goes into the issue forms' links, so with none they are not written.
  const settings = [...checkSettingsProblems(config, root), ...issueSettingsProblems(config)];
  if (settings.length) return { problems: settings, changed: 0 };
  // The board's names go into the board-sync workflow and its shell step, so a bad one writes nothing.
  // Board's names are checked while the board-sync workflow is written: not with board switched off.
  const board = hook("board", "docchecks", new Set(switchedOff(config, "board") ? [] : ["board"]))?.problems({ config }) ?? [];
  if (board.length) return { problems: board, changed: 0 };
  if (config.board?.boardId && !config.github.check.setup.length) {
    try {
      installSteps(root);
    } catch (error) {
      return { problems: [error.message], changed: 0 };
    }
  }
  const problems = [];
  let changed = 0;
  // An old file is replaced while its successor's switch is on; with it off, it is removed as any switched-off file is.
  const replaced = REPLACED.map(([path, by]) => [path, false, null, { replacedBy: config.github.issueTemplates ? by : null }]);
  // With no commit to install, only the track workflow waits; every other file is written.
  const pins = { [TRACK_FILE]: trackOn(config) ? kitPin(root) : {}, [REVIEW_FILE]: reviewFileOn(config) ? reviewPin(root, config) : {} };
  for (const [path, enabled, text, options] of [...githubFiles(root, config), ...replaced]) {
    if (pins[path]?.problem) {
      problems.push(`${path}: ${pins[path].problem}`);
      continue;
    }
    const file = join(root, path);
    const current = existsSync(file) ? readText(file) : null;
    const state = fileState(path, current, enabled, text, options);
    if (!state) continue;
    if (write && state.write) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text());
      changed += 1;
    } else if (write && state.remove) {
      rmSync(file);
      changed += 1;
    } else problems.push(state.problem);
  }
  problems.push(...unpinnedActions(root));
  return { problems, changed };
}

/**
 * Every `uses:` in the project's workflows that names an action by tag or
 * branch rather than by a full commit SHA (SEC-080). A local action (./) and a
 * Docker image pinned by digest are fine.
 */
export function unpinnedActions(root) {
  const dir = join(root, ".github", "workflows");
  if (!existsSync(dir)) return [];
  const problems = [];
  for (const name of readdirSync(dir).filter((file) => /\.ya?ml$/.test(file)).sort()) {
    readText(join(dir, name))
      .split("\n")
      .forEach((line, i) => {
        const ref = line.match(/^\s*(?:-\s+)?uses:\s*["']?([^"'\s#]+)/)?.[1];
        if (!ref || ref.startsWith("./") || /^docker:\/\/[^@]+@sha256:[0-9a-f]{64}$/.test(ref) || /@[0-9a-f]{40}$/.test(ref)) return;
        problems.push(`.github/workflows/${name}:${i + 1}: ${ref} is not pinned to a commit; use its full SHA with the version as a comment`);
      });
  }
  return problems;
}

/** The ruleset for the default branch, for `gh api repos/{owner}/{repo}/rulesets -X POST --input -`. */
export function ruleset(config) {
  const approvals = config.team === "solo" ? 0 : 1;
  const rules = [
    { type: "deletion" },
    { type: "non_fast_forward" },
    // Squash only, as branches.md says, so main reads one commit per pull request.
    { type: "pull_request", parameters: { required_approving_review_count: approvals, dismiss_stale_reviews_on_push: true, require_code_owner_review: Boolean(config.github.codeowners), require_last_push_approval: approvals > 0, required_review_thread_resolution: false, allowed_merge_methods: ["squash"] } },
  ];
  // The track and review workflows' jobs are required beside the check, so a pull request with no track, or no review at its head, cannot merge.
  const required = [...(config.github.checkWorkflow ? [{ context: "check" }] : []), ...(trackOn(config) ? [{ context: "track" }] : []), ...(reviewOn(config) ? [{ context: "review" }] : [])];
  if (required.length) rules.push({ type: "required_status_checks", parameters: { strict_required_status_checks_policy: false, required_status_checks: required } });
  const set = { name: "main", target: "branch", enforcement: "active", conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } }, rules };
  // Organization admins may merge a pull request past the rules, such as a sole reviewer's own; they still cannot push to main.
  if (config.github.adminBypass) set.bypass_actors = [{ actor_id: 1, actor_type: "OrganizationAdmin", bypass_mode: "pull_request" }];
  return set;
}

/** Why the plan cannot hold a ruleset, or null when it can. */
export function rulesetBlocked(config) {
  const { plan, public: open } = config.github;
  return plan === "free" && !open ? "a private repository on the free plan has no rulesets or branch protection; the local git hooks and the pull-request skill hold the rules" : null;
}

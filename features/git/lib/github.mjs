// `wf github sync | check | track | ruleset | labels`: the project's GitHub files, from
// the `github` key in its config (audit W-12). What a plan can enforce differs,
// so each file has its own switch; a solo project on a free private repository
// turns on only what helps one person. `sync` writes the files that are on and
// removes generated ones that are off, `check` fails on any that drifted, and
// `ruleset` prints the ruleset to apply with gh, since a ruleset is a setting,
// not a file. `track` checks a pull request's Track: line (track.mjs). `labels` compares the repository's labels with the ones the issue
// forms and `github.labels` name, through gh, and with --write makes them so.
// A feature's workflow, such as the review's and the board's, is in its features/<id>/files.mjs, which sync asks through
// the registry; what the workflows share is in github-workflows.mjs.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { cachesOn, groupProblems, groupsOf, prSteps, runsAll, SETS_EVERY_STEP } from "../../checks/lib/checkgroups.mjs";
import { globRegex, readText } from "../../config/lib/config.mjs";
import { featuresOn } from "../../config/lib/switches.mjs";
import { everyHook, hooks } from "../../index.mjs";
import { bugForm, issueConfig, issueSettingsProblems, storyForm } from "./github-issues.mjs";
import { ACTIONS, checkout, fileState, kitPin, onWorkflowState, runs } from "./github-workflows.mjs";
import { MARK, quoted } from "./github-text.mjs";

/** Where the check workflow is written. */
const CHECK_FILE = ".github/workflows/check.yml";

/** Where the track workflow is written: the pull request's Track: line, checked on each change to it. */
const TRACK_FILE = ".github/workflows/track.yml";

/** Who holds a role, as GitHub handles with a leading `@`. */
export function holders(config, role) {
  return (config.people ?? []).filter((person) => (person.roles ?? []).some((held) => held === role || held.startsWith(`${role}:`))).map((person) => `@${person.handle}`).filter((handle) => handle !== "@undefined");
}

function prTemplate() {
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
  // Only a group with a step that runs on a pull request and has paths reads history, and not when the command runs every step; and one that runs wf doc:check.
  const history = (steps) => {
    const run = prSteps(steps, command);
    if (!runsAll(command) && run.some((step) => step.paths?.length)) return "pr";
    return run.some((step) => /\bdoc:check\b/.test(step.command)) ? "docs" : null;
  };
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

// The first kit with `wf github track`.
const TRACK_SINCE = [2, 8, 0];
/** The kit the track workflow installs. */
const trackPin = (root) => kitPin(root, { since: TRACK_SINCE, name: "track", command: "wf github track" });

/**
 * The track workflow: `wf github track` on a pull request each time it opens,
 * its body is edited, it is pushed to, or it reopens, so a body fixed after a
 * failing check is checked again. The body is read from the event file, never
 * put into a step, as anyone may write it; the kit alone is installed, at the
 * commit the lockfile holds, so the check takes seconds, not the project's whole
 * install. A bot's pull request skips the job, which a required check counts as passed.
 */
function trackWorkflow(root) {
  const { spec, problem } = trackPin(root);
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

/** The track workflow's state, for wf doctor, as { level, note }, so a kit upgrade's new commit is not left behind. */
export function trackWorkflowState(root, config) {
  if (!trackOn(config)) return { level: "skip", note: "github.prTemplate or github.checkWorkflow is off" };
  const { problem } = trackPin(root);
  if (problem) return { level: "fail", note: problem };
  return onWorkflowState(root, TRACK_FILE, () => trackWorkflow(root));
}

/**
 * Every file the kit can generate, as [path, on, text, options]: git's own, by its github switch, then each feature's,
 * from its files.mjs by its own settings, and on only while the feature is in `on`, the features on as wf reads them
 * (config/lib/switches.mjs): so a workflow is written only for a feature whose wf command it runs is not refused, and
 * a feature's file is asked for while it is off too, so sync removes it, saying so in the option `off`. The option
 * `blocked`, asked only of a file that is on, says why the file waits, and nothing is written for it.
 */
export function githubFiles(root, config, on = featuresOn(config, root)) {
  const github = config.github;
  return [
    [".github/pull_request_template.md", github.prTemplate, () => prTemplate()],
    [".github/ISSUE_TEMPLATE/story.yml", github.issueTemplates, () => storyForm(config)],
    [".github/ISSUE_TEMPLATE/bug.yml", github.issueTemplates, () => bugForm(config)],
    // A chooser config the project wrote itself is its own: it may hold links the kit does not know.
    [".github/ISSUE_TEMPLATE/config.yml", github.issueTemplates, () => issueConfig(config), { keepOwn: true }],
    [".github/CODEOWNERS", github.codeowners, () => codeowners(config)],
    [CHECK_FILE, github.checkWorkflow, () => checkWorkflow(config)],
    // With no commit to install, only the track workflow waits; every other file is written.
    [TRACK_FILE, trackOn(config), () => trackWorkflow(root), { blocked: () => trackPin(root).problem }],
    ...everyHook("files").flatMap(({ id, workflows }) => (workflows?.({ root, config }) ?? []).map(([path, enabled, text, options]) => (enabled && !on.has(id) ? [path, false, text, { ...options, off: `${id} is off, as npx wf features says` }] : [path, enabled, text, options]))),
    [".github/dependabot.yml", github.dependabot, () => dependabot(root)],
  ];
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

/**
 * Compare, or with `write` bring in step, every generated file: { problems, changed, files }. `files` is each one that is
 * written, replaced, or removed, or without `write` would be, as { file, what, problem }; none when a setting is wrong,
 * which stops them all. `on` is the features on, for a project whose files do not say yet.
 */
export function syncGithub(root, config, { write = false, on = featuresOn(config, root) } = {}) {
  // A group's names, packages, and setup lines go into the workflow and its shell steps, so settings with a problem write nothing.
  // The repository's name goes into the issue forms' links, so with none they are not written.
  const settings = [...checkSettingsProblems(config, root), ...issueSettingsProblems(config)];
  if (settings.length) return { problems: settings, changed: 0, files: [] };
  // A feature that is on may hold its own settings that write nothing while wrong, as the board's names do.
  for (const feature of hooks("files", on)) {
    const found = feature.problems?.({ root, config }) ?? [];
    if (found.length) return { problems: found, changed: 0, files: [] };
  }
  const problems = [];
  const files = [];
  let changed = 0;
  // An old file is replaced while its successor's switch is on; with it off, it is removed as any switched-off file is.
  const replaced = REPLACED.map(([path, by]) => [path, false, null, { replacedBy: config.github.issueTemplates ? by : null }]);
  for (const [path, enabled, text, options] of [...githubFiles(root, config, on), ...replaced]) {
    const blocked = enabled && options?.blocked?.();
    if (blocked) {
      problems.push(`${path}: ${blocked}`);
      continue;
    }
    const file = join(root, path);
    const current = existsSync(file) ? readText(file) : null;
    const state = fileState(path, current, enabled, text, options);
    if (!state) continue;
    if (state.write || state.remove) files.push({ file: path, what: state.remove ? "removed" : current === null ? "written" : "replaced", problem: state.problem });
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
  return { problems, changed, files };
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

/** The ruleset for the default branch, for `gh api repos/{owner}/{repo}/rulesets -X POST --input -`; `on` is the features on. */
export function ruleset(config, on) {
  const approvals = config.team === "solo" ? 0 : 1;
  const rules = [
    { type: "deletion" },
    { type: "non_fast_forward" },
    // Squash only, as branches.md says, so main reads one commit per pull request.
    { type: "pull_request", parameters: { required_approving_review_count: approvals, dismiss_stale_reviews_on_push: true, require_code_owner_review: Boolean(config.github.codeowners), require_last_push_approval: approvals > 0, required_review_thread_resolution: false, allowed_merge_methods: ["squash"] } },
  ];
  // The track workflow's job, and each feature's that is on, such as the review's, are required beside the check, so a
  // pull request with no track, or no review at its head, cannot merge.
  const features = hooks("files", on).flatMap((feature) => feature.required?.({ config }) ?? []);
  const required = [...(config.github.checkWorkflow ? ["check"] : []), ...(trackOn(config) ? ["track"] : []), ...features].map((context) => ({ context }));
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

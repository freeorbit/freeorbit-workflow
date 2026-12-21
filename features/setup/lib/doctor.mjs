// `wf doctor`: whether a project's set-up is whole, one line each, OK, FAIL,
// WARN, or SKIP: the config, the kit's pin in package.json, the Claude Code
// settings, the Claude Code plugins installed for this project, the installed kit, the docs, the agent settings, the tools, the
// hooks, and GitHub. It changes nothing; each FAIL says what to run.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { AI_TOOLS, oldKeysIn, reconcile } from "./ai.mjs";
import { MARKETPLACE, PLUGIN, requireProblems } from "../../index.mjs";
import { featuresOn, projectStates } from "../../config/lib/switches.mjs";
import { ledger as openFindings } from "../../ask/lib/sources.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { kitSpec, parseJson, unknownKeys } from "../../config/lib/config.mjs";
import { problems as docProblems } from "../../docs/lib/check.mjs";
import { hooksLine, hooksPathOf } from "../../git/lib/hooks.mjs";
import { KIT_REPO } from "./init.mjs";
import { claudeDir, installedPlugins } from "./plugins.mjs";
import { roleProblems } from "../../config/lib/roles.mjs";
import { viewEntry } from "../../ask/lib/view/view.mjs";
import { retiredRuns } from "../../config/lib/config.mjs";
import { report, toolFinder, toolRows, onPath, pathExtensions } from "./tools.mjs";
import { hook } from "../../index.mjs";
import { checkWorkflowState, trackWorkflowState } from "../../git/lib/github.mjs";
import { spawnProgram } from "../../../shared/shell.mjs";

const ok = (note = "", lines = []) => ({ status: "OK", note, lines });
const fail = (note, lines = []) => ({ status: "FAIL", note, lines });
const skip = (note) => ({ status: "SKIP", note });
// Worth knowing, but nothing is broken: it does not fail the doctor.
const warn = (note, lines = []) => ({ status: "WARN", note, lines });
const json = (root, file) => (existsSync(path.join(root, file)) ? parseJson(readFileSync(path.join(root, file), "utf8")) : null);

/** The tag package.json pins the kit at, in devDependencies or dependencies, or null. */
export function pinnedTag(pkg) {
  return kitSpec(pkg)?.match(/#(v[\w.-]+)$/)?.[1] ?? null;
}

/** The config: its keys, its features and what they require, and its roles. */
function configSteps(root, { config }) {
  return [
    ["the config names only known keys", () => {
      const raw = json(root, ".workflow/config.json");
      if (!raw) return fail("no .workflow/config.json; run the workflow-init skill");
      const unknown = unknownKeys(raw, DEFAULTS);
      return unknown.length ? fail(`unknown: ${unknown.join(", ")}`) : ok();
    }],
    ["every feature that is on has the features it requires", () => {
      const states = projectStates(config, root);
      const found = requireProblems(states);
      if (found.length) return fail(found.join("; "));
      const off = states.filter((state) => !state.on).map((state) => state.id);
      return ok(off.length ? `off: ${off.join(", ")}` : "every feature is on");
    }],
    ["a feature turned off leaves nothing open", () => {
      const on = featuresOn(config, root);
      const left = [];
      if (!on.has("review")) {
        const open = openFindings(root, config).rows.length;
        if (open) left.push(`review is off with ${open} open finding${open === 1 ? "" : "s"} in ${config.logs.ledger}`);
      }
      return left.length ? warn(`${left.join("; ")}; settle them, or turn the feature on until they are`) : ok();
    }],
    ["every role is held, and the people are whole", () => {
      const found = roleProblems(config);
      return found.length ? fail(found.join("; ")) : ok();
    }],
  ];
}

/** The kit: its pin, the installed kit, and Claude Code's settings and plugin at the same tag. */
function kitSteps(root, { config, io, kitVersion, settings, tag }) {
  return [
    ["package.json pins the kit at a tag", () => (tag ? ok(tag) : fail(`add freeorbit-workflow as git+https://github.com/${KIT_REPO}.git#<tag> to devDependencies`))],
    ["the installed kit is the pinned one", () => {
      const version = kitVersion();
      if (!version) return fail("the kit is not installed; run the package install");
      return tag && `v${version}` !== tag ? fail(`installed v${version}, pinned ${tag}; run the package install with --force`) : ok(`v${version}`);
    }],
    ["Claude Code loads the kit's plugin at the same tag", () => {
      const ref = settings?.extraKnownMarketplaces?.["freeorbit-workflow"]?.source?.ref;
      const enabled = settings?.enabledPlugins ?? {};
      if (oldKeysIn(settings).length) return fail(`.claude/settings.json names the 1.x kit plugins; install ${PLUGIN}@${MARKETPLACE}, then npx wf ai:sync moves the settings to it`);
      // A 1.x agent plugin on in a person's own settings loads without core's guard once core is gone.
      if (oldKeysIn(json(root, ".claude/settings.local.json")).length) return fail(`.claude/settings.local.json names the 1.x kit plugins; take them out, and keep ${PLUGIN}@${MARKETPLACE} on`);
      if (!enabled[`${PLUGIN}@${MARKETPLACE}`]) return fail(`.claude/settings.json does not turn on ${PLUGIN}@${MARKETPLACE}`);
      return ref === tag ? ok(ref) : fail(`.claude/settings.json's marketplace is at ${ref ?? "no ref"}, the pin is ${tag}`);
    }],
    ["Claude Code has the kit's plugin installed at the pinned tag", () => {
      if (!config.ai.tools.includes("claude")) return skip("ai.tools has no claude");
      const report = installedPlugins(root, tag, settings, io.claudeDir ?? claudeDir());
      if (report.skip) return skip(report.skip);
      const lines = [...report.problems, ...report.notes];
      if (report.problems.length) return fail(`${report.problems.filter((line) => !line.startsWith("first,")).length} to install or update`, lines);
      return ok(report.notes.length ? `${tag}, but the marketplace is not` : tag, lines);
    }],
  ];
}

/** What the kit keeps in the project: the docs, the agent settings, the review's rubrics and ledger, the tools, the screen runs, and the ask-pages server. */
function projectSteps(root, { config, io, project }) {
  return [
    ["docs are in step", async () => {
      const found = await docProblems(project);
      return found.length ? fail(`${found.length} problems; run npx wf doc:check`) : ok();
    }],
    ["agent settings are in step", async () => {
      const bad = config.ai.tools.filter((tool) => !AI_TOOLS.includes(tool));
      if (bad.length || !config.ai.tools.length) return fail(`ai.tools is ${JSON.stringify(config.ai.tools)}; name one or more of ${AI_TOOLS.join(", ")}`);
      const { problems } = await reconcile(root, { tools: config.ai.tools });
      if (problems.length) return fail(`${problems.length} problems; run npx wf ai:sync`);
      // OpenCode's files left from before it was turned off would still load in OpenCode.
      if (!config.ai.tools.includes("opencode") && (existsSync(path.join(root, ".opencode")) || existsSync(path.join(root, "opencode.json")))) return fail("ai.tools has no opencode, but .opencode/ or opencode.json is still here; delete them");
      return ok();
    }],
    ["the code review's rubrics are there", () => {
      if (!featuresOn(config, root).has("review")) return skip("review is off; npx wf features says why");
      // A rubric missing, such as one a project's docs.synced leaves out, would leave a pass with no rules to cite.
      const missing = ["rubric", "performanceRubric", "dataRubric"].map((key) => [key, config.review[key]]).filter(([, file]) => file && !existsSync(path.join(root, file)));
      return missing.length ? fail(missing.map(([key, file]) => `review.${key}, ${file}, is missing; run npx wf docs sync${config.docs.synced ? ", with it in docs.synced" : ""}`).join("; ")) : ok();
    }],
    ["the required tools are here", () => {
      const list = path.join(root, config.docs.workflow, "tools.md");
      if (!existsSync(list)) return fail("no tools.md; run npx wf docs sync");
      const rows = toolRows(readFileSync(list, "utf8"));
      const has = io.has ?? toolFinder(config, (name) => onPath(name, process.env.PATH ?? "", pathExtensions()));
      const { lines, failed } = report(rows, has, process.platform);
      return failed ? fail(lines.filter((line) => line.startsWith("missing required")).join("; ")) : ok(lines.length ? `${lines.length} optional missing; run npx wf tools` : "");
    }],
    ["the screen runs say where they show", () => {
      const moved = retiredRuns(config);
      if (!moved) return ok();
      return fail(`screens.headless, screens.jobsMax, and screens.display do nothing since v0.87.0; write "screens": { "runs": ${JSON.stringify(moved)} } in their place`);
    }],
    ["the review ledger is in its folder", () => {
      const review = hook("review", "doctor", featuresOn(config, root));
      if (!review) return skip("review is off; npx wf features says why");
      const line = review.ledgerLine(root, config);
      return line ? fail(line) : ok();
    }],
    ["the ask-pages server takes ask pages' answers", () => {
      if (!config.ai.tools.includes("claude")) return skip("ai.tools has no claude");
      const launch = json(root, ".claude/launch.json");
      const { kind, legacy, entry } = viewEntry(launch);
      // Through npx, a Windows launcher may not start it, as npx is npx.cmd there; elsewhere it runs, and setup moves it.
      if (kind === "kit" && entry?.runtimeExecutable === "npx" && process.platform === "win32") return fail("it runs through npx, which is npx.cmd on Windows; run npx wf view setup to run it with node");
      if (kind === "kit") return ok(legacy ? "under its old name, question-pictures; run npx wf view setup to rename it ask-pages" : "");
      if (kind === "none") return fail("no ask-pages server in .claude/launch.json; run npx wf view setup");
      if (kind === "old") return fail("it is the old file server, which cannot take answers; run npx wf view setup");
      if (kind === "untidy") return fail("wf view serve is in .claude/launch.json under another name, or more than once; run npx wf view setup to keep one ask-pages entry");
      return fail("the ask-pages entry in .claude/launch.json runs something of the project's own; rename it, or make it run wf view serve");
    }],
  ];
}

/** GitHub: the generated workflows, the branch hooks, the repository through gh, and its squash setting. */
function githubSteps(root, { config, gh, io, unanswered }) {
  return [
    ["the check workflow is in step", () => {
      const { level, note } = checkWorkflowState(root, config);
      return { ok: () => ok(), fail: () => fail(note), warn: () => warn(note), skip: () => skip(note) }[level]();
    }],
    ["the branch hooks are on", () => {
      const line = hooksLine(io.hooksPath ?? hooksPathOf(root));
      return line ? fail(line) : ok();
    }],
    ["GitHub is reachable for this repo", () => {
      const remote = gh(["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]);
      if (unanswered(remote)) return skip(unanswered(remote));
      return remote.status === 0 ? ok(remote.stdout.trim()) : fail("gh cannot see this repo: sign in with gh auth login, or add the remote");
    }],
    // A squash made on GitHub's page keeps what the setting says; the Track: line is in the description, and the subject is the title.
    ["a squash merge keeps the pull request's title and description", () => {
      if (!config.github.prTemplate) return skip("github.prTemplate is off");
      const repo = config.github.repo || "{owner}/{repo}";
      const read = gh(["api", `repos/${repo}`, "--jq", "[.squash_merge_commit_title // \"\", .squash_merge_commit_message // \"\"] | join(\" \")"]);
      if (unanswered(read)) return skip(unanswered(read));
      // Only someone who may change the setting is shown it.
      const [title, message] = read.status === 0 ? read.stdout.trim().split(" ") : [];
      if (!title || !message) return skip("gh cannot read the repository's squash setting, which only its admins and maintainers see");
      if (title === "PR_TITLE" && message === "PR_BODY") return ok();
      return warn(`a squash merged on GitHub's page keeps ${message === "BLANK" ? "no description" : "the commit list"}, so main loses the Track: line; the pull-request skill's merges keep it. Set Settings → General → Pull Requests → Allow squash merging → Default to pull request title and description, or run gh api -X PATCH repos/${repo} -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=PR_BODY`);
    }],
    ["the track workflow is in step", () => {
      const { level, note } = trackWorkflowState(root, config);
      return { ok: () => ok(), fail: () => fail(note), skip: () => skip(note) }[level]();
    }],
    ["the review workflow is in step", () => {
      const review = hook("review", "files", featuresOn(config, root));
      const { level, note } = review ? review.workflowState(root, config) : { level: "skip", note: "review is off; npx wf features says why" };
      return { ok: () => ok(), fail: () => fail(note), skip: () => skip(note) }[level]();
    }],
  ];
}

/** Each check as [label, run]; `io` swaps the outside calls for tests. */
export function doctorSteps(root, project, io = {}) {
  const { config } = project;
  // A stalled connection ends in 15 seconds, as a SKIP, never a doctor that waits on it.
  const gh = io.gh ?? ((args) => spawnProgram("gh", args, { cwd: root, encoding: "utf8", timeout: 15000 }));
  const unanswered = (run) => (run.error?.code === "ETIMEDOUT" ? "gh did not answer in 15 seconds" : run.error ? "gh is not installed" : null);
  const kitVersion = io.kitVersion ?? (() => json(root, "node_modules/freeorbit-workflow/package.json")?.version ?? null);
  const settings = json(root, ".claude/settings.json");
  const tag = pinnedTag(json(root, "package.json"));
  const context = { config, gh, io, kitVersion, project, settings, tag, unanswered };
  return [...configSteps(root, context), ...kitSteps(root, context), ...projectSteps(root, context), ...githubSteps(root, context)];
}

/** Run the checks and print them; returns the exit code. */
export async function runDoctor(root, project, io = {}, log = console.log) {
  let failed = 0;
  for (const [label, check] of doctorSteps(root, project, io)) {
    const { status, note, lines = [] } = await check();
    if (status === "FAIL") failed += 1;
    log(`${status.padEnd(4)} ${label}${note ? `: ${note}` : ""}`);
    for (const line of lines) log(`     - ${line}`);
  }
  log(failed ? `${failed} to fix.` : "The set-up is whole.");
  return failed ? 1 : 0;
}

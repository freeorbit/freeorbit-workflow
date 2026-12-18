// `wf doctor`: whether a project's set-up is whole, one line each, OK, FAIL,
// WARN, or SKIP: the config, the kit's pin in package.json, the Claude Code
// settings, the Claude Code plugins installed for this project, the installed kit, the docs, the agent settings, the tools, the
// hooks, and GitHub. It changes nothing; each FAIL says what to run.

import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import { AI_TOOLS, oldKeysIn, reconcile } from "./ai.mjs";
import { MARKETPLACE, PLUGIN, requireProblems } from "../features.mjs";
import { featuresOn, projectStates } from "../switches.mjs";
import { ledger as openFindings } from "../ask/sources.mjs";
import { ID, isArchived, readSpec } from "../ask/store.mjs";
import { askState } from "../ask/answers.mjs";
import { VIEW_DIR } from "../view/view.mjs";
import { DEFAULTS } from "../config/defaults.mjs";
import { parseJson, unknownKeys } from "../config/config.mjs";
import { problems as docProblems } from "../docs/check.mjs";
import { hooksLine, hooksPathOf } from "./hooks.mjs";
import { KIT_REPO } from "./init.mjs";
import { claudeDir, installedPlugins } from "./plugins.mjs";
import { roleProblems } from "../roles.mjs";
import { viewEntry } from "../view/view.mjs";
import { retiredRuns } from "../config/config.mjs";
import { report, toolFinder, toolRows, onPath, pathExtensions } from "./tools.mjs";
import { ledgerMoveLine, ledgerToMove } from "../../features/review/lib/review.mjs";
import { checkWorkflowState } from "./github.mjs";
import { spawnProgram } from "../../shared/shell.mjs";

const ok = (note = "", lines = []) => ({ status: "OK", note, lines });
const fail = (note, lines = []) => ({ status: "FAIL", note, lines });
const skip = (note) => ({ status: "SKIP", note });
// Worth knowing, but nothing is broken: it does not fail the doctor.
const warn = (note, lines = []) => ({ status: "WARN", note, lines });
const json = (root, file) => (existsSync(path.join(root, file)) ? parseJson(readFileSync(path.join(root, file), "utf8")) : null);

/** The tag package.json pins the kit at, or null. */
export function pinnedTag(pkg) {
  return pkg?.devDependencies?.["freeorbit-workflow"]?.match(/#(v[\w.-]+)$/)?.[1] ?? null;
}

/** Each check as [label, run]; `io` swaps the outside calls for tests. */
export function doctorSteps(root, project, io = {}) {
  const { config } = project;
  const gh = io.gh ?? ((args) => spawnProgram("gh", args, { cwd: root, encoding: "utf8" }));
  const kitVersion = io.kitVersion ?? (() => json(root, "node_modules/freeorbit-workflow/package.json")?.version ?? null);
  const pkg = json(root, "package.json");
  const settings = json(root, ".claude/settings.json");
  const tag = pinnedTag(pkg);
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
      if (!on.has("ask")) {
        const waiting = unansweredPages(root, path.join(root, VIEW_DIR));
        if (waiting.length) left.push(`ask is off with ${waiting.length} unanswered ask page${waiting.length === 1 ? "" : "s"}: ${waiting.join(", ")}`);
      }
      return left.length ? warn(`${left.join("; ")}; settle them, or turn the feature on until they are`) : ok();
    }],
    ["every role is held, and the people are whole", () => {
      const found = roleProblems(config);
      return found.length ? fail(found.join("; ")) : ok();
    }],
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
      const line = ledgerMoveLine(ledgerToMove(root, config), config);
      return line ? fail(line) : ok();
    }],
    ["the ask-pages server takes ask pages' answers", () => {
      if (!config.ai.tools.includes("claude")) return skip("ai.tools has no claude");
      if (!featuresOn(config, root).has("ask")) return skip("ask is off");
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
      if (remote.error) return skip("gh is not installed");
      return remote.status === 0 ? ok(remote.stdout.trim()) : fail("gh cannot see this repo: sign in with gh auth login, or add the remote");
    }],
  ];
}

/** The ask pages under the served folder still waiting on answers to the page as built, and not archived, by id; none through a link out of the project. */
function unansweredPages(root, view) {
  const asks = path.join(view, "ask");
  if (!existsSync(asks)) return [];
  const top = realpathSync(root);
  const real = realpathSync(asks);
  if (real !== top && !real.startsWith(top + path.sep)) return [];
  return readdirSync(asks, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && ID.test(entry.name) && !isArchived(view, entry.name) && waiting(view, entry.name))
    .map((entry) => entry.name)
    .sort();
}

/** Whether a page waits on answers, as the ask commands judge it; one whose spec cannot be read is not counted. */
function waiting(view, id) {
  try {
    const spec = readSpec(view, id);
    return Boolean(spec) && askState(view, id, spec).state === "waiting";
  } catch {
    return false;
  }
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

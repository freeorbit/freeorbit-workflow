// Sets a project up from init's answers: the starter files, the kit's docs,
// the agent settings, the branch hooks, and the GitHub files. `wf init
// <answers.json>` runs it, and `wf init --from settings`, whose answers come from
// the page `wf init --ask` writes, says first what it would write.

import { existsSync } from "node:fs";
import { join } from "node:path";

import { CONFIG_PATH, loadConfig, merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { KIT_ROOT } from "../../../shared/kit.mjs";
import { readJsonFile } from "../../../shared/json.mjs";
import { flagValue, git } from "../../../shared/process.mjs";
import { answerProblems, initFeatures, starterPlan, writeStarter } from "./init.mjs";
import { landingBranch } from "./survey.mjs";

/** Whether a project has its settings. */
export const isSetUp = (root) => existsSync(join(root, CONFIG_PATH));

/** Set the project at `root` up from `answers`. Returns the exit code: 1 for answers that are wrong, with nothing written, or a file a sync could not bring in step. */
export async function setUp(root, answers, log = console.log, warn = console.error) {
  const { reconcile } = await import("./ai.mjs");
  const { syncGithub } = await import("../../git/lib/github.mjs");
  const { install } = await import("../../git/lib/hooks.mjs");
  const { syncDocs } = await import("../../docs/lib/sync/sync.mjs");
  const found = answerProblems(answers, { kept: isSetUp(root) });
  if (found.length) {
    for (const problem of found) warn(problem);
    return 1;
  }
  const { problems: inTheWay, notes } = await planSetup(root, answers);
  if (inTheWay.length) {
    for (const problem of inTheWay) warn(problem);
    return 1;
  }
  for (const [path, what] of writeStarter(root, answers)) log(`${path}: ${what}`);
  const config = loadConfig(root);
  for (const path of syncDocs(root, config, undefined, { note: (line) => log(line) })) log(`${path}: written`);
  const { problems } = await reconcile(root, { write: true, tools: config.ai.tools });
  for (const problem of problems) warn(problem);
  for (const line of install(root)) log(line);
  const github = syncGithub(root, config, { write: true });
  // An action the project's own workflows name by a tag is worth saying, and is no fault of the set-up.
  const left = github.problems.filter((problem) => !notes.includes(problem));
  for (const note of notes) log(note);
  for (const problem of left) warn(problem);
  if (github.changed) log(`.github: ${github.changed} written`);
  log("Next: install the packages, then add the kit's marketplace and its wf plugin in Claude Code, restart it, and run npx wf doctor.");
  return problems.length || left.length ? 1 : 0;
}

/**
 * What a set-up does, with nothing written: { config, own, files, refused, notes, problems }. `files` is each file it
 * would touch, as { file, what }; `refused` each GitHub file it would leave, as the project wrote its own, or why it
 * writes none; `notes` what is worth saying of the project's own workflows; and `problems` what would stop it part way,
 * such as a file where a folder goes, so it is stopped before it starts.
 */
async function planSetup(root, answers) {
  const { fromDisk, handWritten, ignored, KIT_DOCS, planDocs } = await import("../../docs/lib/sync/sync.mjs");
  const { withUnion } = await import("../../docs/lib/logs/union.mjs");
  const { syncGithub, unpinnedActions } = await import("../../git/lib/github.mjs");
  const { starterProblems } = await import("./starters.mjs");
  const starters = starterPlan(root, answers);
  const own = starters.find(({ file }) => file === CONFIG_PATH);
  const config = merge(DEFAULTS, isSetUp(root) ? readJsonFile(join(root, CONFIG_PATH), CONFIG_PATH) : JSON.parse(own.text));
  const on = initFeatures(config);
  const read = fromDisk(root);
  const files = starters.filter(({ what }) => what).map(({ file, what }) => ({ file, what }));
  const { docs, orphans, unknown } = planDocs(config, read, KIT_DOCS, on);
  for (const [file, text] of docs) {
    const now = read(file);
    if (now === text) continue;
    // A copy is kept of the agent files alone, and only of one written by hand, as the docs sync keeps it.
    const what = now === null ? "written" : !handWritten(now) ? "brought in step" : file.includes("/") ? "replaced" : ignored(root, file) ? "copied to .cache, then replaced" : "copied to docs/archive, then replaced";
    files.push({ file, what });
  }
  if (withUnion(read(".gitattributes"), config) !== null) files.push({ file: ".gitattributes", what: read(".gitattributes") === null ? "written" : "merged" });
  const problems = [...unknown, ...orphans];
  if (read("opencode.json") !== null || config.ai.tools.includes("opencode")) {
    try {
      JSON.parse(read("opencode.json") ?? "{}");
    } catch (error) {
      problems.push(`opencode.json is not valid JSON (${error.message}); fix it first`);
    }
    if (config.ai.tools.includes("opencode")) files.push({ file: "opencode.json", what: read("opencode.json") === null ? "written" : "merged" });
  }
  const github = syncGithub(root, config, { on });
  const notes = unpinnedActions(root);
  const known = new Set([...notes, ...github.files.map(({ problem }) => problem)]);
  files.push(...github.files.map(({ file, what }) => ({ file, what: what === "replaced" ? "brought in step" : what })));
  problems.push(...starterProblems(root, new Map([...files.map(({ file }) => file), ".workflow/hooks/pre-commit"].map((file) => [file, ""]))));
  return { config, own, files, refused: github.problems.filter((problem) => !known.has(problem)), notes, problems };
}

const WHATS = ["written", "merged", "kept, already there", "brought in step", "copied to docs/archive, then replaced", "copied to .cache, then replaced", "replaced", "removed"];

/** Say what setting up from `answers` would write, file by file, with nothing written. Returns the exit code: 1 for answers that are wrong, or something in the way. */
export async function sayPlan(root, answers, log = console.log) {
  const wrong = answerProblems(answers, { kept: isSetUp(root) });
  const { config, own, files, refused, notes, problems } = wrong.length ? { problems: wrong } : await planSetup(root, answers);
  if (problems.length) {
    for (const problem of problems) log(`FAIL ${problem.replace(/^answers: /, "")}`);
    return 1;
  }
  if (isSetUp(root)) log(`${CONFIG_PATH} is there already and is kept, so what was answered of the settings is not written.`);
  else log(`${CONFIG_PATH}, as it will be:\n${own.text}`);
  for (const what of WHATS) {
    const named = files.filter((each) => each.what === what).map(({ file }) => file);
    if (named.length) log(`Would be ${what}${what === "replaced" ? " by the kit's, with no copy kept" : ""} (${named.length}): ${named.join(", ")}`);
  }
  for (const problem of refused) log(`Would be left, and set-up ends with exit 1: ${problem}`);
  for (const note of notes) log(note);
  log(`Work lands on ${config.design.base}, which takes no direct commit. The branch hooks go in .workflow/hooks, and git's core.hooksPath points there${config.hooks.chain ? `, with ${config.hooks.chain} run after them` : ""}. The skills of features that are off are listed in .workflow/denied-skills.json.${config.ai.tools.includes("opencode") ? " OpenCode's agents and commands go in .opencode/." : ""}${config.ai.tools.includes("codex") ? " Codex's skill stubs go in .agents/skills/." : ""}`);
  return 0;
}

/** What to do about a page whose answers were refused: the page waits again once it is told, with what was picked kept. */
const askAgain = (id) => `Nothing written. Say on the page what to change, with wf ask reply ${id} <row> "...", which asks it again with its answers kept, then wait for it again.`;

const USAGE = "Usage: wf init --ask | wf ask page -    then    wf init --from settings [--base <branch>] [--write]";
/** Whether what follows a page's id is --write, --base with a branch, or both. */
const known = (words) => words.every((word, i) => word === "--write" || (word === "--base" ? /^[^-\s]\S*$/.test(words[i + 1] ?? "") : words[i - 1] === "--base"));

/**
 * Run `wf init --ask` or `--from`. Returns the exit code: 1 for answers that are refused, with nothing written, or a
 * set-up that left something out of step; and 2 for a bad call, a project that is set up already, or a page with no
 * answers or answers to an older page.
 */
export async function runSetupPage(root, [flag, id, ...rest], log = console.log) {
  const { ID } = await import("../../ask/lib/life/store.mjs");
  if (flag === "--ask" ? id !== undefined : !id || !ID.test(id) || !known(rest)) {
    log(USAGE);
    return 2;
  }
  const { initAnswers, setupSpec } = await import("./setuppage.mjs");
  if (flag === "--ask") {
    if (isSetUp(root)) {
      log(`This project is set up already, in ${CONFIG_PATH}. Change its settings on a page with npx wf config --ask | npx wf ask page -.`);
      return 2;
    }
    log(JSON.stringify(setupSpec(root, Date.now().toString(36)), null, 2));
    return 0;
  }
  const { pageAnswers } = await import("../../config/lib/pageanswers.mjs");
  const { spec, answers: sent, problem } = pageAnswers(root, id);
  if (problem || spec.template !== "settings" || !spec.setup) {
    log(problem ?? `${id} is no page that sets a project up.`);
    return 2;
  }
  const { version } = readJsonFile(join(KIT_ROOT, "package.json"), "the kit's package.json");
  const { answers, gaps } = initAnswers(spec, sent.answers, `v${version}`, flagValue(rest, "--base") ?? landingBranch((args) => git(root, args, { quiet: true })));
  const wrong = gaps.length ? gaps : answerProblems(answers, { kept: isSetUp(root) });
  if (wrong.length) {
    for (const each of wrong) log(`FAIL ${each.replace(/^answers: /, "")}`);
    log(askAgain(id));
    return 1;
  }
  if (!rest.includes("--write")) {
    const code = await sayPlan(root, answers, log);
    log("A dry run; --write sets the project up.");
    return code;
  }
  return setUp(root, answers, log, log);
}

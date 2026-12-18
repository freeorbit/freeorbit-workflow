#!/usr/bin/env node
// The kit's command line. Run it from anywhere inside a project:
//   wf doc:find <ID, date, or heading> [file or folder ...]
//   wf doc:facts [status | growth]
//   wf doc:check
//   wf config [key]    the project's settings over the defaults, as JSON, or one by its dotted path; docs/workflow/config.md says why
//   wf features [check <id>]   each feature, on or off, and why; check exits 0 when one is on, 1 when off, 2 when it cannot say
//   wf features --ask [id] | --from <id> [--write]   a page of the switches for wf ask page -, and its answers applied
//   wf roles [--write] the Who decides block, or write it into AGENTS.md
//   wf ai:sync         OpenCode agents, commands, and skill paths from the project and the kit
//   wf ai:check        fail if any of those is out of step
//   wf scan full | diff <since> [--light] [--performance on|off] [--verify | --no-verify]   the review's scans into .cache/review-scan
//   wf choose <review | screens | chunk | release | e2e>   a launch page's spec for a choice point, from the project's state, for wf ask page -
//   wf ledger <ledger.py arguments>         change the review ledger; migrate moves an older one
//   wf docs sync       write the kit's workflow docs into the project, with its local parts
//   wf docs languages  the review.languages this project's files suggest
//   wf testdata <route|stale|covered|index|journeys|e2e-files|refresh-close> <area> ...   the project's test-data steps
//   wf id <ID> [--all]                 where an ID is defined, and every place that cites it
//   wf id --clashes [--no-fetch]       the IDs this branch adds that main or an open branch adds too
//   wf testdata trace [area] [--all]   spec rows no code names, and tests that name no row or story
//   wf testdata trace --chunk <id> [--all]   a chunk's lines and rules: proven, walk, later, disputed, or proven by nothing
//   wf testdata rename-ids [area] [--write] [--all]   qualify old IDs with their area: R-12 to R-GM-12
//   wf testdata review <area> [--chunk <id> | --stories <ids>] [--team]
//   wf testdata drop <area> <ID>... --why "<why>" | --from <ask id> [--write]   rows the owner dropped   an ask page of the owner's rows, or the team's
//   wf testdata budget <area> [story ids] [--check]     each story's fixtures against its cap, for the designer's prompt
//   wf testdata delta <area> <file>                 the designer's return, held to its caps before it is applied
//   wf testdata prune <area> [--all] [--write]   check rows no code cites, out of the spec
//   wf testdata merge <folder> [--write]           a flow area's folder as one file, every row kept
//   wf testdata fold <file> <sibling> [--write]    a small file into a sibling in its folder
//   wf ask <templates | example | fields | page | open | wait | answers | record | export | import | live | reply | more | history | model-check> ...   ask a person on a page beside the chat
//   wf view <serve | stop | setup | notify> [--port <n>]   the ask-pages server, which serves .cache/view and takes an ask page's answers
//   wf design <render | check | storyboard | annotate> ...   design frames, their pictures, and question sheets
//   wf app <start | run | stop | ...>   drive the project's app, Tauri or web, under a memory cap where systemd runs it
//   wf try [scenario | set] [--<answer> <value>] [--keep] [--dry-run] [--files]   open the app yourself at a test scenario
//   wf disk [--dry-run] [GB]            clean only leftovers: each run, or only below GB free
//   wf github <sync | check | ruleset | labels [--write]>   the .github files from the github config, the ruleset to apply, and the labels
//   wf board <setup [--create] | plan | sync | feedback [--json | --brief] | drafts <file> | reply <id> <Q-ID ...|--noted|--answered <Q-ID>>>   the client's monday.com board
//   wf signoffs [--bypass "<reason>"]   the questions this branch still waits on, or an admin's bypass of them
//   wf decision add <file> "<decision>" "<why>" | supersede <ID> [<ID> ...] <by ID>   the decisions log
//   wf question add <chunk | none> "<question>" <needs> "<from>" [story IDs ...] [--revisit "<when>"] | resolve <Q-ID> "<decision>" | table   the open questions log, and the branch's questions for its pull request; with a team server, inbox | pull | publish <Q-ID>
//   wf release <next | check | set | verify | <step>> ...   the project's release commands
//   wf ready <quick | chunk | area> [chunk]   what a track needs before work starts
//   wf done <quick | chunk | area> [chunk or ref] [--agreed]    what a track needs before its pull request
//   wf tools          what this computer has of tools.md, and whether the branch hooks are on
//   wf check [--all | --slow] [--fresh] [--group <name>] [--list-groups] [--stream]  the project's checks from check.steps, one line each
//   wf hooks <install | pre-commit | pre-push>   the git hooks that hold branches.md
//   wf init <answers.json> | --survey [--json]   set up a project from the workflow-init skill's answers, or read what a repository already does
//   wf doctor         whether the project's set-up is whole
//   wf team <serve | invite | revoke | members>   the team server, and an admin's invites on it
//   wf screens <--light | --targeted | --deep | --sample @<file> | <screen> ... | scope | --brief | --accept | ...>   the screen check

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

import { loadConfig, project, projectRoot } from "../lib/config/config.mjs";

/** What ai:sync and ai:check say of OpenCode's and Codex's files: their counts, or that the project does not use them. */
function openCodeLine(config, counts, changed) {
  const codex = config.ai.tools.includes("codex") ? ` Codex has a stub for each of ${counts.stubs} kit skills.` : "";
  if (!config.ai.tools.includes("opencode")) return `OpenCode is not in ai.tools, so no OpenCode files are kept; the Claude Code settings are in step.${codex}`;
  return `OpenCode is in step (${counts.agents} agents, ${counts.commands} commands${changed === undefined ? "" : `, ${changed} updated`}).${codex}`;
}

/**
 * The arguments a command does not take, said with its usage, or null. A command that deletes or writes files does
 * not run on a word it does not know, such as --help or a mistyped --dry-run.
 */
function strayArgs(args, takes, usage) {
  const stray = args.find((arg) => !takes(arg));
  if (stray === undefined) return null;
  console.log(`${stray} is not something this command takes.\nUsage: ${usage}`);
  return 2;
}

const commands = {
  async "doc:find"([query, ...paths]) {
    const { findEntries } = await import("../lib/docs/shape.mjs");
    if (!query) {
      console.log("Usage: wf doc:find <ID, date, or heading> [file or folder ...]   (default: docs)");
      return 2;
    }
    // A path given is from the folder it was run in, as a shell's are.
    const root = projectRoot();
    const found = findEntries(root, query, paths.map((path) => relative(root, resolve(path)).split(sep).join("/") || "."));
    for (const entry of found) console.log(`${entry.path}:${entry.line}\n${entry.text}\n`);
    console.log(found.length ? `${found.length} found.` : `Nothing starts with "${query}". Try grep for a word inside an entry.`);
    return 0;
  },

  async "doc:facts"([which]) {
    const { growth, status } = await import("../lib/docs/facts.mjs");
    const context = project();
    const parts = which === "status" ? [status] : which === "growth" ? [growth] : [status, growth];
    const lines = [];
    for (const part of parts) lines.push(...(await part(context)));
    console.log(lines.join("\n"));
    return 0;
  },

  async "doc:check"() {
    const { problems, warnings } = await import("../lib/docs/check.mjs");
    const context = project();
    const found = await problems(context);
    for (const problem of found) console.log(problem);
    const noted = warnings(context);
    for (const warning of noted) console.log(`WARN ${warning}`);
    const also = noted.length ? `, and ${noted.length} ${noted.length === 1 ? "warning" : "warnings"} to judge` : "";
    console.log(found.length === 0 ? `Docs are in step${also}.` : `${found.length} to look at${also}.`);
    return found.length === 0 ? 0 : 1;
  },

  async roles([flag]) {
    const { roleProblems, rolesBlock, writeRoles } = await import("../lib/roles.mjs");
    const root = projectRoot();
    const config = loadConfig(root);
    for (const problem of roleProblems(config)) console.error(`.workflow/config.json: ${problem}`);
    if (flag !== "--write") {
      console.log(rolesBlock(config));
      return 0;
    }
    const lines = writeRoles(root, config);
    for (const line of lines) (line.error ? console.error : console.log)(line.text);
    return lines.some((line) => line.error) ? 1 : 0;
  },

  async "ai:sync"(args) {
    const stray = strayArgs(args, () => false, "wf ai:sync");
    if (stray) return stray;
    const { reconcile } = await import("../lib/setup/ai.mjs");
    const root = projectRoot();
    const { problems, changed, counts } = await reconcile(root, { write: true });
    for (const problem of problems) console.error(problem);
    console.log(openCodeLine(loadConfig(root), counts, changed));
    return problems.length ? 1 : 0;
  },

  async "ai:check"(args) {
    const stray = strayArgs(args, () => false, "wf ai:check");
    if (stray) return stray;
    const { reconcile } = await import("../lib/setup/ai.mjs");
    const { problems, counts } = await reconcile(projectRoot());
    for (const problem of problems) console.error(problem);
    if (problems.length) {
      console.error("Run wf ai:sync.");
      return 1;
    }
    console.log(openCodeLine(loadConfig(projectRoot()), counts));
    return 0;
  },

  async scan(args) {
    const { install } = await import("../lib/setup/hooks.mjs");
    const { didNotRun, performanceLine, scan } = await import("../lib/review.mjs");
    const { languageLine } = await import("../lib/languages.mjs");
    const [mode, since] = args;
    const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
    const performance = value("--performance");
    if (!["full", "diff"].includes(mode) || (mode === "diff" && (!since || since.startsWith("--"))) || (args.includes("--performance") && !["on", "off"].includes(performance))) {
      console.log("Usage: wf scan full | wf scan diff <since> [--light] [--performance on|off] [--verify | --no-verify]");
      return 2;
    }
    const root = projectRoot();
    const config = loadConfig(root);
    const result = await scan(root, config, { mode, since: mode === "diff" ? since : undefined, light: args.includes("--light"), performance });
    if (mode === "diff") console.log(`Scope: ${result.scope.length} files, in .cache/review-scan/scope.txt.${result.deps ? " A dependency file changed, so the deps scans ran." : ""}`);
    console.log(performanceLine(performance ? { ...config.review, performance: performance === "on" ? "always" : "off" } : config.review, result.performance));
    console.log(languageLine(config, result.languages));
    // The verify pass runs in the skill; the scan says whether this run asked for it, so the skill reads one line.
    const verify = args.includes("--verify") ? true : args.includes("--no-verify") ? false : config.review.verify;
    console.log(`Verify pass: ${verify ? "on" : "off"}${args.includes("--verify") || args.includes("--no-verify") ? ", asked for this run" : ", from review.verify"}.`);
    for (const [name, code] of result.ran) {
      const note = didNotRun(code) ? " DID NOT RUN: install or fix it before reviewing" : code ? " (read its output: non-zero often means found something)" : "";
      console.log(`  ${name}: exit ${code}${note}`);
    }
    return result.ran.some(([, code]) => didNotRun(code)) ? 1 : 0;
  },

  async choose(args) {
    const { choose } = await import("../lib/choose/index.mjs");
    const root = projectRoot();
    return choose(root, loadConfig(root), args);
  },

  async ledger(args) {
    const { ledger } = await import("../lib/review.mjs");
    const root = projectRoot();
    return ledger(root, loadConfig(root), args);
  },

  async docs([sub, ...rest]) {
    const stray = strayArgs(rest, () => false, "wf docs sync | wf docs languages");
    if (stray) return stray;
    const { syncDocs } = await import("../lib/docs/docsync.mjs");
    if (sub === "languages") {
      const { detectLanguages } = await import("../lib/languages.mjs");
      const { config, tracked, files } = project();
      const found = detectLanguages(tracked, files);
      console.log(`review.languages, from this project's files:\n${JSON.stringify(found, null, 2)}`);
      console.log(Object.keys(config.review.languages).length ? `Set now: ${Object.keys(config.review.languages).join(", ")}.` : "Not set yet: narrow the globs to where each language's code is, set review.languages in .workflow/config.json, then run wf docs sync.");
      return 0;
    }
    if (sub !== "sync") {
      console.log("Usage: wf docs sync | wf docs languages");
      return 2;
    }
    const root = projectRoot();
    const notes = [];
    const changed = syncDocs(root, loadConfig(root), undefined, { note: (line) => notes.push(line) });
    for (const line of [...changed.map((file) => `${file}: written`), ...notes]) console.log(line);
    if (!changed.length && !notes.length) console.log("Workflow docs already match the kit.");
    return 0;
  },

  async testdata(args) {
    const { runTestdataCommand } = await import("../lib/testdata/cli.mjs");
    return runTestdataCommand(projectRoot(), args);
  },

  /** `wf id <ID> [--all]`: where an ID is defined, and every place that cites it. */
  async id(args) {
    if (args.includes("--clashes")) {
      const { idClashes, clashLines } = await import("../lib/idclash.mjs");
      const root = projectRoot();
      const found = idClashes(root, loadConfig(root), { fetch: !args.includes("--no-fetch") });
      for (const line of clashLines(found)) console.log(line);
      return found.clashes.length ? 1 : 0;
    }
    const target = args.find((a) => !a.startsWith("--"));
    if (!target) {
      console.log("Usage: wf id <ID> [--all]   such as R-GM-119, C-GM-41, GM-07, D-GM-101, Q-113, or a fixture's name; the patterns are in docs/workflow/ids.md\n       wf id --clashes [--no-fetch]   the IDs this branch adds that main or an open branch adds too");
      return 2;
    }
    const { findId, idLines } = await import("../lib/idfind.mjs");
    const { config, tracked, files, links } = project();
    const found = findId({ config, tracked: tracked.filter((path) => !links.has(path)), files }, target);
    for (const line of idLines(found, { all: args.includes("--all") })) console.log(line);
    return found.defined.length || found.cited.length ? 0 : 1;
  },

  async design(args) {
    const { design } = await import("../lib/design/index.mjs");
    return design(args);
  },
  async ask(args) {
    const { runAsk } = await import("../lib/ask/index.mjs");
    return runAsk(args);
  },
  async view(args) {
    const { runView } = await import("../lib/view/command.mjs");
    return runView(args);
  },
  async team(args) {
    const { runTeam } = await import("../lib/team/command.mjs");
    return runTeam(args);
  },

  async app(args) {
    const { runApp } = await import("../lib/app/driver.mjs");
    const root = projectRoot();
    return runApp(root, loadConfig(root), args);
  },

  async try(args) {
    const { runTry } = await import("../lib/try/index.mjs");
    const root = projectRoot();
    return runTry(root, loadConfig(root), args);
  },

  async github([sub, ...args]) {
    const { ruleset, rulesetBlocked, syncGithub } = await import("../lib/setup/github.mjs");
    const { ghIn, syncLabels } = await import("../lib/setup/github-issues.mjs");
    const root = projectRoot();
    const config = loadConfig(root);
    if (sub === "labels") {
      const write = args.includes("--write");
      const { problems, changed, wanted } = syncLabels(config, ghIn(root), { write });
      for (const problem of problems) console.error(problem);
      if (!wanted) console.log("No labels to make: github.issueTemplates is off and github.labels is empty.");
      else if (!problems.length) console.log(write ? `Labels are in step (${changed} updated).` : "Labels are in step.");
      return problems.length ? 1 : 0;
    }
    if (sub === "ruleset") {
      const blocked = rulesetBlocked(config);
      if (blocked) {
        console.log(`No ruleset: ${blocked}.`);
        return 0;
      }
      console.log(JSON.stringify(ruleset(config), null, 2));
      console.error("Apply it with: gh api repos/{owner}/{repo}/rulesets -X POST --input <file>");
      return 0;
    }
    if (sub !== "sync" && sub !== "check") {
      console.log("Usage: wf github <sync | check | ruleset | labels [--write]>");
      return 2;
    }
    const { problems, changed } = syncGithub(root, config, { write: sub === "sync" });
    for (const problem of problems) console.error(problem);
    if (!problems.length) console.log(sub === "sync" ? `GitHub files are in step (${changed} updated).` : "GitHub files are in step.");
    return problems.length ? 1 : 0;
  },

  async decision([sub, ...args]) {
    const { localToday } = await import("../lib/docs/check.mjs");
    const { addDecision, supersedeAll } = await import("../lib/logs/decisions.mjs");
    const root = projectRoot();
    const config = loadConfig(root);
    if (sub === "add" && args.length === 3) {
      console.log(addDecision(root, config, args[0], args[1], args[2], localToday()));
      return 0;
    }
    if (sub === "supersede" && args.length >= 2) {
      // Every ID before the last is superseded by the last, so none given is dropped.
      const by = args.at(-1);
      supersedeAll(root, config, args.slice(0, -1), by);
      for (const id of args.slice(0, -1)) console.log(`${id} superseded by ${by}`);
      return 0;
    }
    console.log('Usage: wf decision add <file> "<decision>" "<why>"   or   wf decision supersede <ID> [<ID> ...] <by ID>');
    return 2;
  },

  async question(args) {
    if (args[0] === "inbox" || args[0] === "pull" || args[0] === "publish") {
      const { runTeamQuestion } = await import("../lib/team/questions.mjs");
      return runTeamQuestion(args);
    }
    if (args[0] === "table" && args.length === 1) {
      const { runQuestionTable } = await import("../lib/logs/chunkQuestions.mjs");
      const root = projectRoot();
      return runQuestionTable(root, loadConfig(root));
    }
    const { localToday } = await import("../lib/docs/check.mjs");
    const { runQuestion } = await import("../lib/logs/questions.mjs");
    const root = projectRoot();
    return runQuestion(root, loadConfig(root), args, localToday());
  },

  async board(args) {
    const { runBoard } = await import("../lib/board/index.mjs");
    const { switchedOff } = await import("../lib/features.mjs");
    const current = project();
    // The refusal before every command answers first; this holds too, so nothing goes to the board whatever else fails.
    if (switchedOff(current.config, "board")) {
      console.log("wf board: features.board is off, so nothing goes to the board. Run npx wf github sync to remove the board-sync workflow.");
      return 1;
    }
    return runBoard(current, args);
  },

  async signoffs(args) {
    const { localToday } = await import("../lib/docs/check.mjs");
    const { runSignoffs } = await import("../lib/logs/signoffs.mjs");
    const root = projectRoot();
    return runSignoffs(root, loadConfig(root), args, localToday());
  },

  async ready(args) {
    const { runTrack } = await import("../lib/tracks.mjs");
    const root = projectRoot();
    return runTrack(root, loadConfig(root), "ready", args);
  },

  async done(args) {
    const { runTrack } = await import("../lib/tracks.mjs");
    const root = projectRoot();
    return runTrack(root, loadConfig(root), "done", args);
  },

  async init([file, ...rest]) {
    if (file === "--survey") {
      const { survey, surveyLines } = await import("../lib/setup/survey.mjs");
      const found = survey(projectRoot());
      console.log(rest.includes("--json") ? JSON.stringify(found, null, 2) : surveyLines(found).join("\n"));
      return 0;
    }
    const { KIT_ROOT, reconcile } = await import("../lib/setup/ai.mjs");
    const { localToday } = await import("../lib/docs/check.mjs");
    const { syncGithub } = await import("../lib/setup/github.mjs");
    const { install } = await import("../lib/setup/hooks.mjs");
    const { answerProblems, writeStarter } = await import("../lib/setup/init.mjs");
    const { syncDocs } = await import("../lib/docs/docsync.mjs");
    if (!file) {
      console.log("Usage: wf init <answers.json>, which the workflow-init skill writes; or wf init --survey [--json], what an existing repository already does.");
      return 2;
    }
    const root = process.cwd();
    const { readJsonFile } = await import("../shared/process.mjs");
    const answers = readJsonFile(file);
    const found = answerProblems(answers);
    if (found.length) {
      for (const problem of found) console.error(problem);
      return 1;
    }
    const templates = Object.fromEntries(["threat-model", "hot-paths"].map((name) => [name, readFileSync(join(KIT_ROOT, "templates", `${name}.md`), "utf8")]));
    for (const [path, what] of writeStarter(root, answers, { templates })) console.log(`${path}: ${what}`);
    const config = loadConfig(root);
    for (const path of syncDocs(root, config, undefined, { note: (line) => console.log(line) })) console.log(`${path}: written`);
    const { problems } = await reconcile(root, { write: true, tools: config.ai.tools });
    for (const problem of problems) console.error(problem);
    for (const line of install(root)) console.log(line);
    const github = syncGithub(root, config, { write: true });
    for (const problem of github.problems) console.error(problem);
    if (github.changed) console.log(`.github: ${github.changed} written`);
    console.log("Next: install the packages, then add the kit's marketplace and its wf plugin in Claude Code, restart it, and run npx wf doctor.");
    return problems.length || github.problems.length ? 1 : 0;
  },

  async doctor() {
    const { runDoctor } = await import("../lib/setup/doctor.mjs");
    return runDoctor(projectRoot(), project());
  },

  async tools() {
    const { runTools } = await import("../lib/setup/tools.mjs");
    const root = projectRoot();
    return runTools(root, loadConfig(root));
  },

  async check(args) {
    const { runChecks, usageFor, withCI } = await import("../lib/checks.mjs");
    // Usage needs no project, so --help, or a flag wf check does not take, is answered anywhere.
    const usage = usageFor(args);
    if (usage) {
      console.log(usage.text);
      return usage.code;
    }
    const root = projectRoot();
    return runChecks(root, loadConfig(root), withCI(args));
  },

  async hooks([hook, ...args]) {
    const { install, runHook } = await import("../lib/setup/hooks.mjs");
    const root = projectRoot();
    if (hook === "install") {
      for (const line of install(root)) console.log(line);
      return 0;
    }
    if (hook !== "pre-commit" && hook !== "pre-push") {
      console.log("Usage: wf hooks <install | pre-commit | pre-push>");
      return 2;
    }
    const { code, lines } = runHook(root, loadConfig(root), hook, { args });
    for (const line of lines) console.error(line);
    return code;
  },

  async screens(args) {
    const { screens } = await import("../lib/screens/run.mjs");
    const root = projectRoot();
    return screens(root, loadConfig(root), args);
  },

  async disk(args) {
    const stray = strayArgs(args, (arg) => arg === "--dry-run" || /^\d+$/.test(arg), "wf disk [--dry-run] [GB]");
    if (stray) return stray;
    const { diskCheck } = await import("../lib/disk.mjs");
    const root = projectRoot();
    const dryRun = args.includes("--dry-run");
    const number = args.find((arg) => /^\d+$/.test(arg));
    const config = loadConfig(root);
    return diskCheck(root, config, { dryRun, minimum: number ? Number(number) : config.disk.minimumGb });
  },

  async config([key]) {
    const config = loadConfig(projectRoot());
    // One setting by its dotted path, such as commits.subject, prints just its value, for a skill to read.
    if (key) {
      const value = key.split(".").reduce((at, part) => (at !== null && typeof at === "object" && Object.hasOwn(at, part) ? at[part] : undefined), config);
      if (value === undefined) {
        console.error(`wf config: no setting ${key}`);
        return 1;
      }
      console.log(typeof value === "string" ? value : JSON.stringify(value, null, 2));
      return 0;
    }
    console.log(JSON.stringify(config, null, 2));
    console.log(`\nWhat each setting does, its default, and why: ${config.docs.workflow}/config.md, and on hover in an editor from .workflow/config.schema.json.`);
    return 0;
  },

  async features(args) {
    if (args[0] === "--ask" || args[0] === "--from") {
      const { runFeaturesPage } = await import("../lib/featurespage.mjs");
      return runFeaturesPage(projectRoot(), args);
    }
    const usage = "wf features [check <id>] | --ask [id] | --from <id> [--write]";
    const [sub, id, ...rest] = args;
    if ((sub !== undefined && sub !== "check") || (sub === "check" && (!id || rest.length))) {
      console.log(`Usage: ${usage}`);
      return 2;
    }
    const { featuresReport, checkFeature, requireProblems } = await import("../lib/features.mjs");
    const { projectStates } = await import("../lib/switches.mjs");
    // A skill reads exit 1 as off and skips its step, so a config it cannot read is 2, never 1.
    let states;
    try {
      const root = projectRoot();
      states = projectStates(loadConfig(root), root);
    } catch (error) {
      console.log(`wf features: ${error.message}`);
      return 2;
    }
    if (sub === "check") {
      const { code, line } = checkFeature(states, id);
      console.log(line);
      return code;
    }
    for (const line of featuresReport(states)) console.log(line);
    return requireProblems(states).length ? 1 : 0;
  },
};

// Each moved feature's commands, from its features/<id>/commands.mjs, beside those of the parts not moved yet above.
for (const entry of readdirSync(new URL("../features/", import.meta.url), { withFileTypes: true })) {
  const file = new URL(`../features/${entry.name}/commands.mjs`, import.meta.url);
  if (entry.isDirectory() && existsSync(file)) Object.assign(commands, (await import(file)).commands);
}

const [name, ...args] = process.argv.slice(2);
const command = commands[name];
if (!command) {
  console.log(`Usage: wf <${Object.keys(commands).join(" | ")}> ...`);
  process.exit(2);
}
/**
 * The line to refuse with when this command's feature is off, or null. Outside a project nothing is refused; a config
 * that cannot be read stops the command; and a .claude/settings.json that cannot be read still leaves each "off" off.
 */
async function switchedOffLine(name, args) {
  const { commandNeeds, projectStates, refusal } = await import("../lib/switches.mjs");
  if (!commandNeeds(name, args).length) return null;
  let root;
  try {
    root = projectRoot();
  } catch {
    return null;
  }
  let config;
  try {
    config = loadConfig(root);
  } catch (error) {
    // Which features are on cannot be said, so nothing gated runs: 2, as wf features check answers it.
    return { line: `wf ${name}: ${error.message}`, code: 2 };
  }
  const { featureStates } = await import("../lib/features.mjs");
  let states;
  try {
    states = projectStates(config, root);
  } catch {
    states = featureStates(config, null);
  }
  const line = refusal(name, args, states);
  return line ? { line, code: 1 } : null;
}

try {
  const refused = await switchedOffLine(name, args);
  if (refused) {
    console.log(refused.line);
    process.exit(refused.code);
  }
  process.exit(await command(args));
} catch (error) {
  console.error(`wf ${name}: ${error.message}`);
  process.exit(1);
}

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

import { existsSync, readdirSync } from "node:fs";

import { loadConfig, projectRoot } from "../lib/config/config.mjs";

const commands = {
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

// Each moved feature's or always-on part's commands, from its features/<id>/commands.mjs, beside those of the parts not moved yet above.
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

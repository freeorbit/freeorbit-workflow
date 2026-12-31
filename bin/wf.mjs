#!/usr/bin/env node
// The kit's command line. Run it from anywhere inside a project:
//   wf doc:find <ID, date, or heading> [file or folder ...]
//   wf doc:facts [status | growth]
//   wf doc:check
//   wf config [key]    the project's settings over the defaults, as JSON, or one by its dotted path; docs/workflow/config.md says why
//   wf config new [version]    the settings that arrived after a version the project had, what each does, and its default
//   wf config --ask [row or setting] [--new <version>] | wf ask page -    then    wf config --from settings [--starters] [--write]   the features and settings on a page, and its answers carried out as set does
//   wf config set <key> <value> ... [--starters] [--write] | unset <key> ... [--starters] [--write]   change settings in .workflow/config.json: checked first, a dry run with its diff, then every sync
//   wf features [check <id>]   each feature, on or off, and why; check exits 0 when one is on, 1 when off, 2 when it cannot say
//   wf features --ask [id] | --from <id> [--write]   a page of the switches for wf ask page -, and its answers applied
//   wf roles [--write] the Who decides block, or write it into AGENTS.md
//   wf ai:sync         OpenCode agents, commands, and skill paths from the project and the kit
//   wf ai:check        fail if any of those is out of step
//   wf scan full | diff <since> [--light] [--performance on|off] [--verify | --no-verify]   the review's scans into .cache/review-scan
//   wf choose <chunk | review | screens | e2e | release>   a launch page's spec for a choice point, from the project's state, for wf ask page -
//   wf ledger <ledger.py arguments>         change the review ledger; migrate moves an older one
//   wf docs sync       write the kit's workflow docs into the project, with its local parts
//   wf docs languages  the review.languages this project's files suggest
//   wf testdata <route|stale|covered|index|journeys|e2e-files|refresh-close> <area> ...   the project's test-data steps
//   wf id <ID> [--all]                 where an ID is defined, and every place that cites it
//   wf id --clashes [--no-fetch]       the IDs this branch adds that main or an open branch adds too
//   wf id next <kind> [area] [--count <n>]   reserve the next ID of a kind, so no other branch takes it
//   wf id renumber [--write]           give this branch's clashing IDs new ones, where this branch wrote them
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
//   wf board <setup [--create] | plan | sync | read | feedback [--json | --brief] [--story <ID>] [--area <id>] [--from <client>] [--since <day>] [--again] | drafts <file> | log [add | set | due] ... | mail <file> --from <client> | reply [--again|--edit] <id> <Q-ID ...|--noted|--answered <Q-ID>> [--text <file>] | post <ID> --text <file>>   the client's monday.com board
//   wf signoffs [--chunk <id>] [--bypass "<reason>"]   the questions this branch's chunk still waits on, or an admin's bypass of them
//   wf decision add <file> "<decision>" "<why>" | supersede <ID> [<ID> ...] <by ID>   the decisions log
//   wf question add <chunk | none> "<question>" <needs> "<from>" [story IDs ...] [--revisit "<when>"] | resolve <Q-ID> "<decision>" | table | ask <Q-ID> ...   the open questions log, the branch's questions for its pull request, and open questions asked again as they were asked; with a team server, inbox | pull | publish <Q-ID> ...
//   wf release <next | check | set | verify | <step>> ...   the project's release commands
//   wf ready <quick | chunk | area> [chunk]   what a track needs before work starts
//   wf done <quick | chunk | area> [chunk or ref] [--agreed]    what a track needs before its pull request
//   wf plan <chunk | path.md> [--paste]   a plan's steps and where each stands, or rows to paste into monday or a sheet
//   wf evidence --chunk <id>   one page of what shows a chunk works, with what is missing first, in .cache/evidence
//   wf tools          what this computer has of tools.md, and whether the branch hooks are on
//   wf check [--all | --slow] [--fresh] [--group <name>] [--list-groups] [--stream]  the project's checks from check.steps, one line each
//   wf hooks <install | pre-commit | pre-push>   the git hooks that hold branches.md
//   wf init --ask | wf ask page -    then    wf init --from setup [--base <branch>] [--write]   set a project up from a page in three steps
//   wf init <answers.json> [--dry-run] | --survey [--json]   set up a project from the workflow-init skill's answers, or read what a repository already does
//   wf doctor         whether the project's set-up is whole
//   wf team <serve | invite | revoke | members>   the team server, and an admin's invites on it
//   wf screens <--light | --targeted | --deep | --sample @<file> | <screen> ... | scope | --brief | --accept | ...>   the screen check

import { existsSync, readdirSync } from "node:fs";

import { loadConfig, projectRoot } from "../features/config/lib/config.mjs";

const commands = {};

// Every part's commands, each from its features/<id>/commands.mjs.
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
  const { commandNeeds, projectStates, refusal } = await import("../features/config/lib/switches.mjs");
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
  const { featureStates } = await import("../features/index.mjs");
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
  const code = await command(args);
  // Once what was printed has gone out: a pipe takes 64 KB at a time, and an exit before that cuts the rest off.
  process.stdout.write("", () => process.exit(code));
} catch (error) {
  console.error(`wf ${name}: ${error.message}`);
  process.exit(1);
}

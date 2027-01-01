// Which features are on in a project: its switches in .workflow/config.json,
// and under "auto" whether its .claude/settings.json enables the wf plugin. The registry,
// features/index.mjs, imports nothing, so the reading of those files lives here.
//
// projectStates is the one rule for which features are on: wf refuses a command by it (bin/wf.mjs), hook()'s `on` comes
// from it through featuresOn, and wf github sync writes a feature's workflow, and the ruleset requires its check, by it.
// CI reads it the same way, from the .claude/settings.json the project commits: a generated workflow runs wf there,
// which refuses a command whose feature is off, so a workflow written by any other rule would fail every pull request.
// A project that keeps .claude/settings.json out of git turns a feature off here and not in CI, and that errs on the
// side of no workflow, never on one that cannot pass.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { parseJson } from "./config.mjs";
import { FEATURE_IDS, featureStates, MARKETPLACE, ownerOf } from "../../index.mjs";

/**
 * The kit plugins the project turns on in .claude/settings.json, or null when it names none, which means all. One it
 * names but turns off is not on, so wf@freeorbit-workflow set to false turns every kit skill off, and none comes back.
 */
export function enabledPlugins(root) {
  const file = path.join(root, ".claude", "settings.json");
  if (!existsSync(file)) return null;
  let settings;
  try {
    settings = parseJson(readFileSync(file, "utf8"));
  } catch (error) {
    // A typo must not quietly turn every plugin on.
    throw new Error(`.claude/settings.json is not valid JSON (${error.message})`, { cause: error });
  }
  const kit = Object.entries(settings.enabledPlugins ?? {}).filter(([key]) => key.endsWith(`@${MARKETPLACE}`));
  if (!kit.length) return null;
  return kit.filter(([, on]) => on).map(([key]) => key.slice(0, -`@${MARKETPLACE}`.length));
}


/** Each feature's state in a project, { id, value, on, why }; throws on a .claude/settings.json that is not JSON. */
export const projectStates = (config, root) => featureStates(config, enabledPlugins(root));

/** The IDs of the features that are on in a project. */
export function featuresOn(config, root) {
  return new Set(projectStates(config, root).filter((state) => state.on).map((state) => state.id));
}

/** The subcommands that need a feature their command does not: the team server's questions, and the review's languages. */
const SUBCOMMAND_NEEDS = { question: { inbox: ["team"], pull: ["team"], publish: ["team"] }, docs: { languages: ["review"] } };

/**
 * The features a wf command needs to do anything: its feature in the registry, for wf choose the feature its choice
 * is for, and for a few subcommands their own.
 */
export function commandNeeds(name, args = []) {
  // A choice page needs the feature it is for, by the same id; chunk start is no feature's.
  if (name === "choose") return FEATURE_IDS.includes(args[0]) ? [args[0]] : [];
  if (SUBCOMMAND_NEEDS[name]) return SUBCOMMAND_NEEDS[name][args[0]] ?? [];
  const owner = ownerOf("commands", name);
  return owner ? [owner] : [];
}

/** Where else what a refused command does can be had while its feature is off, as a sentence, or "". */
function instead(name, args) {
  if (name !== "testdata") return "";
  if (args[0] === "sentences") return " npx wf proof sentences --chunk <id> does the same with it off.";
  if (args[0] === "proof" || (args[0] === "trace" && args.includes("--chunk"))) return " npx wf evidence --chunk <id> lists how a chunk's lines were proven, npx wf done chunk <id> writes it down, and npx wf proof --chunk <id> does for a chunk already done.";
  return "";
}

/** The line a command refuses with when a feature it needs is off, or null when every one is on. */
export function refusal(name, args, states) {
  const off = commandNeeds(name, args).map((id) => states.find((state) => state.id === id)).filter((state) => state && !state.on);
  if (!off.length) return null;
  const why = off.map((state) => `${state.id} is off (${state.why})`).join("; ");
  return `wf ${name}: ${why}, so it does nothing. Turn it on in features in .workflow/config.json, or on a page with npx wf features --ask | npx wf ask page -; npx wf features lists each.${instead(name, args)}`;
}

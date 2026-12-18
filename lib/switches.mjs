// Which features are on in a project: its switches in .workflow/config.json,
// and under "auto" whether its .claude/settings.json enables the wf plugin. The registry
// in features.mjs imports nothing, so the reading of those files lives here.

import { featureStates, ownerOf } from "./features.mjs";
import { enabledPlugins } from "./setup/ai.mjs";

/** Each feature's state in a project, { id, value, on, why }; throws on a .claude/settings.json that is not JSON. */
export const projectStates = (config, root) => featureStates(config, enabledPlugins(root));

/** The IDs of the features that are on in a project. */
export function featuresOn(config, root) {
  return new Set(projectStates(config, root).filter((state) => state.on).map((state) => state.id));
}

/** What each choice page of wf choose needs besides ask pages, which draw every one. */
const CHOICES_NEED = { review: ["review"], screens: ["screens"], e2e: ["e2e"], release: ["release"], chunk: [] };

/** The subcommands that need a feature their command does not: the team server's questions, and the view server's ask-only parts. */
const SUBCOMMAND_NEEDS = { question: { inbox: ["team"], pull: ["team"], publish: ["team"] }, view: { setup: ["ask"], notify: ["ask"] }, features: { "--ask": ["ask"] }, docs: { languages: ["review"] } };

/**
 * The features a wf command needs to do anything: its feature in the registry, for wf choose its choice's too, and
 * for a few subcommands their own. `wf view serve` and `stop` need none, since design's sheets start the server too.
 */
export function commandNeeds(name, args = []) {
  if (name === "choose") return ["ask", ...(CHOICES_NEED[args[0]] ?? [])];
  if (SUBCOMMAND_NEEDS[name]) return SUBCOMMAND_NEEDS[name][args[0]] ?? [];
  const owner = ownerOf("commands", name);
  return owner ? [owner] : [];
}

/** The line a command refuses with when a feature it needs is off, or null when every one is on. */
export function refusal(name, args, states) {
  const off = commandNeeds(name, args).map((id) => states.find((state) => state.id === id)).filter((state) => state && !state.on);
  if (!off.length) return null;
  const why = off.map((state) => `${state.id} is off (${state.why})`).join("; ");
  return `wf ${name}: ${why}, so it does nothing. Turn it on in features in .workflow/config.json, or on a page with npx wf features --ask | npx wf ask page -; npx wf features lists each.`;
}

/** The feature a track gate belongs to, or null for one that is always on. */
export const gateOwner = (gate) => ownerOf("gates", gate);

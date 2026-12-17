// Which features are on in a project: its switches in .workflow/config.json,
// and under "auto" the plugins its .claude/settings.json enables. The registry
// in features.mjs imports nothing, so the reading of those files lives here.

import { featureStates } from "./features.mjs";
import { enabledPlugins } from "./setup/ai.mjs";

/** Each feature's state in a project, { id, value, on, why }; throws on a .claude/settings.json that is not JSON. */
export const projectStates = (config, root) => featureStates(config, enabledPlugins(root));

/** The IDs of the features that are on in a project. */
export function featuresOn(config, root) {
  return new Set(projectStates(config, root).filter((state) => state.on).map((state) => state.id));
}

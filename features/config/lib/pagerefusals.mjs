// Says why the config would refuse what a person sends on the settings page,
// by the same checks the writer runs, while the page is still open to put it
// right. The writer checks again, and has the last word.

import { join } from "node:path";

import { PLUGIN } from "../../index.mjs";
import { VIEW_DIR } from "../../ask/lib/view/view.mjs";
import { askDir } from "../../ask/lib/life/store.mjs";
import { projectGiven, resolveConfig } from "./config.mjs";
import { appliedTo, pageEdits, takenBack } from "./settingspage.mjs";
import { enabledPlugins } from "./switches.mjs";
import { checkConfig, planEdits } from "./write.mjs";

const STALE = "Nothing was sent. The settings were changed somewhere else since this page was built, so it no longer shows them as they are. Ask the agent to open it again, then make your change there.";

/**
 * Why a settings page's answers would be refused in the project at `root`, as { problems, stale }, a problem a line;
 * none for what cannot be told here, which the writer then says. `stale` is for a page to open again, not to mend.
 */
export async function pageRefusals(root, spec, answers) {
  try {
    return spec.setup ? { problems: [...new Set(await setupRefusals(spec, answers))] } : settingsRefusals(root, spec, answers);
  } catch {
    return { problems: [] };
  }
}

/** Why a new project's config would be refused. */
async function setupRefusals(spec, sent) {
  const { initAnswers } = await import("../../setup/lib/setuppage.mjs");
  const { answerProblems, configFrom } = await import("../../setup/lib/init.mjs");
  const { answers, gaps } = initAnswers(spec, sent, "v0.0.0");
  const wrong = gaps.length ? gaps : answerProblems(answers).map((each) => each.replace(/^answers: /, ""));
  return wrong.length ? wrong : checkConfig(configFrom(answers), [PLUGIN]).problems;
}

/** Why a change to a project's config would be refused, or that the config moved on since the page was built, or already has what the page would now take back. */
function settingsRefusals(root, spec, answers) {
  const given = projectGiven(root);
  const plugins = enabledPlugins(root);
  const applied = appliedTo(join(askDir(join(root, VIEW_DIR), spec.id), "applied.json"), spec.hash);
  const config = resolveConfig(given);
  const back = takenBack(applied, answers, spec.questions, config);
  const { edits, clashes, gaps } = pageEdits(spec, answers, config, plugins, applied, given);
  if (back.length || clashes.length) return { problems: [STALE], stale: true };
  return { problems: [...new Set(gaps.length ? gaps : planEdits(root, edits, plugins).problems)] };
}

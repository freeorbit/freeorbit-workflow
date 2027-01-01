// Says why the config would refuse what a person sends on the settings page,
// by the same checks the writer runs, while the page is still open to put it
// right. The writer checks again, and has the last word.

import { join } from "node:path";

import { PLUGIN } from "../../index.mjs";
import { VIEW_DIR } from "../../ask/lib/view/view.mjs";
import { askDir } from "../../ask/lib/life/store.mjs";
import { projectGiven, resolveConfig } from "./config.mjs";
import { appliedTo, pageEdits } from "./settingspage.mjs";
import { enabledPlugins } from "./switches.mjs";
import { checkConfig, planEdits } from "./write.mjs";

/** The problems with a settings page's answers in the project at `root`, a line each; none for what cannot be told here, which the writer then says. */
export async function pageRefusals(root, spec, answers) {
  try {
    return [...new Set(spec.setup ? await setupRefusals(spec, answers) : settingsRefusals(root, spec, answers))];
  } catch {
    return [];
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

/** Why a change to a project's config would be refused, or that the config moved on since the page was built. */
function settingsRefusals(root, spec, answers) {
  const given = projectGiven(root);
  const plugins = enabledPlugins(root);
  const applied = appliedTo(join(askDir(join(root, VIEW_DIR), spec.id), "applied.json"), spec.hash);
  const { edits, clashes, gaps } = pageEdits(spec, answers, resolveConfig(given), plugins, applied, given);
  return gaps.length || clashes.length ? [...gaps, ...clashes] : planEdits(root, edits, plugins).problems;
}

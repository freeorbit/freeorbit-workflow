// The wf commands of setup, always on: `wf init`, a new project from its answers or a survey of an existing one;
// `wf doctor`, whether a project's set-up is whole; `wf tools`, what this computer has; and `wf ai:sync` and
// `wf ai:check`, OpenCode's and Codex's files kept in step with Claude Code's. bin/wf.mjs takes them in; each loads its
// code only when run.

import { loadConfig, project, projectRoot } from "../config/lib/config.mjs";
import { strayArgs } from "../../shared/process.mjs";

/** What ai:sync and ai:check say of OpenCode's and Codex's files: their counts, or that the project does not use them. */
function openCodeLine(config, counts, changed) {
  const codex = config.ai.tools.includes("codex") ? ` Codex has a stub for each of ${counts.stubs} kit skills.` : "";
  if (!config.ai.tools.includes("opencode")) return `OpenCode is not in ai.tools, so no OpenCode files are kept; the Claude Code settings are in step.${codex}`;
  return `OpenCode is in step (${counts.agents} agents, ${counts.commands} commands${changed === undefined ? "" : `, ${changed} updated`}).${codex}`;
}

export const commands = {
  async "ai:sync"(args) {
    const stray = strayArgs(args, () => false, "wf ai:sync");
    if (stray) return stray;
    const { reconcile } = await import("./lib/ai.mjs");
    const root = projectRoot();
    const { problems, changed, counts } = await reconcile(root, { write: true });
    for (const problem of problems) console.error(problem);
    console.log(openCodeLine(loadConfig(root), counts, changed));
    return problems.length ? 1 : 0;
  },

  async "ai:check"(args) {
    const stray = strayArgs(args, () => false, "wf ai:check");
    if (stray) return stray;
    const { reconcile } = await import("./lib/ai.mjs");
    const { problems, counts } = await reconcile(projectRoot());
    for (const problem of problems) console.error(problem);
    if (problems.length) {
      console.error("Run wf ai:sync.");
      return 1;
    }
    console.log(openCodeLine(loadConfig(projectRoot()), counts));
    return 0;
  },

  async init([file, ...rest]) {
    if (file === "--survey") {
      const { survey, surveyLines } = await import("./lib/survey.mjs");
      const found = survey(projectRoot());
      console.log(rest.includes("--json") ? JSON.stringify(found, null, 2) : surveyLines(found).join("\n"));
      return 0;
    }
    if (file === "--ask" || file === "--from") {
      const { runSetupPage } = await import("./lib/setup.mjs");
      return runSetupPage(projectRoot(), [file, ...rest]);
    }
    if (!file || file.startsWith("--")) {
      console.log("Usage: wf init --ask | wf ask page -, then wf init --from settings [--write]; wf init <answers.json> [--dry-run]; or wf init --survey [--json], what an existing repository already does.");
      return 2;
    }
    const { readJsonFile } = await import("../../shared/json.mjs");
    const { sayPlan, setUp } = await import("./lib/setup.mjs");
    return (rest.includes("--dry-run") ? sayPlan : setUp)(process.cwd(), readJsonFile(file));
  },

  async doctor() {
    const { runDoctor } = await import("./lib/doctor.mjs");
    return runDoctor(projectRoot(), project());
  },

  async tools() {
    const { runTools } = await import("./lib/tools.mjs");
    const root = projectRoot();
    return runTools(root, loadConfig(root));
  },
};

// The files the board writes into a project: the board-sync workflow, which `wf github sync` writes while a board is
// set and the board is on. wf github sync finds this file through the registry's hook(); the workflow is in
// lib/workflow.mjs.

import { problems as settingsProblems } from "./docchecks.mjs";
import { boardWorkflow, installSteps } from "./lib/workflow.mjs";

const BOARD_FILE = ".github/workflows/board-sync.yml";

/** The board's GitHub files, as wf github sync's [path, on, text]: the board-sync workflow while a board is set; sync turns it off while the board is. */
export const workflows = ({ root, config }) => [[BOARD_FILE, Boolean(config.board?.boardId), () => boardWorkflow(config, root)]];

/**
 * What stops wf github sync writing anything while the board is on: the board's names, which go into the workflow and
 * its shell step, and with no github.check.setup, a package install the workflow cannot name.
 */
export function problems({ root, config }) {
  // The board's names as doc:check says them, while a board is set.
  const found = settingsProblems({ config });
  if (found.length || !config.board?.boardId || config.github.check.setup.length) return found;
  try {
    installSteps(root);
    return [];
  } catch (error) {
    return [error.message];
  }
}

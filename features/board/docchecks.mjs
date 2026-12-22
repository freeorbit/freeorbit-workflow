// What the board adds to doc:check: the feedback log's shape, and its settings, while a board is set, as the board-sync workflow and its shell step
// would carry them. doc:check finds this file through the registry's hook() while board is on, and wf github sync
// while it writes the board-sync workflow.

import { logProblems } from "./lib/log.mjs";
import { boardProblems } from "./lib/settings.mjs";

/** The board's settings' problems, each said as the config's, and the feedback log's, or none while no board is set. */
export const problems = ({ config, tracked = [], files }) =>
  config.board?.boardId ? [...boardProblems(config).map((problem) => `.workflow/config.json: ${problem}`), ...(tracked.includes(config.logs.feedback) ? logProblems(config.logs.feedback, files(config.logs.feedback)) : [])] : [];

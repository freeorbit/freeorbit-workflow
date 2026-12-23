// Checks on the `board` config that the board commands, wf github, and doc:check share.

import { CHOICES } from "../../config/lib/config.mjs";
import { workItemProblems } from "../../docs/lib/plan.mjs";
import { clientProblems } from "./clients.mjs";
import { PROOF_MODES } from "./proof.mjs";

/**
 * The board config's problems: names that go into a workflow file and a shell
 * step must be plain, and the provider must be one the kit knows.
 */
export function boardProblems(config) {
  const board = config.board ?? {};
  const problems = [];
  if (!Object.hasOwn(CHOICES["board.provider"], board.provider)) problems.push(`board.provider "${board.provider}" is not one the kit knows; "monday" is`);
  if (!/^[A-Z_][A-Z0-9_]*$/.test(board.tokenEnv ?? "")) problems.push(`board.tokenEnv "${board.tokenEnv}" is not an environment variable name, such as MONDAY_API_TOKEN`);
  if (!/^[A-Za-z0-9_.-]+$/.test(board.environment ?? "")) problems.push(`board.environment "${board.environment}" is letters, digits, dots, dashes, and underscores only`);
  if (!/^[A-Za-z0-9_./-]+$/.test(board.branch ?? "") || /\.\.|^\/|\/$/.test(board.branch ?? "")) problems.push(`board.branch "${board.branch}" is not a plain branch name, such as main`);
  if (!/^[^\n<>]{1,40}$/.test(board.bot?.name ?? "")) problems.push(`board.bot.name "${board.bot?.name}" is 1 to 40 characters, with no line break or angle bracket`);
  if (!Object.hasOwn(CHOICES["board.screenshots.rows"], board.screenshots?.rows)) problems.push(`board.screenshots.rows "${board.screenshots?.rows}" is "all" or "framed"`);
  if (!PROOF_MODES.includes(board.proof)) problems.push(`board.proof "${board.proof}" is "off", "summary", or "steps"`);
  // Each entry is a person's email, so a problem names its place, never the list, which would put every email in a CI log.
  if (!Array.isArray(board.readFrom)) problems.push(`board.readFrom is a list of emails, such as ["founder@client.com"], not a ${board.readFrom === null ? "null" : typeof board.readFrom}`);
  else {
    const bad = board.readFrom.flatMap((email, at) => (typeof email === "string" && /^[^\s@]+@[^\s@]+$/.test(email.trim()) ? [] : [at]));
    if (bad.length) problems.push(`board.readFrom is a list of emails, such as ["founder@client.com"]; entry ${bad.join(", ")} (counted from 0) is not one`);
  }
  return [...problems, ...clientProblems(board.clients), ...workItemProblems(config)];
}

/** Whether any area's work items are on: a plan doc is listed for one. */
export const workItemsOn = (config) => Object.keys(config.board?.workItems?.plans ?? {}).length > 0;

/** Whether sync reads and writes Owner on work items: while they are on and board.workItems.people names anyone. Never on a story. */
export const ownerSynced = (config) => workItemsOn(config) && Object.keys(config.board?.workItems?.people ?? {}).length > 0;



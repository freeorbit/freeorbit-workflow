// Who may bypass a gate, and why: a repository admin among the project's people, as gh says now, with a reason. `wf
// signoffs --bypass` keeps it in the pull request's body, and `wf done chunk --bypass-full-check` in the chunk's proof file.

import { words } from "../../docs/lib/table.mjs";
import { git } from "../../../shared/process.mjs";
import { spawnProgram } from "../../../shared/shell.mjs";

/** The environment gh runs in: without GH_REPO, so every call is on the project's own repository, never one it names. */
export function ghEnv(env = process.env) {
  const { GH_REPO: _, ...own } = env;
  return own;
}

/** gh run in the project, as { status, stdout, error }, ended after 30 seconds as a failure, which `error` says. */
export const runGh = (root, env = process.env) => (args) => spawnProgram("gh", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 30_000, env: ghEnv(env) });

/** Whether gh says `handle` is an admin of this repository now; false with no gh, no sign-in, or no answer. */
function isAdmin(gh, handle) {
  const out = gh(["api", `repos/{owner}/{repo}/collaborators/${handle}/permission`, "-q", ".permission"]);
  return !out.error && out.status === 0 && out.stdout.trim() === "admin";
}

/** Whether `handle` is one of the project's people, ignoring case as GitHub does. */
const knownHandle = (config, handle) => (config.people ?? []).some((person) => person.handle && person.handle.toLowerCase() === handle.toLowerCase());

/** Why a bypass by `handle` does not count, or null when it does. */
export function bypassProblem(config, gh, { handle }) {
  if (!knownHandle(config, handle)) return `@${handle} is not one of the project's people`;
  if (!isAdmin(gh, handle)) return `gh does not confirm @${handle} is a repository admin now (no gh, no sign-in, or not an admin)`;
  return null;
}

/** What is wrong with a bypass's reason, or null. */
export function reasonProblem(config, reason) {
  const count = words(reason);
  if (!count) return "a bypass needs a reason";
  if (count > config.docs.cellWords) return `the reason has ${count} words; keep it to ${config.docs.cellWords}`;
  return /[\r\n]/.test(reason) ? "the reason has no line breaks" : null;
}

/** The signed-in gh user who may bypass, as { handle }, or { problem }. */
export function bypasser(config, gh) {
  const who = gh(["api", "user", "-q", ".login"]);
  if (who.error || who.status !== 0 || !who.stdout.trim()) return { problem: "gh is not installed or not signed in, or did not answer, so no admin can be confirmed" };
  const handle = who.stdout.trim();
  const problem = bypassProblem(config, gh, { handle });
  return problem ? { problem } : { handle };
}

/**
 * The full check's bypass as { who, date, reason }, or { problem }. In a solo project the one person holds every role,
 * so there is no admin to confirm: it is theirs, by handle or name, or git's user when the config names nobody.
 */
export function fullCheckBypass(root, config, reason, { gh = runGh(root), today }) {
  const problem = reasonProblem(config, reason);
  if (problem) return { problem };
  const kept = (who) => ({ who, date: today, reason: reason.trim() });
  if (config.team === "solo") {
    const person = config.people?.[0];
    return kept(person?.handle ? `@${person.handle}` : person?.name || git(root, ["config", "user.name"], { quiet: true }).trim() || "the one person");
  }
  const by = bypasser(config, gh);
  return by.problem ? { problem: by.problem } : kept(`@${by.handle}`);
}

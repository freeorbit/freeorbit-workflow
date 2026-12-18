// The check's groups: the steps of `check.steps` split into parallel jobs of
// the check workflow, by each step's `group`. A step with no group runs in
// `rest`, so a new step is never left out, and each step is in exactly one
// group. `github.check.groups.<name>` holds a group's own setup, system
// packages (and whether to cache them), and time limit. A project with no
// groups keeps one job.

import { isObject } from "../../../lib/config/config.mjs";

const REST = "rest";
const NAME = /^[a-z][a-z0-9-]{0,29}$/;
// A Debian package name, optionally with an architecture: nothing a shell reads as more.
const PACKAGE = /^[a-z0-9][a-z0-9.+-]*(?::[a-z0-9]+)?$/;

/** Whether the check workflow is split into groups: a step names one, or a group has settings. */
function groupsOn(config) {
  return config.check.steps.some((step) => step.group) || Object.keys(config.github.check.groups).length > 0;
}

/**
 * The groups, each { name, steps, settings }, in the order the steps first
 * name them, with rest last for the steps no group names. None when groups are
 * off. A group whose settings name no step is left for groupProblems to report.
 */
export function groupsOf(config) {
  if (!groupsOn(config)) return [];
  const by = new Map();
  for (const step of config.check.steps) {
    const name = step.group || REST;
    if (!by.has(name)) by.set(name, []);
    by.get(name).push(step);
  }
  const names = [...by.keys()].filter((name) => name !== REST);
  if (by.has(REST)) names.push(REST);
  const groups = config.github.check.groups;
  return names.map((name) => ({ name, steps: by.get(name), settings: Object.hasOwn(groups, name) ? groups[name] : {} }));
}

/**
 * The files that set what every step runs: a change to one runs each step with
 * paths, in wf check and in the check workflow's changes job alike.
 */
export const SETS_EVERY_STEP = [".workflow/config.json", ".github/workflows/check.yml", "package.json", "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "Cargo.lock", "uv.lock", "poetry.lock"];

/** The first changed file that sets every step, or undefined. */
export const setsEveryStep = (changed) => changed?.find((file) => SETS_EVERY_STEP.includes(file));

/** The steps to run: all of them with the slow ones too, as --all and --slow run, or else the quick ones. */
export function chosen(steps, slowToo) {
  return slowToo ? steps : steps.filter((step) => !step.slow);
}

/** Whether a check command runs every step: wf check --all. */
export const runsAll = (command) => WF_CHECK.test(command) && command.endsWith("--all");

/** Whether a check command runs the slow steps: wf check --all, or --slow, which still skips a step by its paths. */
export const runsSlow = (command) => runsAll(command) || (WF_CHECK.test(command) && command.endsWith("--slow"));

/** The steps the check workflow's command runs on a pull request, before paths: the one rule the workflow's skips and clones follow. */
export const prSteps = (steps, command) => chosen(steps, runsSlow(command));

/** One group's steps, in the config's order; throws for a group there is none of. */
export function stepsIn(config, name) {
  const groups = groupsOf(config);
  const group = groups.find((each) => each.name === name);
  if (!group) throw new Error(`no check group ${name}; the groups are ${groups.length ? groups.map((each) => each.name).join(", ") : "none: no step has a group"}`);
  return group.steps;
}

const KEYS = ["setup", "apt", "aptCache", "cache", "timeout"];
// The build caches a group can keep, each saved by a push to the base branch.
export const CACHES = ["cargo"];
// A branch name a push trigger reads as that one branch, with no pattern in it.
const BRANCH = /^[A-Za-z0-9._\/-]+$/;

/** Whether a group keeps a build cache, which a push to the base branch saves. */
export const cachesOn = (config) => groupsOf(config).some((group) => group.settings.cache?.length);
// wf check alone, as npx or pnpm runs it, so --group <name> after it reaches wf check.
const WF_CHECK = /^(?:(?:npx(?: --no)?|pnpm(?: exec)?) )?wf check(?: --all| --slow)?$/;
const oneLine = (text) => !/[\r\n]/.test(text);

/**
 * What is wrong with the check workflow's settings: a group name a job cannot
 * have, settings for a group no step is in or that it does not take, a bad
 * package or time limit, a group of slow steps the command leaves out, a
 * command that cannot run one group, and a setup line or command of more than
 * one line, which could add a key to the workflow.
 */
export function groupProblems(config) {
  const problems = [];
  const { command, setup } = config.github.check;
  if (typeof command !== "string") problems.push("github.check.command is one shell line of text");
  else if (!oneLine(command)) problems.push("github.check.command holds a line break; it is one shell line");
  if (!Array.isArray(setup) || setup.some((line) => typeof line !== "string" || !line)) problems.push("github.check.setup is a list of shell lines, each one line of text");
  else if (setup.some((line) => !oneLine(line))) problems.push("github.check.setup holds a line break; each item is one shell line");
  for (const step of config.check.steps) {
    if (step.group !== undefined && (typeof step.group !== "string" || !NAME.test(step.group))) problems.push(`check step ${step.name}: its group is lowercase letters, digits, and dashes, starting with a letter, not ${JSON.stringify(step.group)}`);
  }
  // A step's paths go into the check workflow's shell, so each is one plain line there.
  if (groupsOn(config)) for (const step of config.check.steps) if ((step.paths ?? []).some((glob) => typeof glob !== "string" || /[\r\n]|\$\{\{/.test(glob))) problems.push(`check step ${step.name}: a path holds a line break or \${{, which the check workflow would read as more than a path`);
  const named = new Set(config.check.steps.map((step) => step.group || REST));
  for (const [name, settings] of Object.entries(config.github.check.groups)) {
    const at = `github.check.groups.${name}`;
    if (!named.has(name)) problems.push(`github.check.groups names ${name}, which no check step is in; give a step "group": "${name}", or remove it`);
    if (!isObject(settings)) {
      problems.push(`${at} is { setup?, apt?, aptCache?, cache?, timeout? }, not ${JSON.stringify(settings)}`);
      continue;
    }
    for (const key of Object.keys(settings).filter((key) => !KEYS.includes(key))) problems.push(`${at}.${key} is not a group setting; a group takes ${KEYS.slice(0, -1).join(", ")}, and ${KEYS.at(-1)}`);
    if (Array.isArray(settings.setup) && settings.setup.some((line) => typeof line === "string" && !oneLine(line))) problems.push(`${at}.setup holds a line break; each item is one shell line`);
    for (const key of ["setup", "apt"]) {
      const list = settings?.[key] ?? [];
      if (!Array.isArray(list) || list.some((item) => typeof item !== "string" || !item)) problems.push(`${at}.${key} is a list of ${key === "apt" ? "package names" : "shell commands"}`);
    }
    for (const item of Array.isArray(settings?.apt) ? settings.apt : []) if (typeof item === "string" && item && !PACKAGE.test(item)) problems.push(`${at}.apt: ${JSON.stringify(item)} is not a package name`);
    if (settings?.aptCache !== undefined && typeof settings.aptCache !== "boolean") problems.push(`${at}.aptCache is true or false, not ${JSON.stringify(settings.aptCache)}`);
    else if (settings?.aptCache && !settings.apt?.length) problems.push(`${at}.aptCache keeps the packages apt installs, but ${at}.apt names none`);
    if (settings.cache !== undefined) {
      const wrong = Array.isArray(settings.cache) ? settings.cache.filter((name) => !CACHES.includes(name)) : [settings.cache];
      if (wrong.length) problems.push(`${at}.cache is a list of caches the kit keeps, of ${CACHES.join(", ")}; not ${wrong.map((name) => JSON.stringify(name)).join(", ")}`);
    }
    const minutes = settings?.timeout;
    if (minutes !== undefined && !(Number.isInteger(minutes) && minutes >= 1 && minutes <= 360)) problems.push(`${at}.timeout is whole minutes from 1 to 360, not ${JSON.stringify(minutes)}`);
  }
  const base = config.design.base;
  if (Object.values(config.github.check.groups).some((settings) => isObject(settings) && settings.cache?.length) && !(typeof base === "string" && BRANCH.test(base))) problems.push(`design.base is ${base}, which a push trigger would read as more than one branch; a cache is saved from the base branch alone`);
  const limit = config.github.check.timeout;
  if (!(Number.isInteger(limit) && limit >= 1 && limit <= 360)) problems.push(`github.check.timeout is whole minutes from 1 to 360, not ${JSON.stringify(limit)}`);
  if (groupsOn(config) && command && !WF_CHECK.test(command)) problems.push(`github.check.command is ${command}, which cannot run one group; with groups it is wf check alone, such as npx wf check, npx wf check --slow, or npx wf check --all`);
  // Without --all or --slow, wf check leaves slow steps out, so such a group would install its setup and run nothing.
  if (WF_CHECK.test(command)) for (const group of groupsOf(config)) if (!prSteps(group.steps, command).length) problems.push(`check group ${group.name} holds only slow steps, which ${command} leaves out; give it a quick step, or run ${command} --slow`);
  return problems;
}

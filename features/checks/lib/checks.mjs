// `wf check [--all | --slow] [--fresh] [--group <name>] [--list-groups] [--stream]`:
// the project's checks from `check.steps`, in order, one line each. A failure's
// output is saved under `check.logs`, and its last lines are shown. Without
// --all or --slow, the steps marked slow are left out, for use while working;
// --all runs them too, at chunk end, before a pull request, and before a release
// tag. A step with `paths` runs only when the branch touches one of them, since
// its merge-base with the base branch, committed or not; --all runs it anyway,
// and so does a clone where the base cannot be found, and a change to the
// config, the check workflow, or the packages. --slow runs the slow steps but
// keeps that rule, for a chunk end that need not run what the branch never
// touched; in CI outside a pull request, as a deploy runs it, it runs every
// step. Outside CI, a step with paths that passed before with the same inputs
// is not run again (checkpass.mjs), unless --fresh is given. --group runs one
// group's steps, for one job of the check workflow. With --stream, and in CI,
// each step's output shows as it runs, after its name, so a step that hangs
// names itself.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { cachesOn, chosen, groupsOf, setsEveryStep, stepsIn } from "./checkgroups.mjs";
import { inputsHash, keepPass, projectFiles, readPasses, salt } from "./checkpass.mjs";
import { matcher } from "../../config/lib/config.mjs";
import { below } from "../../../shared/files.mjs";
import { shell } from "../../../shared/shell.mjs";
import { branchChanges } from "../../git/lib/changes.mjs";

export const USAGE = `Usage: wf check [--all | --slow] [--fresh] [--group <name>] [--list-groups] [--stream]
  --all          run the slow steps too, and the steps with paths whatever changed
  --slow         run the slow steps too, and a step with paths only when the branch changed one
  --fresh        run each step, even one that passed before with the same inputs; WF_CHECK_FRESH=1 does too
  --group NAME   run one group's steps, as one job of the check workflow does
  --list-groups  name each group with its steps and how long they took last
  --stream       show each step's output as it runs, after its name; on in CI`;
const TIMES = "times.json";

const TAIL_LINES = 30;

/** How many tests passed, from Cargo's or Node's output, plain or TAP. Null when it names none. */
export function passed(output) {
  const cargo = [...output.matchAll(/test result: \w+\. (\d+) passed/g)];
  if (cargo.length > 0) return cargo.reduce((sum, match) => sum + Number(match[1]), 0);
  const node = output.match(/^ℹ pass (\d+)/m) ?? output.match(/^# pass (\d+)/m);
  return node ? Number(node[1]) : null;
}

/** One finished step as a line. */
export function line(name, ok, seconds, count) {
  const tests = count === null ? "" : `, ${count} passed`;
  return `${ok ? "ok  " : "FAIL"} ${name} (${seconds}s${tests})`;
}

export { chosen };

/**
 * Why a step with `paths` is skipped, or null when it runs: with --all, with no
 * paths, when the changed files are unknown (null), when one matches, or when
 * one sets every step.
 */
export function skipReason(step, all, changed) {
  if (all || !step.paths?.length || changed === null || setsEveryStep(changed)) return null;
  return changed.some(matcher(step.paths)) ? null : `no change to ${step.paths.join(", ")}`;
}

/** A log file's name for a step. */
export const logName = (name) => `${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.log`;

/** Whether an environment variable is on: set to anything but false or 0. */
const on = (value) => Boolean(value) && !["false", "0"].includes(String(value).toLowerCase());

// What CI services set where CI may be missing: Jenkins, Azure Pipelines, and others.
const CI_VARIABLES = ["CI", "GITHUB_ACTIONS", "GITLAB_CI", "JENKINS_URL", "TF_BUILD", "BUILDKITE", "CIRCLECI"];

/** Whether this runs in CI, by any variable a CI service sets. */
export const inCI = (env = process.env) => CI_VARIABLES.some((name) => on(env[name]));

/** The arguments wf check runs with: in CI, --stream is added, so a step that hangs names itself in the job's log. */
export const withCI = (args, env = process.env) => (inCI(env) && !args.includes("--stream") ? [...args, "--stream"] : args);

/** Whether this runs on GitHub Actions, where a streamed step's output folds under its name. */
const onGitHub = (env = process.env) => env.GITHUB_ACTIONS === "true";

/** A streamed step's exit status from the text its shell wrote: a failure unless it is a whole number. */
export const exitStatus = (text) => (/^\d+$/.test(String(text ?? "").trim()) ? Number(String(text).trim()) : 1);

/** The flags, or { problem } for one wf check does not take. */
export function parseArgs(args) {
  const out = { all: false, slow: false, fresh: false, group: null, list: false, stream: false, help: false };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--all") out.all = true;
    else if (arg === "--slow") out.slow = true;
    else if (arg === "--fresh") out.fresh = true;
    else if (arg === "--list-groups") out.list = true;
    else if (arg === "--stream") out.stream = true;
    else if (arg === "--help" || arg === "-h") out.help = true;
    else if (arg === "--group" && args[i + 1] && !args[i + 1].startsWith("-")) out.group = args[(i += 1)];
    else return { problem: arg === "--group" ? "--group needs a group's name" : `wf check does not take ${arg}` };
  }
  if (out.all && out.slow) return { problem: "--all and --slow do not go together: --all runs every step, and --slow the steps with paths only when the branch changed one" };
  return out;
}

/** What wf check says before it looks for a project: its usage for --help, exit 0, or a refused flag and the usage, exit 2; null to run. */
export function usageFor(args) {
  const flags = parseArgs(args);
  if (!flags.problem && !flags.help) return null;
  return { code: flags.problem ? 2 : 0, text: flags.problem ? `${flags.problem}.\n${USAGE}` : USAGE };
}

/** The seconds each step took when it last ran, from the logs folder; empty when none are kept. */
function lastTimes(logs) {
  try {
    const times = JSON.parse(readFileSync(join(logs, TIMES), "utf8"));
    return times && typeof times === "object" && !Array.isArray(times) ? times : {};
  } catch {
    return {};
  }
}

/** One line for each group: its steps, and how long they took last, naming any step with no time, so a part is not read as the whole. */
export function groupLines(config, times) {
  const groups = groupsOf(config);
  if (!groups.length) return ['No groups: every step runs in one job. Give steps a "group" to split the check workflow into parallel jobs.'];
  return groups.map(({ name, steps }) => {
    const timed = (step) => Object.hasOwn(times, step.name) && Number.isFinite(times[step.name]);
    const known = steps.filter(timed);
    const seconds = known.reduce((sum, step) => sum + times[step.name], 0);
    const untimed = steps.filter((step) => !timed(step)).map((step) => step.name);
    const time = !known.length ? "" : ` (${Math.round(seconds)}s last run${untimed.length ? `; not timed: ${untimed.join(", ")}` : ""})`;
    return `${name}: ${steps.map((step) => step.name).join(", ")}${time}`;
  });
}

/**
 * A step's run that shows its output as it comes and saves it to `file`: the
 * command runs as the shell's own would, its output goes through tee, and its
 * exit status is kept beside the log, since a pipe would hide it.
 */
function streamed(root, file) {
  return (command) => {
    const status = `${file}.status`;
    const result = spawnSync(shell(), ["-c", '{ (eval "$WF_COMMAND") 2>&1; echo $? > "$WF_STATUS"; } | tee "$WF_LOG"'], {
      cwd: root,
      stdio: ["ignore", "inherit", "inherit"],
      env: { ...process.env, WF_COMMAND: command, WF_STATUS: status, WF_LOG: file },
    });
    const code = exitStatus(existsSync(status) ? readFileSync(status, "utf8") : null);
    rmSync(status, { force: true });
    return { status: result.status === 0 ? code : 1, stdout: existsSync(file) ? readFileSync(file, "utf8") : "", streamed: true };
  };
}

/**
 * The steps a check runs and where its logs go, from the arguments and the
 * config: { steps, flags, logs }, or { code } when it ends before any step,
 * having said why or listed the groups.
 */
function checkPlan(root, config, args, log) {
  const usage = usageFor(args);
  if (usage) {
    log(usage.text);
    return { code: usage.code };
  }
  const flags = parseArgs(args);
  let { steps } = config.check;
  if (!steps.length) {
    log("No checks: list them in check.steps in .workflow/config.json, each { name, command, slow?, paths?, group? }.");
    return { code: 2 };
  }
  const logs = resolve(root, config.check.logs);
  if (!below(resolve(root), logs)) {
    log(`check.logs is ${config.check.logs}, which is not a folder inside the project.`);
    return { code: 2 };
  }
  if (flags.list) {
    for (const each of groupLines(config, lastTimes(logs))) log(each);
    return { code: 0 };
  }
  if (flags.group) {
    try {
      steps = stepsIn(config, flags.group);
    } catch (error) {
      log(error.message);
      return { code: 2 };
    }
  }
  return { steps, flags, logs };
}

/**
 * What every step of one check reads: how a step runs, the branch's changes,
 * looked up once and only when a path step needs them, and the remembered
 * passes with the hash of a step's inputs.
 */
function stepContext(root, config, { flags, logs }, { log, run, changes, env, files }) {
  const stream = flags.stream;
  // The project's own shell everywhere, so a step means the same on Windows as on Linux, not what cmd.exe makes of it.
  const plain = (command) => spawnSync(command, { cwd: root, shell: shell(), encoding: "utf8", maxBuffer: 1 << 30 });
  // Looked up once, and only when a path step needs it; the base is the branch the work merges into.
  // With a build cache, the check workflow runs on a push to the base branch to save it, and every step runs there.
  const pushed = env.GITHUB_EVENT_NAME === "push" && cachesOn(config);
  // --slow in CI outside a pull request, as a deploy runs it, checks what goes out, whatever the last change touched.
  // A CI that names no event, as one other than GitHub's, counts as outside one.
  const deploying = flags.slow && !flags.all && inCI(env) && env.GITHUB_EVENT_NAME !== "pull_request";
  let changed;
  const changedNow = () => {
    if (changed === undefined) changed = pushed || deploying ? null : (changes ?? (() => branchChanges(root, config.design.base, env)))();
    return changed;
  };
  // A pass is remembered for a step with paths, by a hash of its inputs, taken before it runs and again after it passes.
  // A fresh run reuses none, but still keeps what it learns; CI does neither.
  const remember = !inCI(env);
  const base = remember ? salt() : null;
  let listed;
  const seen = new Map();
  return {
    root,
    config,
    flags,
    logs,
    log,
    stream,
    // On GitHub, each step's output folds under its name.
    actions: stream && onGitHub(),
    runCommand: (step, file) => (run ?? (stream ? streamed(root, file) : plain))(step.command),
    pushed,
    deploying,
    changedNow,
    remember,
    reuse: remember && !flags.fresh && !on(env.WF_CHECK_FRESH),
    passes: remember ? readPasses(logs) : {},
    times: lastTimes(logs),
    hashOf: (step) => {
      if (listed === undefined) listed = files(root);
      return listed ? inputsHash(root, step, listed, base, seen) : null;
    },
    // A step may write files, so what the next step reads is listed again.
    relist: () => {
      listed = undefined;
    },
  };
}

/** Why a path step runs though its paths may not have changed, when the reason is not plain, as a line to say before it. */
function runsAnyway(c, step) {
  const changed = c.changedNow();
  if (c.pushed) return `${step.name}: runs, since a push to the base branch runs every step, so each group's cache is saved whole`;
  if (c.deploying) return `${step.name}: runs, since --slow in CI outside a pull request runs every step`;
  if (changed === null) return `${step.name}: runs, since the base ${c.config.design.base} cannot be found to tell what changed, as in a shallow clone`;
  if (setsEveryStep(changed) && !changed.some(matcher(step.paths))) return `${step.name}: runs, since ${setsEveryStep(changed)} changed, which can change what every step runs`;
  return null;
}

/** Run one step, or skip it when its paths did not change or it passed before with these inputs. Whether it failed. */
function checkStep(c, step) {
  const { flags, log, logs } = c;
  const needs = step.paths?.length && !flags.all;
  const reason = needs ? skipReason(step, flags.all, c.changedNow()) : null;
  if (reason) {
    log(`SKIP ${step.name}: ${reason}`);
    return false;
  }
  const before = c.remember && step.paths?.length ? c.hashOf(step) : null;
  if (before && c.reuse && c.passes[step.name] === before) {
    log(`ok   ${step.name} (passed before with these inputs; --fresh runs it)`);
    return false;
  }
  const anyway = needs ? runsAnyway(c, step) : null;
  if (anyway) log(anyway);
  const file = join(logs, logName(step.name));
  if (c.stream) log(c.actions ? `::group::${step.name}` : `running ${step.name}`);
  const started = Date.now();
  const result = c.runCommand(step, file);
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  if (c.actions) log("::endgroup::");
  // A streamed step's output is in its log already, written by tee as it ran.
  if (!result.streamed) writeFileSync(file, output);
  const seconds = Math.round((Date.now() - started) / 1000);
  c.times[step.name] = seconds;
  const ok = result.status === 0;
  // A pass is kept only when the step left its own inputs as they were.
  c.relist();
  if (before) {
    const after = ok ? c.hashOf(step) : null;
    keepPass(logs, step.name, after === before ? before : null);
  }
  log(line(step.name, ok, seconds, passed(output)));
  // Output already shown as it ran is not shown again.
  if (!ok && !result.streamed) log(output.trimEnd().split("\n").slice(-TAIL_LINES).join("\n"));
  return !ok;
}

/**
 * Run the checks; `run` swaps the shell for tests, `changes` the git lookup of
 * the branch's changed files, and `files` the git listing of the project's
 * files that a remembered pass hashes. Returns the exit code.
 */
export function runChecks(root, config, args, log = console.log, run = null, changes = null, env = process.env, files = projectFiles) {
  const plan = checkPlan(root, config, args, log);
  if (plan.code !== undefined) return plan.code;
  const { steps, flags, logs } = plan;
  mkdirSync(logs, { recursive: true });
  const c = stepContext(root, config, plan, { log, run, changes, env, files });
  const failed = [];
  for (const step of chosen(steps, flags.all || flags.slow)) if (checkStep(c, step)) failed.push(step.name);
  writeFileSync(join(logs, TIMES), `${JSON.stringify(c.times, null, 2)}\n`);
  const all = flags.all;
  const skipped = steps.filter((step) => step.slow).map((step) => step.name);
  if (!all && !flags.slow && skipped.length) log(`skip ${skipped.join(", ")}: run npx wf check --all at chunk end`);
  const done = all ? "All checks passed." : flags.slow ? "Checks passed, the slow ones too." : "Quick checks passed.";
  log(failed.length === 0 ? done : `Failed: ${failed.join(", ")}.`);
  return failed.length === 0 ? 0 : 1;
}

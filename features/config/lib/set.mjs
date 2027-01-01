// `wf config set <key> <value> [<key> <value> ...]` and `wf config unset <key>
// ...`: change settings in .workflow/config.json without opening it. A dry run
// says what would change and shows the file's diff; --write writes it, then
// brings the docs, agent files, and GitHub files in step. Everything is checked
// first and every problem said at once, and it works on a config the kit
// refuses to load, which is how one is mended.

import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

import { featureStates } from "../../index.mjs";
import { lineDiff } from "../../../shared/linediff.mjs";
import { quote } from "../../../shared/process.mjs";
import { missingStarters, reviewSettings, starterProblems, storySettings, writeStarters } from "../../setup/lib/starters.mjs";
import { offDocs } from "../../docs/lib/sync/sync.mjs";
import { byHand, syncAll } from "./aftersync.mjs";
import { CONFIG_PATH, loadConfig, PERSONAL, staleKitHint } from "./config.mjs";
import { enabledPlugins, featuresOn } from "./switches.mjs";
import { planEdits, readConfigFile, typedValue, writePlan } from "./write.mjs";

const USAGE = `Usage: wf config set <key> <value> [<key> <value> ...] [--starters] [--write]
       wf config unset <key> [<key> ...] [--starters] [--write]
A key is a setting's dotted path, such as review.gates.pr. Text is written as it is, and anything else as JSON, such as '["a", "b"]'; a value of - is read from stdin.`;

const FLAGS = ["--write", "--starters"];

const pairsOf = (words) => Array.from({ length: words.length / 2 }, (_, i) => words.slice(2 * i, 2 * i + 2));

/** Whether the words are a call: a value for each key set, at most one of them from stdin, or a key to unset. */
const isCall = (action, words) => words.length > 0 && (action === "unset" || (words.length % 2 === 0 && pairsOf(words).filter(([, word]) => word === "-").length < 2));

/** The edits the words of a call ask for, over the file's own settings `raw`, with a problem for each value that is not what its setting takes. */
function editsFrom(action, words, raw, stdin) {
  if (action === "unset") return { edits: words.map((path) => ({ path, unset: true })), problems: [] };
  const pairs = pairsOf(words);
  const edits = [];
  const problems = [];
  for (const [path, word] of pairs) {
    const { value, problem } = typedValue(path, word === "-" ? stdin().replace(/^\uFEFF/, "").replace(/\r?\n$/, "") : word, raw);
    if (problem) problems.push(problem);
    else edits.push({ path, value });
  }
  return { edits, problems };
}

/** A value for a line about it: JSON, cut where it is long, as the diff has it whole. */
const shown = (value) => {
  const text = JSON.stringify(value) ?? "nothing";
  return text.length > 80 ? `${text.slice(0, 77)}...` : text;
};

/** The line that says what one change does. */
function changeLine({ path, was, now, normal }) {
  if (normal) return `${path}: ${shown(was)} to ${shown(now)}${now === undefined ? "" : ", the default"}, so it is left out of the file`;
  if (PERSONAL.includes(path) && isDeepStrictEqual(was, now)) return `${path}: ${shown(now)} for everyone; left out, each person may set their own`;
  return `${path}: ${shown(was)} to ${shown(now)}`;
}

/**
 * The starter files a change calls for, as { files, settings }: those of a feature it turns on, or names while it is on
 * already, and of an area it adds; and the settings those need, the review's docs and the new area's stories. So a call
 * run again with --starters still makes them.
 */
export function startersFor(root, { was, next }, edits, plugins, turnedOn = []) {
  const onIn = (config) => new Set(featureStates(config, plugins).filter((state) => state.on).map((state) => state.id));
  const named = new Set([...turnedOn, ...edits.map(({ path }) => /^features\.(.+)$/.exec(path)?.[1])]);
  const before = new Set([...onIn(was)].filter((id) => !named.has(id)));
  const on = onIn(next);
  const docs = on.has("review") && !before.has("review") ? reviewSettings(next) : [];
  const review = { ...next.review, ...Object.fromEntries(docs.map(({ path, value }) => [path.split(".")[1], value])) };
  const areas = edits.some(({ path }) => path === "areas") && isDeepStrictEqual(was.areas, next.areas) ? [] : was.areas.map((area) => area.id);
  const files = missingStarters(root, { on: before, areas }, { config: { ...next, review }, on });
  return { files, settings: [...docs, ...storySettings(next, next.areas.filter((area) => !areas.includes(area.id)))] };
}

/** The lines that offer starter files: what they are, and the command that makes them. */
export function offerLines({ files, settings }, command) {
  if (!files.size && !settings.length) return [];
  const made = [...files.keys(), ...settings.map(({ path, value }) => `${path} set to ${shown(value)}`)];
  return [`wf init would have started this with: ${made.join(", ")}. To have ${made.length === 1 ? "it" : "them"} made: ${command}`];
}

/** What a person does after starters are made: init writes these rows, and a file made later needs its own. */
const rowsLine = (config, files) => `Give each new doc a row in ${config.docs.index}${files.some((file) => file.startsWith(`${config.buildOrder.file.replace(/\.md$/, "")}/`)) ? `, and the new area one in the Areas table of ${config.buildOrder.file}` : ""}: ${files.join(", ")}.`;

/**
 * Edits planned, with everything that stops them, before a byte is written: { plan, extra, problems }. `extra` is the
 * starter files they call for, with those of the features in `named`, turned on before, whose settings join the plan when `starters` asks for the files.
 */
export function prepare(root, { edits, problems: asked = [], named = [] }, plugins, starters) {
  let plan = planEdits(root, edits, plugins);
  const problems = [...asked, ...plan.problems];
  const extra = problems.length ? { files: new Map(), settings: [] } : startersFor(root, plan, edits, plugins, named);
  if (starters) problems.push(...starterProblems(root, extra.files));
  if (starters && extra.settings.length) {
    plan = planEdits(root, [...edits, ...extra.settings], plugins);
    problems.push(...plan.problems);
  }
  return { plan, extra, problems };
}

/**
 * Say what a plan with no problems changes, with the file's diff, and with `write` carry it out: the file, the starter
 * files when `starters` asks for them, and each sync. `again` is the command that makes the starters when they are only
 * offered.
 * Returns the exit code, as runConfigSet does.
 */
export async function carryOut(root, { plan, extra, plugins = enabledPlugins(root), starters, write, again, log }) {
  for (const { path, unset } of plan.same) log(`${path}: ${unset ? "not set in the file" : "already so"}`);
  for (const change of plan.changes) log(changeLine(change));
  for (const problem of plan.left) log(`Still wrong, from before: ${problem}`);
  if (plan.changes.length) {
    log(`\n${CONFIG_PATH}`);
    for (const line of lineDiff(plan.before ?? "", plan.after)) log(line);
    log("");
  }
  if (!write) {
    for (const line of byHand(root, plan.was, plan.next)) log(`By hand after: ${line}`);
    const on = new Set(featureStates(plan.next, plugins).filter((state) => state.on).map((state) => state.id));
    for (const { file, owner } of offDocs(root, plan.next, on).filter(({ kept }) => !kept)) log(`Would delete ${file}, since ${owner} is off`);
    if (starters && extra.files.size) log(`Would make ${[...extra.files.keys()].join(", ")}`);
    if (!starters) for (const line of offerLines(extra, again)) log(line);
    log(plan.changes.length || (starters && extra.files.size) ? "A dry run; --write applies it, then runs wf docs sync, wf ai:sync, and wf github sync." : "Nothing to change.");
    return 0;
  }
  try {
    writePlan(plan);
  } catch (error) {
    log(`wf config: ${error.message}`);
    return 2;
  }
  log(plan.changes.length ? `${CONFIG_PATH}: written` : "Nothing to change in the config; the docs, agent files, and GitHub files are synced to it anyway.");
  try {
    loadConfig(root);
  } catch (error) {
    log(`The config still does not load, so nothing was synced: ${error.message}. Set that too.`);
    return 1;
  }
  let failed = false;
  if (starters && extra.files.size) {
    const made = [];
    try {
      writeStarters(root, extra.files, featuresOn(loadConfig(root), root), (file) => made.push(file));
    } catch (error) {
      failed = true;
      log(`The starter files stopped at ${[...extra.files.keys()][made.length]} (${error.message}); the rest is done, so run this again once that is mended.`);
    }
    for (const file of made) log(`${file}: written`);
    if (made.length) log(rowsLine(plan.next, made));
  } else if (!starters) for (const line of offerLines(extra, again)) log(line);
  const code = await syncAll(root, plan.was, log);
  return failed ? 1 : code;
}

/**
 * Run `wf config set` or `unset`. Returns the exit code: 0 when it is done, or would do; 1 for a change that is refused,
 * with nothing written, or one written that leaves something a sync could not bring in step or a config that still does
 * not load; and 2 for a bad call, or a file it cannot read.
 */
export async function runConfigSet(root, action, args, { log = console.log, stdin = () => readFileSync(0, "utf8") } = {}) {
  const words = args.filter((arg) => !FLAGS.includes(arg));
  const [write, starters] = FLAGS.map((flag) => args.includes(flag));
  if (!isCall(action, words)) {
    log(USAGE);
    return 2;
  }
  let ready;
  try {
    ready = prepare(root, editsFrom(action, words, readConfigFile(root).raw, stdin), enabledPlugins(root), starters);
  } catch (error) {
    log(`wf config: ${error.message}`);
    return 2;
  }
  const { plan, extra, problems } = ready;
  if (problems.length) {
    for (const problem of problems) log(`FAIL ${problem}`);
    log(`Nothing written. ${problems.some((line) => line.startsWith("no setting")) ? `npx wf config lists the settings${staleKitHint(root)}.` : "Settings that need each other can be set in one call."}`);
    return 1;
  }
  const again = `npx wf config ${action} ${words.map(quote).join(" ")} --starters --write${action === "set" && pairsOf(words).some(([, word]) => word === "-") ? ", with the same value on stdin" : ""}`;
  return carryOut(root, { plan, extra, starters, write, again, log });
}

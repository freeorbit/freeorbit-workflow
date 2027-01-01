// `wf config --ask [row]`: the settings page's spec, for `wf ask page -`: a
// row for each feature with its switch and its main settings, then the parts
// that are always on, each setting with what it is now, its default, and what
// is recommended here; and `wf config --from <id> [--starters] [--write]`,
// which reads the page's answers and carries them out through the config's one
// writer, as `wf config set` does (docs/features/settings-page.md).

import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { FEATURE_IDS, featureOf, featureStates } from "../../index.mjs";
import { RULES } from "../../ask/lib/rules.mjs";
import { CHOICES, CONFIG_PATH, MAY_BE_EMPTY, resolveConfig } from "./config.mjs";
import { DEFAULTS } from "./defaults.mjs";
import { DESCRIPTIONS } from "./descriptions.mjs";
import { MORE } from "./morewords.mjs";
import { ROWS } from "./presentation.mjs";
import { MAPS, shapeOf } from "./types.mjs";
import { at as own } from "./write.mjs";
import { writeWhole } from "../../../shared/files.mjs";
import { readJsonFile } from "../../../shared/json.mjs";

/** The page's id: one a project, so it is asked again in the same place. */
export const PAGE_ID = "settings";

const at = (value, path) => path.split(".").reduce((node, key) => node?.[key], value);
/** A value of the page's rules as plain data: they run in a context of their own, whose arrays are not this one's. */
const plain = (value) => JSON.parse(JSON.stringify(value));

/** The control a setting takes on the page, by its words and its shape; null for one no control holds, such as a group. */
export function kindOf(path, options) {
  const shape = shapeOf(path).split("|")[0];
  if (CHOICES[path] || options) return shape.startsWith("list:") ? "many" : "choice";
  return { boolean: "choice", text: "text", number: "number", "list:text": "list", "list:number": "numbers" }[shape] ?? null;
}

/** A config's value as the page holds it: a choice as its word, true and false too, and no value as "". */
export const shown = (kind, value) => (value == null ? "" : kind === "choice" ? String(value) : value);
/** A page's value as the config holds it. */
export const stored = (path, value) => (typeof at(DEFAULTS, path) === "boolean" ? value === true || value === "true" : value);

/** Whether an entry of a list cannot stand in the page's field, which parts them at commas and trims each. */
export const parted = (entry) => entry.includes(",") || entry !== entry.trim();
/** A setting's value as the config would hold it once set at these keys: a map laid over its defaults. */
export const asHeld = (keys, value) => own(resolveConfig(withSetting({}, keys, value)), keys) ?? null;

/** Why a setting cannot be on the page, or "": its value now is one its control cannot hold, such as a very long command. */
const unshown = (field) => RULES.settingProblem(field, field.value) || (field.kind === "list" && field.value.some(parted) ? "an entry holds a comma, which parts them on the page" : "") || (field.options.some(({ id }) => !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(id)) ? "its value is no plain word" : "");

/** One setting of a row, for the page, from its words and the config. */
function fieldOf(words, config, recommended) {
  const { path } = words;
  const kind = kindOf(path, words.options);
  const value = shown(kind, at(config, path));
  const options = Object.entries(words.options ?? {}).map(([id, { label, line }]) => ({ id, label, why: line }));
  // A value the page has no words for, such as one a newer kit knows, still shows as what it is now.
  for (const own of kind === "choice" || kind === "many" ? [value].flat() : []) if (own !== "" && !options.some((o) => o.id === own)) options.push({ id: own, label: own, why: "As it is set now" });
  return {
    id: path, label: words.label, help: words.line, kind, options, value, normal: shown(kind, at(DEFAULTS, path)),
    ...(words.placeholder ? { placeholder: words.placeholder } : {}),
    ...(words.unit ? { unit: words.unit } : {}),
    ...(words.min != null ? { min: words.min, whole: true } : {}),
    ...(words.needs ? { needs: words.needs } : {}),
    ...(MAY_BE_EMPTY.has(path) ? { none: true } : {}),
    ...(words.must ? { must: true } : {}),
    ...(recommended ? { recommended: { ...recommended, value: shown(kind, recommended.value) } } : {}),
  };
}

/** The page's rows, the features first, in the registry's order, then what is always on: from the config, each feature's state, and what is recommended here by path. */
export function pageRows(config, states, recommended = {}) {
  const rows = ROWS.map((row) => {
    const state = states.find((each) => each.id === row.id);
    const all = row.settings.map((words) => fieldOf({ ...words, must: words.must || featureOf(row.id)?.auto.setting === words.path }, config, recommended[words.path]));
    // One value the page cannot hold leaves out its setting, and what needs it, never the whole page.
    const held = all.filter((field) => !unshown(field));
    const fields = held.filter((field) => !field.needs || held.some((each) => each.id === field.needs.field));
    const left = all.filter((field) => !fields.includes(field)).map((field) => field.id);
    return {
      id: row.id, text: row.name, detail: left.length ? `${row.line} Not shown, as set by hand: ${left.join(", ")}.` : row.line, group: state ? "Features" : "Always on",
      ...(state ? { switch: { id: `features.${row.id}`, on: state.on, needs: featureOf(row.id).requires } } : {}),
      fields,
    };
  });
  return [...FEATURE_IDS.map((feature) => rows.find((row) => row.id === feature)), ...rows.filter((row) => !row.switch)].filter(Boolean);
}

/**
 * The page's rows with every other setting added to its own, `more` for those under More settings, and each that arrived
 * after a version marked, `fresh` as arrivedAfter gives them.
 */
function withRest(rows, config, fresh) {
  const version = new Map(fresh.filter(({ on }) => on).map(({ path, version: came }) => [path, came]));
  const marked = (each) => (version.has(each.id) ? { ...each, since: version.get(each.id) } : each);
  return rows.map((row) => ({
    ...row,
    ...(row.switch ? { switch: marked(row.switch) } : {}),
    fields: [...row.fields, ...MORE.filter((words) => words.row === row.id).map(({ path, top }) => ({ ...extraField(path, path.split("."), config), ...(top ? {} : { more: true }) }))].map(marked),
  }));
}

/** The start of a description, with no marks, for a line of the page. */
const short = (text = "") => { const plainText = text.replace(/`/g, ""); return plainText.length <= 160 ? plainText : `${plainText.slice(0, 157).replace(/\s+\S*$/, "")}...`; };
const capital = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;
const spaced = (text) => text.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[._-]/g, " ").toLowerCase();
const WORDS = new Map([...ROWS.flatMap((row) => row.settings), ...MORE].map((each) => [each.path, each]));
/** A setting's words: its own in ROWS or MORE, or, for one that has none yet, made from its path, "Check steps" from check.steps, its description, and what each of its values means. */
export function wordsOf(path, top = path.split(".")[0]) {
  if (WORDS.has(path)) return WORDS.get(path);
  const words = typeof at(DEFAULTS, path) === "boolean" ? { true: { label: "On", line: "" }, false: { label: "Off", line: "" } } : CHOICES[path] && Object.fromEntries(Object.entries(CHOICES[path]).map(([word, meaning]) => [word, { label: capital(spaced(word)), line: short(meaning) }]));
  return { path, label: capital(spaced(path)), line: short(DESCRIPTIONS[path] ?? DESCRIPTIONS[top]), ...(words ? { options: words } : {}) };
}
/** A setting the page has no control for, such as a list of commands, as a field that holds what it is now, for the agent to propose another value whole. */
export const wholeField = (path, keys, config) => {
  const { label, line } = wordsOf(path, keys[0]);
  return {
    id: path, keys, label, help: line, kind: "whole", extra: true, options: [], placeholder: "", unit: "", min: null, max: null, must: false, needs: null, start: null,
    value: own(config, keys) ?? null, normal: own(DEFAULTS, keys) ?? null, offers: [],
  };
};
/** A setting that is no row's main one, as the page shows it: with a control where one holds it, On and Off for one that is true or false, else whole. */
export function extraField(path, keys, config) {
  const words = wordsOf(path, keys[0]);
  // Nor has an entry of a map, such as one decision's roles.
  const held = own(DEFAULTS, keys) !== undefined && !Object.hasOwn(MAPS, keys.slice(0, -1).join("."));
  const kind = held ? kindOf(path, words.options) : null;
  // A value that may be none, one a wrong word in would stop something, or a name of the project's own, has no control that says so.
  if (!kind || words.whole || shapeOf(path).includes("null")) return wholeField(path, keys, config);
  const field = { placeholder: "", unit: "", min: null, max: null, must: false, start: null, ...fieldOf(words, config, null), needs: null, extra: true };
  return unshown(field) || field.options.length === 1 ? wholeField(path, keys, config) : field;
}

/**
 * The page's spec. `states` is each feature's state, `recommended` what is recommended here by path, each { value, why,
 * from }, `open` the row to open, `fresh` the settings to mark as new, and `asked` the time, which makes each page another, so answers given over an older
 * config are never taken for picks over this one.
 */
export function settingsSpec(config, states, { id = PAGE_ID, open = "", asked = "", recommended = {}, fresh = [] } = {}) {
  const rows = withRest(pageRows(config, states, recommended), config, fresh);
  // Opened on what is new when no row was asked for.
  const first = open || (fresh.length && rows.find((row) => row.switch?.since || row.fields.some((field) => field.since))?.id) || "";
  return {
    id,
    title: config.project ? `${config.project}: workflow settings` : "Workflow settings",
    template: "settings",
    local: true,
    // The page is another each time it is asked, which is no change to tell the person of.
    off: ["changes"],
    asked,
    ...(first ? { open: first } : {}),
    features: rows,
  };
}

/** The row a setting the page does not hold is shown in: its feature's, or its part's, else the project's. */
export function rowOwning(path) {
  const words = MORE.find((each) => each.path === path);
  if (words) return words.row;
  const top = path.split(".")[0];
  const named = path === "team" ? "project" : { disk: "app", teamServer: "team", branches: "git", commits: "git", hooks: "git", ask: "asking" }[top] ?? top;
  return ROWS.some((row) => row.id === named) ? named : "project";
}

/** The row a word names: a row's id, or a setting's path, or a part of one, such as review.gates; "" for none. */
export const rowNamed = (word) => (ROWS.find((row) => row.id === word.replace(/^features\./, "")) ?? ROWS.find((row) => [...row.settings, ...MORE.filter((each) => each.row === row.id)].some(({ path }) => path === word || path.startsWith(`${word}.`) || word.startsWith(`${path}.`))))?.id ?? "";

/** A config with one setting set, for asking what a feature's "auto" would then give. */
const withSetting = (config, [key, ...rest], value) => ({ ...config, [key]: rest.length ? withSetting(config[key] ?? {}, rest, value) : value });

/**
 * What a page's answers ask of the config as it is now, as { edits, turnedOn, clashes, gaps }: the writer's edits; the
 * features turned on, which may call for starter files even once they are written; a setting both the page and the file
 * changed, to different values, which stops the write; and what the page should not have sent, empty or wrong. A feature
 * that is as picked already is left alone, and one turned on or off takes "auto" where that alone gives the state
 * picked, so a pick never pins a feature that was following its plugin or its setting. `applied` is what this page's
 * answers wrote before, so a value they left in the file is the page's own and no clash.
 */
export function pageEdits(spec, answers, config, plugins, applied = {}) {
  const state = plain(RULES.settingsState(spec.questions, answers));
  const gaps = [...state.missing.map(({ id }) => `${id} must be filled in`), ...state.wrong.map(({ id, problem }) => `${id}: ${problem}`)];
  const edits = [];
  const clashes = [];
  const switched = [];
  for (const { row, id, was, now } of state.changes) {
    const q = spec.questions.find((each) => each.id === row);
    if (q.switch?.id === id) {
      switched.push([row, now === "on"]);
      continue;
    }
    const field = q.fields.find((each) => each.id === id);
    const current = shown(field.kind, at(config, id));
    const ours = applied[row]?.fields ?? {};
    if (field.kind === "whole") {
      // One the agent proposed whole is read and written by its own keys, as a map's name may hold a dot, and is held to
      // what it was when that proposal was made.
      const held = own(config, field.keys) ?? null;
      const offer = field.offers.find((each) => RULES.sameJson(each.value, now));
      // One the person gave it themself, before it came whole, is held to what the page showed.
      const base = (offer ? offer.was : field.value) ?? null;
      const done = Object.hasOwn(ours, id) && isDeepStrictEqual(held, asHeld(field.keys, ours[id]));
      if (isDeepStrictEqual(held, plain(now))) continue;
      if (!isDeepStrictEqual(held, plain(base)) && !done) clashes.push(`${id}: the page picks what the agent suggested, but the config changed after it did`);
      else edits.push({ path: id, value: now, keys: field.keys });
      continue;
    }
    // Emptied, a setting is at its default, which is what the config then says it is, but for one that may hold none.
    const held = (value) => (RULES.sameValue(value, "") && !field.none ? field.normal : value);
    // The file's own value is taken as it is: empty there is a value set so by hand, which a pick of the default changes.
    const is = (value) => RULES.sameValue(current, value);
    if (is(held(now))) continue;
    if (!is(was) && !is(held(was)) && !(Object.hasOwn(ours, id) && is(held(ours[id])))) clashes.push(`${id}: the page picks ${JSON.stringify(now)}, but the config changed from ${JSON.stringify(was)} to ${JSON.stringify(current)} after the page was built`);
    else edits.push(RULES.sameValue(now, "") && !field.none ? { path: id, unset: true } : { path: id, value: stored(id, now) });
  }
  const next = edits.reduce((so, { path, value, keys = path.split(".") }) => withSetting(so, keys, value ?? at(DEFAULTS, path)), config);
  const isOn = (so, feature) => featureStates(so, plugins).find((each) => each.id === feature).on;
  for (const [feature, on] of switched) {
    if (isOn(next, feature) === on) continue;
    const auto = isOn({ ...next, features: { ...next.features, [feature]: "auto" } }, feature);
    edits.push({ path: `features.${feature}`, value: auto === on ? "auto" : on ? "on" : "off" });
  }
  return { edits, turnedOn: switched.filter(([, on]) => on).map(([feature]) => feature), clashes, gaps };
}

/** The answers of this very page that were carried out before, {} for none, another page's, or a file that cannot be read. */
function appliedTo(file, hash) {
  try {
    const kept = readJsonFile(file, "applied.json");
    return kept?.hash === hash ? kept.answers ?? {} : {};
  } catch {
    return {};
  }
}

/**
 * The picks of a page carried out before that its answers now take back: the config holds them by now, so leaving them
 * out undoes nothing. One given whole is not taken back when the page shows it as what the setting is now, as after
 * another suggestion for it, or when the config holds something else since.
 */
export const takenBack = (before, answers, questions = [], config = {}) => Object.entries(before ?? {}).flatMap(([row, value]) => Object.entries(value?.fields ?? {}).filter(([id, picked]) => {
  if (Object.hasOwn(answers?.[row]?.fields ?? {}, id)) return false;
  const field = questions.find((q) => q.id === row)?.fields.find((each) => each.id === id);
  return field?.kind !== "whole" || (!RULES.sameJson(field.value, picked) && isDeepStrictEqual(own(config, field.keys) ?? null, asHeld(field.keys, picked)));
}).map(([id]) => id));

const USAGE = `Usage: wf config --ask [row or setting] [--new <version you had>] | npx wf ask page -    then    wf config --from ${PAGE_ID} [--starters] [--write]`;

/**
 * Run `wf config --ask` or `--from`. Returns the exit code, as `wf config set` does: 1 for what is refused, or written
 * and not brought in step; 2 for a bad call, a page with no answers or answers to an older page, a setting changed in
 * the config too since the page was built, or a file it cannot read.
 */
export async function runSettingsPage(root, [flag, ...args], log = console.log) {
  const { arrivedAfter, idleSettings, versionOf } = await import("./fresh.mjs");
  const marked = flag === "--ask" ? args.indexOf("--new") : -1;
  const version = marked < 0 ? "" : versionOf(args[marked + 1]);
  const [word, ...rest] = marked < 0 ? args : args.toSpliced(marked, 2);
  const { loadConfig, projectGiven, projectReader } = await import("./config.mjs");
  const { enabledPlugins } = await import("./switches.mjs");
  const { askDir, ID } = await import("../../ask/lib/life/store.mjs");
  const { VIEW_DIR } = await import("../../ask/lib/view/view.mjs");
  const fits = flag === "--ask" ? version !== null && rest.length === 0 && !word?.startsWith("--") : word && ID.test(word) && rest.every((arg) => ["--starters", "--write"].includes(arg));
  if (!fits) {
    log(USAGE);
    return 2;
  }
  const open = flag === "--ask" && word ? rowNamed(word) : "";
  if (flag === "--ask" && word && !open) {
    log(`${word} is no row of the settings page: ${ROWS.map((row) => row.id).join(", ")}. Any other setting is changed with npx wf config set.`);
    return 2;
  }
  let config;
  let plugins;
  try {
    loadConfig(root);
    // The project's own settings: what a person set for themself in their own config is not the project's to change.
    config = resolveConfig(projectGiven(root));
    plugins = enabledPlugins(root);
  } catch (error) {
    log(`wf config: ${error.message}`);
    if (error.message.startsWith(`${CONFIG_PATH}:`)) log("npx wf config set mends a config the kit does not load.");
    return 2;
  }
  if (flag === "--ask") {
    const { recommendations } = await import("./recommend.mjs");
    const states = featureStates(config, plugins);
    const on = new Set(states.filter((state) => state.on).map(({ id }) => id));
    const page = settingsSpec(config, states, { open, asked: Date.now().toString(36), recommended: recommendations(root, config), fresh: version ? arrivedAfter(version, on, idleSettings(config, on, projectReader(root))) : [] });
    log(JSON.stringify(page, null, 2));
    return 0;
  }
  const { pageAnswers } = await import("./pageanswers.mjs");
  const { spec, answers, problem } = pageAnswers(root, word);
  if (problem || spec.template !== "settings") {
    log(problem ?? `${word} is no settings page.`);
    return 2;
  }
  // What this page's answers did before, kept beside it, so a change undone on it after it was written is not taken for no change.
  const done = join(askDir(join(root, VIEW_DIR), word), "applied.json");
  const applied = appliedTo(done, spec.hash);
  const back = takenBack(applied, answers.answers, spec.questions, config);
  if (back.length) {
    log(`This page was carried out before, and its answers now leave out ${back.join(", ")}, which the config has since. Nothing written: build the page again with npx wf config --ask | npx wf ask page -, and change it back there.`);
    return 2;
  }
  const { edits, turnedOn, clashes, gaps } = pageEdits(spec, answers.answers, config, plugins, applied);
  if (clashes.length) {
    for (const clash of clashes) log(`FAIL ${clash}`);
    log("Nothing written: build the page again with npx wf config --ask | npx wf ask page -, and pick on it as the config is now.");
    return 2;
  }
  const { carryOut, prepare } = await import("./set.mjs");
  const starters = rest.includes("--starters");
  let ready;
  try {
    ready = prepare(root, { edits, problems: gaps, named: turnedOn }, plugins, starters);
  } catch (error) {
    log(`wf config: ${error.message}`);
    return 2;
  }
  if (ready.problems.length) {
    for (const each of ready.problems) log(`FAIL ${each}`);
    log(`Nothing written. Say on the page what to change, with npx wf ask reply ${word} <row> "...", which asks it again with its answers kept, then wait for it again.`);
    return 1;
  }
  const write = rest.includes("--write");
  const code = await carryOut(root, { ...ready, starters, write, again: `npx wf config --from ${word} --starters --write`, log });
  if (write && code !== 2) writeWhole(done, `${JSON.stringify({ hash: spec.hash, answers: answers.answers }, null, 2)}\n`);
  return code;
}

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
import { warningOf } from "./care.mjs";
import { CHOICES, CONFIG_PATH, PERSONAL, resolveConfig } from "./config.mjs";
import { DEFAULTS } from "./defaults.mjs";
import { DESCRIPTIONS } from "./descriptions.mjs";
import { ENTRIES, fromRows, toRows } from "./entries.mjs";
import { limitsOf } from "./limits.mjs";
import { MORE } from "./morewords.mjs";
import { ROWS } from "./presentation.mjs";
import { BESIDE, DECISIONS, guideFor, IDLE, MODELS, placed, topicsFor, WANTED } from "./settingsmap.mjs";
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

/** A config's value as the page holds it: a choice as its word, true and false too, one of several picks as a list, and no value as "". */
export const shown = (kind, value) => (value == null ? "" : kind === "choice" ? String(value) : kind === "many" ? [value].flat() : value);
/** Whether a path is who decides one kind of choice, which the config holds as a role, or a list of them. */
const isDecision = (path) => path.startsWith("decisions.");
/** A page's value as the config holds it; `config` is the one it goes into, whose entries left alone stay just as they are. */
export function stored(path, value, config = DEFAULTS) {
  if (path === "people") return trimmedPeople(value, Array.isArray(config.roles) ? config.roles : undefined);
  if (ENTRIES[path]) return fromRows(path, value, at(config, path), config);
  if (isDecision(path) && Array.isArray(value) && value.length === 1) return value[0];
  if (path === "docs.synced") return Array.isArray(value) ? value : null;
  return typeof at(DEFAULTS, path) === "boolean" ? value === true || value === "true" : value;
}

const ROLES = { owner: ["Owner", "Decides what is built, and approves it"], designer: ["Designer", "Decides how it looks"], developer: ["Developer", "Builds it"], reviewer: ["Reviewer", "Reviews the code"] };
/** A role as a choice: the kit's four in words, one of the project's own by its name, and one with a specialty, developer:backend, by both. */
const roleOption = (id) => { const [role, own] = id.split(":"); const label = ROLES[role]?.[0] ?? capital(spaced(role)); return { id, label: own ? `${label}, ${spaced(own)}` : label, why: own ? "" : ROLES[role]?.[1] ?? "One of this project's own roles" }; };
/** What an option of the page may be: a word it can name. */
const PLAIN_WORD = /^[A-Za-z0-9@_.-][A-Za-z0-9@_./: -]{0,199}$/;
/** The roles there are to pick in a project, with each specialty someone has or a decision names. */
function rolesIn(config) {
  const held = [...(Array.isArray(config.people) ? config.people : []).flatMap((person) => person?.roles ?? []), ...Object.values(config.decisions ?? {}).flat()].filter((role) => typeof role === "string" && role.includes(":"));
  return [...new Set([...(Array.isArray(config.roles) ? config.roles : DEFAULTS.roles), ...held])].filter((role) => typeof role === "string" && PLAIN_WORD.test(role));
}
/** What a list of people asks of each: the set-up's, and the settings page's. */
export const peopleColumns = (roles = DEFAULTS.roles) => [
  { id: "name", label: "Name", must: true, placeholder: "Ana Silva" },
  { id: "handle", label: "GitHub name", placeholder: "ana-silva", shape: "handle", unique: true },
  { id: "email", label: "Email", placeholder: "ana@example.com", shape: "email" },
  { id: "roles", label: "Roles", cover: true, live: { field: "roles" }, options: roles.map(roleOption), help: "The owner decides what is built, the designer how it looks, the developer builds it, and the reviewer reads the code for faults. One person may have several." },
  { id: "special", label: "What a developer works on, if not everything", rare: true, placeholder: "backend", help: "A word such as frontend or backend, so a question about it goes to them." },
];
/** People as the config holds them: no cell that was left empty, and one alone with every role. */
function trimmedPeople(people, roles = DEFAULTS.roles) {
  const kept = people.map(({ special, ...person }) => {
    const own = typeof special === "string" ? special.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : "";
    return own ? { ...person, roles: [...(person.roles ?? []).filter((role) => role !== "developer" && !role.startsWith("developer:")), `developer:${own}`] } : person;
  }).map((person) => Object.fromEntries(Object.entries(person).map(([key, value]) => [key, typeof value === "string" ? value.trim() : value]).filter(([, value]) => value?.length)));
  return kept.length === 1 && !kept[0].roles ? [{ ...kept[0], roles: [...roles] }] : kept;
}

/** Whether an entry of a list cannot stand in the page's field, which has one on each line and trims each. */
export const parted = (entry) => /[\r\n]/.test(entry) || entry !== entry.trim() || !entry;
/** A setting's value as the config would hold it once set at these keys: a map laid over its defaults. */
export const asHeld = (keys, value) => own(resolveConfig(withSetting({}, keys, value)), keys) ?? null;

/** Why a setting cannot be on the page, or "": its value now is one its control cannot hold, such as a very long command. */
const unshown = (field) => RULES.settingProblem(field, field.value) || (field.kind === "list" && field.value.some(parted) ? "an entry is empty, or holds a line break" : "") || (field.options.some(({ id }) => !PLAIN_WORD.test(id)) ? "its value is no plain word" : "");

/** The settings a person may have their own of: one the project leaves out is each person's, which is a choice of its own here. */
const PERSON = "person";
function personal(field, given) {
  const set = given !== undefined;
  // A reminder follows a notice, which each person may have chosen too.
  if (field.kind === "number") return { ...field, ...(field.needs?.field === "ask.notify" ? { needs: { field: "ask.notify", is: ["true", PERSON] } } : {}), value: set ? field.value : "", normal: "", placeholder: String(field.normal), help: `${field.help} Empty leaves it to each person.` };
  if (field.kind !== "choice") return field;
  const normal = field.options.find(({ id }) => id === field.normal)?.label ?? field.normal;
  return { ...field, value: set ? field.value : PERSON, normal: PERSON, options: [...field.options, { id: PERSON, label: "Each person's own choice", why: `Who has chosen nothing gets “${normal}”` }] };
}

/** One setting of a row, for the page, from its words and the config. */
function fieldOf(words, config, recommended) {
  const { path } = words;
  const bare = kindOf(path, words.options);
  const limits = limitsOf(path, { list: Array.isArray(at(DEFAULTS, path)) || shapeOf(path).startsWith("list:"), config });
  const kind = limits.kind ?? bare;
  const value = shown(kind, at(config, path));
  const options = limits.options ? limits.options.map((each) => ({ ...each })) : Object.entries(words.options ?? {}).map(([id, { label, line }]) => ({ id, label, why: line }));
  // A value the page has no words for, such as one a newer kit knows, still shows as what it is now.
  for (const own of kind === "choice" || kind === "many" ? [value].flat() : []) if (own !== "" && !options.some((o) => o.id === own)) options.push({ id: own, label: own, why: "As it is set now" });
  return {
    ...limits, id: path, label: words.label, help: words.line, kind, options, value, normal: shown(kind, at(DEFAULTS, path)),
    ...(words.placeholder ? { placeholder: words.placeholder } : {}),
    ...(words.unit ? { unit: words.unit } : {}),
    ...(words.min != null ? { min: words.min, whole: true } : {}),
    ...(words.needs ? { needs: words.needs } : {}),
    ...(words.must ? { must: true } : {}),
    ...(recommended ? { recommended: { ...recommended, value: shown(kind, recommended.value) } } : {}),
  };
}

/** Each feature's state, with what it would be left to itself, `auto`. */
export const statesOf = (config, plugins) => featureStates(config, plugins).map((state) => ({ ...state, auto: state.value === "auto" ? state.on : featureStates({ ...config, features: { ...config.features, [state.id]: "auto" } }, plugins).find((each) => each.id === state.id).on }));

/** What a feature's switch would be left to itself, and whether the project set it by hand: under "auto" it follows its plugin, or the setting it cannot work without. */
function followed(id, config, states) {
  const { auto } = featureOf(id);
  const words = auto.setting ? wordsOf(auto.setting).label : "";
  return { auto: states.find((each) => each.id === id).auto, pinned: ["on", "off"].includes(config.features?.[id]), follows: words ? `on while “${words}” is filled in` : "on while the kit's plugin is on in Claude Code" };
}

/** The page's rows, the features first, in the registry's order, then what is always on: from the config, each feature's state, and what is recommended here by path. */
export function pageRows(config, states, recommended = {}) {
  const rows = ROWS.map((row) => {
    const state = states.find((each) => each.id === row.id);
    // One value its control cannot hold is shown whole, for the agent to change, and never left out.
    const fields = row.settings.map((words) => {
      const field = fieldOf({ ...words, must: words.must || featureOf(row.id)?.auto.setting === words.path }, config, recommended[words.path]);
      return unshown(field) ? { ...wholeField(words.path, words.path.split("."), config), ...(field.needs ? { needs: field.needs } : {}) } : field;
    });
    return {
      id: row.id, text: row.name, detail: row.line, group: state ? "Features" : "Always on",
      ...(state ? { switch: { id: `features.${row.id}`, on: state.on, needs: featureOf(row.id).requires, ...followed(row.id, config, states) } } : {}),
      fields,
    };
  });
  return [...FEATURE_IDS.map((feature) => rows.find((row) => row.id === feature)), ...rows.filter((row) => !row.switch)].filter(Boolean);
}

/**
 * The page's rows with every other setting added to its own, `more` for those under More settings, and each that arrived
 * after a version marked, `fresh` as arrivedAfter gives them.
 */
function withRest(rows, config, fresh, recommended) {
  const version = new Map(fresh.filter(({ on }) => on).map(({ path, version: came }) => [path, came]));
  const marked = (each) => (version.has(each.id) ? { ...each, since: version.get(each.id) } : each);
  return rows.map((row) => ({
    ...row,
    ...(row.switch ? { switch: marked(row.switch) } : {}),
    fields: [...row.fields, ...MORE.filter((words) => words.row === row.id).flatMap(({ path, top }) => {
      const own = path === "people" ? peopleField(config) : path === "decisions" ? decisionFields(config) : null;
      const made = [own ?? extraField(path, path.split("."), config)].flat();
      const rec = recommended[path];
      if (rec && made.length === 1 && made[0].kind !== "whole") made[0] = { ...made[0], recommended: { ...rec, value: made[0].kind === "rows" ? toRows(path, rec.value, config) : shown(made[0].kind, rec.value) } };
      return made.map((field) => ({ ...field, ...(top ? {} : { more: true }) }));
    })].map(marked),
  }));
}

/** The people as a list to fill in, or null where theirs holds what its columns do not. */
function peopleField(config) {
  const { label, line } = wordsOf("people");
  const value = at(config, "people");
  const field = { id: "people", label, help: line, kind: "rows", add: "Add a person", columns: peopleColumns(rolesIn(config)), value, normal: [], options: [], extra: true, loose: true, warn: "Names and emails are saved in the repository. In a public one, anyone can read them." };
  return Array.isArray(value) && value.length <= RULES.MOST_ROWS && value.every((person) => person && typeof person === "object" && ["name", "handle", "email"].every((key) => person[key] == null || typeof person[key] === "string") && (person.roles == null || Array.isArray(person.roles)) && (person.roles ?? []).every((role) => typeof role === "string")) ? field : null;
}
/** The project's own kinds of choice, each with the roles that answer it. */
const ownDecisions = (decisions) => Object.entries(decisions ?? {}).filter(([key]) => !Object.hasOwn(DECISIONS, key)).map(([key, roles]) => ({ key, roles: [roles].flat() }));
/** Who decides each kind of choice: a setting for each the kit has, and a list of the project's own, with the roles there are to pick. */
function decisionFields(config) {
  const options = rolesIn(config).map(roleOption);
  // One the project no longer has among its roles, which a decision still names, is there to take out.
  const gone = (key) => [...new Set([config.decisions?.[key] ?? [], DEFAULTS.decisions[key]].flat())].filter((role) => typeof role === "string" && PLAIN_WORD.test(role) && !options.some(({ id }) => id === role)).map((id) => ({ id, label: `${roleOption(id).label} (not a role here)` }));
  return [
    ...Object.entries(DECISIONS).map(([key, [name, when]]) => (![config.decisions?.[key] ?? []].flat().every((role) => typeof role === "string") ? { ...wholeField(`decisions.${key}`, ["decisions", key], config), label: name, help: when } : { id: `decisions.${key}`, label: name, help: when, kind: "many", live: { field: "roles" }, options: [...options, ...gone(key)], value: shown("many", config.decisions?.[key]), normal: shown("many", DEFAULTS.decisions[key]), must: true, extra: true })),
    // One card for each, up to as many as the page draws; a longer list is the agent's to change.
    ...(ownDecisions(config.decisions).length > RULES.MOST_ROWS ? [] : [{ id: "decisions", label: "Your own kinds of choices", help: "Beside the kit's own, such as pricing. The agent asks whoever has the role you pick.", kind: "rows", add: "Add a kind of choice", none: true, extra: true, options: [], value: ownDecisions(config.decisions), normal: [], columns: [{ id: "key", label: "Kind of choice", must: true, unique: true, shape: "slug", placeholder: "pricing" }, { id: "roles", label: "Who the agent asks", must: true, live: { field: "roles" }, options }] }]),
  ];
}
/** A setting that is a list of entries, as its entries to edit, or null where they cannot hold what is there. */
function entriesField(path, config) {
  const how = ENTRIES[path]?.(config);
  const rows = how && toRows(path, at(config, path), config);
  if (!how || rows === null || rows.length > RULES.MOST_ROWS) return null;
  const { label, line } = wordsOf(path);
  const { add, columns, ordered, nullable, warn } = how;
  // A name the kit's own default has is laid under the project's, so it can be changed here and never taken out.
  const kept = Object.hasOwn(MAPS, path) ? Object.keys(at(DEFAULTS, path)) : [];
  return { id: path, label, help: line, kind: "rows", add, columns, options: [], value: rows, normal: toRows(path, at(DEFAULTS, path), config) ?? [], extra: true, loose: true, ...(kept.length ? { keep: kept } : {}), ...(ordered ? { ordered } : {}), ...(nullable ? { nullable } : { none: true }), ...(warn ? { warn } : {}) };
}

/** What is said of a setting as it stands, beside its words: why it is wanted, what to read before it is applied, and what it has no effect without. */
function standing(path, held) {
  const { warn, order } = warningOf(path);
  const idle = [IDLE[path] ?? []].flat().filter(({ field }) => held.has(field));
  return {
    ...(warn ? { warn } : {}), ...(order ? { order } : {}), ...(WANTED[path] ? { wanted: WANTED[path] } : {}),
    ...(idle.length ? { idle } : {}), ...BESIDE[path],
    ...(/^review\.models\.|testerModel$|readerModel$/.test(path) ? { picks: MODELS, usual: true } : {}),
    ...(path === "design.base" ? { ...(held.has("branches.protected") ? { covered: "branches.protected" } : {}), ...(held.has("board.branch") ? { mirrors: "board.branch" } : {}) } : {}),
  };
}
/** Rows with what is said of each setting as it stands, none for one that is offered whole. */
export function withStanding(rows) {
  const held = new Set(rows.flatMap((row) => row.fields.map((field) => field.id)));
  return rows.map((row) => ({ ...row, fields: row.fields.map((field) => ({ ...standing(field.id, held), ...field })) }));
}

/** The start of a description, with no marks, for a line of the page. */
const short = (text = "") => { const plainText = text.replace(/`/g, ""); return plainText.length <= 160 ? plainText : `${plainText.slice(0, 157).replace(/\s+\S*$/, "")}...`; };
const capital = (text) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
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
    id: path, keys, label, help: line, kind: "whole", extra: true, options: [], placeholder: "", unit: "", min: null, max: null, must: false, needs: null,
    value: own(config, keys) ?? null, normal: own(DEFAULTS, keys) ?? null, offers: [],
  };
};
/** A setting that is no row's main one, as the page shows it: with a control where one holds it, On and Off for one that is true or false, else whole. */
export function extraField(path, keys, config) {
  const words = wordsOf(path, keys[0]);
  const entries = entriesField(path, config);
  if (entries) return entries;
  // Nor has an entry of a map, such as one client's people.
  const held = own(DEFAULTS, keys) !== undefined && !Object.hasOwn(MAPS, keys.slice(0, -1).join("."));
  const limits = limitsOf(path, { config });
  const kind = held ? limits.kind ?? kindOf(path, words.options) : null;
  const whole = () => ({ ...wholeField(path, keys, config), ...(limits.fixed ? { fixed: limits.fixed } : {}) });
  if (!kind || (words.whole && !limits.options) || ENTRIES[path] || limits.fixed || (shapeOf(path).includes("null") && !limits.nullable && kind !== "size")) return whole();
  const field = { placeholder: "", min: null, max: null, must: false, ...fieldOf(words, config, null), needs: null, extra: true };
  return unshown(field) || (!field.options.length && ["choice", "many"].includes(kind)) || (kind === "choice" && field.options.length === 1) ? whole() : field;
}

/** The columns of the check groups with no cache to keep, for a project with no Cargo.toml, unless a group keeps one already. */
const withoutCache = ({ columns, value }) => columns.filter(({ id }) => id !== "cache" || value.some((group) => group.cache?.length));

/**
 * The page's spec. `states` is each feature's state, `recommended` what is recommended here by path, each { value, why,
 * from }, `given` the project's own config as written, `found` where a value was seen, by path, `lacks` what the project does not have yet for a setting to do anything, `wrong` what the config has wrong as it is, and `setup`, for a
 * project not set up yet, what to check first and what happens next. `open` is the page, row, or setting to open, `fresh` the settings to mark as new, and `asked` the time, which makes each page another, so answers given over an older
 * config are never taken for picks over this one.
 */
export function settingsSpec(config, states, { id = PAGE_ID, open = "", asked = "", recommended = {}, fresh = [], given = {}, found = {}, lacks = { settings: {}, cargo: false }, wrong = [], setup = null } = {}) {
  const made = withStanding(withRest(pageRows(config, states, recommended), config, fresh, recommended));
  const rows = made.map((row) => ({
    ...row,
    ...(row.switch && found[row.switch.id] ? { switch: { ...row.switch, found: found[row.switch.id] } } : {}),
    fields: row.fields.map((field) => ({ ...(PERSONAL.includes(field.id) ? personal(field, at(given, field.id)) : field), ...(found[field.id] ? { found: found[field.id] } : {}), ...(setup?.first.includes(field.id) ? { must: "always" } : {}), ...(lacks.settings[field.id] ? { lacks: lacks.settings[field.id] } : {}), ...(lacks.cargo && field.id === "github.check.groups" && field.columns ? { columns: withoutCache(field) } : {}), ...(setup && field.id === "areas" ? { warn: undefined } : {}) })),
  }));
  const name = config.project || "this project";
  return {
    id,
    title: setup ? `Set up ${name}` : config.project ? `${config.project}: workflow settings` : "Workflow settings",
    template: "settings",
    local: true,
    // The page is another each time it is asked, which is no change to tell the person of.
    off: ["changes"],
    asked,
    ...(open ? { open } : {}),
    ...(setup ? { setup } : {}),
    topics: topicsFor(rows, wordsOf),
    guide: {
      ...(setup ? { title: `Set up ${name}`, intro: "An AI agent will help build this project. Check the few things here, then set it up. Everything else has a sensible value already, and you come back to these same pages to change any of it." }
        : { title: `How the AI agent works on ${name}`, intro: "An AI agent helps build this project. These pages set what it does, what has to pass before its work counts as finished, and when it asks a person. They hold for everyone on the project." }),
      ...guideFor(rows, config),
      ...(wrong.length ? { wrong } : {}),
    },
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

/** What a word opens: a page by its id, a setting by its path, or by the start of one, or a row; "" for none. */
export function placeNamed(word) {
  const paths = placed();
  if (paths.some(({ page }) => page === word)) return word;
  if (word === "decisions") return "decisions.merge";
  return paths.find(({ path }) => path === word)?.path ?? paths.find(({ path }) => path.startsWith(`${word}.`) || word.startsWith(`${path}.`))?.path ?? rowNamed(word);
}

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
export function pageEdits(spec, answers, config, plugins, applied = {}, given = config) {
  const state = plain(RULES.settingsState(spec.questions, answers));
  const gaps = [...state.missing.map(({ id }) => `${id} must be filled in`), ...state.wrong.map(({ id, problem }) => `${id}: ${problem}`)];
  const edits = [];
  const clashes = [];
  const switched = [];
  const done = (row, id) => Object.hasOwn(applied[row]?.fields ?? {}, id);
  for (const { row, id, was, now } of state.changes) {
    const q = spec.questions.find((each) => each.id === row);
    if (q.switch?.id === id) {
      if (now === "auto") edits.push({ path: id, unset: true });
      else switched.push([row, now === "on"]);
      continue;
    }
    const field = q.fields.find((each) => each.id === id);
    if (id === "decisions") {
      // Each of the project's own kinds is a setting of its own in the config, beside the kit's.
      const [before, after] = [field.value, now || []].map((list) => new Map(list.map(({ key, roles }) => [key, roles])));
      const there = new Map(ownDecisions(config.decisions).map(({ key, roles }) => [key, roles]));
      for (const key of new Set([...before.keys(), ...after.keys()])) {
        if (RULES.sameJson(before.get(key), after.get(key)) || RULES.sameJson(there.get(key), after.get(key))) continue;
        if (!RULES.sameJson(there.get(key), before.get(key)) && !done(row, id)) clashes.push(`decisions.${key}: the config changed after the page was built`);
        else edits.push({ path: `decisions.${key}`, keys: ["decisions", key], ...(after.has(key) ? { value: stored(`decisions.${key}`, after.get(key)) } : { unset: true }) });
      }
      continue;
    }
    // As the page holds it: a list of entries by its entries, and one left to each person as that.
    const current = ENTRIES[id] && field.kind === "rows" ? toRows(id, at(config, id), config) : PERSONAL.includes(id) && at(given, id) === undefined ? field.normal : shown(field.kind, at(config, id));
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
    // A proposal of the agent's that was taken is held to what the setting was when it was made.
    const base = field.bases?.findLast((each) => RULES.sameJson(each.value, now))?.was ?? was;
    const held = (value) => (RULES.sameValue(value, "") && !field.none && !field.nullable ? field.normal : value);
    // The file's own value is taken as it is: empty there is a value set so by hand, which a pick of the default changes.
    // A map is the same whatever order its names are in.
    const asWritten = (value) => JSON.parse(JSON.stringify(asHeld(id.split("."), stored(id, value, config)) ?? null));
    const is = (value) => (ENTRIES[id] && field.kind === "rows" ? isDeepStrictEqual(asWritten(current), asWritten(value)) : RULES.sameFor(field, current, value));
    if (is(held(now))) continue;
    if (!is(base) && !is(held(base)) && !(Object.hasOwn(ours, id) && is(held(ours[id])))) clashes.push(`${id}: the page picks ${JSON.stringify(now)}, but the config changed from ${JSON.stringify(base)} to ${JSON.stringify(current)} after the page was built`);
    else if ((RULES.sameValue(now, "") && !field.none && !field.nullable) || (PERSONAL.includes(id) && (now === PERSON || now === ""))) edits.push({ path: id, unset: true });
    else edits.push({ path: id, value: stored(id, now, config), ...(isDecision(id) ? { keys: id.split(".") } : {}) });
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
export function appliedTo(file, hash) {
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
  if (field?.kind === "rows" && ENTRIES[id]) return !RULES.sameJson(field.value, picked) && RULES.sameJson(toRows(id, at(config, id), config), picked);
  return field?.kind !== "whole" || (!RULES.sameJson(field.value, picked) && isDeepStrictEqual(own(config, field.keys) ?? null, asHeld(field.keys, picked)));
}).map(([id]) => id));

const USAGE = `Usage: wf config --ask [page, feature, or setting] [--new <version you had>] | npx wf ask page -    then    wf config --from ${PAGE_ID} [--starters] [--write]`;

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
  const open = flag === "--ask" && word ? placeNamed(word) : "";
  if (flag === "--ask" && word && !open) {
    log(`${word} is no page or setting of the settings page. Its pages: ${[...new Set(placed().map(({ page }) => page))].join(", ")}.`);
    return 2;
  }
  // A project with no settings yet has the same page, which sets it up.
  const { isSetUp, runSetupPage } = await import("../../setup/lib/setup.mjs");
  if (!isSetUp(root)) {
    if (flag !== "--ask") return runSetupPage(root, [flag, word, ...rest.filter((arg) => arg !== "--starters")], log);
    const { setupSpec } = await import("../../setup/lib/setuppage.mjs");
    log(JSON.stringify(setupSpec(root, Date.now().toString(36), open), null, 2));
    return 0;
  }
  let config;
  let plugins;
  try {
    loadConfig(root);
    // The project's own settings: what a person set for themself in their own config is not the project's to change.
    config = resolveConfig(projectGiven(root));
    plugins = enabledPlugins(root);
  } catch (error) {
    // Said beside a pipe, never into it, as the page is built from what goes there.
    const say = flag === "--ask" && log === console.log ? console.error : log;
    say(`wf config: ${error.message}`);
    if (error.message.startsWith(`${CONFIG_PATH}:`)) say("npx wf config set mends a config the kit does not load.");
    return 2;
  }
  if (flag === "--ask") {
    const { lacksIn, recommendations } = await import("./recommend.mjs");
    const { checkConfig } = await import("./write.mjs");
    const states = statesOf(config, plugins);
    const on = new Set(states.filter((state) => state.on).map(({ id }) => id));
    const page = settingsSpec(config, states, { open, given: projectGiven(root), asked: Date.now().toString(36), recommended: recommendations(root, config), lacks: lacksIn(root), wrong: checkConfig(projectGiven(root), plugins).problems, fresh: version ? arrivedAfter(version, on, idleSettings(config, on, projectReader(root))) : [] });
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
  const { edits, turnedOn, clashes, gaps } = pageEdits(spec, answers.answers, config, plugins, applied, projectGiven(root));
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

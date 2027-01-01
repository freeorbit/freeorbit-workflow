// The feature registry: each feature a project can switch off, what it
// requires, and the parts it owns: its wf commands, kit docs, track gates,
// skills, agents, and config keys. `features` in .workflow/config.json switches
// each, "auto" by default, so an upgrade changes nothing until a switch is set
// (docs/layout/feature-switches.md). What is in no feature here is always on:
// ALWAYS_ON lists it, and a kit test fails a part that is in neither, or twice.

// It imports no kit code, so the config can read its IDs and switch words. Each feature keeps its entry in
// features/<id>/feature.json, read from the folder; an always-on part, such as ask, has none: its parts are listed in
// ALWAYS_ON. An always-on part calls a feature only through the feature's hook files, which hook() loads when called
// and HOOKS names.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

/** The order the features are listed and switched in. */
const ORDER = ["review", "testdata", "design", "screens", "app", "e2e", "release", "team", "board"];

// A hook file is loaded with require, which loads an ES module synchronously, as its callers are: so no module a hook file
// reaches may await at its top, nor import its caller back.
const load = createRequire(import.meta.url);

/**
 * Each hook an always-on part calls a feature through, features/<id>/<name>.mjs, and the names it may export: doc:check
 * and doc:facts call docchecks.mjs; the tracks gates.mjs, its afterDone once wf done passes, and the screens its coversHead; wf evidence evidence.mjs, the feature's part of a chunk's page; wf proof, the tracks, and the evidence page spec.mjs, testdata's word on how a chunk's lines are judged; wf doctor doctor.mjs, review's open findings while it is off too; ask pages
 * and wf question asks.mjs, team's to publish and wait, and review's for the ledger's open findings; wf github sync, wf init, and wf doctor files.mjs, the files a feature writes into a project:
 * its GitHub workflows, the checks they require, and its starter docs. A feature's commands.mjs and choose.mjs are found
 * by their own callers.
 */
export const HOOKS = {
  docchecks: ["problems", "warnings", "status"],
  files: ["workflows", "problems", "required", "workflowState", "starterTemplates"],
  gates: ["gates", "coversHead", "afterDone"],
  evidence: ["evidence"],
  spec: ["specOf"],
  doctor: ["ledgerLine", "openCount"],
  asks: ["closeQuestion", "framePictures", "openFindings", "pageAddress", "publishPage", "publishRecorded", "removePage", "runTeamQuestion", "sendLive", "sendMore", "sendReply", "teamFor", "teamOf", "Unreachable", "waitTeam"],
};

/** Only a feature the registry has, and a hook HOOKS names, so no path can come from anywhere but the kit. */
function known(id, name) {
  if (!ORDER.includes(id) || !Object.hasOwn(HOOKS, name)) throw new Error(`no hook ${name} for ${id}: the kit's hooks are named in HOOKS, for features it has`);
}

/** A feature's hook file loaded, or null when it has none. */
function loadHook(id, name) {
  const file = new URL(`./${id}/${name}.mjs`, import.meta.url);
  return existsSync(file) ? load(fileURLToPath(file)) : null;
}

/**
 * Feature `id`'s hook `name`, the way an always-on part calls a feature without importing it, while the feature is in
 * `on`, the Set of features on: null while it is off, so a feature that is off is skipped where it is called. A feature
 * that is on without the file is the kit's error, and throws.
 */
export function hook(id, name, on) {
  known(id, name);
  if (!on.has(id)) return null;
  const found = loadHook(id, name);
  if (!found) throw new Error(`features/${id}/${name}.mjs is missing, though ${id} is on`);
  return found;
}

/** The hook `name` of each feature in `on` that has one, in the registry's order, each with its id. */
export const hooks = (name, on) => ORDER.filter((id) => on.has(id)).flatMap((id) => {
  known(id, name);
  const found = loadHook(id, name);
  return found ? [{ id, ...found }] : [];
});

/**
 * The hook `name` of every feature that has one, on or off, each with its id: for a hook a feature answers while off
 * too, as files.mjs's workflows do, so wf github sync removes the file a feature wrote before it was switched off.
 */
export const everyHook = (name) => hooks(name, new Set(ORDER));

/**
 * Each switchable feature's entry, from its features/<id>/feature.json. `auto.plugins` are the 1.x plugins that turned it
 * on under "auto", read only while a project still names them; `auto.setting` does when that config value is set.
 * `requires` names the features it cannot work without.
 */
function featureEntries() {
  const top = new URL("./", import.meta.url);
  return readdirSync(top, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(new URL(`${entry.name}/feature.json`, top)))
    .map((entry) => JSON.parse(readFileSync(new URL(`${entry.name}/feature.json`, top), "utf8")));
}

/** Each switchable feature, in ORDER; one in a folder but not in ORDER, or in ORDER with no folder, is an error. */
export const FEATURES = (() => {
  const all = featureEntries();
  const missing = ORDER.filter((id) => !all.some((feature) => feature.id === id));
  const unknown = all.filter((feature) => !ORDER.includes(feature.id)).map((feature) => feature.id);
  if (missing.length || unknown.length) throw new Error(`features/index.mjs: ORDER and the features disagree: missing ${missing.join(", ") || "none"}, not listed ${unknown.join(", ") || "none"}`);
  return ORDER.map((id) => all.find((feature) => feature.id === id));
})();

/** The parts no switch turns off: the docs system, the tracks, the hooks, setup, and the guard's work. */
export const ALWAYS_ON = {
  commands: ["doc:find", "doc:facts", "doc:check", "roles", "ai:sync", "ai:check", "docs", "id", "github", "decision", "question", "signoffs", "ready", "done", "plan", "evidence", "proof", "init", "doctor", "tools", "check", "hooks", "config", "features", "ask", "view", "choose"],
  skills: ["commit", "pull-request", "handoff", "handoff-resume", "doc-find", "workflow-config", "workflow-init", "workflow-doctor", "ask-page"],
  agents: [],
  docs: ["ai-tools", "asking", "branches", "build-order", "efficiency", "four-steps", "ids", "overview", "tools", "writing-docs", "root/AGENTS", "root/CLAUDE"],
  gates: ["onBranch", "quickPaths", "quickCheck", "fullCheck", "docCheck", "signoffs", "chunkNamed", "followUpDone", "rowFound", "waitsDone", "planned", "linesProven", "sentencesWritten", "contractCheck", "contractBreaking", "idClashes", "modelMatches"],
  config: ["project", "team", "kind", "people", "roles", "scopes", "areas", "decisions", "docs", "ids", "stories", "buildOrder", "logs", "efficiency", "decisionTopics", "design", "github", "tracks", "check", "lanes", "branches", "commits", "ai", "hooks", "growth", "extensions", "features", "ask"],
};

/** Parts that were switchable features and are always on now: ask, since v2.1.0. */
export const WERE_FEATURES = ["ask"];

/** Whether a registry entry names a part: the same name, or a folder's every file, as "languages/*" does. */
export const names = (entry, name) => entry === name || (entry.endsWith("/*") && name.startsWith(entry.slice(0, -1)));

/** What a feature's switch does, for the config's reference and hover, made from the registry so neither drifts. */
export function featureLine(feature) {
  const auto = feature.auto.setting ? ` auto: on when ${feature.auto.setting} is set.` : "";
  const sends = feature.sends ? ` Off sends nothing to ${feature.sends}.` : "";
  const needs = feature.requires.length ? ` Needs ${feature.requires.join(", ")}.` : "";
  return `${feature.summary}${auto}${sends}${needs}`;
}

/** The values a switch takes, each with what it means, for the config's choices. */
export const SWITCH = {
  auto: "on while the wf plugin is enabled, or for the board, the team server, and the screen check, while their setting is set",
  on: "on, whatever is installed or set",
  off: "off: its commands refuse, its gates and checks skip, its skills stop at their first step and are denied in Claude Code, its docs and lines are left out, and nothing goes to the team server or the board",
};

export const FEATURE_IDS = FEATURES.map((feature) => feature.id);
const byId = new Map(FEATURES.map((feature) => [feature.id, feature]));

/** The feature an ID names, or undefined. */
export const featureOf = (id) => byId.get(id);

const valueAt = (config, dotted) => dotted.split(".").reduce((at, key) => at?.[key], config);

/** The kit's one Claude Code plugin, since v2.0.0: every skill is /wf:<skill>. */
export const PLUGIN = "wf";

/** The kit's marketplace: the part after the @ in enabledPlugins' keys. */
export const MARKETPLACE = "freeorbit-workflow";

/** The 1.x kit plugins, before v2.0.0 made them one: wf init still asks by these names, and ai:sync moves a project off them. */
export const OLD_PLUGINS = ["core", "review", "testdata", "design", "e2e", "release", "stack-tauri-rust", "stack-web"];

/**
 * Why "auto" turns a feature on or off: its setting, for the board, the team server, and the screen check; else on
 * while the wf plugin is enabled, or no kit plugin is named. A project still naming the 1.x plugins, before
 * `wf ai:sync` moves it, keeps what they chose: a feature is on while one of its old plugins, `auto.plugins`, is.
 */
function autoState(feature, config, plugins) {
  if (feature.auto.setting) {
    const set = Boolean(valueAt(config, feature.auto.setting));
    return { on: set, why: set ? `${feature.auto.setting} is set` : `${feature.auto.setting} is empty` };
  }
  if (plugins === null) return { on: true, why: ".claude/settings.json names no kit plugin, which loads them all" };
  if (plugins.includes(PLUGIN)) return { on: true, why: `the ${PLUGIN} plugin is enabled` };
  if (!plugins.some((name) => OLD_PLUGINS.includes(name))) return { on: false, why: `the ${PLUGIN} plugin is off in .claude/settings.json` };
  const found = feature.auto.plugins.find((name) => plugins.includes(name));
  return found ? { on: true, why: `the ${found} plugin is enabled` } : { on: false, why: `no ${feature.auto.plugins.join(" or ")} plugin is enabled` };
}

/**
 * Each feature's state: { id, value, on, why }. `plugins` is the kit plugins .claude/settings.json enables,
 * as enabledPlugins in config/lib/switches.mjs reads them: null when it names none, which loads them all.
 */
export function featureStates(config, plugins = null) {
  return FEATURES.map((feature) => {
    const value = config.features?.[feature.id] ?? "auto";
    if (value === "on") return { id: feature.id, value, on: true, why: `features.${feature.id} is on` };
    if (value === "off") return { id: feature.id, value, on: false, why: `features.${feature.id} is off` };
    return { id: feature.id, value, ...autoState(feature, config, plugins) };
  });
}

/** Each feature that is on while one it requires is off, as a line saying which and what to do. */
export function requireProblems(states) {
  const on = new Set(states.filter((state) => state.on).map((state) => state.id));
  return states
    .filter((state) => state.on)
    .flatMap((state) => featureOf(state.id).requires.filter((need) => !on.has(need)).map((need) => `${state.id} is on but needs ${need}, which is off; turn ${need} on, or ${state.id} off, in features`));
}

/** The feature whose parts of one kind, such as "commands" or "skills", name a part, or null for one that is always on. */
export const ownerOf = (kind, name) => FEATURES.find((feature) => feature.parts[kind].some((entry) => names(entry, name)))?.id ?? null;

/** Whether the project switched a feature off by name, as the parts that send data outside check before they send. */
export const switchedOff = (config, id) => config.features?.[id] === "off";

/** The lines `wf features` prints: each feature, on or off, with why, then any requires problem. */
export function featuresReport(states) {
  const width = Math.max(...states.map((state) => state.id.length));
  const lines = states.map((state) => `${state.on ? "on " : "off"}  ${state.id.padEnd(width)}  ${state.why}`);
  return [...lines, ...requireProblems(states).map((line) => `FAIL ${line}`)];
}

/** Whether one feature is on: { code, line }, 0 on, 1 off, 2 for an ID the kit does not know. */
export function checkFeature(states, id) {
  const state = states.find((each) => each.id === id);
  // A skill from before still checks it, and goes on.
  if (!state && WERE_FEATURES.includes(id)) return { code: 0, line: `${id} is always on: it is no longer a feature to switch` };
  if (!state) return { code: 2, line: `${id} is no feature; the features are ${FEATURE_IDS.join(", ")}` };
  return state.on ? { code: 0, line: `${id} is on: ${state.why}` } : { code: 1, line: `${id} is off: ${state.why}. Skip this step; turn it on in features in .workflow/config.json, or on a page with npx wf features --ask | npx wf ask page -, to use it.` };
}

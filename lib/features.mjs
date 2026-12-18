// The feature registry: each feature a project can switch off, what it
// requires, and the parts it owns: its wf commands, kit docs, track gates,
// skills, agents, and config keys. `features` in .workflow/config.json switches
// each, "auto" by default, so an upgrade changes nothing until a switch is set
// (docs/design/feature-switches.md). What is in no feature here is always on:
// ALWAYS_ON lists it, and a kit test fails a part that is in neither, or twice.

// It imports no kit code, so the config can read its IDs and switch words; a feature moved into features/<id>/
// keeps its entry there, in feature.json, which is read from the folder.

import { existsSync, readdirSync, readFileSync } from "node:fs";

/**
 * Each switchable feature. `plugins` are the 1.x plugins that turned it on under
 * "auto", read only while a project still names them; `setting` does when that config value is set. `requires` names the
 * features it cannot work without.
 */
const INLINE = [
  {
    id: "review",
    summary: "The code review: wf scan and wf ledger, the code-review-ledger skill, the blind code-reviewer, the standards and language rubrics, and the reviewed gate.",
    requires: [],
    auto: { plugins: ["review"] },
    parts: { commands: ["scan", "ledger"], skills: ["code-review-ledger"], agents: ["code-reviewer"], docs: ["code-standards", "performance-standards", "data-standards", "languages/*", "data-engines/*"], gates: ["reviewed"], config: ["review"] },
  },
  {
    id: "testdata",
    summary: "Synthetic test data: wf testdata, the design-test-data skill, the blind test-data-designer, its docs, and the checksProven gate.",
    requires: [],
    auto: { plugins: ["testdata"] },
    parts: { commands: ["testdata"], skills: ["design-test-data"], agents: ["test-data-designer"], docs: ["test-data-process", "test-data-formats", "project-kinds"], gates: ["checksProven"], config: ["testdata"] },
  },
  {
    id: "design",
    summary: "Design frames: wf design and the design-frames skill.",
    requires: [],
    auto: { plugins: ["design"] },
    // design.base and design.browser serve always-on parts, so the design key stays with them until they move.
    parts: { commands: ["design"], skills: ["design-frames"], agents: [], docs: [], gates: [], config: [] },
  },
  {
    id: "screens",
    summary: "The screen check: wf screens, the screen-review skill, the blind screen-reader, and the screenGate gate.",
    requires: ["design", "app"],
    auto: { setting: "screens.scope" },
    parts: { commands: ["screens"], skills: ["screen-review"], agents: ["screen-reader"], docs: [], gates: ["screenGate"], config: ["screens"] },
  },
  {
    id: "app",
    summary: "The app driver: wf app, wf try, wf disk, and the app-testing, web-app-testing, and disk-check skills.",
    requires: [],
    auto: { plugins: ["stack-tauri-rust", "stack-web"] },
    parts: { commands: ["app", "try", "disk"], skills: ["app-testing", "web-app-testing", "disk-check"], agents: [], docs: [], gates: [], config: ["app", "disk"] },
  },
  {
    id: "e2e",
    summary: "End-to-end tests: the e2e-test skill and the blind e2e-tester.",
    requires: ["testdata", "app", "review"],
    auto: { plugins: ["e2e"] },
    parts: { commands: [], skills: ["e2e-test"], agents: ["e2e-tester"], docs: [], gates: [], config: ["e2e"] },
  },
  {
    id: "ask",
    summary: "Ask pages: wf ask, wf view, wf choose, the ask-page skill, and the modelMatches gate.",
    requires: [],
    auto: { plugins: ["core"] },
    parts: { commands: ["ask", "view", "choose"], skills: ["ask-page"], agents: [], docs: [], gates: ["modelMatches"], config: ["ask"] },
  },
  {
    id: "team",
    summary: "The team server: wf team, and ask pages and questions shared through it.",
    sends: "the team server",
    requires: ["ask"],
    auto: { setting: "teamServer.url" },
    parts: { commands: ["team"], skills: [], agents: [], docs: [], gates: [], config: ["teamServer"] },
  },
  {
    id: "board",
    summary: "The client's board: wf board, its sync workflow, board-feedback, and feedback-reader.",
    sends: "the board",
    requires: [],
    auto: { setting: "board.boardId" },
    parts: { commands: ["board"], skills: ["board-feedback"], agents: ["feedback-reader"], docs: [], gates: [], config: ["board"] },
  },
];

/** The order the features are listed and switched in, whether moved yet or not. */
const ORDER = ["review", "testdata", "design", "screens", "app", "e2e", "release", "ask", "team", "board"];

/** The entries of the features moved into features/<id>/, each from its feature.json. */
function movedEntries() {
  const top = new URL("../features/", import.meta.url);
  if (!existsSync(top)) return [];
  return readdirSync(top, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(new URL(`${entry.name}/feature.json`, top)))
    .map((entry) => JSON.parse(readFileSync(new URL(`${entry.name}/feature.json`, top), "utf8")));
}

/** Each switchable feature, in ORDER: an entry still inline above, or a moved one's; one in both, or in neither, is an error. */
export const FEATURES = (() => {
  const all = [...INLINE, ...movedEntries()];
  for (const id of new Set(all.map((feature) => feature.id))) if (all.filter((feature) => feature.id === id).length > 1) throw new Error(`the feature ${id} is both inline in lib/features.mjs and in features/${id}/feature.json`);
  const missing = ORDER.filter((id) => !all.some((feature) => feature.id === id));
  const unknown = all.filter((feature) => !ORDER.includes(feature.id)).map((feature) => feature.id);
  if (missing.length || unknown.length) throw new Error(`lib/features.mjs: ORDER and the features disagree: missing ${missing.join(", ") || "none"}, not listed ${unknown.join(", ") || "none"}`);
  return ORDER.map((id) => all.find((feature) => feature.id === id));
})();

/** The parts no switch turns off: the docs system, the tracks, the hooks, setup, and the guard's work. */
export const ALWAYS_ON = {
  commands: ["doc:find", "doc:facts", "doc:check", "roles", "ai:sync", "ai:check", "docs", "id", "github", "decision", "question", "signoffs", "ready", "done", "init", "doctor", "tools", "check", "hooks", "config", "features"],
  skills: ["commit", "pull-request", "handoff", "handoff-resume", "doc-find", "workflow-init", "workflow-doctor"],
  agents: [],
  docs: ["ai-tools", "asking", "branches", "build-order", "efficiency", "four-steps", "ids", "overview", "tools", "writing-docs", "root/AGENTS", "root/CLAUDE"],
  gates: ["onBranch", "quickPaths", "quickCheck", "fullCheck", "docCheck", "signoffs", "chunkNamed", "rowFound", "waitsDone", "contractCheck", "contractBreaking", "idClashes"],
  config: ["project", "team", "kind", "people", "roles", "scopes", "areas", "decisions", "docs", "stories", "buildOrder", "logs", "efficiency", "decisionTopics", "design", "github", "tracks", "check", "lanes", "branches", "commits", "ai", "hooks", "growth", "extensions", "features"],
};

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
 * as enabledPlugins in lib/setup/ai.mjs reads them: null when it names none, which loads them all.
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
  if (!state) return { code: 2, line: `${id} is no feature; the features are ${FEATURE_IDS.join(", ")}` };
  return state.on ? { code: 0, line: `${id} is on: ${state.why}` } : { code: 1, line: `${id} is off: ${state.why}. Skip this step; turn it on in features in .workflow/config.json, or on a page with npx wf features --ask | npx wf ask page -, to use it.` };
}

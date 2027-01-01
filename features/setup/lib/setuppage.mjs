// The settings page for a project that is not set up yet, which sets it up: the
// same pages (features/config/lib/settingspage.mjs), holding what a set-up would
// write, begun with what the repository shows; and its answers turned into those
// `wf init <answers.json>` takes, so there is one way a project is set up
// (docs/features/settings-page.md).

import { existsSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { FEATURES, PLUGIN } from "../../index.mjs";
import { RULES } from "../../ask/lib/rules.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { PERSONAL, projectReader, resolveConfig } from "../../config/lib/config.mjs";
import { lacksIn, recommendations } from "../../config/lib/recommend.mjs";
import { settingsSpec, stored, statesOf } from "../../config/lib/settingspage.mjs";
import { configFrom } from "./init.mjs";
import { fromDisk, ignored, KIT_DOCS, planDocs } from "../../docs/lib/sync/sync.mjs";
import { git } from "../../../shared/process.mjs";
import { landingBranch, survey } from "./survey.mjs";

/** The first heading of a README, without its marks; "" for none. A line in a block of code is no heading, though a shell's comment looks like one. */
const heading = (text) => {
  // A file from anywhere: a line is cut short before any pattern is tried on it.
  const line = text.replace(/^(```|~~~)[\s\S]*?^\1.*$/gm, "").split(/\r?\n/).find((each) => /^#[ \t]+\S/.test(each))?.slice(1, 2000)
    // Its badges go whole, and a link leaves its words.
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").trim().slice(0, 200) ?? "";
  return line.replace(/#{1,20}$/, "").trim().replace(/[*`]|!?\[|\]\([^)]*\)/g, "").replace(/(^|\s)_+(\S(?:.*?\S)?)_+(?=\s|$)/g, "$1$2").trim();
};
const quietGit = (root) => (args) => git(root, args, { quiet: true });

/** The project's name and where it was seen: its README's heading, package.json, or its folder. */
function nameOf(root, read) {
  const title = heading(read("README.md"));
  if (title && title.length <= 60) return { value: title, from: "From README.md" };
  try {
    const { name } = JSON.parse(read("package.json"));
    if (typeof name === "string" && name) return { value: name.replace(/^@[^/]+\//, ""), from: "From package.json" };
  } catch {
    // No package.json, or not JSON: the folder's name stands.
  }
  return { value: basename(root), from: "From the folder's name" };
}

/** The parts the product is made of, one to begin with, or one for each app of a monorepo. */
function areasOf(root) {
  let apps = [];
  try {
    apps = readdirSync(join(root, "apps"), { withFileTypes: true }).filter((entry) => entry.isDirectory() && /^[a-z][a-z0-9-]*$/.test(entry.name)).map((entry) => entry.name);
  } catch {
    // No apps folder.
  }
  const area = (id) => ({ id, prefix: RULES.derived({ derive: "prefix" }, id), docs: `docs/${id}` });
  const found = apps.map(area);
  const fits = found.length > 1 && found.length <= 8 && found.every(({ prefix }) => /^[A-Z]{2,5}$/.test(prefix)) && new Set(found.map(({ prefix }) => prefix)).size === found.length;
  return fits ? { value: found, from: "From the folders in apps/" } : { value: [area("app")], from: "An example name: change it, or add more parts" };
}

/** The one person there is at first, from the repository's git settings; one with no name when it says none, to be filled in. */
function personOf(root) {
  const said = (key) => git(root, ["config", key], { quiet: true }).trim();
  const [name, email] = [said("user.name"), said("user.email")];
  return name ? { value: [{ name, ...(email ? { email } : {}) }], from: "From your git settings" } : { value: [{}], from: "" };
}

/** The kit's docs a set-up writes over files of the project's own that are there: all of them, but for the agent files, which are copied first. */
function ownDocs(root) {
  const all = new Set(FEATURES.map(({ id }) => id));
  return [...planDocs(DEFAULTS, fromDisk(root), KIT_DOCS, all).docs.keys()].filter((file) => file.includes("/") && existsSync(join(root, file)));
}

/** Whether the repository has hooks of its own where git keeps them, beside git's samples. */
function ownHooks(root) {
  const folder = git(root, ["rev-parse", "--git-path", "hooks"], { quiet: true }).trim();
  try {
    return Boolean(folder) && readdirSync(resolve(root, folder)).some((file) => !file.endsWith(".sample"));
  } catch {
    return false;
  }
}
/** Whether package.json has a prepare script, which set-up adds to. */
function preparing(root) {
  try {
    return typeof JSON.parse(projectReader(root)("package.json")).scripts?.prepare === "string";
  } catch {
    return false;
  }
}

/** What setup does next, for the page's last step, a line each. */
function notesOf(root, found) {
  const branch = landingBranch(quietGit(root));
  const docs = ownDocs(root);
  const own = found.agentFiles.filter(({ handWritten }) => handWritten).map(({ file }) => file);
  const { runner, recommended: chain } = found.hooks;
  return [
    "The agent shows you every file it will write, and writes them only once you agree.",
    ...(own.length ? [`Your ${own.join(" and ")}, written by hand, ${own.length === 1 ? "is" : "are"} replaced by the kit's. A copy is kept in ${own.some((file) => ignored(root, file)) ? "docs/archive, or in .cache for a file git ignores" : "docs/archive"}: copy back any rules you still want.`] : []),
    ...(docs.length ? [`Overwritten, with no copy kept: ${docs.join(", ")}. If any of it is yours, save it under another name before you go on.`] : []),
    branch ? `Finished work goes into your ${branch} branch through pull requests. From now on, git refuses a commit made straight to it on this computer.` : "Your main branch was not found, so main is used. If yours has another name, tell the agent. From now on, git refuses a commit made straight to it on this computer.",
    `Checks run by themselves at each commit and push on this computer: the kit's git hooks are switched on.${chain ? ` Yours, found in ${runner}, are named under Git, so its pre-commit and pre-push still run.` : runner || ownHooks(root) ? ` ${runner ? `Yours, found in ${runner},` : "Those you have in .git/hooks"} stop running unless they are named under Git.` : ""}`,
    ...(existsSync(join(root, "package.json")) ? [`package.json gets the kit and its scripts.${preparing(root) ? " Your prepare script gets the kit's hook command added at its end; the rest stays." : " The rest of it stays."}`] : ["A small package.json is made, which holds the kit and its scripts."]),
    "Nothing is committed or pushed.",
  ];
}

/** What a project should check before anything else. */
const FIRST = ["project", "people", "areas", "kind", "ai.tools"];
/** The settings set-up writes from the others, so it writes them again when those change, unless the person set them too. */
const FOLLOWS = { scopes: "From the parts of the product", "stories.files": "From the parts of the product", "review.threatModel": "In the first part's docs folder", "review.hotPaths": "In the first part's docs folder", "tracks.check": "Runs the quick ones of your checks", "tracks.fullCheck": "Runs every one of your checks", "check.steps": "The one check every project starts with", team: "From how many people there are", "design.base": "The branch this repository's work lands on", "branches.protected": "The branch work lands on, and release branches", "board.branch": "The branch work lands on" };
const at = (value, path) => path.split(".").reduce((node, key) => node?.[key], value);

/** The page's spec for the project at `root`, with the values set-up would write, each with where it was seen. `asked` is the time, which makes each page another, and `open` what to open. */
export function setupSpec(root, asked = "", open = "") {
  const read = projectReader(root);
  const found = survey(root);
  const recommended = recommendations(root, DEFAULTS);
  // What was seen here is what the page starts with, and says; the rest of what is recommended is offered.
  const seen = Object.entries(recommended).filter(([, each]) => each.from);
  let config = {};
  const from = {};
  const take = (path, value, where) => { config = put(config, path.split("."), value); from[path] = where; };
  for (const [path, { value, from: where }] of seen) take(path, value, where);
  if (found.branches.recommended) take("branches.pattern", found.branches.recommended, "From this repository's branches");
  const tauri = quietGit(root)(["ls-files", "--cached", "--others", "--exclude-standard", "--", "*tauri.conf.json"]).trim();
  const app = Boolean(recommended["app.kind"] || tauri);
  const [name, people, areas] = [nameOf(root, read), personOf(root), areasOf(root)];
  const given = configFrom({ project: name.value, people: withRoles(people.value), areas: areas.value, plugins: pluginsFor((id) => app || !["app", "e2e"].includes(id)), ...baseOf(root), config });
  const full = resolveConfig(given);
  // One person alone holds every role, which the page does not ask; so it does not show them either.
  full.people = people.value;
  Object.assign(from, { project: name.from, people: people.from, areas: areas.from });
  for (const [path, words] of Object.entries(FOLLOWS)) if (!from[path] && !isDeepStrictEqual(at(full, path), at(DEFAULTS, path))) from[path] = words;
  if (!app) for (const id of ["app", "e2e"]) from[`features.${id}`] = "No app was found at the project's root.";
  return settingsSpec(full, statesOf(full, [PLUGIN]), {
    asked, open, found: from,
    // What is offered builds on what the page shows, such as the checks there are, never on the kit's defaults.
    recommended: Object.fromEntries(Object.entries(recommendations(root, full)).filter(([path]) => !seen.some(([had]) => had === path))),
    lacks: lacksIn(root), setup: { first: FIRST, notes: notesOf(root, found) },
  });
}

const withRoles = (people) => (people.length === 1 ? people.map((person) => ({ ...person, roles: [...DEFAULTS.roles] })) : people);
/** The parts of 1.x whose features are on, as `wf init` has always taken them. */
const pluginsFor = (isOn) => ["core", ...FEATURES.filter(({ id, auto }) => auto.plugins && isOn(id)).map(({ auto }) => auto.plugins[0])];
const baseOf = (root) => { const base = landingBranch(quietGit(root)); return base ? { base } : {}; };
/** A config with the value at a dotted path set. */
const put = (config, [key, ...rest], value) => ({ ...config, [key]: rest.length ? put(config[key] ?? {}, rest, value) : value });

/**
 * A page's answers as { answers, gaps }: those `wf init <answers.json>` takes, for the kit at `tag` and work that lands
 * on `base`, and what the page should not have sent, empty or wrong. What was seen in the repository is an answer too,
 * as the page showed it; what set-up makes from the others (FOLLOWS) is left to it, unless the person changed it. The
 * features on are named by the parts init has always asked by, and one whose own setting turns it on, such as the
 * board, by its switch where that setting is not enough.
 */
export function initAnswers(spec, sent, tag, base = "") {
  const state = JSON.parse(JSON.stringify(RULES.settingsState(spec.questions, sent)));
  const gaps = [...state.missing.map(({ id }) => `${id} must be filled in`), ...state.wrong.map(({ id, problem }) => `${id}: ${problem}`)];
  const fields = new Map(spec.questions.flatMap((q) => q.fields.map((field) => [field.id, field])));
  const changed = new Map(state.changes.filter(({ id }) => fields.has(id)).map(({ id, now }) => [id, now]));
  const value = (id) => (changed.has(id) ? changed.get(id) : fields.get(id)?.value);
  let config = {};
  for (const [id, field] of fields) {
    if (["project", "people", "areas"].includes(id) || (!changed.has(id) && (!field.found || Object.hasOwn(FOLLOWS, id)))) continue;
    const now = value(id);
    if (id === "decisions") {
      for (const { key, roles } of now || []) config = put(config, ["decisions", key], stored(`decisions.${key}`, roles));
    } else if (field.kind === "whole") config = put(config, field.keys, now);
    // Left to each person, it is in no config. Emptied, it is its default, or empty where that is a value, over what set-up would write.
    else if (!(PERSONAL.includes(id) && (now === "" || now === "person"))) config = put(config, id.split("."), stored(id, now === "" && !field.none && !field.nullable ? field.normal : now));
  }
  // As the page shows it, and never turned on unseen: where one person reviews, the page offers it beside the people.
  config = put(config, ["github", "adminBypass"], stored("github.adminBypass", value("github.adminBypass")));
  const branch = changed.has("design.base") ? String(changed.get("design.base")) : base;
  for (const feature of FEATURES.filter(({ auto }) => auto.setting)) {
    const auto = Boolean(value(feature.auto.setting));
    if (state.on[feature.id] !== auto) config = put(config, ["features", feature.id], state.on[feature.id] ? "on" : "off");
  }
  const people = stored("people", value("people") || [], { roles: value("roles") || DEFAULTS.roles });
  return {
    gaps,
    answers: {
      project: String(value("project") ?? "").trim(),
      people,
      areas: stored("areas", value("areas") || []),
      ...(changed.has("team") ? { team: changed.get("team") } : {}),
      plugins: pluginsFor((id) => state.on[id]),
      kit: { tag },
      ...(branch ? { base: branch } : {}),
      config,
    },
  };
}

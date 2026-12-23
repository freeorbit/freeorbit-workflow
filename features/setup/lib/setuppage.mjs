// `wf init --ask`: the settings page in three steps, to set a project up: who
// is on it and what it is made of, its features, and a check of it all, begun
// with what the repository shows; and `wf init --from <id> [--write]`, which
// turns the page's answers into those `wf init <answers.json>` takes, so there
// is one way a project is set up (docs/features/settings-page.md).

import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";

import { FEATURES, featureStates, PLUGIN } from "../../index.mjs";
import { RULES } from "../../ask/lib/rules.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { projectReader } from "../../config/lib/config.mjs";
import { recommendations } from "../../config/lib/recommend.mjs";
import { pageRows, stored } from "../../config/lib/settingspage.mjs";
import { fromDisk, ignored, KIT_DOCS, planDocs } from "../../docs/lib/sync/sync.mjs";
import { git } from "../../../shared/process.mjs";
import { landingBranch, survey } from "./survey.mjs";

/** The page's id: apart from the settings page's, which a project asks once it is set up. */
export const PAGE_ID = "setup";

const ROLES = [["owner", "Owner", "Decides what is built, and approves it"], ["designer", "Designer", "Decides how it looks"], ["developer", "Developer", "Builds it"], ["reviewer", "Reviewer", "Reviews the code"]];

/** The first heading of a README, without its marks; "" for none. A line in a block of code is no heading, though a shell's comment looks like one. */
const heading = (text) => /^#[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(text.replace(/^(```|~~~)[\s\S]*?^\1.*$/gm, ""))?.[1].replace(/[*`]|!?\[|\]\([^)]*\)/g, "").replace(/(^|\s)_+(\S(?:.*?\S)?)_+(?=\s|$)/g, "$1$2").trim() ?? "";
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

/** The first step's rows of the page: the people and the parts of the product, which only the person knows. */
function factRows(root) {
  const said = (key) => git(root, ["config", key], { quiet: true }).trim();
  const [name, email] = [said("user.name"), said("user.email")];
  return [
    {
      id: "people", text: "People", detail: "Who works on this. The agent asks each person about what their role decides; with two or more people, you pick the roles. Names and emails are saved in the repository, so in a public one anyone can read them; an email can be left out.", step: 1,
      fields: [{
        id: "people", label: "People", kind: "rows", must: "always", add: "Add a person", value: [], normal: [],
        ...(name ? { start: { value: [{ name, ...(email ? { email } : {}) }], from: "From your git settings" } } : { start: { value: [{}] } }),
        columns: [
          { id: "name", label: "Name", must: true, placeholder: "Ana Silva" },
          { id: "handle", label: "GitHub name", placeholder: "ana-silva", shape: "handle", unique: true },
          { id: "email", label: "Email", placeholder: "ana@example.com", shape: "email" },
          { id: "roles", label: "Roles", must: true, cover: true, options: ROLES.map(([id, label, why]) => ({ id, label, why })) },
        ],
      }],
    },
    {
      id: "areas", text: "Parts of the product", detail: "A part is one app or service, such as web or api. One is enough to start. Its prefix starts the ID of each of its stories, such as WEB in WEB-12, and its folder holds its plans.", step: 1,
      fields: [{
        id: "areas", label: "Parts", kind: "rows", must: "always", add: "Add a part", value: [], normal: [], start: areasOf(root),
        columns: [
          { id: "id", label: "Short name", must: true, unique: true, placeholder: "app", shape: "slug" },
          { id: "prefix", label: "Story prefix", must: true, unique: true, placeholder: "APP", derive: "prefix", shape: "prefix" },
          { id: "docs", label: "Docs folder", must: true, unique: true, placeholder: "docs/app", derive: "docs", shape: "docs" },
        ],
      }],
    },
  ];
}

/** The kit's docs a set-up writes over files of the project's own that are there: all of them, but for the agent files, which are copied first. */
function ownDocs(root) {
  const all = new Set(FEATURES.map(({ id }) => id));
  return [...planDocs(DEFAULTS, fromDisk(root), KIT_DOCS, all).docs.keys()].filter((file) => file.includes("/") && existsSync(join(root, file)));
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
    `The kit's git hooks are switched on. ${chain ? `Yours, found in ${runner}, are named under Git, so its pre-commit and pre-push still run.` : `${runner ? `Yours, found in ${runner},` : "Any of your own"} stop running unless they are named under Git.`}`,
    ...(existsSync(join(root, "package.json")) ? ["package.json gets the kit and its scripts. A prepare script of yours gets the kit's hook command added at its end; the rest stays."] : ["A small package.json is made, which holds the kit and its scripts."]),
    "Nothing is committed or pushed.",
    "Your build and test commands are not set here: the agent adds them with you later.",
  ];
}

/** The page's spec for the project at `root`, begun with what its files and history show. `asked` is the time, which makes each page another. */
export function setupSpec(root, asked = "") {
  const read = projectReader(root);
  const found = survey(root);
  const recommended = recommendations(root, DEFAULTS);
  // A set-up's settings start from the defaults; one with something seen here behind it starts as that, which the page says.
  const start = Object.fromEntries(Object.entries(recommended).filter(([, each]) => each.from).map(([path, { value, from }]) => [path, { value: typeof value === "boolean" ? String(value) : value, from }]));
  start.project = nameOf(root, read);
  if (found.branches.recommended) start["branches.pattern"] = { value: found.branches.recommended, from: "From this repository's branches" };
  const history = found.branches.looked > 0 || Boolean(found.hooks.recommended);
  const tauri = quietGit(root)(["ls-files", "--cached", "--others", "--exclude-standard", "--", "*tauri.conf.json"]).trim();
  const app = Boolean(recommended["app.kind"] || tauri);
  const later = { on: false, from: "No app was found at the project's root. Turn it on once there is one to start." };
  // A row with neither a switch nor a main setting is for later: a set-up asks little.
  const rows = pageRows(DEFAULTS, featureStates(DEFAULTS, [PLUGIN]), recommended).filter((row) => row.switch || row.fields.length).map((row) => ({
    ...row,
    // How the project is, and in a repository with a history how git is used there, are facts; the rest is chosen.
    ...(row.id === "project" || (row.id === "git" && history) ? { step: 1 } : {}),
    ...(row.switch && !app && ["app", "e2e"].includes(row.id) ? { switch: { ...row.switch, start: later } } : {}),
    // Who decides follows from how many people there are.
    fields: row.fields.filter(({ id }) => id !== "team").map((field) => ({ ...field, ...(start[field.id] ? { start: start[field.id] } : {}), ...(field.id === "project" ? { must: "always" } : {}) })),
  }));
  const first = rows.filter(({ step }) => step === 1);
  return {
    id: PAGE_ID,
    title: `Set up ${start.project.value}`,
    template: "settings",
    local: true,
    steps: true,
    off: ["changes"],
    asked,
    notes: notesOf(root, found),
    features: [...first.filter(({ id }) => id === "project"), ...factRows(root), ...first.filter(({ id }) => id !== "project"), ...rows.filter(({ step }) => step !== 1)],
  };
}

const trimmed = (row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === "string" ? value.trim() : value]).filter(([, value]) => value?.length));
/** A config with the value at a dotted path set. */
const put = (config, [key, ...rest], value) => ({ ...config, [key]: rest.length ? put(config[key] ?? {}, rest, value) : value });

/**
 * A page's answers as { answers, gaps }: those `wf init <answers.json>` takes, for the kit at `tag` and work that lands
 * on `base`, and what the page should not have sent, empty or wrong. The features on are named by the parts init has always asked by, and one
 * whose own setting turns it on, such as the board, by its switch where that setting is not enough.
 */
export function initAnswers(spec, sent, tag, base = "") {
  const state = JSON.parse(JSON.stringify(RULES.settingsState(spec.questions, sent)));
  const gaps = [...state.missing.map(({ id }) => `${id} must be filled in`), ...state.wrong.map(({ id, problem }) => `${id}: ${problem}`)];
  const value = (id) => state.changes.find((change) => change.id === id)?.now;
  let config = {};
  for (const { row, id, now } of state.changes) {
    const q = spec.questions.find((each) => each.id === row);
    if (q.switch?.id === id || ["project", "people", "areas"].includes(id)) continue;
    const field = q.fields.find((each) => each.id === id);
    // Empty is a field left empty, but a value like any other in what the agent proposed whole.
    if (field.kind === "whole") config = put(config, field.keys, now);
    else if (now !== "" || field.extra) config = put(config, id.split("."), stored(id, now));
  }
  for (const feature of FEATURES.filter(({ auto }) => auto.setting)) {
    const auto = Boolean(value(feature.auto.setting));
    if (state.on[feature.id] !== auto) config = put(config, ["features", feature.id], state.on[feature.id] ? "on" : "off");
  }
  const people = (value("people") ?? []).map(trimmed);
  return {
    gaps,
    answers: {
      project: String(value("project") ?? "").trim(),
      // One person alone holds every role, so none is named.
      people: people.length === 1 ? people.map(({ roles: _, ...person }) => ({ ...person, roles: ROLES.map(([role]) => role) })) : people,
      areas: (value("areas") ?? []).map(trimmed),
      plugins: ["core", ...FEATURES.filter(({ id, auto }) => auto.plugins && state.on[id]).map(({ auto }) => auto.plugins[0])],
      kit: { tag },
      ...(base ? { base } : {}),
      config,
    },
  };
}

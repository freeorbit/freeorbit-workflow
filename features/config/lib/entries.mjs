// The settings that hold a list of entries, or a map of a project's own names,
// as the settings page edits them: each entry a card with a field for every key
// the kit reads (features/config/test/settingsmap.test.mjs holds them to the code),
// read from the config and written back with what the page does not know kept.

import { isDeepStrictEqual } from "node:util";

import { RULES } from "../../ask/lib/rules.mjs";
import { KINDS as PROJECT_KINDS, LANGUAGES } from "./lists.mjs";

const text = (id, label, more = {}) => ({ id, label, ...more });
const lines = (id, label, more = {}) => ({ id, label, kind: "lines", ...more });
const flag = (id, label, more = {}) => ({ id, label, kind: "flag", ...more });
const number = (id, label, more = {}) => ({ id, label, kind: "number", ...more });
const named = (label, more = {}) => text("key", label, { must: true, unique: true, ...more });
const size = [number("width", "Width", { must: true, min: 1, placeholder: "1280" }), number("height", "Height", { must: true, min: 1, placeholder: "800" })];
const scan = { add: "Add a scan", columns: [text("name", "Name", { must: true, unique: true, placeholder: "gitleaks" }), text("run", "Command", { must: true, long: true, placeholder: "gitleaks dir . --report-path $SCAN/gitleaks.json", help: "It may use $SCAN, the folder its output goes in, and $FILES, a list of the files in scope." })] };

const { commandLine: asCommand } = RULES;
const fromCommand = (line) => [...RULES.commandWords(line)];
/** A part's plans by their short names, each left without one given the first of plan1, plan2, and so on that no other has. */
function namedPlans(plans) {
  const taken = new Set(plans.map(({ key }) => key));
  return plans.map(({ key, path }) => {
    let n = 1;
    while (!key && taken.has(`plan${n}`)) n += 1;
    taken.add(key ?? `plan${n}`);
    return [key ?? `plan${n}`, path];
  });
}
/** A typed word as a config would hold it: true, false, a number, or text. */
const asTyped = (word) => (word === "true" ? true : word === "false" ? false : word.trim() !== "" && Number.isFinite(Number(word)) && String(Number(word)) === word ? Number(word) : word);

const listed = (add, columns, more = {}) => ({ add, columns, read: (value) => value.map((entry) => ({ ...entry })), write: (rows) => rows, ...more });
const pairs = { read: (value) => value.map(([width, height]) => ({ width, height })), write: (rows) => rows.map(({ width, height }) => [width, height]) };
/** A map whose names are the entries' first field: `one` the key of the other, or none when a name holds a group of them. */
const mapped = (add, columns, one, more = {}) => ({
  add, columns,
  read: (value) => Object.entries(value).map(([key, held]) => (one ? { key, [one]: held } : { key, ...held })),
  write: (rows) => Object.fromEntries(rows.map(({ key, ...rest }) => [key, one ? rest[one] : rest])),
  ...more,
});

/** Each setting of entries, by path: what adding one says, its columns, and how the config's value becomes entries and back. */
export const ENTRIES = {
  areas: (config) => listed("Add a part", [
    text("id", "Short name", { must: true, unique: true, placeholder: "app", shape: "slug" }),
    text("prefix", "Story prefix", { must: true, unique: true, placeholder: "APP", derive: "prefix", shape: "prefix" }),
    text("docs", "Docs folder", { unique: true, placeholder: "docs/app", derive: "docs", shape: "docs" }),
    { id: "kind", label: "What kind it is", kind: "one", options: PROJECT_KINDS, placeholder: "The same as the project", help: "Only when this part is another kind than the rest, such as a data pipeline beside an app." },
    lines("code", "Folders its code is in", { rare: true, placeholder: "apps/web", help: "Used only to tell whose test data an older file means." }),
  ], { warn: config.areas?.length ? "Changing a part's short name, prefix, or docs folder does not move its files or rename its stories. The agent does that with you." : "" }),
  decisionTopics: () => listed("Add a subject", [text("id", "Subject", { must: true, unique: true, shape: "slug", placeholder: "stack" }), text("prefix", "Prefix of its decisions", { must: true, unique: true, shape: "prefix", placeholder: "ST" })]),
  "check.steps": () => listed("Add a check", [
    text("name", "Name", { must: true, unique: true, placeholder: "test" }),
    text("group", "Group, to run side by side on GitHub", { placeholder: "web" }),
    flag("slow", "Slow: only in the full check"),
    text("command", "Command", { must: true, long: true, placeholder: "npm test" }),
    lines("paths", "Run only when one of these files changed", { placeholder: "apps/web/**", help: "Leave empty to run it every time." }),
  ], { ordered: true }),
  "github.check.groups": () => mapped("Add a group", [
    named("Group", { shape: "slug", placeholder: "web", help: "The name its checks give as their group." }),
    number("timeout", "Minutes before it is stopped", { min: 1, max: 360, placeholder: "20" }),
    flag("aptCache", "Keep downloaded system packages"),
    { id: "cache", label: "Build caches to keep", help: "Cargo needs a Cargo.toml at the top of the project.", options: [{ id: "cargo", label: "Cargo, for Rust" }] },
    lines("apt", "System packages to install", { placeholder: "libwebkit2gtk-4.1-dev" }),
    lines("setup", "Commands that prepare the machine", { placeholder: "rustup component add clippy" }),
  ]),
  "github.labels": () => listed("Add a label", [text("name", "Name", { must: true, unique: true, placeholder: "data" }), text("color", "Color, six digits", { must: true, shape: "hex6", placeholder: "0e8a16" }), text("description", "What it is for", { placeholder: "Wrong or missing data" })]),
  ...Object.fromEntries(["every", "deps", "full", "structure", "perf"].map((when) => [`review.scans.${when}`, () => listed(scan.add, scan.columns)])),
  "review.languages": () => mapped("Add a language", [named("Language", { suggest: LANGUAGES, placeholder: "typescript", help: `The kit has rules for ${LANGUAGES.join(", ")}.` }), lines("globs", "Its files", { must: true, placeholder: "**/*.ts" })], "globs"),
  "testdata.categories": () => listed("Add a kind", [text("name", "Name", { must: true, unique: true, placeholder: "Data markers" }), text("use", "When to use it", { long: true, must: true })]),
  "testdata.commands": () => mapped("Add a command", [named("Step", { suggest: ["route", "stale", "covered", "index", "journeys", "e2e-files"], placeholder: "route", help: "route, stale, covered, index, journeys, and e2e-files are the kit's. Any other runs as wf testdata with its name." }), text("command", "Command", { must: true, long: true, placeholder: "node tools/testdata/run.mjs route" })], "command"),
  "testdata.limits.allow": () => mapped("Add one", [named("Story, rule, or group of screens", { placeholder: "APP-12" }), number("most", "The most unusual cases it may have", { must: true, min: 1 })], "most"),
  "release.commands": () => mapped("Add a command", [named("Step", { suggest: ["next", "check", "set", "verify"], placeholder: "check", help: "next, check, set, and verify are the kit's. Any other is a step of your own." }), text("command", "Command", { must: true, long: true, placeholder: "node tools/version.mjs check" })], "command"),
  "design.kinds": () => mapped("Add a kind", [named("Name", { shape: "slug", placeholder: "copy" }), text("color", "Color", { must: true, shape: "hex", placeholder: "#0ea5e9" }), text("word", "Word on the picture", { must: true, placeholder: "Wording" }), text("use", "When to use it", { must: true, long: true })]),
  "design.check.sizes": () => listed("Add a size", size, pairs),
  "app.web.sizes": () => mapped("Add a size", [named("Name", { shape: "slug", placeholder: "tablet" }), ...size], null, { read: (value) => Object.entries(value).map(([key, [width, height]]) => ({ key, width, height })), write: (rows) => Object.fromEntries(rows.map(({ key, width, height }) => [key, [width, height]])) }),
  "app.web.servers": () => listed("Add a server", [
    text("name", "Name", { must: true, unique: true, placeholder: "web" }), text("url", "Address to wait for", { placeholder: "http://localhost:3000" }), text("cwd", "Folder to start it in", { placeholder: "apps/web" }),
    text("command", "Command", { must: true, long: true, placeholder: "pnpm dev" }),
    lines("env", "Environment variables", { each: "setting", placeholder: "PORT=3000", help: "Saved in the repository, so never a password or a token." }),
  ], {
    ordered: true,
    read: (value) => value.map(({ command, env, ...rest }) => ({ ...rest, command: asCommand(command), ...(env ? { env: Object.entries(env).map(([name, each]) => `${name}=${each}`) } : {}) })),
    write: (rows) => rows.map(({ command, env, ...rest }) => ({ ...rest, command: fromCommand(command), ...(env ? { env: Object.fromEntries(env.map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)])) } : {}) })),
  }),
  "app.databases": () => mapped("Add a database", [named("Name", { placeholder: "main", help: "A name of * stands for any, for a desktop app." }), text("at", "Where it is", { must: true, long: true, placeholder: "postgres://localhost/acme", help: "A file in the app's data folder, or for a web app its address. Saved in the repository, so never a password." })], "at"),
  "e2e.evals": () => listed("Add a script", [text("script", "JavaScript", { must: true, unique: true, long: true, placeholder: "document.title" })], { read: (value) => value.map((script) => ({ script })), write: (rows) => rows.map(({ script }) => script), nullable: { unset: "No limit: the tester's instructions decide", set: "Only these" } }),
  "screens.stress": () => mapped("Add one", [named("Attribute", { placeholder: "appearance" }), text("value", "Value", { must: true, placeholder: "dark" })], "value", { read: (value) => Object.entries(value).map(([key, held]) => ({ key, value: String(held) })), write: (rows) => Object.fromEntries(rows.map(({ key, value }) => [key, asTyped(value)])) }),
  "docs.words": () => mapped("Add a word", [named("Word", { placeholder: "Ledger" }), text("means", "What it means here", { must: true, long: true })], "means"),
  "board.clients": () => mapped("Add a client", [named("Short name", { shape: "clientName", placeholder: "acme" }), lines("people", "Its people", { must: true, each: "client", unique: true, placeholder: "12345678", help: "A monday.com user ID, an email, or a whole domain such as @acme.com. An ID keeps an email out of the repository." })], "people"),
  "board.workItems.people": () => mapped("Add a person", [named("Name, as plans write it", { placeholder: "Ana" }), text("id", "monday.com user ID", { must: true, shape: "digits", placeholder: "12345678" })], "id", { read: (value) => Object.entries(value).map(([key, id]) => ({ key, id: String(id) })) }),
  "board.workItems.plans": (config) => listed("Add a plan", [
    { id: "area", label: "Part of the product", must: true, kind: "one", placeholder: "Pick one", live: { field: "areas", column: "id" }, options: (Array.isArray(config.areas) ? config.areas : []).filter((area) => typeof area?.id === "string").map(({ id }) => ({ id, label: id })) },
    text("key", "Short name, for a part with several", { shape: "slug", unique: true, within: "area", placeholder: "move" }), text("path", "The plan", { must: true, unique: true, long: true, placeholder: "docs/app/plans/move.md" }),
  ], {
    read: (value) => Object.entries(value).flatMap(([area, held]) => (typeof held === "string" ? [{ area, path: held }] : Object.entries(held).map(([key, path]) => ({ area, key, path })))),
    write: (rows) => Object.fromEntries([...new Set(rows.map(({ area }) => area))].map((area) => { const mine = rows.filter((row) => row.area === area); return [area, mine.length === 1 && !mine[0].key ? mine[0].path : Object.fromEntries(namedPlans(mine))]; })),
  }),
};

/** The entries of a config's value, or null where the page's fields cannot give back what is there, which is then left for the agent to change. */
export function toRows(path, value, config) {
  const how = ENTRIES[path]?.(config);
  if (!how || value == null) return how && value === null ? "" : null;
  try {
    const rows = how.read(value);
    const back = how.write(JSON.parse(JSON.stringify(rows)));
    // A number for a text is the one thing that may come back another kind: it is kept as it was while its entry is.
    return isDeepStrictEqual(JSON.parse(JSON.stringify(back)), value) || path === "board.workItems.people" ? rows : null;
  } catch {
    return null;
  }
}

const trimmed = (row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === "string" ? value.trim() : value]).filter(([, value]) => value !== "" && value != null && !(Array.isArray(value) && !value.length)));
/** A page's entries as the config holds them, each one left alone just as it was; null for a list with no limit set. */
export function fromRows(path, rows, was, config) {
  const how = ENTRIES[path](config);
  if (rows === "" || rows == null) return null;
  const before = was == null ? [] : how.read(was);
  const same = (row) => before.findIndex((each) => isDeepStrictEqual(each, row));
  const next = rows.map((row) => (same(row) < 0 ? trimmed(row) : row));
  const made = how.write(next);
  // Only where an entry is named by the map's own key: a plan is named by its part, which may hold several.
  if (Array.isArray(made) || was == null || Array.isArray(was) || how.columns[0].id !== "key") return made;
  return Object.fromEntries(Object.entries(made).map(([key, value]) => [key, rows.some((row) => row.key === key && same(row) >= 0) && Object.hasOwn(was, key) ? was[key] : value]));
}

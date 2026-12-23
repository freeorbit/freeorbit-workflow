// What kind of value each setting takes: text, a number, true or false, a list
// of one of them, or a group. Most are read off the kit's default; the table
// here says it for a default that does not, such as null or an empty list, and
// for the maps a project fills with its own names. `wf config set` reads a
// typed word by it, and a config whose value is another kind is told so.

import { DEFAULTS } from "./defaults.mjs";

/**
 * A shape is kinds with | between them: text, number, boolean, null, object, or a list of one kind, such as list:text.
 * These are the settings whose default does not show theirs, as an empty list or null does not.
 */
const SHAPES = {
  people: "list:object",
  areas: "list:object",
  decisionTopics: "list:object",
  "docs.synced": "list:text|null",
  "testdata.categories": "list:object",
  "review.scans.every": "list:object",
  "review.scans.deps": "list:object",
  "review.scans.full": "list:object",
  "review.scans.structure": "list:object",
  "review.scans.perf": "list:object",
  "design.size": "list:number",
  "design.check.sizes": "list:list",
  "app.web.servers": "list:object",
  "app.web.size": "list:number|null",
  "e2e.evals": "list:text|null",
  "github.labels": "list:object",
  "check.steps": "list:object",
};

/** The maps a project fills with its own names, each with the shape of what a name holds. */
export const MAPS = {
  decisions: "text|list:text",
  "docs.words": "text",
  "testdata.commands": "text",
  "testdata.limits.allow": "number",
  "design.kinds": "object",
  "app.databases": "text",
  "review.languages": "list:text",
  "github.check.groups": "object",
  "app.web.sizes": "list:number",
  "screens.stress": "text|number|boolean",
  "release.commands": "text",
  "board.workItems.plans": "text|object",
  "board.workItems.people": "text|number",
  "board.clients": "list:text",
};

/** The fields of a list's entries that the kit's own checks read, so a wrong one is named here and does not stop them. */
const FIELDS = {
  people: { name: "text|null", handle: "text|null", email: "text|null", roles: "list:text|null" },
  areas: { id: "text|null", prefix: "text|null", docs: "text|null", kind: "text|null" },
};

const kindOf = (value) => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "list";
  return typeof value === "string" ? "text" : typeof value;
};

/** A setting's shape: the table's, or its default's kind, a filled or empty list being one of text. */
export function shapeOf(path) {
  if (Object.hasOwn(SHAPES, path)) return SHAPES[path];
  const kind = kindOf(path.split(".").reduce((node, key) => node[key], DEFAULTS));
  return kind === "list" ? "list:text" : kind;
}

const ONE = { text: "text", number: "a number", boolean: "true or false", null: "null", object: "a group of settings, { ... }", list: "a list" };
const MANY = { text: "text", number: "numbers", object: "{ ... } entries", list: "lists" };

/** A shape in words, such as "a list of text, or null". */
export const shapeWords = (shape) => shape.split("|").map((each) => (each.startsWith("list:") ? `a list of ${MANY[each.slice(5)]}` : ONE[each])).join(", or ");

/** How to write a value of a shape on the command line, for a word that is none. */
export const shapeExample = (shape) => {
  const lists = { text: '["a", "b"]', number: "[1280, 800]", object: '[{ "name": "..." }]', list: "[[1280, 800]]" };
  const list = shape.split("|").find((each) => each.startsWith("list:"));
  if (list) return `, written as JSON, such as '${lists[list.slice(5)]}'`;
  return shape.includes("object") ? `, written as JSON, such as '{ "key": "value" }'` : "";
};

/** Whether a value is of a shape. */
export function fits(value, shape) {
  const kind = kindOf(value);
  return shape.split("|").some((each) => (each.startsWith("list:") ? kind === "list" && value.every((item) => kindOf(item) === each.slice(5)) : kind === each));
}

/** What is wrong with a value for a shape, never the value itself: a list may hold a person's email, and this goes in a CI log. */
function misfit(value, shape) {
  const list = shape.split("|").find((each) => each.startsWith("list:"));
  if (Array.isArray(value) && list) {
    const at = value.findIndex((item) => kindOf(item) !== list.slice(5));
    return `${shapeWords(shape)}; entry ${at} (counted from 0) is ${ONE[kindOf(value[at])]}`;
  }
  return `${shapeWords(shape)}, not ${ONE[kindOf(value)]}`;
}

/**
 * Each value of a project's config that is another kind than its setting takes, as { path, text }: `path` is its keys,
 * so a check that reads the value can leave it out. A key the kit does not know is not judged here (unknownKeys).
 */
export function typeProblems(given, known = DEFAULTS, path = []) {
  if (kindOf(given) !== "object") return [{ path, text: `${path.join(".") || "the config"} is ${misfit(given, "object")}` }];
  return Object.entries(given).flatMap(([key, value]) => {
    if (!Object.hasOwn(known, key)) return [];
    const at = [...path, key];
    const name = at.join(".");
    const wrong = (keys, each, shape) => (fits(each, shape) ? [] : [{ path: keys, text: `${keys.join(".")} is ${misfit(each, shape)}` }]);
    if (Object.hasOwn(MAPS, name)) {
      if (kindOf(value) !== "object") return wrong(at, value, "object");
      return Object.entries(value).flatMap(([own, each]) => wrong([...at, own], each, MAPS[name]));
    }
    if (kindOf(known[key]) === "object") return typeProblems(value, known[key], at);
    const found = wrong(at, value, shapeOf(name));
    return found.length || !Object.hasOwn(FIELDS, name) ? found : fieldProblems(name, value);
  });
}

/** The entries of a list whose fields, as FIELDS names them, are another kind; the whole setting is what a check leaves out. */
function fieldProblems(name, entries) {
  return entries.flatMap((entry, at) =>
    Object.entries(FIELDS[name]).filter(([field, shape]) => entry[field] !== undefined && !fits(entry[field], shape)).map(([field, shape]) => ({ path: [name], text: `${name}: entry ${at} (counted from 0) has ${field} that is not ${shapeWords(shape.replace("|null", ""))}` })),
  );
}

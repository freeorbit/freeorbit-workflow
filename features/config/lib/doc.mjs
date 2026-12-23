// The config's schema and its reference doc, both made from the defaults, the
// reasons, and the one-line descriptions in descriptions.mjs. `wf docs sync` writes
// them; doc:check fails when either is out of step with the kit.
//
//   .workflow/config.schema.json   an editor shows each key's meaning, default, and reason
//   docs/workflow/config.md        the same, as a doc to read

import { CHOICES, OPEN, RETIRED } from "./config.mjs";
import { DEFAULTS, REASONS } from "./defaults.mjs";
import { DESCRIPTIONS } from "./descriptions.mjs";
import { shapeOf } from "./types.mjs";
import { pretty } from "../../../shared/jsonedit.mjs";

export const SCHEMA_FILE = ".workflow/config.schema.json";
export const SCHEMA_LINK = "./config.schema.json";

const at = (path) => path.split(".").reduce((node, part) => node?.[part], DEFAULTS);
const show = (value) => JSON.stringify(value);

/** A setting's words and what each means, as one line, or "" when it takes any value; for a list, the words its entries take. */
const choicesLine = (path) => (CHOICES[path] ? `${Array.isArray(at(path)) ? "Any of" : "One of"}: ${Object.entries(CHOICES[path]).map(([word, meaning]) => `"${word}" ${meaning}`).join("; ")}.` : "");

/** The text an editor shows on hover: what the setting does, its choices, its default, and why. */
export function hover(path) {
  const parts = [DESCRIPTIONS[path], choicesLine(path), `Default: ${show(at(path))}.`].filter(Boolean);
  if (REASONS[path]) parts.push(`Why: ${REASONS[path]}`);
  return parts.join(" ");
}

const JSON_TYPES = { text: "string", number: "number", boolean: "boolean", null: "null", object: "object", list: "array" };

/** A setting's type for the schema, from its shape in types.mjs, with the words it takes, or its entries take, as an enum. */
function typeOf(path) {
  const kinds = shapeOf(path).split("|");
  const words = CHOICES[path] ? { enum: Object.keys(CHOICES[path]) } : {};
  const types = kinds.map((kind) => JSON_TYPES[kind.split(":")[0]]);
  const list = kinds.find((kind) => kind.startsWith("list:"));
  return { type: types.length > 1 ? types : types[0], ...(list ? { items: { type: JSON_TYPES[list.slice(5)], ...words } } : words) };
}

function node(value, path) {
  const schema = { ...typeOf(path), description: hover(path), default: value };
  if (value && typeof value === "object" && !Array.isArray(value)) {
    if (OPEN.has(path)) {
      schema.additionalProperties = true;
    } else {
      schema.properties = Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, node(inner, `${path}.${key}`)]));
      schema.additionalProperties = false;
    }
  }
  return schema;
}

/** The JSON Schema for .workflow/config.json. */
export function configSchema() {
  const schema = {
    $schema: "http://json-schema.org/draft-07/schema#",
    title: "Workflow kit settings",
    description: "The project's .workflow/config.json. Every key is optional: one left out takes the kit's default. Written by wf docs sync; change the kit, not this file.",
    type: "object",
    properties: { $schema: { type: "string" }, ...Object.fromEntries(Object.entries(DEFAULTS).map(([key, value]) => [key, node(value, key)])) },
    additionalProperties: false,
  };
  // A key a kit version took out still loads and does nothing, so an editor shows it as retired, not as an error.
  for (const path of RETIRED) {
    const parts = path.split(".");
    const parent = parts.slice(0, -1).reduce((at, part) => at?.properties?.[part], schema);
    if (parent?.properties) parent.properties[parts.at(-1)] = { deprecated: true, description: "Retired: the kit no longer reads it, so it does nothing; take it out when convenient." };
  }
  return schema;
}

/** A heading's anchor, as GitHub makes it. */
const anchor = (text) => text.toLowerCase().replace(/[^a-z0-9 _-]/g, "").replace(/ /g, "-");

/** Text as comment lines at an indent, wrapped near 100 characters, the first after `lead`. */
function comment(text, indent, lead = "") {
  const width = Math.max(40, 100 - indent.length - 3);
  const out = [];
  let line = lead;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && `${line} ${word}`.length > width) {
      out.push(line);
      line = lead ? " ".repeat(lead.length) : "";
      line = line ? `${line}${word}` : word;
    } else line = line ? (line.endsWith(" ") ? `${line}${word}` : `${line} ${word}`) : word;
  }
  if (line.trim()) out.push(line);
  return out.map((each) => `${indent}// ${each}`);
}

/**
 * The reference doc: a contents list, then one section per top-level group,
 * each its defaults as JSON with comments: what each setting does, the words
 * it takes, and why the default is what it is. It reads as the file a
 * project writes, so a developer copies the part they change.
 */
export function configDoc() {
  const isGroup = (path) => {
    const value = at(path);
    return Boolean(value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length && !OPEN.has(path));
  };
  const PLAIN = "The project and its team";
  const tops = Object.keys(DEFAULTS).filter(isGroup);
  const lines = [
    "# Settings",
    "",
    "Every setting in `.workflow/config.json`, with its default, as JSON with comments: what each does, and why the default is what it is. A setting left out takes its default, so a project writes only what differs, such as:",
    "",
    "```json",
    '{ "screens": { "runs": { "build": { "show": "screen" } } } }',
    "```",
    "",
    "- **See your values:** `npx wf config` prints them all, and `npx wf config <key>` one, by its dotted path.",
    "- **Change one:** `npx wf config set <key> <value>` checks it and shows what would change, and with `--write` writes it and brings the kit's files in step. `npx wf config unset <key>` goes back to the default.",
    "- **In your editor:** the same text shows on hover, from `.workflow/config.schema.json`.",
    "- **Do not edit this file:** `npx wf docs sync` writes it from the kit. The real file takes no comments.",
    "",
    "## Contents",
    "",
    `- [${PLAIN}](#${anchor(PLAIN)}): the settings at the top of the file.`,
    ...tops.map((top) => `- [${top}](#${anchor(top)}): ${DESCRIPTIONS[top]}`),
  ];
  /** One setting or group as commented JSON lines at an indent; `last` leaves off the comma. */
  const entry = (path, indent, last) => {
    const key = JSON.stringify(path.split(".").pop());
    const out = [];
    // A section's own line is its heading's paragraph, so its block does not say it again.
    if (DESCRIPTIONS[path] && !tops.includes(path)) out.push(...comment(DESCRIPTIONS[path], indent));
    for (const [word, meaning] of Object.entries(CHOICES[path] ?? {})) out.push(...comment(meaning, indent, `  "${word}": `));
    if (REASONS[path]) out.push(...comment(REASONS[path], indent, "Why: "));
    const comma = last ? "" : ",";
    if (isGroup(path)) {
      const keys = Object.keys(at(path));
      out.push(`${indent}${key}: {`);
      keys.forEach((inner, i) => {
        if (i) out.push("");
        out.push(...entry(`${path}.${inner}`, `${indent}  `, i === keys.length - 1));
      });
      out.push(`${indent}}${comma}`);
    } else {
      const value = pretty(at(path), indent).split("\n");
      value[0] = `${indent}${key}: ${value[0]}`;
      value[value.length - 1] += comma;
      out.push(...value);
    }
    return out;
  };
  const block = (paths) => {
    const out = ["```jsonc"];
    paths.forEach((path, i) => {
      if (i) out.push("");
      out.push(...entry(path, "", i === paths.length - 1));
    });
    out.push("```");
    return out;
  };
  lines.push("", `## ${PLAIN}`, "", ...block(Object.keys(DEFAULTS).filter((key) => !isGroup(key))));
  for (const top of tops) lines.push("", `## ${top}`, "", DESCRIPTIONS[top], "", ...block([top]));
  return `${lines.join("\n")}\n`;
}

import assert from "node:assert/strict";
import { test } from "node:test";

import { OPEN } from "../lib/config.mjs";
import { configDoc, configSchema, hover } from "../lib/doc.mjs";
import { DEFAULTS, REASONS } from "../lib/defaults.mjs";
import { DESCRIPTIONS, settingPaths } from "../lib/descriptions.mjs";

test("every setting has a description, and every description names a setting", () => {
  const paths = settingPaths(DEFAULTS, OPEN);
  const missing = paths.filter((path) => !DESCRIPTIONS[path]);
  assert.deepEqual(missing, [], `add a line to features/config/lib/descriptions.mjs for: ${missing.join(", ")}`);
  const stray = Object.keys(DESCRIPTIONS).filter((path) => !paths.includes(path));
  assert.deepEqual(stray, [], `features/config/lib/descriptions.mjs describes settings the defaults do not have: ${stray.join(", ")}`);
  const loose = Object.keys(REASONS).filter((path) => !paths.includes(path));
  assert.deepEqual(loose, [], `REASONS names settings the defaults do not have: ${loose.join(", ")}`);
});

test("the schema closes every group but the open maps, and carries the meaning, default, and reason", () => {
  const schema = configSchema();
  assert.equal(schema.additionalProperties, false);
  assert.equal(schema.properties.design.additionalProperties, false);
  assert.equal(schema.properties.design.properties.kinds.additionalProperties, true);
  assert.equal(schema.properties.decisions.additionalProperties, true);
  assert.deepEqual(schema.properties.design.properties.size.default, [1280, 800]);
  assert.match(schema.properties.design.properties.size.description, /exported at.*Default: \[1280,800\]\. Why: /);
  assert.ok(schema.properties.$schema);
  // A default of null or [] says no type, so the shape does; a list's words are its entries'.
  assert.deepEqual(schema.properties.app.properties.web.properties.size.type, ["array", "null"]);
  assert.deepEqual(schema.properties.check.properties.steps.items, { type: "object" });
  assert.deepEqual(schema.properties.ai.properties.tools.items, { type: "string", enum: ["claude", "opencode", "codex"] });
  assert.match(hover("ai.tools"), / Any of: "claude" Claude Code; /);
  assert.match(hover("team"), /^Whether one person holds every role.*One of: "solo" one person holds every role.*Default: "solo"\./);
});

test("the reference doc gives each section's defaults as JSON with comments", () => {
  const doc = configDoc();
  for (const path of settingPaths(DEFAULTS, OPEN)) {
    // Each setting is its key in its section's block, after its description as a comment.
    const top = path.split(".")[0];
    const own = doc.split(`\n## ${top}\n`)[1]?.split("\n## ")[0];
    const section = own ?? doc.split("\n## The project and its team\n")[1].split("\n## ")[0];
    assert.ok(section?.includes(`"${path.split(".").pop()}": `), path);
  }
  // Without the comments, each section's block is the JSON a project writes.
  for (const [, body] of doc.matchAll(/```jsonc\n([\s\S]*?)\n```/g)) {
    const json = body.split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
    assert.doesNotThrow(() => JSON.parse(`{${json}}`), json.slice(0, 80));
  }
  const screens = doc.split("\n## screens\n")[1].split("\n## ")[0];
  assert.match(screens, /\n {6}\/\/   "screen": one app, on the person's screen, to watch\n/);
  assert.match(screens, /\n {6}"show": "auto",\n/);
});

/** Enough of JSON Schema for the kit's: type, properties, and additionalProperties. Returns the paths that fail. */
function invalid(schema, value, path = "") {
  const kind = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  if (schema.type && ![schema.type].flat().includes(kind)) return [`${path || "(root)"}: ${kind}, not ${schema.type}`];
  if (kind !== "object") return [];
  return Object.entries(value).flatMap(([key, inner]) => {
    const child = schema.properties?.[key];
    if (!child) return schema.additionalProperties === false ? [`${path}${path ? "." : ""}${key}: not allowed`] : [];
    return invalid(child, inner, `${path}${path ? "." : ""}${key}`);
  });
}

test("the kit's defaults and real configs pass the schema, and an empty default is always an open map", async () => {
  const schema = configSchema();
  assert.deepEqual(invalid(schema, DEFAULTS), []);
  const { configFrom } = await import("../../setup/lib/init.mjs");
  const atlas = configFrom({
    project: "Atlas NX", team: "team",
    people: [{ name: "Ana", handle: "ana", email: "ana@example.com", roles: ["owner", "designer", "developer", "reviewer"] }],
    areas: [{ id: "app", prefix: "APP", docs: "docs/app" }],
    plugins: ["core"], kit: { tag: "v9.9.9" },
    config: { design: { source: "png", size: [1440, 960], kinds: { idea: { color: "#00f", word: "idea", use: "a new idea" } } }, app: { kind: "web", web: { url: "http://x/", sizes: { phone: [360, 780] } }, databases: { main: "postgresql://x" } }, decisions: { custom: "owner" } },
  });
  assert.deepEqual(invalid(schema, atlas), []);
  assert.deepEqual(invalid(schema, { design: { sise: [1, 2] } }), ["design.sise: not allowed"]);
  const { unknownKeys } = await import("../lib/config.mjs");
  assert.deepEqual(unknownKeys({ $schema: "./config.schema.json", design: { $schema: "x" } }), ["design.$schema"]);
  const empty = [];
  const walk = (node, prefix) => {
    for (const [key, value] of Object.entries(node)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (value && typeof value === "object" && !Array.isArray(value)) {
        if (!Object.keys(value).length && !OPEN.has(path)) empty.push(path);
        walk(value, path);
      }
    }
  };
  walk(DEFAULTS, "");
  assert.deepEqual(empty, [], "an empty {} default would reject every key; add it to OPEN in features/config/lib/config.mjs");
});

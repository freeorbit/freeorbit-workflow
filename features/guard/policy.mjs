// The blind agents' policies, for the guard: each agent's from its feature's guard.json, with the project's config
// values put in where the policy names them. It uses nothing but Node's standard library, as the guard does.

import { existsSync, readdirSync, readFileSync } from "node:fs";

/** Hosts the code reviewer may fetch when the config names none: advisory and official sources only. */
export const WEB_DOMAINS = [
  "osv.dev",
  "github.com",
  "nvd.nist.gov",
  "rustsec.org",
  "crates.io",
  "docs.rs",
  "npmjs.com",
  "www.npmjs.com",
  "registry.npmjs.org",
  "pypi.org",
];

/**
 * The product plan, as globs from the project root: the stories, the flows, the frames and their pictures, the
 * test-data specs, and research notes, from the config with the kit's defaults where it sets none.
 */
function planFiles(config, docs) {
  const design = config.design ?? {};
  return [
    ...(config.stories?.files ?? ["docs/app/user-stories.md", "docs/plugins/*/user-stories.md"]),
    "**/user-stories.md", "**/user-flows.md",
    ...docs(["test-data/**"]),
    `${design.frames ?? "docs/design/frames"}/**`,
    `${design.review ?? "docs/design/review"}/**`,
    "docs/research/**",
    // The evidence page has the stories' lines in it; .cache itself, so no search of it reaches the page.
    ".cache", ".cache/evidence", ".cache/evidence/**",
  ];
}

/** Where each feature's guard.json is: the kit's features/ folder, beside this one. */
const FEATURES_DIR = new URL("../", import.meta.url);

/** The keys a policy may have: what it reads, leaves out, and searches, whether it runs commands or fetches, and its tools. */
const POLICY_KEYS = new Set(["read", "notRead", "search", "bash", "web", "tools"]);

/** A dotted key's value in the config, or undefined. */
const valueAt = (config, key) => key.split(".").reduce((value, part) => (value && typeof value === "object" ? value[part] : undefined), config);

/**
 * A policy's globs with the config's values put in. `{areas}/<path>` is that path in each area's docs folder;
 * `{config <key>}` is the list of paths the config holds there, or none; `{config <key> or <default>}<rest>` puts the
 * config's string, or the default, before the rest; `{plan}` is the product plan's files. Any other entry is a glob as
 * written, with no braces: the guard matches braces as they are, so {a,b} in a deny list would deny nothing. Throws on
 * any other brace, or a config value of the wrong kind.
 */
function expand(list, config, docs, where) {
  if (!Array.isArray(list) || list.some((item) => typeof item !== "string")) throw new Error(`${where} is not a list of globs`);
  return list.flatMap((item) => {
    if (item === "{plan}") return planFiles(config, docs);
    if (item.startsWith("{areas}/")) return docs([item.slice("{areas}/".length)]);
    const whole = /^\{config ([\w.]+)\}$/.exec(item);
    if (whole) {
      const value = valueAt(config, whole[1]);
      if (value === undefined) return [];
      if (!Array.isArray(value) || value.some((path) => typeof path !== "string")) throw new Error(`.workflow/config.json: ${whole[1]} is not a list of paths`);
      return value;
    }
    const inPath = /^\{config ([\w.]+) or ([^{}]+)\}(.*)$/.exec(item);
    if (inPath) {
      const value = valueAt(config, inPath[1]) ?? inPath[2];
      if (typeof value !== "string") throw new Error(`.workflow/config.json: ${inPath[1]} is not a path`);
      return [`${value}${inPath[3]}`];
    }
    if (/[{}]/.test(item)) throw new Error(`${where}: ${item} is no placeholder the guard knows, and a policy's globs hold no braces`);
    return [item];
  });
}

/** A list of host names, each a non-empty string; an empty one would match any host that ends in a dot. */
const hostList = (value) => Array.isArray(value) && value.every((host) => typeof host === "string" && host.trim() !== "");

/** The hosts a policy may fetch: none, any, its own list, or `{config <key> or WEB_DOMAINS}`, the config's list when it names one, else the kit's WEB_DOMAINS. */
function webOf(web, config, where) {
  if (web === false || web === "any") return web;
  if (hostList(web) && web.length) return web;
  const named = typeof web === "string" ? /^\{config ([\w.]+) or WEB_DOMAINS\}$/.exec(web) : null;
  if (!named) throw new Error(`${where}: web is false, "any", a list of hosts, or {config <key> or WEB_DOMAINS}`);
  const value = valueAt(config, named[1]);
  if (value === undefined || (Array.isArray(value) && !value.length)) return WEB_DOMAINS;
  if (!hostList(value)) throw new Error(`.workflow/config.json: ${named[1]} is not a list of host names`);
  return value;
}

/**
 * The guarded agent's policy, from the one features/<id>/guard.json that names it, with the config's values put in.
 * Throws when no file names it, two do, or the policy is not one the guard can apply, so the call is blocked.
 */
export function policyFor(name, config, featuresDir = FEATURES_DIR) {
  const found = [];
  for (const entry of readdirSync(featuresDir, { withFileTypes: true })) {
    const file = new URL(`${entry.name}/guard.json`, featuresDir);
    if (!entry.isDirectory() || !existsSync(file)) continue;
    let policies;
    try {
      policies = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      throw new Error(`features/${entry.name}/guard.json is not valid JSON (${error.message}); update or reinstall the wf plugin`, { cause: error });
    }
    if (Object.hasOwn(policies, name)) found.push([`features/${entry.name}/guard.json`, policies[name]]);
  }
  if (found.length !== 1) throw new Error(found.length ? `${name} has a policy in more than one guard.json: ${found.map(([where]) => where).join(", ")}; update or reinstall the wf plugin` : `${name} has no policy in any feature's guard.json; update or reinstall the wf plugin`);
  const [where, raw] = found[0];
  const at = `${where}'s ${name}`;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${at} is not a policy`);
  const stray = Object.keys(raw).find((key) => !POLICY_KEYS.has(key));
  if (stray) throw new Error(`${at} has ${stray}, which no policy has`);
  if (raw.bash !== false && raw.bash !== "e2e") throw new Error(`${at}: bash is false or "e2e"`);
  if (raw.tools !== undefined && (!Array.isArray(raw.tools) || raw.tools.some((tool) => typeof tool !== "string"))) throw new Error(`${at}: tools is a list of tool names`);
  const areas = (config.areas ?? []).filter((area) => area.docs);
  const docs = (names) => areas.flatMap((area) => names.map((path) => `${area.docs}/${path}`));
  return {
    read: expand(raw.read, config, docs, `${at}'s read`),
    ...(raw.notRead === undefined ? {} : { notRead: expand(raw.notRead, config, docs, `${at}'s notRead`) }),
    search: expand(raw.search, config, docs, `${at}'s search`),
    bash: raw.bash,
    web: webOf(raw.web, config, at),
    ...(raw.tools === undefined ? {} : { tools: raw.tools }),
  };
}

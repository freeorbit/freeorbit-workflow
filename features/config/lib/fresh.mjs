// The settings that are new to a project after it upgrades the kit: which
// version each setting arrived in (since.json, which dev/since.mjs writes), the
// line `wf docs sync` says when the schema it replaces lacks some, and `wf
// config new`, which says what each does. The settings page marks them with
// `wf config --ask --new <version>`.

import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

import { ownerOf } from "../../index.mjs";
import { plainProof, specHolds } from "../../proof/lib/rule.mjs";
import { git } from "../../../shared/process.mjs";
import { loadConfig, OPEN, projectReader } from "./config.mjs";
import { DEFAULTS } from "./defaults.mjs";
import { settingPaths } from "./descriptions.mjs";
import { wordsOf } from "./settingspage.mjs";
import { featuresOn } from "./switches.mjs";
import { at } from "./write.mjs";

/** The settings that hold a value, never a group of others. */
export const leaves = (defaults = DEFAULTS, open = OPEN) => {
  const all = settingPaths(defaults, open);
  const groups = new Set(all.map((path) => path.split(".").slice(0, -1).join(".")));
  return all.filter((path) => !groups.has(path));
};

/** The settings each version brought, by version, such as { "2.26.0": ["board.clients"] }. */
export const ARRIVED = JSON.parse(readFileSync(new URL("./since.json", import.meta.url), "utf8"));
const since = new Map(Object.entries(ARRIVED).flatMap(([version, paths]) => paths.map((path) => [path, version])));

const VERSION = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;
/** A version as it is written in since.json, or null for no version. */
export const versionOf = (text) => VERSION.exec(text ?? "")?.slice(1).map(Number).join(".") ?? null;
/** Whether version `a` came after `b`. */
const after = (a, b) => {
  const [x, y] = [a, b].map((each) => each.split(".").map(Number));
  const i = [0, 1, 2].find((each) => x[each] !== y[each]);
  return i !== undefined && x[i] > y[i];
};
const newestFirst = (a, b) => (a === b ? 0 : after(a, b) ? -1 : 1);

/** The settings a feature uses in a group that is no feature's, by how their paths start. */
const USED_BY = { "logs.feedback": "board", "logs.ledger": "review", "design.samePicture.frames": "design", "design.samePicture.built": "screens" };
/** Whether a setting does something here: it is no feature's, its feature is on, or it is a feature's own switch. */
const counts = (path, on) => { const owner = Object.entries(USED_BY).find(([start]) => path.startsWith(start))?.[1] ?? ownerOf("config", path.split(".")[0]); return !owner || on.has(owner); };

/**
 * The settings that do nothing in a project, by how its lines are proven (features/proof/lib/rule.mjs), as a Set: they
 * belong to no feature to turn on, so they are left out of what is new. `read` gives a file's text, or "".
 */
export const idleSettings = (config, on, read) => new Set([...(plainProof(config, on, read) ? [] : ["tracks.proof"]), ...(specHolds(config, on, read) ? ["tracks.sentences"] : [])]);

/** The settings that arrived after a version, the newest first, each { path, version, on }: `on` is false for one of a feature that is off, `features` naming those on. `idle` is idleSettings', never told by a switch alone, since a project may have testdata on and no spec. */
export const arrivedAfter = (version, features, idle) => [...since].filter(([path, each]) => after(each, version) && !idle.has(path)).sort(([, a], [, b]) => newestFirst(a, b)).map(([path, each]) => ({ path, version: each, on: counts(path, features) }));

/** The settings a schema an older kit wrote lacks; none when it is no schema of the kit's. */
function missingFrom(schema) {
  let known;
  try {
    known = JSON.parse(schema);
  } catch {
    return [];
  }
  if (!known?.properties?.project) return [];
  const has = (path) => {
    let node = known;
    for (const key of path.split(".")) {
      // A map of a project's own names lists none of them, so it holds any.
      if (node.additionalProperties === true) return true;
      if (!Object.hasOwn(node.properties ?? {}, key) || node.properties[key].deprecated) return false;
      node = node.properties[key];
    }
    return true;
  };
  return leaves().filter((path) => !has(path));
}

/** The version whose settings a schema already has: the last that brought any, before the first it lacks one of. "" when it lacks none. */
export function versionBehind(schema) {
  const lacks = missingFrom(schema).map((path) => since.get(path)).filter(Boolean).sort(newestFirst);
  if (!lacks.length) return "";
  return Object.keys(ARRIVED).filter((each) => after(lacks.at(-1), each)).sort(newestFirst)[0] ?? "0.0.0";
}

const many = (count) => (count === 1 ? "1 setting is" : `${count} settings are`);
const page = (version) => `npx wf config --ask --new ${version} | npx wf ask page -`;

/** What `wf docs sync` says when the schema it replaces, `schema`, lacks settings that count here; "" when there are none. `idle` is as in arrivedAfter. */
export function syncLine(schema, features, idle) {
  const version = schema ? versionBehind(schema) : "";
  const found = version ? arrivedAfter(version, features, idle).filter(({ on }) => on) : [];
  if (!found.length) return "";
  const named = found.slice(0, 4).map(({ path }) => wordsOf(path).label).join("; ");
  return `This upgrade brought ${found.length === 1 ? "1 setting" : `${found.length} settings`} the project did not have: ${named}${found.length > 4 ? `; and ${found.length - 4} more` : ""}. ${found.length === 1 ? "It is" : "Each is"} at its default, so nothing needs doing. To read what ${found.length === 1 ? "it does" : "each does"}: npx wf config new ${version}`;
}

const USAGE = "Usage: wf config new [<version you had>]   such as: wf config new 2.21.0";

/** Run `wf config new [version]`: with none, what the schema last committed lacks, which holds until the upgrade is committed. */
export function runConfigNew(root, args, log = console.log) {
  if (args.length > 1 || (args.length && !versionOf(args[0]))) {
    log(USAGE);
    return 2;
  }
  const config = loadConfig(root);
  const version = args.length ? versionOf(args[0]) : versionBehind(git(root, ["show", "HEAD:./.workflow/config.schema.json"], { quiet: true }));
  if (!version) {
    log("No setting is new since the last commit. For an upgrade already committed, name the version you had: npx wf config new 2.21.0.");
    return 0;
  }
  const features = featuresOn(config, root);
  const all = arrivedAfter(version, features, idleSettings(config, features, projectReader(root)));
  const found = all.filter(({ on }) => on);
  if (!found.length) log(`No setting this project uses is new after v${version}.`);
  else log(`${many(found.length)} new after v${version}. Each is at its default until you set it.`);
  for (const { path, version: came } of found) {
    const words = wordsOf(path);
    const [normal, now] = [DEFAULTS, config].map((each) => at(each, path.split(".")));
    log(`\n${words.label}\n  ${path}, new in v${came}\n  ${words.line}`);
    for (const [value, { label, line }] of Object.entries(words.options ?? {})) log(`  - ${value}: ${label}.${line ? ` ${line}.` : ""}`);
    log(`  Default: ${JSON.stringify(normal)}.${isDeepStrictEqual(now, normal) ? "" : ` Here: ${JSON.stringify(now)}.`}`);
  }
  const off = all.filter(({ on }) => !on);
  if (off.length) log(`\n${off.length} more ${off.length === 1 ? "belongs" : "belong"} to a feature that is off: ${off.map(({ path }) => wordsOf(path).label).join("; ")}.`);
  if (found.length) log(`\nChange one with npx wf config set <key> <value>, or see them on the page: ${page(version)}`);
  return 0;
}

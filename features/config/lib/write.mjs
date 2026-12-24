// The one writer of .workflow/config.json: a list of edits, { path, value } or
// { path, unset: true }, each path dotted, turned into the file's next text and
// everything that would be wrong with it, before a byte is written. It keeps
// only values that differ from the default, and the file's own layout. `wf
// config set` and `wf features --from` write through it, and a settings page
// can (docs/features/settings-page.md).

import { chmodSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { featureStates, hook, requireProblems } from "../../index.mjs";
import { offFor } from "../../ask/lib/blocks.mjs";
import { groupProblems } from "../../checks/lib/checkgroups.mjs";
import { realWithin, writeWhole } from "../../../shared/files.mjs";
import { editJson } from "../../../shared/jsonedit.mjs";
import { kindsFor } from "../../../shared/kinds.mjs";
import { areaProblems } from "./areas.mjs";
import { CONFIG_PATH, isObject, parseJson, PERSONAL, RETIRED, resolveConfig, soonRefused, unknownKeys, valueProblems } from "./config.mjs";
import { DEFAULTS } from "./defaults.mjs";
import { roleProblems } from "./roles.mjs";
import { fits, MAPS, shapeExample, shapeOf, shapeWords, typeProblems } from "./types.mjs";

const MACHINERY = ["__proto__", "constructor", "prototype"];
const isGroup = (keys) => isObject(at(DEFAULTS, keys));
/** What a setting takes: what its map's names hold, or its own shape. */
const shapeAt = (keys) => MAPS[keys.slice(0, -1).join(".")] ?? shapeOf(keys.join("."));
export const at = (value, keys) => keys.reduce((now, key) => (isObject(now) && Object.hasOwn(now, key) ? now[key] : undefined), value);

/**
 * Where a dotted path leads, as { keys, shape }, or { problem } for one that is no setting. In a map a project fills
 * with its own names, what follows is one name, dots and all, such as a test-data file's path; but where a name holds a
 * group, such as a check group, the next dot starts a setting in it, unless `raw`, the file's own settings, has the name.
 */
export function placeOf(path, raw = {}) {
  const parts = path.split(".");
  if (RETIRED.has(path)) return { problem: `${path} is retired: the kit no longer reads it` };
  if (parts.some((part) => MACHINERY.includes(part) || !part)) return { problem: `no setting ${path}` };
  const keys = [];
  for (const [i, part] of parts.entries()) {
    if (!Object.hasOwn(at(DEFAULTS, keys), part)) {
      const map = MAPS[keys.join(".")];
      if (!map) return { problem: `no setting ${path}${keys.length ? `; ${keys.join(".")} has ${Object.keys(at(DEFAULTS, keys)).join(", ")}` : ""}` };
      const own = map.split("|").includes("object") ? nameFirst(parts.slice(i), at(raw, keys)) : [parts.slice(i).join(".")];
      return { keys: [...keys, ...own], shape: own.length > 1 ? "any" : map };
    }
    keys.push(part);
    const rest = parts.slice(i + 1);
    if (rest.length && !isGroup(keys)) return { problem: `no setting ${path}: ${keys.join(".")} is ${shapeWords(shapeAt(keys))}, so nothing is under it` };
  }
  return { keys, shape: shapeAt(keys) };
}

/** The parts under a map as a name and what is in it: the longest name `held` has, dots and all, else the first part. */
function nameFirst(parts, held) {
  const long = parts.map((_, i) => parts.length - i).find((count) => isObject(held) && Object.hasOwn(held, parts.slice(0, count).join("."))) ?? 1;
  return [parts.slice(0, long).join("."), ...parts.slice(long)];
}

/** Where a path stands in the file itself, as its keys, for a key the kit does not know, which may hold dots; null when it is not there. */
function keysIn(raw, path) {
  if (!isObject(raw)) return null;
  if (Object.hasOwn(raw, path)) return [path];
  for (const key of Object.keys(raw)) {
    const rest = path.startsWith(`${key}.`) ? keysIn(raw[key], path.slice(key.length + 1)) : null;
    if (rest) return [key, ...rest];
  }
  return null;
}

/**
 * A word typed for a setting, as { value } of the kind it takes, or { problem }. Text is taken as it is, or as JSON in
 * quotes, so 123 stays text where text goes; anything else is JSON. Where a list or a group could go too, a word that
 * starts as one and is not is a slip, not text. `raw` is the file's own settings, as placeOf reads it.
 */
export function typedValue(path, word, raw = {}) {
  const { shape, problem } = placeOf(path, raw);
  if (problem) return { problem };
  let json;
  let huge = false;
  try {
    json = JSON.parse(word, (_, value) => {
      huge ||= value === Infinity || value === -Infinity;
      return value;
    });
  } catch {
    // Not JSON: text, or a mistake said below.
  }
  if (json !== undefined && !huge && (shape === "any" || fits(json, shape))) return { value: json };
  const slip = /^\s*[[{]/.test(word) && shape !== "text";
  if (slip && json === undefined) return { problem: `${path} is not valid JSON: ${JSON.stringify(word)}` };
  if (!slip && (shape === "any" || shape.split("|").includes("text"))) return { value: word };
  if (huge) return { problem: `${path} holds a number too large to write as JSON` };
  return json === undefined ? { problem: `${path} is ${shapeWords(shape)}${shapeExample(shape)}, not ${JSON.stringify(word)}` } : { value: json };
}

/** `raw` with the value at `keys` set; a value on the way that is no group gives way to one. */
function withValue(raw, [key, ...rest], value) {
  const own = isObject(raw) ? raw : {};
  return { ...own, [key]: rest.length ? withValue(Object.hasOwn(own, key) ? own[key] : undefined, rest, value) : value };
}

/** `raw` without the value at `keys`. */
function withoutKey(raw, [key, ...rest]) {
  if (!isObject(raw) || !Object.hasOwn(raw, key)) return raw;
  if (rest.length) return { ...raw, [key]: withoutKey(raw[key], rest) };
  return Object.fromEntries(Object.entries(raw).filter(([each]) => each !== key));
}

/** The keys to take out so none of the kit's own groups is left empty by it: the highest group that held only this. */
function emptied(raw, keys) {
  let out = keys;
  while (out.length > 1 && isGroup(out.slice(0, -1)) && Object.keys(at(raw, out.slice(0, -1)) ?? {}).length === 1) out = out.slice(0, -1);
  return out;
}

/** What differs from the default in a value, or undefined when nothing does. A setting a person may set for themself is kept as given: left out, it would be theirs. */
function differing(value, normal, keys) {
  if (PERSONAL.includes(keys.join("."))) return value;
  if (isDeepStrictEqual(value, normal)) return undefined;
  if (!isObject(value) || !isObject(normal)) return value;
  const kept = Object.entries(value).map(([key, each]) => [key, differing(each, Object.hasOwn(normal, key) ? normal[key] : undefined, [...keys, key])]).filter(([, each]) => each !== undefined);
  return kept.length || !isGroup(keys) ? Object.fromEntries(kept) : undefined;
}

/** A project's own settings over the defaults, a value of the wrong kind, as `types` names them, left out; { clean, config }. */
function readable(given, types = typeProblems(given)) {
  const clean = types.reduce((now, { path }) => withoutKey(now, path), isObject(given) ? given : {});
  return { clean, config: resolveConfig(clean) };
}

/**
 * The problems the parts that read a setting find in it: an area, a check group, a kind of mark, and, while the board is
 * on, the board. Each reads a config that loads; one stopped by a value it does not expect leaves the rest to be said.
 */
function partProblems(config, states) {
  const board = hook("board", "docchecks", new Set(states.filter((state) => state.on).map((state) => state.id)));
  const checks = [
    () => areaProblems(config.areas).map((problem) => `areas: ${problem}`),
    () => groupProblems(config),
    () => {
      try {
        kindsFor(config);
        return [];
      } catch (error) {
        return [error.message];
      }
    },
    () => (board?.problems({ config }) ?? []).map((problem) => problem.replace(`${CONFIG_PATH}: `, "")),
  ];
  return checks.flatMap((check) => {
    try {
      return check();
    } catch {
      return [];
    }
  });
}

/**
 * A project's own settings held to everything the kit knows of them, as { config, problems }: the settings over the
 * defaults, with a value of the wrong kind left out so the other checks can read the rest; and each problem as a line.
 * Who holds a role is not judged over people, roles, or decisions of the wrong kind. `plugins` is the kit plugins .claude/settings.json turns on (enabledPlugins).
 */
export function checkConfig(given, plugins = null) {
  const unknown = unknownKeys(given);
  const types = typeProblems(given);
  const { clean, config } = readable(given, types);
  const states = featureStates(config, plugins);
  const values = valueProblems(config, clean);
  const words = soonRefused(config, clean).map(({ text }) => text);
  const roles = types.some(({ path }) => ["team", "people", "roles", "decisions"].includes(path[0])) ? [] : roleProblems(config);
  const problems = [...unknown.map((path) => `unknown key ${path}`), ...types.map(({ text }) => text), ...values, ...words, ...offProblems(config), ...roles, ...partProblems(config, states), ...requireProblems(states)];
  return { config, problems };
}

/** What is wrong with the parts of ask pages the config turns off: a word that is none stops every page. */
function offProblems(config) {
  const problems = [];
  offFor({}, config, problems);
  return problems.map((problem) => problem.replace(" in .workflow/config.json", ""));
}

/** A problem without the list of what is known that ends some, so the same one is known again when that list changes. */
const sameProblem = (text) => text.replace(/, which is not one of .*$/s, "");

/** The next text of the file: each edit made where it stands, when that reads back as `want`; else `want` written whole. Throws when that does not read back either. */
export function settled(text, edits, want) {
  try {
    const edited = editJson(text, edits);
    if (isDeepStrictEqual(parseJson(edited), want)) return edited;
  } catch {
    // Written whole below.
  }
  const mark = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  const whole = `${JSON.stringify(want, null, 2)}\n`;
  if (!isDeepStrictEqual(JSON.parse(whole), want)) throw new Error(`${CONFIG_PATH} holds a value JSON cannot write back, so nothing was written`);
  return `${mark}${text.includes("\r\n") ? whole.replaceAll("\n", "\r\n") : whole}`;
}

/** A file's text, its byte-order mark kept. Throws on one that is not UTF-8, whose other bytes would be lost as it is written back. */
function textOf(file) {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(file));
  } catch (error) {
    throw error.code === "ERR_ENCODING_INVALID_ENCODED_DATA" ? new Error(`${CONFIG_PATH} is not UTF-8; save it as UTF-8 first`, { cause: error }) : error;
  }
}

/** The project's config file as { file, text, raw }, its text null when there is none. Throws when it is not a JSON object, or a link leads it out of the project. */
export function readConfigFile(root) {
  const path = join(root, CONFIG_PATH);
  const file = realWithin(root, path, { missing: true });
  if (file === null) throw new Error(`${CONFIG_PATH} is a link that leads out of the project, or to nothing, so the kit does not write it`);
  if (!existsSync(file)) return { file, text: null, raw: {} };
  const text = textOf(file);
  let raw;
  try {
    raw = parseJson(text);
  } catch (error) {
    throw new Error(`${CONFIG_PATH} is not valid JSON (${error.message}); fix that by hand first`, { cause: error });
  }
  if (!isObject(raw)) throw new Error(`${CONFIG_PATH} is not a JSON object, { ... }; fix that by hand first`);
  return { file, text, raw };
}

/**
 * What a list of edits would do to the project's config, with nothing written: { file, before, after, changes, same,
 * problems, left, was, next }. `before` and `after` are the file's text; `changes` each value that moves, as { path,
 * was, now, normal }, `normal` true for one that goes back to its default and so is left out; `same` the edits
 * that change nothing; `problems` what stops the write, all at once; `left` what was wrong before and still is,
 * which does not, so a config the kit refuses to load can be mended a setting at a time; and `was` and `next` the
 * whole config before and after, as checkConfig gives them.
 */
export function planEdits(root, edits, plugins = null) {
  const { file, text, raw } = readConfigFile(root);
  const problems = [];
  const changes = [];
  const same = [];
  const made = [];
  let given = raw;
  // The settings given a value, whose old problem of the same words is no excuse for the new value.
  const setKeys = [];
  for (const { path, value: asked, unset = false } of edits) {
    const place = placeOf(path, given);
    // A key the kit does not know, or no longer reads, can still be taken out of the file, as it is written there.
    const there = place.keys && at(given, place.keys) !== undefined;
    const keys = (unset && !there ? keysIn(given, path) : null) ?? place.keys;
    if (!keys) {
      problems.push(place.problem);
      continue;
    }
    // As JSON has it: what the text reads back as is held to this.
    const value = unset ? undefined : JSON.parse(JSON.stringify(asked) ?? "null");
    if (!unset) setKeys.push(keys);
    const was = at(given, keys);
    const without = withoutKey(given, keys);
    const normal = at(readable(without).config, keys);
    const next = unset ? undefined : differing(value, normal, keys);
    if (isDeepStrictEqual(was, next) || (was !== undefined && isDeepStrictEqual(was, value))) {
      same.push({ path, unset });
      continue;
    }
    if (next === undefined) {
      const gone = emptied(given, keys);
      given = withoutKey(given, gone);
      made.push({ path: gone, unset: true });
    } else {
      given = withValue(given, keys, next);
      made.push({ path: keys, value: next });
    }
    changes.push({ path, was: was === undefined ? normal : was, now: next === undefined ? normal : next, normal: next === undefined });
  }
  const was = checkConfig(raw, plugins);
  const next = checkConfig(given, plugins);
  const known = new Set(was.problems.map(sameProblem));
  const mistyped = new Set(typeProblems(given).filter(({ path }) => setKeys.some((keys) => keys.every((key, i) => path[i] === key))).map(({ text: line }) => line));
  const old = (problem) => known.has(sameProblem(problem)) && !mistyped.has(problem);
  problems.push(...next.problems.filter((problem) => !old(problem)));
  const left = next.problems.filter(old);
  const after = made.length ? settled(text ?? "{}\n", made, given) : text;
  return { file, before: text, after, changes, same, problems, left, was: was.config, next: next.config };
}

/** Write what planEdits planned, whole or not at all. Throws, with nothing written, when the file changed since. */
export function writePlan({ file, before, after }) {
  if (after === before) return;
  const now = existsSync(file) ? textOf(file) : null;
  if (now !== before) throw new Error(`${CONFIG_PATH} changed while this ran, so nothing was written; run it again`);
  mkdirSync(dirname(file), { recursive: true });
  const mode = now === null ? null : statSync(file).mode & 0o777;
  writeWhole(file, after, mode ?? 0o644);
  // Said again, as a new file's mode is cut by the umask, and a config a group shares would no longer be theirs to write.
  if (mode !== null) chmodSync(file, mode);
}

// The kit's generic docs, copied into a project with its own parts kept: the
// workflow docs into docs.workflow, and the root ones, such as AGENTS.md, into
// the project's root. A kit doc marks each project part with a `<!-- wf:local name -->`
// line. In the project's copy that part sits between `<!-- wf:local name -->`
// and `<!-- /wf:local name -->`, and the project edits it in place there.
// `wf docs sync` rewrites everything else from the kit and keeps the parts, and
// doc:check fails a copy that differs from the kit outside them. A kit doc may
// name a config value as {{key.path}}, and may hold the Who decides block, which
// is written from the roles. The docs index gets its kit tables between
// `<!-- wf:index name -->` lines, as index.mjs writes them. A `<!-- wf:engines -->`
// line is replaced by the kit's conventions for each database in
// review.dataEngines, and each language in review.languages gets its rubric
// from the kit's sync/languages/, so a kit fix to either reaches the project.
// A feature switched off drops its lines and its own docs (featureblocks.mjs).

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { KIT_ROOT } from "../../../../shared/kit.mjs";
import { ALL_ON, docIsOn, docOwner, withFeatures } from "./featureblocks.mjs";
import { featuresOn } from "../../../config/lib/switches.mjs";
import { lf, LIST_FILES, readText } from "../../../config/lib/config.mjs";
import { configDoc, configSchema, SCHEMA_FILE } from "../../../config/lib/doc.mjs";
import { idleSettings, syncLine } from "../../../config/lib/fresh.mjs";
import { indexProblems, withIndex } from "./index.mjs";
import { BLOCK_END, BLOCK_START, rolesBlock } from "../../../config/lib/roles.mjs";
import { withUnion } from "../logs/union.mjs";
import { localToday } from "../../../../shared/dates.mjs";
import { realWithin } from "../../../../shared/files.mjs";
import { git, gitRun, zPaths } from "../../../../shared/process.mjs";
import { gitProgram } from "../../../../shared/shell.mjs";

export const KIT_DOCS = path.join(KIT_ROOT, "sync");
const GROUPS = ["workflow", "root"];
const VALUE = /\{\{([^{}\n]*)\}\}/g;
const KEY = /^[A-Za-z][\w-]*(\.[A-Za-z][\w-]*)*$/;
const SLOT = /^<!-- wf:local ([a-z0-9-]+) -->$/;
// The opening line may carry a note after the name, as earlier versions wrote.
const PART = /^<!-- wf:local ([a-z0-9-]+)(?:: [^\n]*)? -->\n([\s\S]*?)^<!-- \/wf:local \1 -->$/gm;

/**
 * A project part whose slot moved to another kit doc: the doc and slot it
 * moved to, by the doc and slot it left. Sync carries the part over, so the
 * project's text is kept, and the old copy loses it on the same write.
 */
export const MOVED_SLOTS = new Map([["code-standards#performance", "performance-standards#performance"]]);

/** The doc names the kit ships: a workflow doc by its name, such as "four-steps", and a root one as "root/AGENTS". */
export function kitDocs(dir = KIT_DOCS) {
  return GROUPS.flatMap((group) => {
    const folder = path.join(dir, group);
    if (!existsSync(folder)) return [];
    const names = readdirSync(folder).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)).sort();
    return names.map((name) => (group === "workflow" ? name : `${group}/${name}`));
  });
}

/** Where a kit doc comes from in the kit, and where it goes in the project. */
export function placeOf(config, name, dir = KIT_DOCS) {
  const [group, base] = name.includes("/") ? name.split("/") : ["workflow", name];
  const into = { workflow: config.docs.workflow, root: "" }[group];
  // kitPath is the label in each synced doc's first line: docs/<group>/, where the kit kept them before sync/, so a
  // project's docs do not change with the kit's folder (docs/layout/project-structure.md).
  return { name, source: path.join(dir, group, `${base}.md`), file: into ? `${into}/${base}.md` : `${base}.md`, kitPath: `docs/${group}/${base}.md` };
}

/**
 * The files sync holds to the kit's text, by their place in the project: each synced doc, AGENTS.md and CLAUDE.md
 * among them, and each language's rubric. None when the project takes no kit docs, so it may edit every one.
 */
export function syncedFiles(config, kitDir = KIT_DOCS, on = ALL_ON) {
  const names = syncedNames(config, kitDir, on);
  if (!names.length) return new Set();
  return new Set([...names.map((name) => placeOf(config, name, kitDir).file), ...languagePlaces(config, kitDir, [], on).map((place) => place.file)]);
}

/** The kit docs the project takes, as docs.synced narrows them, less those of a feature that is off. */
function syncedNames(config, kitDir, on) {
  return (config.docs.synced ?? kitDocs(kitDir)).filter((name) => docIsOn(name, on));
}

/**
 * The text of a doc that is the project's own: for a file sync holds to the kit, only its wf:local parts, since the
 * kit's text names IDs as examples, such as GM-07, which a project need not have; for any other, all of it.
 */
export function ownText(file, text, synced) {
  return synced.has(file) ? [...parts(String(text ?? "")).values()].join("\n") : text;
}

/** A kit doc with its Who decides block cut to the start marker, which render fills from the roles. */
export function withoutRoles(text) {
  const start = text.indexOf(BLOCK_START);
  const end = text.indexOf(BLOCK_END, start);
  if (start < 0) return text;
  if (end < 0) throw new Error(`a ${BLOCK_START} line with no ${BLOCK_END}`);
  return text.slice(0, start + BLOCK_START.length) + text.slice(end + BLOCK_END.length);
}

/**
 * A kit doc's {{key.path}} values filled from the config; a missing one is an error. A link's {{path:key.path}} is the
 * path the config names, from where the doc is written (`file`), and {{path:/AGENTS.md}} a root file's, so a link
 * follows a log or a folder the project moved.
 */
export function fill(text, config, file = null) {
  return text.replace(VALUE, (_, key) => {
    if (key.startsWith("path:")) return linkTo(key.slice(5), config, file);
    if (!KEY.test(key)) throw new Error(`the kit doc has {{${key}}}, which is not a config key`);
    const value = key.split(".").reduce((at, part) => at?.[part], config);
    if (typeof value !== "string" || !value) throw new Error(`the kit doc names {{${key}}}, which the config does not set`);
    // A value is one line, so it can never start a marker line of its own.
    if (/[\n\r]/.test(value)) throw new Error(`the config value for {{${key}}} holds a line break`);
    return value;
  });
}

/** The slot names a kit doc has, in order. */
export function slots(text) {
  return text.split("\n").flatMap((line) => line.match(SLOT)?.[1] ?? []);
}

/** A link's target, relative from the doc written at `file` to the project path a config key names, or to a root file. */
function linkTo(target, config, file) {
  const to = target.startsWith("/") ? target.slice(1) : fill(`{{${target}}}`, config);
  if (!file) return to;
  return path.posix.relative(path.posix.dirname(file), to) || path.posix.basename(to);
}

/** The project's parts in its copy of a doc, by slot name; each ends without a trailing newline. */
export function parts(text) {
  return new Map([...text.matchAll(PART)].map((match) => [match[1], match[2].replace(/\n+$/, "")]));
}

/** A kit doc with each slot holding the project's part, or an empty pair where it has none. */
export function render(name, text, own = new Map(), config = null, kitPath = `docs/workflow/${name}.md`, file = null) {
  const how = slots(text).length
    ? "Change this project's parts in place, between their wf:local lines; change the rest in the kit, then run wf docs sync."
    : "Change it in the kit, then run wf docs sync.";
  const out = [`<!-- From the freeorbit-workflow kit's ${kitPath}. ${how} -->`];
  const filled = config ? fill(text, config, file) : text;
  const roles = config && filled.includes(BLOCK_START) ? rolesBlock(config) : null;
  for (const line of filled.split("\n")) {
    if (roles && line === BLOCK_START) {
      out.push(roles);
      continue;
    }
    const slot = line.match(SLOT)?.[1];
    if (!slot) out.push(line);
    else out.push(`<!-- wf:local ${slot} -->`, ...(own.get(slot) ? [own.get(slot)] : []), `<!-- /wf:local ${slot} -->`);
  }
  return out.join("\n");
}

/** A reader of the project's files from disk: a path's text, or null when there is none. */
export const fromDisk = (root) => (file) => {
  const full = inside(root, file);
  return existsSync(full) ? lf(readFileSync(full, "utf8")) : null;
};

/**
 * A reader of the project's files for the index: null too for one git ignores, such as a review ledger a public
 * repository keeps out of git, as doc:check sees it. One tracked all the same is read. Outside a clone, all on disk;
 * in one, a listing git fails throws, so an ignored log is never listed for want of an answer.
 */
function fromListed(root) {
  const read = fromDisk(root);
  if (gitRun(root, ["rev-parse", "--git-dir"]).status !== 0) return read;
  const files = new Set(zPaths(git(root, LIST_FILES)));
  return (file) => (files.has(file) ? read(file) : null);
}

/**
 * A project path's full path, once the deepest part of it that exists, links
 * followed, is inside the project; throws for one that leads out, or a link
 * that leads nowhere, so sync never reads or writes outside the project.
 */
export function inside(root, file) {
  const full = path.join(root, file);
  if (realWithin(root, full, { missing: true }) !== null) return full;
  throw new Error(`${file} leads out of the project, so the kit does not read or write it`);
}

/** Where a language's rubric is written in the project. */
export const languageDoc = (config, name) => `${config.docs.workflow}/languages/${name}.md`;

/**
 * Each language in review.languages that the kit has a rubric for, as a doc
 * place with the index's summary from the rubric's heading; `unknown` gets a
 * line for each one it has none for. Sync and the index both read this list.
 */
function languagePlaces(config, kitDir, unknown = [], on = ALL_ON) {
  if (!docIsOn("languages/*", on)) return [];
  const known = shipped(kitDir, "languages");
  return Object.keys(config.review.languages).flatMap((name) => {
    if (!known.includes(name)) {
      unknown.push(`.workflow/config.json: review.languages names ${name}, which the kit has no rubric for; it has ${known.join(", ")}`);
      return [];
    }
    const source = path.join(kitDir, "languages", `${name}.md`);
    const title = readFileSync(source, "utf8").match(/^# (.+)$/m)?.[1] ?? name;
    return [{ name: `languages/${name}`, source, file: languageDoc(config, name), kitPath: `docs/languages/${name}.md`, summary: `${title}: the rules that sharpen the generic ones, for the files review.languages names.` }];
  });
}

const ENGINES = "<!-- wf:engines -->";
const NO_ENGINE = "No database is named yet: `review.dataEngines` lists the project's, such as `postgres`, and `wf docs sync` writes its conventions here.";
// A rule a doc defines: its ID in bold with a full stop, as `**PG-KEY.**`.
const RULE = /\*\*([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+)\.\*\*/g;
const rulesIn = (text) => new Set([...text.matchAll(RULE)].map((match) => match[1]));

/** The names of the kit's files in one of its docs folders, such as "data-engines" or "languages". */
export function shipped(kitDir, folder) {
  const dir = path.join(kitDir, folder);
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)).sort() : [];
}

/** A kit doc with its engines line replaced by the conventions of each database the config names, or a note when it names none. */
function withEngines(text, config, kitDir, unknown, on = ALL_ON) {
  if (!text.split("\n").includes(ENGINES)) return text;
  const known = shipped(kitDir, "data-engines");
  const engines = config.review.dataEngines.filter((name) => {
    if (known.includes(name)) return true;
    unknown.push(`.workflow/config.json: review.dataEngines names ${name}, which the kit has no conventions for; it has ${known.join(", ")}`);
    return false;
  });
  const block = engines.length ? engines.map((name) => withFeatures(readFileSync(path.join(kitDir, "data-engines", `${name}.md`), "utf8"), on).trim()).join("\n\n") : NO_ENGINE;
  return text.split("\n").map((line) => (line === ENGINES ? block : line)).join("\n");
}

/**
 * What sync would write for each synced doc, given `read` for the project's current copies.
 * Also returns each project part whose slot the kit doc no longer has, or that repeats a rule the
 * kit's text holds, and each synced name the kit does not ship.
 */
export function planDocs(config, read, kitDir = KIT_DOCS, on = ALL_ON) {
  const shipped = new Set(kitDocs(kitDir));
  // A name the kit does not ship is reported whether its feature is on or off, before the switches narrow the list.
  const notShipped = (config.docs.synced ?? []).filter((name) => !shipped.has(name)).map((name) => `.workflow/config.json: docs.synced names ${name}, which the kit does not ship`);
  const names = syncedNames(config, kitDir, on).filter((name) => shipped.has(name));
  const docs = new Map();
  const orphans = [];
  const unknown = [];
  // A part whose slot moved, read from the copy it left, by the doc and slot it moved to.
  const carried = new Map();
  for (const [from, to] of MOVED_SLOTS) {
    const [fromDoc, slot] = from.split("#");
    if (!names.includes(fromDoc) || !names.includes(to.split("#")[0])) continue;
    const part = parts(read(placeOf(config, fromDoc, kitDir).file) ?? "").get(slot);
    if (part) carried.set(to, part);
  }
  const plan = (name, text, file, kitPath) => {
    const own = parts(read(file) ?? "");
    const known = new Set(slots(text));
    for (const slot of known) if (!own.get(slot) && carried.has(`${name}#${slot}`)) own.set(slot, carried.get(`${name}#${slot}`));
    const kitRules = rulesIn(text);
    for (const [slot, part] of own) {
      const moved = MOVED_SLOTS.get(`${name}#${slot}`);
      if (part && !known.has(slot) && !(moved && names.includes(moved.split("#")[0]))) orphans.push(`${file}: a part for ${slot}, which the kit doc no longer has`);
      // A rule in both would be checked twice, and the project's copy would stop the kit's fixes reaching it.
      const repeated = [...rulesIn(part)].filter((id) => kitRules.has(id));
      if (repeated.length) orphans.push(`${file}: its ${slot} part repeats ${repeated.join(", ")}, which the kit's text now holds; delete ${repeated.length === 1 ? "it" : "them"} from the part`);
    }
    try {
      docs.set(file, render(name, text, own, config, kitPath, file));
    } catch (error) {
      unknown.push(`${kitPath}: ${error.message}`);
    }
  };
  for (const name of names) {
    const { source, file, kitPath } = placeOf(config, name, kitDir);
    let text;
    try {
      text = withFeatures(readFileSync(source, "utf8"), on);
    } catch (error) {
      unknown.push(`${kitPath}: ${error.message}`);
      continue;
    }
    // The roles block is written, never kept, so its lines are not read back as a part.
    plan(name, withEngines(withoutRoles(text), config, kitDir, unknown, on), file, kitPath);
  }
  // Each language's rubric, for a project that takes the kit's docs.
  if (names.length) {
    for (const place of languagePlaces(config, kitDir, unknown, on)) {
      let text;
      try {
        text = withFeatures(readFileSync(place.source, "utf8"), on);
      } catch (error) {
        unknown.push(`${place.kitPath}: ${error.message}`);
        continue;
      }
      plan(place.name, text, place.file, place.kitPath);
    }
  }
  // The settings reference and the schema an editor reads are made from the kit's defaults, never edited by hand.
  docs.set(`${config.docs.workflow}/config.md`, configDoc());
  docs.set(SCHEMA_FILE, `${JSON.stringify(configSchema(), null, 2)}\n`);
  return { docs, orphans, unknown: [...unknown, ...notShipped] };
}

/** The kit docs the index's workflow table can list, with the generated settings reference. */
// An off feature's doc keeps its row while a copy is kept, since the table lists only the docs that are there.
function indexPlaces(config, kitDir, on) {
  return [...kitDocs(kitDir).map((name) => placeOf(config, name, kitDir)), { name: "config", file: `${config.docs.workflow}/config.md`, generated: true }, ...languagePlaces(config, kitDir, [], on).map((place) => ({ ...place, generated: true }))];
}

/**
 * The copies sync no longer writes, since their feature is off. Only a kit doc the project takes is looked at, and
 * one is removed only when it is exactly what sync would write with the feature on and holds no part of the
 * project's own; any other is kept, with a note, so turning a feature off never loses the project's text.
 */
function dropOffDocs(root, config, kitDir, on, note) {
  for (const { file, owner, kept } of offDocs(root, config, on, kitDir)) {
    if (kept) note(`${file}: kept, since it holds this project's own text or differs from this kit's; ${owner} is off, so sync no longer writes it, and it is the project's now: delete it, or fix its links to the docs sync removed`);
    else {
      rmSync(inside(root, file));
      note(`${file}: removed, since ${owner} is off; npx wf features says why`);
    }
  }
}
/** The synced docs there are of features that are off, each { file, owner, kept }, `kept` for one that holds the project's own text. */
export function offDocs(root, config, on, kitDir = KIT_DOCS) {
  if (config.docs.synced?.length === 0) return [];
  const shipped = new Set(kitDocs(kitDir));
  const offNames = (config.docs.synced ?? [...shipped]).filter((name) => shipped.has(name) && !docIsOn(name, on));
  const offLanguages = docIsOn("languages/*", on) ? [] : languagePlaces(config, kitDir);
  const places = [...offNames.map((name) => placeOf(config, name, kitDir)), ...offLanguages];
  if (!places.length) return [];
  const read = fromDisk(root);
  const whenOn = planDocs(config, read, kitDir, ALL_ON).docs;
  return places.flatMap((place) => {
    const text = read(place.file);
    if (text === null) return [];
    const own = [...parts(text).values()].some((part) => part.trim());
    return [{ file: place.file, owner: docOwner(place.name), kept: own || text !== whenOn.get(place.file) }];
  });
}

/**
 * True for a root agent file the kit never wrote: it has neither the line sync
 * starts each file with nor a wf:local part, as a project's own AGENTS.md does.
 * Any kit version's file has the first, so an older one is never taken for it.
 */
export function handWritten(text) {
  return !String(text).includes("<!-- From the freeorbit-workflow kit's ") && !/<!-- \/?wf:local /.test(String(text));
}

/** True when git ignores a file in this clone, such as a personal CLAUDE.md; false outside a clone. */
export function ignored(root, file) {
  try {
    execFileSync(gitProgram(), ["check-ignore", "-q", "--", file], { cwd: root, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/**
 * Where a hand-written root file, such as an AGENTS.md the kit never wrote, is
 * kept before sync replaces it: docs/archive/agent-rules-<date>/, under its own
 * name, or with -2, -3 when that day already holds one that differs. One git
 * ignores is kept in .cache/agent-rules-<date>/ instead, so it is never
 * committed. Null when the same text is already kept.
 */
export function backupPath(root, file, text, date, { private: personal = false } = {}) {
  const folder = `${personal ? ".cache" : "docs/archive"}/agent-rules-${date}`;
  const { name, ext } = path.parse(file);
  for (let n = 1; ; n++) {
    const candidate = `${folder}/${name}${n === 1 ? "" : `-${n}`}${ext}`;
    const full = inside(root, candidate);
    if (!existsSync(full)) return candidate;
    if (readText(full) === text) return null;
  }
}

/** Write each synced doc; returns the paths that changed. Refuses while a part would be lost. A hand-written root file is backed up first. */
export function syncDocs(root, config, kitDir = KIT_DOCS, { date = localToday(), on = featuresOn(config, root), note = () => {} } = {}) {
  const { docs, orphans, unknown } = planDocs(config, fromDisk(root), kitDir, on);
  if (unknown.length) throw new Error(unknown.join("; "));
  if (orphans.length) throw new Error(`${orphans.join("; ")}: move that text into another part, or delete it`);
  const changed = [];
  // Read before it is replaced: the settings the last kit knew, so an upgrade says which are new.
  const fresh = docs.has(SCHEMA_FILE) ? syncLine(fromDisk(root)(SCHEMA_FILE), on, idleSettings(config, on, fromDisk(root))) : "";
  const rootFiles = new Set(kitDocs(kitDir).filter((name) => name.startsWith("root/")).map((name) => placeOf(config, name, kitDir).file));
  for (const [file, text] of docs) {
    const full = inside(root, file);
    const current = existsSync(full) ? lf(readFileSync(full, "utf8")) : null;
    if (current === text) continue;
    // A root file with no wf:local line was written by hand, not by sync: it is kept whole before the kit's replaces it.
    if (current !== null && rootFiles.has(file) && handWritten(current)) {
      const backup = backupPath(root, file, current, date, { private: ignored(root, file) });
      if (backup) {
        const target = inside(root, backup);
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, current);
        changed.push(backup);
      }
    }
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
    changed.push(file);
  }
  // Before the index, so it lists no copy just removed.
  dropOffDocs(root, config, kitDir, on, note);
  const index = inside(root, config.docs.index);
  if (existsSync(index)) {
    const text = readText(index);
    const next = withIndex(text, config, fromListed(root), indexPlaces(config, kitDir, on));
    if (next !== text) {
      writeFileSync(index, next);
      changed.push(config.docs.index);
    }
  }
  const attributes = inside(root, ".gitattributes");
  const union = withUnion(existsSync(attributes) ? readText(attributes) : null, config);
  if (union !== null) {
    writeFileSync(attributes, union);
    changed.push(".gitattributes");
  }
  if (fresh) note(fresh);
  return changed;
}

/** doc:check's problems, reading copies through `read`: a synced name the kit lacks, a part with no slot, a doc missing, and one that differs from the kit outside its parts. */
export function docProblems(config, read, kitDir = KIT_DOCS, on = ALL_ON) {
  if (config.docs.synced?.length === 0) return [];
  const { docs, orphans, unknown } = planDocs(config, read, kitDir, on);
  const problems = [...unknown, ...orphans];
  problems.push(...indexProblems(config, read, indexPlaces(config, kitDir, on)));
  if (withUnion(read(".gitattributes"), config) !== null) problems.push(".gitattributes: its wf:union block is missing or out of date, run wf docs sync");
  for (const [file, text] of docs) {
    const current = read(file);
    if (current === null) problems.push(`${file}: missing, run wf docs sync`);
    else if (current !== text) problems.push(`${file}: differs from the kit outside its wf:local parts; change the kit, or run wf docs sync`);
  }
  return problems;
}

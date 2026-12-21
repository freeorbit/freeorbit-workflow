// Writes deps.diff, for the review's security pass: the change to each lockfile review.diffExclude leaves out of changes.diff, with what to look at first.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { matcher } from "../../config/lib/config.mjs";
import { gitProgram } from "../../../shared/shell.mjs";

/** The flags every diff a reviewer reads is made with: no colour, and no external diff or text conversion a config names. */
export const DIFF_FLAGS = ["--no-color", "--no-ext-diff", "--no-textconv"];

/** How much of the change deps.diff holds, after its Look first part; the rest is counted, not shown. */
export const CHANGE_CAP = 256 * 1024;
/** How many items its Look first part lists. */
export const LOOK_CAP = 500;

/** Lockfiles in JSON, compared by what the package manager reads, so an escaped or repeated key cannot hide a change. */
const JSON_LOCKS = new Set(["package-lock.json", "npm-shrinkwrap.json", "bun.lock"]);

/** Keys whose line deps.diff always keeps: where a package comes from, its hash, its version, or its name. */
const FETCH_KEYS = new Set(["resolved", "resolution", "tarball", "integrity", "checksum", "version", "name", "link", "path", "directory", "repo", "repository", "commit", "url", "specifier", "registry", "from"]);

/** A line that is only a dependency and its range, such as `"ms": "^2.1.0",` or yarn's `ms "^2.1.0"`. */
const RANGE_LINE = /^\s*("?)([@\w./-]+)\1(?:\s*:\s*|\s+)("?)([\w.^~<>=|*+ -]+?)\3\s*,?\s*$/;

/**
 * Whether deps.diff leaves a changed line out: only brackets, or a dependency and its range under a key none of
 * FETCH_KEYS names. A line with a backslash is kept, since an escape can spell any key.
 */
export function leftOut(line) {
  if (line.includes("\\")) return false;
  if (/^\s*[{}[\],]*\s*$/.test(line)) return true;
  const range = RANGE_LINE.exec(line);
  return Boolean(range) && !FETCH_KEYS.has(range[2].toLowerCase());
}

const HASH = /\bsha(?:1|224|256|384|512)-[A-Za-z0-9+/=]+|\b[0-9a-f]{32,}\b/gi;
const ADDRESS = /[a-z][a-z0-9+.-]*:\/\/[^\s"',}]*/gi;
const HOST = /[a-z][a-z0-9+.-]*:\/\/(?:[^@/\s"']*@)?([^/:\s"'#?]+)/gi;

/** The hosts the addresses in `text` name, lower case. */
export const hostsIn = (text) => new Set([...String(text ?? "").matchAll(HOST)].map((each) => each[1].toLowerCase()));

/** The lines with each hash and address made one word, so two sides that differ only there compare equal. */
const masked = (lines) => lines.map((line) => line.replace(HASH, "<hash>").replace(ADDRESS, "<address>")).join("\n");

/** A line that names a package and opens its entry, such as `"node_modules/ms": {`, `ms@^2.1.0:`, or `/ms@2.1.3:`. */
const keyLine = (line) => /^\s*[^\s{}[\],].*(?::|\{)\s*$/.test(line);

/**
 * Why a hunk of a lockfile no JSON parse reads needs a look, or null: an escape, a source or hash that changes
 * with nothing else, as a hash swapped at one version, or a source or hash added or taken away with no package's
 * key line, as a second key under an entry the hunk does not touch.
 */
export function hunkReason(removed, added) {
  if ([...removed, ...added].some((line) => line.includes("\\"))) return "a line holds an escape, which can spell a key or an address";
  if (removed.length && added.length && masked(removed) === masked(added)) return "only a source or a hash changes, at the same version";
  const side = removed.length ? (added.length ? null : removed) : added;
  if (side && !side.some(keyLine) && side.some((line) => !leftOut(line))) return `${removed.length ? "takes away" : "adds"} a source, hash, or version with no package's key line`;
  return null;
}

/** `text` with trailing commas taken out, outside strings, as Bun's lockfile writes them, so JSON.parse reads it. */
function withoutTrailingCommas(text) {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === "\\") out += text[++i] ?? "";
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === "," && /^\s*[}\]]/.test(text.slice(i + 1, i + 200))) {
      continue;
    } else out += c;
  }
  return out;
}

/**
 * The entries of a JSON lockfile, by `name`: a Map of each package's key to { version, resolved, integrity },
 * as npm (`packages`, and lockfile v1's nested `dependencies`) or Bun (`packages`' arrays) reads them; null for
 * text no parse reads, and an empty Map for none.
 */
export function lockEntries(name, text) {
  if (text == null) return new Map();
  let data;
  try {
    data = JSON.parse(name === "bun.lock" ? withoutTrailingCommas(text) : text);
  } catch {
    return null;
  }
  const entries = new Map();
  const str = (value) => (typeof value === "string" ? value : value == null ? "" : JSON.stringify(value));
  if (name === "bun.lock") {
    for (const [key, value] of Object.entries(data?.packages ?? {})) {
      const list = Array.isArray(value) ? value.map(str) : [str(value)];
      entries.set(key, { version: list[0] ?? "", resolved: list.slice(1).filter((each) => each.includes("://") || each.includes(":")).join(" "), integrity: list.filter((each) => /^sha\d+-/.test(each)).join(" ") });
    }
    return entries;
  }
  const take = (key, value) => entries.set(key, { version: str(value?.version), resolved: str(value?.resolved), integrity: str(value?.integrity) });
  for (const [key, value] of Object.entries(data?.packages ?? {})) if (key) take(key, value);
  const walk = (deps, at) => {
    for (const [dep, value] of Object.entries(deps ?? {})) {
      take(`dependencies: ${at}node_modules/${dep}`, value);
      walk(value?.dependencies, `${at}node_modules/${dep}/`);
    }
  };
  walk(data?.dependencies, "");
  return entries;
}

/** What changed between two JSON lockfiles' entries that needs a look, each a line naming the entry and why. */
export function entryReasons(before, after) {
  const oldHosts = new Set([...before.values()].flatMap((each) => [...hostsIn(each.resolved)]));
  const reasons = [];
  const show = (was, now) => (was === now ? JSON.stringify(now) : `${JSON.stringify(was)} to ${JSON.stringify(now)}`);
  for (const [key, now] of after) {
    const was = before.get(key);
    const said = (why) => reasons.push(`${JSON.stringify(key)}: ${why}; version ${show(was?.version ?? "", now.version)}, resolved ${show(was?.resolved ?? "", now.resolved)}, integrity ${show(was?.integrity ?? "", now.integrity)}`);
    const newHosts = [...hostsIn(now.resolved)].filter((host) => !oldHosts.has(host) && !hostsIn(was?.resolved).has(host));
    if (newHosts.length) said(`comes from ${newHosts.join(", ")}, a host the lockfile did not use`);
    else if (was && was.version === now.version && (was.resolved !== now.resolved || was.integrity !== now.integrity)) said("its source or hash changes at the same version");
    else if (!was && now.resolved && !now.resolved.includes("://") && !now.resolved.includes("@")) said("a new entry that comes from a path, not a registry");
  }
  return reasons;
}

const gitRun = (root, args) => spawnSync(gitProgram(), args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 30 });

/** git's output, or a thrown error that says which command failed: deps.diff is never written from a git that failed. */
function gitOut(root, args, ok = [0]) {
  const res = gitRun(root, args);
  if (ok.includes(res.status)) return res.stdout;
  throw new Error(`git ${args[0]} failed while writing deps.diff: ${String(res.stderr || res.error?.message || `exit ${res.status}`).trim()}`);
}

const names = (out) => out.split("\0").filter(Boolean);
const literal = (files) => files.map((file) => `:(literal)${file}`);

/** A file's text at `rev`, or in the work tree when `rev` is null; null when it is not there. */
function textAt(root, rev, file) {
  if (rev == null) return existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), "utf8") : null;
  const res = gitRun(root, ["show", `${rev}:${file}`]);
  return res.status === 0 ? res.stdout : null;
}

/** The changed files of `from` to `to` (the work tree when null) among `files`, each { was, now }, a move's two paths in one. */
function pairs(root, from, to, files) {
  if (!files.length) return [];
  const parts = names(gitOut(root, ["diff", "-z", "--name-status", "-M", from, ...(to ? [to] : []), "--", ...literal(files)]));
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const status = parts[i];
    if (/^[RC]/.test(status)) {
      out.push({ was: parts[i + 1], now: parts[i + 2] });
      i += 2;
    } else {
      out.push({ was: status === "A" ? null : parts[i + 1], now: status === "D" ? null : parts[i + 1] });
      i += 1;
    }
  }
  // A move git does not see as one, as a small lockfile much changed: one taken away and one added, of one name, are a move.
  for (const added of out.filter((each) => !each.was)) {
    const gone = out.filter((each) => !each.now && path.basename(each.was) === path.basename(added.now));
    if (gone.length !== 1 || out.filter((each) => !each.was && path.basename(each.now) === path.basename(added.now)).length !== 1) continue;
    added.was = gone[0].was;
    out.splice(out.indexOf(gone[0]), 1);
  }
  return out;
}

/** The -U0 diff of one changed file, `--text` but for Bun's binary lockb, so a committed .gitattributes cannot show it as binary. */
function diffOf(root, from, to, { was, now }, untracked) {
  const text = (now ?? was).endsWith(".lockb") ? [] : ["--text"];
  if (untracked) return gitOut(root, ["diff", "--no-index", "-U0", ...DIFF_FLAGS, ...text, "--", "/dev/null", now], [0, 1]);
  return gitOut(root, ["diff", "-U0", "-M", ...DIFF_FLAGS, ...text, from, ...(to ? [to] : []), "--", ...literal([was, now].filter(Boolean))]);
}

/** One section of deps.diff, the committed change or the one not committed yet, added to `report`. */
function section(root, report, { label, from, to, changes }) {
  for (const change of changes) {
    const { was, now, untracked = false } = change;
    const file = now ?? was;
    const title = `${label}: ${JSON.stringify(file)}${was && now && was !== now ? `, moved from ${JSON.stringify(was)}` : ""}`;
    const before = was ? textAt(root, from, was) : null;
    const after = now ? textAt(root, to, now) : null;
    const base = path.basename(file);
    if (JSON_LOCKS.has(base)) {
      const [a, b] = [lockEntries(base, before), lockEntries(base, after)];
      if (!a || !b) report.look(`${title}: JSON.parse cannot read it ${!b ? "after" : "before"} the change, so nothing here compares its entries: read it whole.`);
      else for (const reason of entryReasons(a, b)) report.look(`${title}: ${reason}`);
    }
    report.change(`### ${title}`);
    const oldHosts = hostsIn(before);
    let removed = [];
    let added = [];
    let hunk = null;
    const endHunk = () => {
      if (hunk && !JSON_LOCKS.has(base)) {
        const why = hunkReason(removed, added);
        if (why) report.look(`${title}, ${hunk}: ${why}.`);
        const hosts = [...hostsIn(added.join("\n"))].filter((host) => !oldHosts.has(host));
        if (hosts.length) report.look(`${title}, ${hunk}: comes from ${hosts.join(", ")}, a host the file did not use.`);
      }
      removed = [];
      added = [];
    };
    for (const line of diffOf(root, from, to, change, untracked).split("\n")) {
      if (line.startsWith("@@")) {
        endHunk();
        hunk = line.match(/^@@[^@]*@@/)?.[0] ?? line;
        report.change(hunk);
      } else if (hunk && (line.startsWith("+") || line.startsWith("-"))) {
        (line.startsWith("+") ? added : removed).push(line.slice(1));
        if (leftOut(line.slice(1))) report.leftOut += 1;
        else report.change(line);
      } else if (!hunk && line && !line.startsWith("diff --git ") && !line.startsWith("index ") && !line.startsWith("--- ") && !line.startsWith("+++ ")) {
        report.change(line);
      }
    }
    endHunk();
  }
}

/** deps.diff's parts as they are built: what to look at first, and the change, each capped, with what the caps cut counted. */
class Report {
  constructor() {
    this.looks = [];
    this.lookCut = 0;
    this.lines = [];
    this.size = 0;
    this.cut = 0;
    this.leftOut = 0;
  }
  look(line) {
    if (this.looks.length < LOOK_CAP) this.looks.push(`- ${line}`);
    else this.lookCut += 1;
  }
  change(line) {
    if (this.size + line.length + 1 > CHANGE_CAP) this.cut += 1;
    else {
      this.lines.push(line);
      this.size += line.length + 1;
    }
  }
  text(since) {
    const lines = [
      `# The change since ${since} to the dependency files review.diffExclude leaves out of changes.diff. ${this.leftOut} changed ${this.leftOut === 1 ? "line that is" : "lines that are"} only a dependency and its range ${this.leftOut === 1 ? "is" : "are"} left out; each hunk's header gives the lines to read in the file.`,
      "",
      "## Look at these first",
      "",
      ...(this.looks.length ? this.looks : ["Nothing: no source or hash changes at the same version, no new host, and no escape."]),
      ...(this.lookCut ? [`- And ${this.lookCut} more, cut at ${LOOK_CAP}: this list is not whole, so say so in the review.`] : []),
      "",
      "## The change",
      "",
      ...this.lines,
      ...(this.cut ? [`Cut at ${CHANGE_CAP / 1024} KiB: ${this.cut} more lines are not shown, so this part is not whole; the list above covers the whole change.`] : []),
    ];
    return `${lines.join("\n")}\n`;
  }
}

/**
 * Write `dir`/deps.diff when a file review.depFiles names and review.diffExclude matches changed since `since`:
 * first the committed change, since..HEAD, which the gate holds, then the one not committed yet, so a work tree that
 * undoes a commit cannot hide it. `changed` is the scan's changed paths, for the untracked ones. Returns whether it
 * wrote the file; it throws when git fails, so a run never reads a part as no change.
 */
export function writeDepsDiff(root, dir, since, review, changed) {
  const excluded = matcher(review.diffExclude);
  const ours = (file) => excluded(file) && review.depFiles.includes(path.basename(file));
  const committed = names(gitOut(root, ["diff", "-z", "--name-only", "--no-renames", since, "HEAD"])).filter(ours);
  const working = names(gitOut(root, ["diff", "-z", "--name-only", "--no-renames", "HEAD"])).filter(ours);
  const candidates = [...new Set(changed)].filter((file) => file && ours(file));
  const untracked = candidates.length ? names(gitOut(root, ["ls-files", "-z", "--others", "--exclude-standard", "--", ...literal(candidates)])) : [];
  if (!committed.length && !working.length && !untracked.length) return false;
  const report = new Report();
  section(root, report, { label: `Committed since ${since}`, from: since, to: "HEAD", changes: pairs(root, since, "HEAD", committed) });
  const notCommitted = [...pairs(root, "HEAD", null, working), ...untracked.map((file) => ({ was: null, now: file, untracked: true }))];
  section(root, report, { label: "Not committed yet", from: "HEAD", to: null, changes: notCommitted });
  writeFileSync(path.join(dir, "deps.diff"), report.text(since));
  return true;
}

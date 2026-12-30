// Writes deps.diff, for the review's security pass: the change to each lockfile review.diffExclude leaves out of changes.diff, with what to look at first.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { matcher } from "../../config/lib/config.mjs";
import { gitRun, zPaths } from "../../../shared/process.mjs";
import { DIFF_FLAGS, literal } from "./changesdiff.mjs";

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

/** Every address in `text`, such as a `resolved` value's. */
const ADDRESS = /[a-z][a-z0-9+.-]*:\/\/[^\s"',}]*/gi;

/**
 * What an address fetches from, as WHATWG's URL reads it, which is how npm's and Yarn's fetchers read it:
 * { host, web } for http or https, web false for any other scheme, such as git+ssh or file; null for one URL
 * cannot read, or that has a user part, which can make the host hard to see.
 */
export function addressOf(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  return { host: url.hostname.toLowerCase(), web: url.protocol === "https:" || url.protocol === "http:", url };
}

/** The hosts of a lockfile's entries' sources, from addresses URL reads. */
const hostsOf = (entries) => new Set([...entries.values()].flatMap((each) => (each.source.match(ADDRESS) ?? []).map((address) => addressOf(address)?.host).filter(Boolean)));

/** A source that is not an address: "" or a registry version, as `ms@2.1.3` or Yarn's `ms@npm:2.1.3`, is a registry's; a path, `link:`, `file:`, `github:`, `workspace:`, or `patch:` is not. */
const registryWords = (source) => {
  const rest = source.replace(/^(?:@[^@/\s]+\/)?[^@\s]+@/, "");
  return !rest || rest.startsWith("npm:") || /^[\w.^~<>=| -]*$/.test(rest);
};

/** The package a registry tarball's path names, as `/@scope/ms/-/ms-2.1.3.tgz`, or "" for another kind of path. */
function tarballOf(url) {
  const name = url.pathname.match(/^\/(.+?)\/-\/[^/]+$/)?.[1];
  if (!name) return "";
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** One entry's record: its `name`, when known, `version`, `source`, where it comes from, and `integrity`, its hash. */
const record = (name, version, source, integrity) => ({ name, version: version ?? "", source: source ?? "", integrity: integrity ?? "" });

/** The name an npm entry's key gives, as `node_modules/a/node_modules/@scope/ms` gives `@scope/ms`. */
const npmName = (key) => key.slice(key.lastIndexOf("node_modules/") + "node_modules/".length);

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

/** npm's and Bun's entries, as JSON.parse reads them, so an escaped or repeated key counts as the package manager counts it. */
function jsonEntries(name, text) {
  const data = JSON.parse(name === "bun.lock" ? withoutTrailingCommas(text) : text);
  const entries = new Map();
  const str = (value) => (typeof value === "string" ? value : value == null ? "" : JSON.stringify(value));
  if (name === "bun.lock") {
    for (const [key, value] of Object.entries(data?.packages ?? {})) {
      const list = Array.isArray(value) ? value.map(str) : [str(value)];
      // The first item is `name@<what it resolved to>`: a version from the registry, or a source such as a URL or github:.
      const spec = list[0] ?? "";
      const at = spec.indexOf("@", 1);
      const resolved = at > 0 ? spec.slice(at + 1) : spec;
      const source = registryWords(spec) ? list.slice(1).filter((each) => each.includes("://")).join(" ") : resolved;
      entries.set(key, record(key, registryWords(spec) ? resolved : "", source, list.filter((each) => /^sha\d+-/.test(each)).join(" ")));
    }
    return entries;
  }
  const take = (key, value) => {
    const version = str(value?.version);
    // Lockfile v1 keeps a source that is not the registry's in `version`, as a URL or a git spec.
    const source = value?.link ? `link:${str(value?.resolved)}` : str(value?.resolved) || (/[:/]/.test(version) ? version : "");
    entries.set(key, record(str(value?.name) || npmName(key), version, source, str(value?.integrity)));
  };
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

/** A Yarn or pnpm key or value, its quotes taken off: JSON's rules for double quotes, YAML's for single; null for one no rule reads. */
function unquote(word) {
  if (word.startsWith('"')) {
    try {
      return JSON.parse(word);
    } catch {
      return null;
    }
  }
  return word.startsWith("'") && word.endsWith("'") ? word.slice(1, -1).replaceAll("''", "'") : word;
}

/** pnpm's flow map, as `{integrity: sha512-x, tarball: https://...}`, as an object; {} for a value that is not one. */
function flowMap(value) {
  const inner = value.match(/^\{(.*)\}$/)?.[1];
  if (inner == null) return {};
  return Object.fromEntries(inner.split(/,\s*/).map((pair) => pair.split(/:\s+/)).filter((pair) => pair.length === 2).map(([key, val]) => [unquote(key.trim()), unquote(val.trim())]));
}

/** The keys a Yarn or pnpm entry's fetch is read from. */
const FIELDS = new Set(["version", "resolved", "resolution", "integrity", "checksum", "tarball"]);

/**
 * Yarn's (v1 and later) and pnpm's entries, read by indentation: each key line opens an entry, and its fields are the
 * lines below it, in any order, so a reorder or a comment changes nothing. Returns { entries, odd }, `odd` each line
 * that could make what the package manager reads differ from this: a field given twice, a key no quote rule reads,
 * or a YAML anchor, alias, tag, or merge.
 */
function textEntries(text) {
  const fields = new Map();
  const odd = [];
  const stack = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const body = line.trim();
    if (!body || body.startsWith("#")) return;
    const indent = line.length - line.trimStart().length;
    while (stack.length && stack.at(-1).indent >= indent) stack.pop();
    if (/(?:^|[\s:[{,])[&*!][^\s,}\]]|<<\s*:/.test(body.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '""'))) odd.push(`line ${index + 1} holds a YAML anchor, alias, tag, or merge`);
    if (/:$/.test(body) && !/^\S+:\s+\S/.test(body)) {
      stack.push({ indent, key: body.slice(0, -1) });
      return;
    }
    const field = body.match(/^("(?:[^"\\]|\\.)*"|'[^']*'|[^\s:"']+):?\s+(.*)$/);
    if (!field || !stack.length) return;
    const key = unquote(field[1]);
    if (key == null) {
      odd.push(`line ${index + 1} has a key no quote rule reads`);
      return;
    }
    if (!FIELDS.has(key)) return;
    const id = stack.map((each) => each.key).join(" > ");
    const entry = fields.get(id) ?? {};
    if (key in entry) odd.push(`line ${index + 1} gives ${JSON.stringify(id)} a second ${key}`);
    entry[key] = unquote(field[2].replace(/\s+#.*$/, "").trim()) ?? field[2];
    fields.set(id, entry);
  });
  const entries = new Map();
  for (const [id, entry] of fields) {
    const flow = flowMap(entry.resolution ?? "");
    const pnpm = "integrity" in flow || "tarball" in flow || "directory" in flow || "repo" in flow;
    const source = pnpm ? flow.tarball || (flow.directory ? `file:${flow.directory}` : flow.repo ? `git:${flow.repo}#${flow.commit ?? ""}` : "") : entry.resolved || entry.resolution || entry.tarball || (/[:/]/.test(entry.version ?? "") ? entry.version : "");
    const spec = unquote(id.split(" > ").at(-1).split(/,\s*/)[0].trim()) ?? "";
    const at = spec.indexOf("@", 1);
    entries.set(id, record(at > 0 && !spec.includes("npm:") ? spec.slice(0, at).replace(/^\//, "") : "", entry.version, source, pnpm ? flow.integrity : entry.integrity || entry.checksum));
  }
  return { entries, odd };
}

/**
 * A lockfile's entries, by its file `name`: { entries, odd }, as `textEntries` gives them, for npm's and Bun's
 * JSON or Yarn's and pnpm's text; null for JSON no parse reads, and no entries for no text.
 */
export function lockEntries(name, text) {
  if (text == null) return { entries: new Map(), odd: [] };
  if (!JSON_LOCKS.has(name)) return textEntries(text);
  try {
    return { entries: jsonEntries(name, text), odd: [] };
  } catch {
    return null;
  }
}

/**
 * What changed between two lockfiles' entries that needs a look, each a line naming the entry and why: an address
 * URL cannot read or with a user part, a host the lockfile did not use, a source that leaves the registry, a
 * registry tarball named for another package, or a source or hash that changes at the same version.
 */
export function entryReasons(before, after) {
  const oldHosts = hostsOf(before);
  const reasons = [];
  const show = (was, now) => (was === now ? JSON.stringify(now) : `${JSON.stringify(was)} to ${JSON.stringify(now)}`);
  for (const [key, now] of after) {
    const was = before.get(key);
    if (was && was.version === now.version && was.source === now.source && was.integrity === now.integrity) continue;
    const why = [];
    const addresses = now.source.match(ADDRESS) ?? [];
    const read = addresses.map(addressOf);
    if (read.includes(null)) why.push("its address has a user part or is one URL cannot read, which can hide where it fetches from");
    const hosts = read.filter(Boolean).map((each) => each.host).filter((host) => host && !oldHosts.has(host));
    if (hosts.length) why.push(`it comes from ${[...new Set(hosts)].join(", ")}, a host the lockfile did not use`);
    if ((read.some((each) => each && !each.web) || (!addresses.length && !registryWords(now.source))) && (!was || was.source !== now.source)) why.push("it comes from somewhere other than a registry");
    const named = read.filter(Boolean).map((each) => tarballOf(each.url)).filter((each) => each && now.name && each !== now.name);
    if (named.length) why.push(`its tarball is ${named.join(", ")}'s, not ${now.name}'s`);
    if (was && was.version === now.version) why.push("its source or hash changes at the same version");
    if (why.length) reasons.push(`${JSON.stringify(key)}: ${why.join("; ")}; version ${show(was?.version ?? "", now.version)}, source ${show(was?.source ?? "", now.source)}, integrity ${show(was?.integrity ?? "", now.integrity)}`);
  }
  return reasons;
}

// A lockfile can pass git()'s 64 MiB; deps.diff reads up to 1 GiB of one.
const gitBig = (root, args) => gitRun(root, args, { maxBuffer: 1 << 30 });

/** git's output, or a thrown error that says which command failed: deps.diff is never written from a git that failed. */
function gitOut(root, args, ok = [0]) {
  const res = gitBig(root, args);
  if (ok.includes(res.status)) return res.stdout;
  throw new Error(`git ${args[0]} failed while writing deps.diff: ${String(res.stderr || res.error?.message || `exit ${res.status}`).trim()}`);
}

/** A file's text at `rev`, or in the work tree when `rev` is null; null when it is not there. */
function textAt(root, rev, file) {
  if (rev == null) return existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), "utf8") : null;
  const res = gitBig(root, ["show", `${rev}:${file}`]);
  return res.status === 0 ? res.stdout : null;
}

/** The changed files of `from` to `to` (the work tree when null) among `files`, each { was, now }, a move's two paths in one. */
function pairs(root, from, to, files) {
  if (!files.length) return [];
  const parts = zPaths(gitOut(root, ["diff", "-z", "--name-status", "-M", from, ...(to ? [to] : []), "--", ...literal(files)]));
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
    if (!base.endsWith(".lockb")) {
      const [a, b] = [lockEntries(base, before), lockEntries(base, after)];
      if (!a || !b) report.look(`${title}: JSON.parse cannot read it ${!b ? "after" : "before"} the change, so no check compared its entries: read it whole.`);
      else {
        for (const odd of b.odd.filter((each) => !a.odd.includes(each))) report.look(`${title}: ${odd}.`);
        for (const reason of entryReasons(a.entries, b.entries)) report.look(`${title}: ${reason}`);
      }
    }
    report.change(`### ${title}`);
    let hunk = null;
    for (const line of diffOf(root, from, to, change, untracked).split("\n")) {
      if (line.startsWith("@@")) {
        hunk = line.match(/^@@[^@]*@@/)?.[0] ?? line;
        report.change(hunk);
      } else if (hunk && (line.startsWith("+") || line.startsWith("-"))) {
        // An escape in Yarn's or pnpm's text can spell a key their parsers read and this one does not.
        if (!JSON_LOCKS.has(base) && line.includes("\\")) report.look(`${title}, ${hunk}: a changed line holds an escape, which can spell a key or an address.`);
        if (leftOut(line.slice(1))) report.leftOut += 1;
        else report.change(line);
      } else if (!hunk && line && !line.startsWith("diff --git ") && !line.startsWith("index ") && !line.startsWith("--- ") && !line.startsWith("+++ ")) {
        report.change(line);
      }
    }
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
      "Each item is what one of the scan's checks found, by parsing each side of the lockfile: an address with a user part or that URL cannot read, a host the lockfile did not use, a source other than a registry, a registry tarball named for another package, a source or hash changed at the same version, and in Yarn's and pnpm's text a field given twice, an escape, or a YAML anchor, alias, or tag. No item means no check matched, not that the change is safe.",
      "",
      ...(this.looks.length ? this.looks : ["No check matched."]),
      ...(this.lookCut ? [`- And ${this.lookCut} more, cut at ${LOOK_CAP}: this list is not whole, so say so in the review.`] : []),
      "",
      "## The change",
      "",
      ...this.lines,
      ...(this.cut ? [`Cut at ${CHANGE_CAP / 1024} KiB: ${this.cut} more lines are not shown, so this part is not whole; the checks above ran on the whole change, and the lockfile holds the rest.`] : []),
    ];
    return `${lines.join("\n")}\n`;
  }
}

/**
 * Write `dir`/deps.diff when a file review.depFiles names and review.diffExclude matches changed since any of `froms`,
 * each { since, sides, conflicts, words } as `runStart` gives them: first the committed changes, up to HEAD, which the
 * gate holds, then the one not committed yet, so a work tree that undoes a commit cannot hide it. A file git's own merge
 * at `since` conflicts in is compared with each side of that merge, whose text parses, not with git's marks; one
 * compared with the same text already is left out. `changed` is the scan's changed paths, for the untracked ones. Returns
 * whether it wrote the file; it throws when git fails, so a run never reads a part as no change.
 */
export function writeDepsDiff(root, dir, froms, review, changed) {
  const excluded = matcher(review.diffExclude);
  const ours = (file) => excluded(file) && review.depFiles.includes(path.basename(file));
  const differing = (...revs) => zPaths(gitOut(root, ["diff", "-z", "--name-only", "--no-renames", ...revs])).filter(ours);
  const working = differing("HEAD");
  const candidates = [...new Set(changed)].filter((file) => file && ours(file));
  const untracked = candidates.length ? zPaths(gitOut(root, ["ls-files", "-z", "--others", "--exclude-standard", "--", ...literal(candidates)])) : [];
  const report = new Report();
  const seen = new Set();
  let wrote = false;
  const compare = (from, words, files) => {
    const changes = pairs(root, from, "HEAD", files).filter((change) => {
      const key = `${change.now ?? change.was}\0${change.was ? gitOut(root, ["rev-parse", `${from}:${change.was}`]).trim() : ""}`;
      return !seen.has(key) && seen.add(key);
    });
    section(root, report, { label: `Committed since ${words}`, from, to: "HEAD", changes });
    wrote ||= changes.length > 0;
  };
  for (const { since, sides = [since], conflicts = [], words = since } of froms) {
    const marked = new Set(conflicts);
    compare(since, words, differing(since, "HEAD").filter((file) => !marked.has(file)));
    const inMarked = conflicts.filter(ours);
    if (inMarked.length) for (const side of sides) compare(side, `${side.slice(0, 7)}, one side of a merge that conflicted in it`, differing(side, "HEAD").filter((file) => marked.has(file)));
  }
  const notCommitted = [...pairs(root, "HEAD", null, working), ...untracked.map((file) => ({ was: null, now: file, untracked: true }))];
  if (!wrote && !notCommitted.length) return false;
  section(root, report, { label: "Not committed yet", from: "HEAD", to: null, changes: notCommitted });
  writeFileSync(path.join(dir, "deps.diff"), report.text(froms.map((from) => from.words ?? from.since).join(", and since ")));
  return true;
}

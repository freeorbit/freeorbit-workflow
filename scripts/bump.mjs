#!/usr/bin/env node
// `npm run bump <version> [title]`: the kit's version, written into every file
// that holds it: package.json, package-lock.json, the marketplace, and each
// plugin's plugin.json, which a test holds equal. CHANGELOG.md gets its
// `## v<version>: <title>` heading at the top when it has none yet. It refuses
// a version that is not major.minor.patch with an optional -pre-release, or
// not after the one in package.json, and writes nothing then. For the kit's own releases only; a project's release
// commands are `wf release`.

import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][\dA-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][\dA-Za-z-]*))*))?$/;

/** A version's parts, or null when it is not semver: { core: [major, minor, patch], pre: [identifiers] }. */
export function parseVersion(text) {
  const match = SEMVER.exec(String(text ?? ""));
  if (!match) return null;
  return { core: match.slice(1, 4).map(Number), pre: match[4] ? match[4].split(".") : [] };
}

/** Below 0, 0, or above 0, as semver orders two versions: a pre-release comes before its release. */
export function compareVersions(a, b) {
  const [x, y] = [parseVersion(a), parseVersion(b)];
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] - y.core[i];
  if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length;
  for (let i = 0; i < Math.min(x.pre.length, y.pre.length); i++) {
    const [p, q] = [x.pre[i], y.pre[i]];
    if (p === q) continue;
    const [pn, qn] = [/^\d+$/.test(p), /^\d+$/.test(q)];
    if (pn && qn) return Number(p) - Number(q);
    if (pn !== qn) return pn ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return x.pre.length - y.pre.length;
}

/** Each JSON file that holds the version, as a path from the kit's root: the package, its lockfile, the marketplace, and each plugin it lists. */
export function versionFiles(root) {
  const marketplace = JSON.parse(readFileSync(path.join(root, ".claude-plugin", "marketplace.json"), "utf8"));
  const plugins = marketplace.plugins.map((entry) => path.posix.join(entry.source, ".claude-plugin", "plugin.json"));
  return ["package.json", "package-lock.json", ".claude-plugin/marketplace.json", ...new Set(plugins)].filter((file) => existsSync(path.join(root, file)));
}

/** The text with each `"version": "<from>"` set to `to`, keeping the file's own layout. */
function withVersion(text, from, to) {
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`("version"\\s*:\\s*")${escaped}(")`, "g"), `$1${to}$2`);
}

/** package-lock.json with its root package at `to`, where it was at `from`, in npm's layout. */
function lockWithVersion(text, from, to) {
  const lock = JSON.parse(text);
  if (lock.version === from) lock.version = to;
  if (lock.packages?.[""]?.version === from) lock.packages[""].version = to;
  return `${JSON.stringify(lock, null, 2)}\n`;
}

/** Every version a file holds that is meant to be the kit's: the top one, each marketplace entry's, and the lockfile's root package's. */
function versionsIn(file, json) {
  if (file === "package-lock.json") return [json.version, json.packages?.[""]?.version];
  if (file.endsWith("marketplace.json")) return json.plugins.map((entry) => entry.version);
  return [json.version];
}

/** CHANGELOG.md with the version's heading above the newest one, or as it is when the heading is there. */
export function withHeading(changelog, version, title) {
  if (new RegExp(`^## v${version.replace(/\./g, "\\.")}(:|$)`, "m").test(changelog)) return changelog;
  if (!title) throw new Error(`CHANGELOG.md has no "## v${version}" heading; give its title: npm run bump ${version} "<what changed>"`);
  const heading = `## v${version}: ${title}\n\n`;
  const at = changelog.search(/^## v/m);
  return at < 0 ? `${changelog.trimEnd()}\n\n${heading}` : changelog.slice(0, at) + heading + changelog.slice(at);
}

/**
 * Writes the version into every file that holds it, and the changelog heading, and returns the files it changed.
 * Throws before any write on a version that is not semver or not after the package's, or a file left out of step.
 * package.json is written last, so a run a failed write stopped can run again with the same version.
 */
export function bump(root, version, title = "") {
  if (/^[^+]+\+/.test(version) && parseVersion(version.split("+")[0])) throw new Error(`${version} has build metadata (+...), which kit versions do not use; give ${version.split("+")[0]}`);
  if (!parseVersion(version)) throw new Error(`${version} is not a semver version, such as 1.60.0 or 1.60.0-rc.1`);
  const current = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version;
  if (!parseVersion(current)) throw new Error(`package.json's version, ${current}, is not semver; set it by hand, then run again`);
  if (compareVersions(version, current) <= 0) throw new Error(`${version} is not after ${current}, the version in package.json`);
  const writes = new Map();
  for (const file of versionFiles(root)) {
    const before = readFileSync(path.join(root, file), "utf8");
    // The lockfile is npm's own JSON, and a dependency there may share the version, so only its root package is set.
    const after = file === "package-lock.json" ? lockWithVersion(before, current, version) : withVersion(before, current, version);
    const stale = versionsIn(file, JSON.parse(after)).filter((found) => found !== version);
    if (stale.length) throw new Error(`${file} holds ${stale.join(", ")}, not ${current} as package.json does; set it to ${current} and run again`);
    if (after !== before) writes.set(file, after);
  }
  const changelogFile = path.join(root, "CHANGELOG.md");
  const changelog = readFileSync(changelogFile, "utf8");
  const withNew = withHeading(changelog, version, title);
  if (withNew !== changelog) writes.set("CHANGELOG.md", withNew);
  // package.json last: until it is written, its old version lets the same bump run again after a failed write.
  const order = [...writes.keys()].sort((a, b) => (a === "package.json") - (b === "package.json"));
  for (const file of order) writeFileSync(path.join(root, file), writes.get(file));
  return order;
}

// Node gives this module's real path, so the path it was run by is resolved through links to compare.
const runAsScript = () => {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
};

if (runAsScript()) {
  const [version, ...words] = process.argv.slice(2);
  if (!version || version.startsWith("-")) {
    console.log("Usage: npm run bump <version> [title]   such as: npm run bump 1.60.0 \"wf features prints each feature\"");
    process.exit(2);
  }
  try {
    const root = fileURLToPath(new URL("../", import.meta.url));
    for (const file of bump(root, version, words.join(" "))) console.log(`wrote ${file}`);
    console.log(`The kit is at ${version}. Write the changelog entry under its heading, then commit; the maintainer tags v${version} after the merge.`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

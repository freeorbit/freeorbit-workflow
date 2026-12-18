import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { bump, compareVersions, parseVersion, versionFiles, withHeading } from "../scripts/bump.mjs";

const KIT = fileURLToPath(new URL("../", import.meta.url));
const read = (root, file) => readFileSync(join(root, file), "utf8");

/** A copy of the kit's version files and changelog, to bump without touching the kit. */
const copies = [];
after(() => copies.forEach((root) => rmSync(root, { recursive: true, force: true })));

function copy() {
  const root = mkdtempSync(join(tmpdir(), "wf-bump-"));
  copies.push(root);
  for (const file of [...versionFiles(KIT), "CHANGELOG.md"]) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    cpSync(join(KIT, file), join(root, file));
  }
  return root;
}

/** The version after the kit's, a patch up. */
function next() {
  const { core } = parseVersion(JSON.parse(read(KIT, "package.json")).version);
  return `${core[0]}.${core[1]}.${core[2] + 1}`;
}

test("a bump writes the version into every file that holds it, and the changelog's heading, keeping each file's layout", () => {
  const root = copy();
  const version = next();
  const current = JSON.parse(read(root, "package.json")).version;
  const before = Object.fromEntries(versionFiles(root).map((file) => [file, read(root, file)]));
  const wrote = bump(root, version, "a test release");
  assert.deepEqual(wrote.sort(), [...versionFiles(root), "CHANGELOG.md"].sort());
  for (const file of versionFiles(root)) {
    // Only the version changed: putting the old one back gives the file as it was.
    assert.equal(read(root, file).replaceAll(`"${version}"`, `"${current}"`), before[file], `${file} keeps its layout`);
  }
  const marketplace = JSON.parse(read(root, ".claude-plugin/marketplace.json"));
  for (const entry of marketplace.plugins) {
    assert.equal(entry.version, version, `${entry.name} in the marketplace`);
    assert.equal(JSON.parse(read(root, join(entry.source, ".claude-plugin", "plugin.json"))).version, version, `${entry.name}'s plugin.json`);
  }
  const lock = JSON.parse(read(root, "package-lock.json"));
  assert.equal(lock.version, version);
  assert.equal(lock.packages[""].version, version);
  assert.match(read(root, "CHANGELOG.md"), new RegExp(`\\n## v${version.replace(/\./g, "\\.")}: a test release\\n\\n## v${current.replace(/\./g, "\\.")}: `));
});

test("a version that is not semver, or not after the current one, is refused and nothing is written", () => {
  const root = copy();
  const current = JSON.parse(read(root, "package.json")).version;
  const files = [...versionFiles(root), "CHANGELOG.md"];
  const before = files.map((file) => read(root, file));
  assert.throws(() => bump(root, "v1.2.3", "x"), /not a semver version/);
  assert.throws(() => bump(root, "1.2", "x"), /not a semver version/);
  assert.throws(() => bump(root, "9.0.0+build.5", "x"), /build metadata \(\+\.\.\.\), which kit versions do not use; give 9\.0\.0/);
  assert.throws(() => bump(root, current, "x"), /is not after/);
  assert.throws(() => bump(root, "0.1.0", "x"), /is not after/);
  assert.deepEqual(files.map((file) => read(root, file)), before);
});

test("a file left at another version stops the bump before anything is written", () => {
  const plugin = join(JSON.parse(read(KIT, ".claude-plugin/marketplace.json")).plugins[0].source, ".claude-plugin", "plugin.json").split("\\").join("/");
  const rows = [
    ["the lockfile's root package", "package-lock.json", (json) => (json.packages[""].version = "0.67.1")],
    ["a plugin's own manifest", plugin, (json) => (json.version = "0.1.0")],
    ["a marketplace entry", ".claude-plugin/marketplace.json", (json) => (json.plugins.at(-1).version = "0.1.0")],
  ];
  for (const [what, file, stale] of rows) {
    const root = copy();
    const json = JSON.parse(read(root, file));
    stale(json);
    writeFileSync(join(root, file), `${JSON.stringify(json, null, 2)}\n`);
    const packageBefore = read(root, "package.json");
    assert.throws(() => bump(root, next(), "x"), new RegExp(`${file.replace(/[.]/g, "\\.")} holds 0\\.`), what);
    assert.equal(read(root, "package.json"), packageBefore, `${what}: package.json is not written`);
  }
});

test("a bump a failed write stopped runs again with the same version, since package.json is written last", () => {
  const root = copy();
  const version = next();
  // As a run that wrote every file but package.json leaves them.
  for (const file of versionFiles(root).filter((file) => file !== "package.json")) {
    const current = JSON.parse(read(root, "package.json")).version;
    writeFileSync(join(root, file), read(root, file).replaceAll(`"${current}"`, `"${version}"`));
  }
  assert.deepEqual(bump(root, version, "again"), ["CHANGELOG.md", "package.json"]);
  assert.equal(JSON.parse(read(root, "package.json")).version, version);
});

test("a changelog with the version's heading is left as it is, and one without it needs a title", () => {
  const log = "# Changelog\n\nIntro.\n\n## v2.0.0: big\n\n## v1.0.0: first\n";
  assert.equal(withHeading(log, "2.0.0", ""), log);
  assert.equal(withHeading(log, "2.1.0", "next"), "# Changelog\n\nIntro.\n\n## v2.1.0: next\n\n## v2.0.0: big\n\n## v1.0.0: first\n");
  assert.throws(() => withHeading(log, "2.1.0", ""), /give its title/);
  // 2.0.0 is not 2.0.0-rc.1's heading.
  assert.match(withHeading("## v2.0.0-rc.1: rc\n", "2.0.0", "final"), /^## v2\.0\.0: final\n\n## v2\.0\.0-rc\.1/);
});

test("versions are ordered as semver orders them, pre-releases before their release", () => {
  const ordered = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0", "1.9.0", "1.10.0", "2.0.0"];
  for (let i = 1; i < ordered.length; i++) {
    assert.ok(compareVersions(ordered[i - 1], ordered[i]) < 0, `${ordered[i - 1]} < ${ordered[i]}`);
    assert.ok(compareVersions(ordered[i], ordered[i - 1]) > 0, `${ordered[i]} > ${ordered[i - 1]}`);
  }
  assert.equal(compareVersions("1.2.3", "1.2.3"), 0);
  assert.equal(parseVersion("01.2.3"), null);
});

test("the command line says how to use it, and exits 1 with the reason on a refusal", () => {
  const script = join(KIT, "scripts", "bump.mjs");
  const usage = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(usage.status, 2);
  assert.match(usage.stdout, /Usage: npm run bump <version>/);
  const refused = spawnSync(process.execPath, [script, "not-a-version"], { encoding: "utf8" });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /not a semver version/);
});

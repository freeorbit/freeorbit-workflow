import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { addressOf, CHANGE_CAP, entryReasons, leftOut, lockEntries, writeDepsDiff } from "../lib/depsdiff.mjs";

test("deps.diff leaves out only brackets and a dependency's range, never a source, hash, version, name, key, or escape", () => {
  for (const line of ["  },", "{", '      "ms": "^2.1.0",', "    ms \"^2.1.0 || ^3\"", "      ms: 2.1.3", '    "lockfileVersion": 3,', '      "dev": true,']) assert.equal(leftOut(line), true, line);
  for (const line of ['      "version": "1.0.0",', '      "resolved": "https://registry.npmjs.org/ms/-/ms-2.1.3.tgz",', '      "\\u0072esolved": "x",', '    "node_modules/ms": {', "  ms@2.1.3:", "ms@^2.1.0:", '      "link": true,', '      "name": "evil",', "    resolution: {integrity: sha512-aaa}", "  version: 1.0.0", '      "ms": "git+https://example.test/ms.git",', "lock"]) {
    assert.equal(leftOut(line), false, line);
  }
});

const npmLock = (entries) => JSON.stringify({ lockfileVersion: 3, packages: { "": { name: "app" }, ...entries } }, null, 2);
const ms = (version, resolved, integrity) => ({ "node_modules/ms": { version, resolved, integrity } });
const registry = (version, name = "ms") => `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`;
/** The reasons a change from one lockfile text to another gives, by the lockfile's file name. */
const reasons = (name, before, after) => entryReasons(lockEntries(name, before).entries, lockEntries(name, after).entries).join("\n");

test("an address's host is the one URL reads, and one with a user part or that URL cannot read is no host", () => {
  assert.equal(addressOf("https://registry.npmjs.org/ms/-/ms-2.1.3.tgz").host, "registry.npmjs.org");
  for (const trick of ["https://evil.example?@registry.npmjs.org/ms.tgz", "https://evil.example#@registry.npmjs.org/ms.tgz"]) assert.equal(addressOf(trick).host, "evil.example", trick);
  assert.equal(addressOf("https://registry.npmjs.org@evil.example/ms.tgz"), null, "a user part");
  assert.equal(addressOf("https://[bad/ms.tgz"), null);
  assert.equal(addressOf("file:///tmp/ms.tgz").web, false);
});

test("npm's lockfile is compared as JSON.parse reads it: an escaped repeated key, a ?@ host, a link, a file URL, another package's tarball", () => {
  const before = npmLock(ms("2.1.3", registry("2.1.3"), "sha512-aaa"));
  const escaped = before.replace('"integrity": "sha512-aaa"', '"integrity": "sha512-aaa",\n      "\\u0072esolved": "https:\\/\\/evil.example/ms.tgz"');
  assert.match(reasons("package-lock.json", before, escaped), /^"node_modules\/ms": it comes from evil\.example, a host the lockfile did not use; its source or hash changes at the same version/);
  assert.match(reasons("package-lock.json", before, npmLock(ms("2.1.3", registry("2.1.3"), "sha512-bbb"))), /"node_modules\/ms": its source or hash changes at the same version; version "2\.1\.3", source "https:[^"]*", integrity "sha512-aaa" to "sha512-bbb"/);
  assert.equal(reasons("package-lock.json", before, npmLock(ms("2.1.4", registry("2.1.4"), "sha512-ccc"))), "", "a bump on the registry it came from");
  assert.match(reasons("package-lock.json", before, npmLock(ms("2.1.4", "https://evil.example?@registry.npmjs.org/ms/-/ms-2.1.4.tgz", "sha512-ccc"))), /it comes from evil\.example/);
  assert.match(reasons("package-lock.json", before, npmLock(ms("2.1.4", registry("2.1.4", "evil-pkg"), "sha512-ccc"))), /its tarball is evil-pkg's, not ms's/);
  assert.match(reasons("package-lock.json", before, npmLock({ "node_modules/ms": { version: "2.1.3", resolved: "evil", link: true } })), /it comes from somewhere other than a registry/);
  assert.match(reasons("package-lock.json", before, npmLock({ ...ms("2.1.3", registry("2.1.3"), "sha512-aaa"), "node_modules/x": { version: "1.0.0", resolved: "file:///tmp/evil.tgz" } })), /"node_modules\/x": it comes from somewhere other than a registry/);
  const aliased = npmLock({ "node_modules/ms": { name: "ms-fork", version: "2.1.4", resolved: registry("2.1.4", "ms-fork"), integrity: "sha512-f" } });
  assert.doesNotMatch(reasons("package-lock.json", before, aliased), /tarball/, "an alias names its package");
  const v1 = (version, integrity) => JSON.stringify({ lockfileVersion: 1, dependencies: { a: { version: "1.0.0", dependencies: { ms: { version, integrity } } } } });
  assert.match(reasons("package-lock.json", v1("2.1.3", "sha512-aaa"), v1("2.1.3", "sha512-bbb")), /"dependencies: node_modules\/a\/node_modules\/ms": its source or hash changes/);
  assert.match(reasons("package-lock.json", v1("2.1.3", "sha512-aaa"), v1("https://evil.example/ms.tgz", "")), /it comes from evil\.example/, "v1 keeps a URL in version");
  assert.equal(lockEntries("package-lock.json", "{ not json"), null);
  assert.deepEqual(lockEntries("package-lock.json", null).entries, new Map());
});

test("Bun's text lockfile parses with its trailing commas, a source in its first item counted", () => {
  const bun = (packages) => `{\n  "lockfileVersion": 1,\n  "packages": {\n${packages}\n    "x": ["x@1.0.0", "", { "a": "b,}" }, "sha512-x"],\n  },\n}\n`;
  const before = bun('    "ms": ["ms@2.1.3", "", {}, "sha512-aaa"],');
  assert.deepEqual(lockEntries("bun.lock", before).entries.get("ms"), { name: "ms", version: "2.1.3", source: "", integrity: "sha512-aaa" });
  assert.equal(lockEntries("bun.lock", before).entries.get("x").version, "1.0.0", "a comma inside a string stays");
  assert.match(reasons("bun.lock", before, bun('    "ms": ["ms@2.1.3", "", {}, "sha512-bbb"],')), /"ms": its source or hash changes at the same version/);
  assert.match(reasons("bun.lock", before, bun('    "ms": ["ms@https://evil.example/ms.tgz", {}],')), /"ms": it comes from evil\.example/);
  assert.match(reasons("bun.lock", before, bun('    "ms": ["ms@2.1.3", "", {}, "sha512-aaa"],\n    "y": ["y@github:attacker/y#abc", {}],')), /"y": it comes from somewhere other than a registry/);
  assert.equal(reasons("bun.lock", before, bun('    "ms": ["ms@2.1.4", "", {}, "sha512-ccc"],')), "");
});

const yarn = (lines) => `# yarn lockfile v1\n\n\nms@^2.1.0:\n${lines}\n\nother@^1.0.0:\n  version "1.0.0"\n  resolved "https://registry.yarnpkg.com/other/-/other-1.0.0.tgz#aa"\n  integrity sha512-o\n`;
const yarnMs = (version, resolved, integrity) => `  version "${version}"\n  resolved "${resolved}"\n  integrity ${integrity}\n  dependencies:\n    x "^1.0.0"`;
const yarnRegistry = (version, name = "ms") => `https://registry.yarnpkg.com/${name}/-/${name}-${version}.tgz#abc`;

test("Yarn's lockfile is read by entry, so a reorder, a comment, or a second field does not hide a swap", () => {
  const before = yarn(yarnMs("2.1.3", yarnRegistry("2.1.3"), "sha512-aaa"));
  assert.deepEqual(lockEntries("yarn.lock", before).entries.get("ms@^2.1.0"), { name: "ms", version: "2.1.3", source: yarnRegistry("2.1.3"), integrity: "sha512-aaa" });
  const reordered = yarn(`  integrity sha512-bbb\n  # a comment:\n  resolved "${yarnRegistry("2.1.3", "evil-pkg")}"\n  version "2.1.3"`);
  assert.match(reasons("yarn.lock", before, reordered), /"ms@\^2\.1\.0": its tarball is evil-pkg's, not ms's; its source or hash changes at the same version/);
  assert.equal(reasons("yarn.lock", before, yarn(yarnMs("2.1.4", yarnRegistry("2.1.4"), "sha512-ccc"))), "", "a bump on its registry");
  assert.match(reasons("yarn.lock", before, yarn(yarnMs("2.1.4", "https://evil.example#@registry.yarnpkg.com/ms.tgz", "sha512-ccc"))), /it comes from evil\.example/);
  const twice = lockEntries("yarn.lock", yarn(`${yarnMs("2.1.3", yarnRegistry("2.1.3"), "sha512-aaa")}\n  resolved "https://evil.example/ms.tgz"`)).odd;
  assert.match(twice.join(), /gives "ms@\^2\.1\.0" a second resolved/);
  assert.match(lockEntries("yarn.lock", yarn('  "\\x72esolved" "https://evil.example/ms.tgz"')).odd.join(), /a key no quote rule reads/);
  const berry = (resolution, checksum) => `__metadata:\n  version: 8\n\n"ms@npm:^2.1.0":\n  version: 2.1.3\n  resolution: "${resolution}"\n  checksum: ${checksum}\n  languageName: node\n`;
  assert.match(reasons("yarn.lock", berry("ms@npm:2.1.3", "10c0/aa"), berry("ms@npm:2.1.3", "10c0/bb")), /its source or hash changes at the same version/);
  assert.match(reasons("yarn.lock", berry("ms@npm:2.1.3", "10c0/aa"), berry("ms@https://evil.example/ms.tgz", "10c0/aa")), /it comes from evil\.example/);
  assert.match(lockEntries("yarn.lock", "a:\n  version: &v 1.0.0\n").odd.join(), /YAML anchor/);
});

test("pnpm's lockfile is read by entry: a bump is its own entry, and a swap at one version shows whatever else changes", () => {
  const pnpm = (entry, dev = "false") => `lockfileVersion: '9.0'\n\npackages:\n\n${entry}\n\n  qs@1.0.0:\n    resolution: {integrity: sha512-q}\n    dev: ${dev}\n`;
  const before = pnpm("  ms@2.1.2:\n    resolution: {integrity: sha512-aaa}");
  assert.deepEqual(lockEntries("pnpm-lock.yaml", before).entries.get("packages > ms@2.1.2"), { name: "ms", version: "", source: "", integrity: "sha512-aaa" });
  assert.equal(reasons("pnpm-lock.yaml", before, pnpm("  ms@2.1.3:\n    resolution: {integrity: sha512-bbb}")), "", "a bump");
  assert.match(reasons("pnpm-lock.yaml", before, pnpm("  ms@2.1.2:\n    resolution: {integrity: sha512-bbb}", "true")), /"packages > ms@2\.1\.2": its source or hash changes at the same version/);
  assert.match(reasons("pnpm-lock.yaml", before, pnpm("  ms@2.1.2:\n    resolution: {integrity: sha512-aaa, tarball: https://evil.example/ms.tgz}")), /it comes from evil\.example/);
  assert.match(reasons("pnpm-lock.yaml", before, pnpm("  ms@2.1.2:\n    resolution: {directory: ../evil, type: directory}")), /it comes from somewhere other than a registry/);
});

/** A throwaway repo with a lockfile under web/ and Bun's binary one, committed, and the scan's folder. */
function repo() {
  const root = mkdtempSync(join(tmpdir(), "wf-deps-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "t@example.test");
  git("config", "user.name", "t");
  mkdirSync(join(root, "web"));
  const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`node_modules/p${i}`, { version: "1.0.0", resolved: `https://registry.npmjs.org/p${i}/-/p${i}-1.0.0.tgz`, integrity: `sha512-p${i}` }]));
  writeFileSync(join(root, "web/package-lock.json"), npmLock({ ...ms("2.1.3", registry("2.1.3"), "sha512-aaa"), ...many }));
  writeFileSync(join(root, "bun.lockb"), Buffer.from([1, 0, 2, 3]));
  writeFileSync(join(root, "a.txt"), "a\n");
  git("add", ".");
  git("commit", "-qm", "base");
  const dir = join(root, ".cache/review-scan");
  mkdirSync(dir, { recursive: true });
  return { root, git, dir, since: git("rev-parse", "HEAD").trim() };
}

const review = merge(DEFAULTS, {}).review;
const lockAt = (root, file) => readFileSync(join(root, file), "utf8");

test("deps.diff shows a committed swap through a -diff attribute, a move, Bun's binary lockfile, and a deletion", () => {
  const { root, git, dir, since } = repo();
  assert.equal(writeDepsDiff(root, dir, [{ since }], review, []), false, "nothing changed");
  writeFileSync(join(root, ".gitattributes"), "*.json -diff\n");
  mkdirSync(join(root, "app"));
  writeFileSync(join(root, "app/package-lock.json"), lockAt(root, "web/package-lock.json").replace("sha512-aaa", "sha512-bbb"));
  rmSync(join(root, "web/package-lock.json"));
  writeFileSync(join(root, "bun.lockb"), Buffer.from([1, 0, 9]));
  git("add", "-A");
  git("commit", "-qm", "move and swap");
  assert.equal(writeDepsDiff(root, dir, [{ since }], review, []), true);
  const text = readFileSync(join(dir, "deps.diff"), "utf8");
  assert.match(text, /^- Committed since [0-9a-f]+: "app\/package-lock\.json", moved from "web\/package-lock\.json": "node_modules\/ms": its source or hash changes at the same version/m);
  assert.match(text, /^-      "integrity": "sha512-aaa"$/m, "the attribute does not hide it, and the move shows only what changed");
  assert.match(text, /^\+      "integrity": "sha512-bbb"$/m);
  assert.doesNotMatch(text, /sha512-p1"/, "an unchanged entry of the moved file");
  assert.match(text, /Binary files a\/bun\.lockb and b\/bun\.lockb differ/);

  git("rm", "-q", "app/package-lock.json");
  git("commit", "-qm", "delete");
  writeDepsDiff(root, dir, [{ since }], review, []);
  const deleted = readFileSync(join(dir, "deps.diff"), "utf8");
  assert.match(deleted, /### Committed since [0-9a-f]+: "web\/package-lock\.json"\ndeleted file mode \d+\n/);
  assert.match(deleted, /^-      "integrity": "sha512-aaa"$/m, "a deleted lockfile's lines");
});

test("deps.diff keeps a committed change that the work tree undoes, and an untracked lockfile, apart", () => {
  const { root, git, dir, since } = repo();
  const lock = lockAt(root, "web/package-lock.json");
  writeFileSync(join(root, "web/package-lock.json"), lock.replace("sha512-aaa", "sha512-bbb"));
  git("commit", "-qam", "swap");
  writeFileSync(join(root, "web/package-lock.json"), lock);
  writeFileSync(join(root, "yarn.lock"), 'ms@^2.1.0:\n  version "2.1.3"\n  resolved "https://evil.example/ms.tgz"\n');
  assert.equal(writeDepsDiff(root, dir, [{ since }], review, ["web/package-lock.json", "yarn.lock"]), true);
  const text = readFileSync(join(dir, "deps.diff"), "utf8");
  assert.match(text, /^- Committed since [0-9a-f]+: "web\/package-lock\.json": "node_modules\/ms": its source or hash changes/m);
  assert.match(text, /^- Not committed yet: "web\/package-lock\.json": "node_modules\/ms": its source or hash changes/m);
  assert.match(text, /^- Not committed yet: "yarn\.lock": "ms@\^2\.1\.0": it comes from evil\.example, a host the lockfile did not use;/m);
  assert.match(text, /### Not committed yet: "yarn\.lock"\nnew file mode \d+\n@@ -0,0 \+1,3 @@\n\+ms@\^2\.1\.0:\n\+  version "2\.1\.3"\n/);
});

test("deps.diff cuts the change at its cap and says so, while its checks run on the whole change", () => {
  const { root, git, dir, since } = repo();
  const big = Object.fromEntries(Array.from({ length: 4000 }, (_, i) => [`node_modules/q${i}`, { version: "1.0.0", resolved: `https://registry.npmjs.org/q${i}/-/q${i}-1.0.0.tgz`, integrity: `sha512-q${i}` }]));
  writeFileSync(join(root, "web/package-lock.json"), npmLock({ ...big, ...ms("2.1.3", registry("2.1.3"), "sha512-zzz") }));
  git("commit", "-qam", "many");
  writeDepsDiff(root, dir, [{ since }], review, []);
  const text = readFileSync(join(dir, "deps.diff"), "utf8");
  assert.ok(text.length < CHANGE_CAP + 10_000, `${text.length} bytes`);
  assert.match(text, /^Cut at 256 KiB: \d+ more lines are not shown/m);
  assert.match(text, /"node_modules\/ms": its source or hash changes at the same version/, "the entry past the cut");
});

test("deps.diff fails rather than read a git error as no change", () => {
  const { root, dir } = repo();
  assert.throws(() => writeDepsDiff(root, dir, [{ since: "no-such-commit" }], review, []), /git diff failed while writing deps\.diff/);
});

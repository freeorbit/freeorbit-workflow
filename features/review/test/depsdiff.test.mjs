import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { CHANGE_CAP, entryReasons, hunkReason, leftOut, lockEntries, writeDepsDiff } from "../lib/depsdiff.mjs";

test("deps.diff leaves out only brackets and a dependency's range, never a source, hash, version, name, key, or escape", () => {
  for (const line of ["  },", "{", '      "ms": "^2.1.0",', "    ms \"^2.1.0 || ^3\"", "      ms: 2.1.3", '    "lockfileVersion": 3,', '      "dev": true,']) assert.equal(leftOut(line), true, line);
  for (const line of ['      "version": "1.0.0",', '      "resolved": "https://registry.npmjs.org/ms/-/ms-2.1.3.tgz",', '      "\\u0072esolved": "x",', '    "node_modules/ms": {', "  ms@2.1.3:", "ms@^2.1.0:", '      "link": true,', '      "name": "evil",', "    resolution: {integrity: sha512-aaa}", "  version: 1.0.0", '      "ms": "git+https://example.test/ms.git",', "lock"]) {
    assert.equal(leftOut(line), false, line);
  }
});

test("a hunk of a text lockfile needs a look when only a source or hash changes, it holds an escape, or it adds a source with no key", () => {
  assert.match(hunkReason(["    resolution: {integrity: sha512-aaa}"], ["    resolution: {integrity: sha512-bbb}"]), /only a source or a hash changes/);
  assert.equal(hunkReason(["  ms@2.1.2:", "    resolution: {integrity: sha512-aaa}"], ["  ms@2.1.3:", "    resolution: {integrity: sha512-bbb}"]), null, "a pnpm bump, its version in the key line");
  assert.match(hunkReason(['    "ms": ["ms@2.1.3", "", {}, "sha512-aaa"],'], ['    "ms": ["ms@2.1.3", "", {}, "sha512-bbb"],']), /only a source or a hash changes/);
  assert.equal(hunkReason(['    "ms": ["ms@2.1.2", "", {}, "sha512-aaa"],'], ['    "ms": ["ms@2.1.3", "", {}, "sha512-bbb"],']), null);
  assert.match(hunkReason([], ['  resolved "https://example.test/ms.tgz"']), /adds a source, hash, or version with no package's key line/);
  assert.equal(hunkReason([], ["ms@^2.1.0:", '  version "2.1.3"', '  resolved "https://registry.yarnpkg.com/ms/-/ms-2.1.3.tgz"']), null, "a new package, with its key");
  assert.match(hunkReason([], ['  "\\x72esolution": x']), /escape/);
  assert.equal(hunkReason(['    "ms": "^2.1.0"'], ['    "ms": "^2.2.0"']), null);
});

const npmLock = (entries) => JSON.stringify({ lockfileVersion: 3, packages: { "": { name: "app" }, ...entries } }, null, 2);
const ms = (version, resolved, integrity) => ({ "node_modules/ms": { version, resolved, integrity } });
const registry = (version) => `https://registry.npmjs.org/ms/-/ms-${version}.tgz`;

test("a JSON lockfile is compared by what its parse reads, so an escaped repeated key that swaps a source shows", () => {
  const before = lockEntries("package-lock.json", npmLock(ms("2.1.3", registry("2.1.3"), "sha512-aaa")));
  const swapped = npmLock(ms("2.1.3", registry("2.1.3"), "sha512-aaa")).replace('"integrity": "sha512-aaa"', '"integrity": "sha512-aaa",\n      "\\u0072esolved": "https:\\/\\/evil.example/ms.tgz"');
  assert.match(entryReasons(before, lockEntries("package-lock.json", swapped)).join("\n"), /^"node_modules\/ms": comes from evil\.example, a host the lockfile did not use/);
  assert.match(entryReasons(before, lockEntries("package-lock.json", npmLock(ms("2.1.3", registry("2.1.3"), "sha512-bbb")))).join(), /"node_modules\/ms": its source or hash changes at the same version; version "2\.1\.3", resolved "https:[^"]*", integrity "sha512-aaa" to "sha512-bbb"/);
  assert.deepEqual(entryReasons(before, lockEntries("package-lock.json", npmLock(ms("2.1.4", registry("2.1.4"), "sha512-ccc")))), [], "a bump on the registry it came from");
  assert.match(entryReasons(new Map(), lockEntries("package-lock.json", npmLock({ "node_modules/local": { version: "1.0.0", resolved: "vendor/local" } }))).join(), /a new entry that comes from a path/);
  const v1 = (integrity) => JSON.stringify({ lockfileVersion: 1, dependencies: { a: { version: "1.0.0", dependencies: { ms: { version: "2.1.3", resolved: registry("2.1.3"), integrity } } } } });
  assert.match(entryReasons(lockEntries("package-lock.json", v1("sha512-aaa")), lockEntries("package-lock.json", v1("sha512-bbb"))).join(), /"dependencies: node_modules\/a\/node_modules\/ms": its source or hash changes/);
  assert.equal(lockEntries("package-lock.json", "{ not json"), null);
  assert.deepEqual(lockEntries("package-lock.json", null), new Map());
});

test("Bun's text lockfile parses with its trailing commas, by its packages' arrays", () => {
  const bun = (hash) => `{\n  "lockfileVersion": 1,\n  "packages": {\n    "ms": ["ms@2.1.3", "", {}, "${hash}"],\n    "x": ["x@1.0.0", "", { "a": "b,}" }, "sha512-x"],\n  },\n}\n`;
  const before = lockEntries("bun.lock", bun("sha512-aaa"));
  assert.deepEqual(before.get("ms"), { version: "ms@2.1.3", resolved: "", integrity: "sha512-aaa" });
  assert.equal(before.get("x").version, "x@1.0.0", "a comma inside a string stays");
  assert.match(entryReasons(before, lockEntries("bun.lock", bun("sha512-bbb"))).join(), /"ms": its source or hash changes at the same version/);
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
  assert.equal(writeDepsDiff(root, dir, since, review, []), false, "nothing changed");
  writeFileSync(join(root, ".gitattributes"), "*.json -diff\n");
  mkdirSync(join(root, "app"));
  writeFileSync(join(root, "app/package-lock.json"), lockAt(root, "web/package-lock.json").replace("sha512-aaa", "sha512-bbb"));
  rmSync(join(root, "web/package-lock.json"));
  writeFileSync(join(root, "bun.lockb"), Buffer.from([1, 0, 9]));
  git("add", "-A");
  git("commit", "-qm", "move and swap");
  assert.equal(writeDepsDiff(root, dir, since, review, []), true);
  const text = readFileSync(join(dir, "deps.diff"), "utf8");
  assert.match(text, /^- Committed since [0-9a-f]+: "app\/package-lock\.json", moved from "web\/package-lock\.json": "node_modules\/ms": its source or hash changes at the same version/m);
  assert.match(text, /^-      "integrity": "sha512-aaa"$/m, "the attribute does not hide it, and the move shows only what changed");
  assert.match(text, /^\+      "integrity": "sha512-bbb"$/m);
  assert.doesNotMatch(text, /sha512-p1"/, "an unchanged entry of the moved file");
  assert.match(text, /Binary files a\/bun\.lockb and b\/bun\.lockb differ/);

  git("rm", "-q", "app/package-lock.json");
  git("commit", "-qm", "delete");
  writeDepsDiff(root, dir, since, review, []);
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
  assert.equal(writeDepsDiff(root, dir, since, review, ["web/package-lock.json", "yarn.lock"]), true);
  const text = readFileSync(join(dir, "deps.diff"), "utf8");
  assert.match(text, /^- Committed since [0-9a-f]+: "web\/package-lock\.json": "node_modules\/ms": its source or hash changes/m);
  assert.match(text, /^- Not committed yet: "web\/package-lock\.json": "node_modules\/ms": its source or hash changes/m);
  assert.match(text, /^- Not committed yet: "yarn\.lock", @@ -0,0 \+1,3 @@: comes from evil\.example, a host the file did not use\.$/m);
  assert.match(text, /### Not committed yet: "yarn\.lock"\nnew file mode \d+\n@@ -0,0 \+1,3 @@\n\+ms@\^2\.1\.0:\n\+  version "2\.1\.3"\n/);
});

test("deps.diff cuts the change at its cap and says so, while its Look first list covers the whole change", () => {
  const { root, git, dir, since } = repo();
  const big = Object.fromEntries(Array.from({ length: 4000 }, (_, i) => [`node_modules/q${i}`, { version: "1.0.0", resolved: `https://registry.npmjs.org/q${i}/-/q${i}-1.0.0.tgz`, integrity: `sha512-q${i}` }]));
  writeFileSync(join(root, "web/package-lock.json"), npmLock({ ...big, ...ms("2.1.3", registry("2.1.3"), "sha512-zzz") }));
  git("commit", "-qam", "many");
  writeDepsDiff(root, dir, since, review, []);
  const text = readFileSync(join(dir, "deps.diff"), "utf8");
  assert.ok(text.length < CHANGE_CAP + 10_000, `${text.length} bytes`);
  assert.match(text, /^Cut at 256 KiB: \d+ more lines are not shown/m);
  assert.match(text, /"node_modules\/ms": its source or hash changes at the same version/, "the entry past the cut");
});

test("deps.diff fails rather than read a git error as no change", () => {
  const { root, dir } = repo();
  assert.throws(() => writeDepsDiff(root, dir, "no-such-commit", review, []), /git diff failed while writing deps\.diff/);
});

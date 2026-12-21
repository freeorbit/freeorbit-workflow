import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { didNotRun, excludePatterns, fetchLines, hotPaths, inScope, ledger, ledgerToMove, OLD_LEDGER, performanceLine, performancePass, scan, statusPaths, touchesDeps } from "../lib/review.mjs";
import { doctorSteps } from "../../setup/lib/doctor.mjs";
import { python } from "../../../shared/shell.mjs";

test("scope leaves out excluded folders and files that are gone", () => {
  const exists = (p) => p !== "gone.ts";
  const paths = ["src/a.ts", "docs/x.md", "docsy/b.ts", "gone.ts", "src/a.ts", "web/pnpm-lock.yaml", "src/bindings.ts"];
  assert.deepEqual(inScope(paths, ["docs/**", "**/pnpm-lock.yaml", "**/bindings.ts"], exists), ["docsy/b.ts", "src/a.ts"]);
});

test("a dependency file anywhere, by name, triggers the deps scans", () => {
  assert.equal(touchesDeps(["apps/web/package.json"], ["package.json"]), true);
  assert.equal(touchesDeps(["src/package.ts"], ["package.json"]), false);
});

test("a diff scan writes the scope, runs the scans in order, and writes the diff with new files", async () => {
  const root = mkdtempSync(join(tmpdir(), "wf-scan-"));
  const sh = (...args) => execFileSync("git", args, { cwd: root });
  sh("init", "-q");
  sh("config", "user.email", "t@example.test");
  sh("config", "user.name", "t");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/a.ts"), "one\n");
  sh("add", ".");
  sh("commit", "-qm", "base");
  writeFileSync(join(root, "src/a.ts"), "two\n");
  writeFileSync(join(root, "src/new.ts"), "new\n");
  writeFileSync(join(root, "package.json"), "{}\n");
  writeFileSync(join(root, "pnpm-lock.yaml"), "lock\n");
  const config = merge(DEFAULTS, {
    review: {
      scans: {
        every: [{ name: "every", run: 'echo every > "$SCAN/every.txt"' }],
        deps: [{ name: "deps", run: 'echo deps > "$SCAN/deps.txt"' }],
        full: [{ name: "full", run: 'echo full > "$SCAN/full.txt"' }],
        structure: [{ name: "structure", run: 'cp "$FILES" "$SCAN/structure.txt"' }],
      },
    },
  });
  const result = await scan(root, config, { mode: "diff", since: "HEAD", light: true });
  const out = (f) => join(root, ".cache/review-scan", f);
  assert.deepEqual(result.scope, ["package.json", "src/a.ts", "src/new.ts"]);
  assert.deepEqual(result.ran, [["every", 0], ["deps", 0], ["structure", 0]]);
  assert.equal(existsSync(out("full.txt")), false);
  assert.equal(readFileSync(out("structure.txt"), "utf8"), "package.json\nsrc/a.ts\nsrc/new.ts\n");
  const diff = readFileSync(out("changes.diff"), "utf8");
  assert.match(diff, /\+two/);
  assert.match(diff, /\+new/);
  assert.match(diff, /package\.json/);
  assert.doesNotMatch(diff, /pnpm-lock/);
  assert.equal(result.depsDiff, true, "the untracked pnpm-lock.yaml");
  assert.match(readFileSync(out("deps.diff"), "utf8"), /^# .*1 other changed line is left out;[^\n]*\ndiff --git a\/pnpm-lock\.yaml b\/pnpm-lock\.yaml\n(?:.*\n)*\+\+\+ b\/pnpm-lock\.yaml\n$/);
});

test("fetchLines keeps each file's header and the changed lines that say what an install fetches, with their hunks", () => {
  const diff = [
    "diff --git a/package-lock.json b/package-lock.json",
    "index 1..2 100644",
    "--- a/package-lock.json",
    "+++ b/package-lock.json",
    "@@ -6,3 +6,3 @@",
    '-      "resolved": "https://registry.npmjs.org/foo/-/foo-1.0.0.tgz",',
    '-      "dependencies": { "bar": "^1" }',
    '+      "resolved": "https://evil.example/foo.tgz",',
    '+      "dependencies": { "bar": "^2" }',
    "@@ -20 +20 @@",
    '-    "lockfileVersion": 2,',
    '+    "lockfileVersion": 3,',
    "diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml",
    "--- a/pnpm-lock.yaml",
    "+++ b/pnpm-lock.yaml",
    "@@ -9 +9 @@",
    "-    resolution: {integrity: sha512-aaa}",
    "+    resolution: {tarball: https://evil.example/foo.tgz}",
    "@@ -30 +30 @@",
    '-    "foo": ["foo@1.0.0", "", {}, "sha512-aaa"],',
    '+    "foo": ["foo@1.0.0", "", {}, "sha512-bbb"],',
    "\\ No newline at end of file",
    "diff --git a/bun.lockb b/bun.lockb",
    "Binary files a/bun.lockb and b/bun.lockb differ",
    "",
  ].join("\n");
  const { text, kept, left } = fetchLines(diff);
  assert.equal(kept, 6);
  assert.equal(left, 4, "the dependency ranges and lockfileVersion, which no word or address marks");
  assert.equal(
    text,
    [
      "diff --git a/package-lock.json b/package-lock.json",
      "index 1..2 100644",
      "--- a/package-lock.json",
      "+++ b/package-lock.json",
      "@@ -6,3 +6,3 @@",
      '-      "resolved": "https://registry.npmjs.org/foo/-/foo-1.0.0.tgz",',
      '+      "resolved": "https://evil.example/foo.tgz",',
      "diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml",
      "--- a/pnpm-lock.yaml",
      "+++ b/pnpm-lock.yaml",
      "@@ -9 +9 @@",
      "-    resolution: {integrity: sha512-aaa}",
      "+    resolution: {tarball: https://evil.example/foo.tgz}",
      "@@ -30 +30 @@",
      '-    "foo": ["foo@1.0.0", "", {}, "sha512-aaa"],',
      '+    "foo": ["foo@1.0.0", "", {}, "sha512-bbb"],',
      "diff --git a/bun.lockb b/bun.lockb",
      "Binary files a/bun.lockb and b/bun.lockb differ",
      "",
    ].join("\n"),
  );
  assert.deepEqual(fetchLines(""), { text: "", kept: 0, left: 0 });
});

test("a diff scan of a lockfile-only change writes deps.diff, through a -diff attribute, and none when no left-out dependency file changed", async () => {
  const root = repo();
  const sh = (...args) => execFileSync("git", args, { cwd: root });
  const lock = (resolved, integrity) => `{\n  "packages": {\n    "node_modules/foo": {\n      "version": "1.0.0",\n      "resolved": "${resolved}",\n      "integrity": "${integrity}"\n    }\n  }\n}\n`;
  mkdirSync(join(root, "web"));
  writeFileSync(join(root, "web/package-lock.json"), lock("https://registry.npmjs.org/foo/-/foo-1.0.0.tgz", "sha512-aaa"));
  writeFileSync(join(root, "old.lock"), "x\n");
  sh("add", ".");
  sh("commit", "-qm", "lock");
  const since = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const config = merge(DEFAULTS, { review: { scans: { every: [], deps: [], full: [], structure: [], perf: [] } } });
  const out = (f) => join(root, ".cache/review-scan", f);

  writeFileSync(join(root, "a.txt"), "b\n");
  let result = await scan(root, config, { mode: "diff", since });
  assert.equal(result.depsDiff, false, "no dependency file changed");
  assert.equal(existsSync(out("deps.diff")), false);

  sh("checkout", "-q", "a.txt");
  writeFileSync(join(root, "web/package-lock.json"), lock("https://evil.example/foo.tgz", "sha512-bbb"));
  writeFileSync(join(root, ".gitattributes"), "*.json -diff\n");
  sh("add", ".");
  sh("commit", "-qm", "swap");
  result = await scan(root, config, { mode: "diff", since });
  assert.deepEqual(result.scope, [".gitattributes"]);
  assert.equal(result.deps, true);
  assert.equal(result.depsDiff, true, "a deep run writes it too, with no changes.diff");
  assert.equal(existsSync(out("changes.diff")), false);
  const deps = readFileSync(out("deps.diff"), "utf8");
  assert.match(deps, new RegExp(`^# The change since ${since} to the dependency files`));
  assert.match(deps, /0 other changed lines are left out/);
  assert.match(deps, /^-      "integrity": "sha512-aaa"$/m);
  assert.match(deps, /^\+      "resolved": "https:\/\/evil\.example\/foo\.tgz",$/m);
  assert.doesNotMatch(deps, /Binary files/, "the attribute does not hide the change");

  writeFileSync(join(root, "web/package-lock.json"), lock("https://registry.npmjs.org/foo/-/foo-1.0.0.tgz", "sha512-aaa"));
  result = await scan(root, config, { mode: "diff", since });
  assert.equal(result.deps, true, "the lockfile is in the commits' names");
  assert.equal(result.depsDiff, false, "but the work tree undid it, so git shows no change since");
  assert.equal(existsSync(out("deps.diff")), false);
});

/** A throwaway git repo with one commit. */
function repo() {
  const root = mkdtempSync(join(tmpdir(), "wf-scan-"));
  const sh = (...args) => execFileSync("git", args, { cwd: root });
  sh("init", "-q");
  sh("config", "user.email", "t@example.test");
  sh("config", "user.name", "t");
  writeFileSync(join(root, "a.txt"), "a\n");
  sh("add", ".");
  sh("commit", "-qm", "base");
  return root;
}

test("a missing scanner is reported as one that did not run, and full mode runs the full scans with no scope file", async () => {
  const root = repo();
  const config = merge(DEFAULTS, {
    review: {
      scans: {
        every: [{ name: "missing", run: "no-such-scanner-here --json" }, { name: "found", run: "exit 1" }],
        full: [{ name: "full", run: 'printf "%s" "$FILES" > "$SCAN/files.txt"; printf "%s" "$WF_EXCLUDE" > "$SCAN/exclude.txt"' }],
      },
    },
  });
  const { ran } = await scan(root, config, { mode: "full" });
  assert.deepEqual(ran, [["missing", 127], ["found", 1], ["full", 0]]);
  assert.equal(didNotRun(127), true);
  assert.equal(didNotRun(1), false);
  assert.equal(didNotRun("SIGKILL"), true);
  assert.equal(readFileSync(join(root, ".cache/review-scan/files.txt"), "utf8"), "");
  // Every scan gets what the review leaves out, so a scan of every file leaves it out too.
  assert.equal(readFileSync(join(root, ".cache/review-scan/exclude.txt"), "utf8"), excludePatterns(DEFAULTS.review.diffExclude));
});

test("a scan that names the kit's scanners in their old folder runs them from the new one, in every group", async () => {
  const root = repo();
  // Until ai:sync rewrites it, a project's scan may still name $KIT/plugins/review/scripts/; without the rewrite, test -f exits 1.
  const old = (name) => ({ name, run: 'test -f "$KIT/plugins/review/scripts/scanlib.py"' });
  const config = merge(DEFAULTS, { review: { performance: "always", scans: { every: [old("every")], full: [old("full")], structure: [old("structure")], perf: [old("perf")] } } });
  const { ran } = await scan(root, config, { mode: "full" });
  assert.deepEqual(ran, [["every", 0], ["full", 0], ["structure", 0], ["perf", 0]]);
});

test("git status -z paths: a rename's new name, and names with spaces as they are", () => {
  assert.deepEqual(statusPaths("R  new name.md\0old.md\0?? café.ts\0 M src/a b.ts\0"), ["new name.md", "café.ts", "src/a b.ts"]);
  assert.deepEqual(statusPaths(""), []);
});

test("a diff scan from something that is not a commit fails before it empties the last run's output", async () => {
  const root = repo();
  mkdirSync(join(root, ".cache/review-scan"), { recursive: true });
  writeFileSync(join(root, ".cache/review-scan/old.txt"), "keep\n");
  for (const since of ["--light", "no-such-ref"]) {
    await assert.rejects(scan(root, merge(DEFAULTS, {}), { mode: "diff", since }), /is not a commit/);
  }
  assert.equal(readFileSync(join(root, ".cache/review-scan/old.txt"), "utf8"), "keep\n");
});

test("ledger runs ledger.py on the config's ledger files", () => {
  assert.equal(ledger(repo(), merge(DEFAULTS, {}), ["--help"]), 0);
});

const HOT = "# Hot paths\n\n## Hot paths\n\n| Path | Files | Runs |\n| --- | --- | --- |\n| Sync | `src/sync/**`, `core/sync.rs` | each minute |\n| No files | | x |\n\n## Known costs\n\n| Path | Files |\n| --- | --- |\n| Old | `old/**` |\n";

test("the hot paths are the Hot paths table's rows with files, and nothing past it", () => {
  assert.deepEqual(hotPaths(HOT), [{ name: "Sync", files: ["src/sync/**", "core/sync.rs"] }]);
  assert.deepEqual(hotPaths("# Nothing\n"), []);
});

test("the performance pass runs by its setting, and a light run only when it touches a hot path", () => {
  const paths = hotPaths(HOT);
  const rows = [
    ["deep", "diff", true, ["src/sync/a.ts"], { runs: true, touched: ["Sync"] }, "a light run touching a hot path"],
    ["deep", "diff", true, ["src/ui/a.ts"], { runs: false, touched: [] }, "a light run touching none"],
    ["deep", "diff", false, ["src/ui/a.ts"], { runs: true, touched: [] }, "a deep run touching none"],
    ["deep", "full", false, [], { runs: true, touched: ["Sync"] }, "a full run walks every path"],
    ["always", "diff", true, ["src/ui/a.ts"], { runs: true, touched: [] }, "always"],
    ["off", "diff", false, ["src/sync/a.ts"], { runs: false, touched: ["Sync"] }, "off"],
  ];
  for (const [setting, mode, light, scope, want, why] of rows) assert.deepEqual(performancePass(setting, { mode, light, scope, paths }), want, why);
  assert.match(performanceLine({ performance: "deep", hotPaths: "" }, { runs: true, touched: [] }), /review.hotPaths is not set/);
  assert.match(performanceLine({ performance: "deep" }, { runs: false, touched: [] }), /skipped/);
});

test("a run with the performance pass writes the paths it walks and runs the perf scans", async () => {
  const root = repo();
  mkdirSync(join(root, "docs"));
  writeFileSync(join(root, "docs/hot-paths.md"), HOT);
  mkdirSync(join(root, "src/sync"), { recursive: true });
  writeFileSync(join(root, "src/sync/a.ts"), "a\n");
  const config = merge(DEFAULTS, { review: { hotPaths: "docs/hot-paths.md", scans: { perf: [{ name: "perf", run: 'echo perf > "$SCAN/perf.txt"' }] } } });
  const light = await scan(root, config, { mode: "diff", since: "HEAD", light: true });
  assert.deepEqual(light.ran, [["perf", 0]]);
  assert.equal(readFileSync(join(root, ".cache/review-scan/hot-paths.txt"), "utf8"), "Sync\n");
  writeFileSync(join(root, "src/sync/a.ts"), "a\n");
  execFileSync("git", ["add", "."], { cwd: root });
  execFileSync("git", ["commit", "-qm", "sync"], { cwd: root });
  writeFileSync(join(root, "b.txt"), "b\n");
  const skipped = await scan(root, config, { mode: "diff", since: "HEAD", light: true });
  assert.deepEqual(skipped.ran, []);
  assert.equal(existsSync(join(root, ".cache/review-scan/hot-paths.txt")), false);
});

test("--performance on or off overrides review.performance for one scan", async () => {
  const root = repo();
  writeFileSync(join(root, "b.txt"), "b\n");
  const config = merge(DEFAULTS, { review: { scans: { perf: [{ name: "perf", run: "true" }] } } });
  const ran = async (performance) => (await scan(root, config, { mode: "diff", since: "HEAD", light: true, performance })).ran.map(([name]) => name);
  assert.deepEqual(await ran(null), [], "a light run that touches no hot path skips it");
  assert.deepEqual(await ran("on"), ["perf"]);
  assert.deepEqual(await ran("off"), []);
});

test("a ledger from before v1.3.0 is moved once by wf ledger migrate, and until then wf ledger and doctor say so", async () => {
  const root = mkdtempSync(join(tmpdir(), "wf-ledger-move-"));
  const config = merge(DEFAULTS, {});
  execFileSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, "docs/log"), { recursive: true });
  const ledgerText = "# Review findings\n\nLast reviewed: abc on 2026-11-01, diff.\nDeferred: none.\n\n## Light runs\n\nNone.\n\n## Summary\n\n### Open\n\nNone.\n\n### Fixed, waiting for review\n\nNone.\n\n## Open\n\nNone.\n\n## Fixed, waiting for review\n\nNone.\n";
  writeFileSync(join(root, OLD_LEDGER.ledger), ledgerText);
  writeFileSync(join(root, OLD_LEDGER.closed), "# Closed review findings\n\n## Summary\n\n| ID | Severity | Status | Title | Where |\n| --- | --- | --- | --- | --- |\n| [SEC-001](#sec-001) | High | verified | Old | `b.rs:2` |\n\n## Details\n\n### SEC-001\n\n**Old**\n\n| Field | Value |\n| --- | --- |\n| Status | verified |\n| Found | 2026-11-02 at abc |\n");
  execFileSync("git", ["add", "."], { cwd: root });
  assert.deepEqual(ledgerToMove(root, config), OLD_LEDGER);
  const step = doctorSteps(root, { config }).find(([name]) => name === "the review ledger is in its folder")[1];
  assert.match(JSON.stringify(step()), /run npx wf ledger migrate/);
  assert.equal(ledger(root, config, ["summary"]), 1, "wf ledger refuses the old layout");
  assert.equal(ledger(root, config, ["migrate"]), 0);
  assert.equal(ledgerToMove(root, config), null);
  assert.ok(existsSync(join(root, "docs/log/review/closed/2026-W45.md")));
  assert.equal(ledger(root, config, ["check"]), 0);
  assert.equal(ledger(root, config, ["migrate"]), 0, "a second migrate has nothing to move");
  assert.doesNotMatch(JSON.stringify(step()), /migrate/);
  // A project that kept the old paths in its config moves only the details, in place.
  const kept = merge(DEFAULTS, { logs: { ledger: "docs/log/review/findings.md", ledgerClosed: "docs/log/review/closed.md", ledgerClosedDetails: "docs/log/review/old" } });
  writeFileSync(join(root, kept.logs.ledgerClosed), `${readFileSync(join(root, kept.logs.ledgerClosed), "utf8")}\n## Details\n\nNone.\n`);
  assert.deepEqual(ledgerToMove(root, kept), { ledger: kept.logs.ledger, closed: kept.logs.ledgerClosed });
});

test("a scan's $PYTHON is python3, or on Windows the interpreter py -3 picks, by its full path; with none, a name no shell finds", async () => {
  const { scanPython } = await import("../lib/review.mjs");
  assert.equal(scanPython({ platform: "linux", find: () => ["python3", []] }), "python3");
  const py = () => ["C:\\Windows\\py.exe", ["-3"]];
  assert.equal(scanPython({ platform: "win32", find: py, run: () => ({ status: 0, stdout: "C:\\Python313\\python.exe\r\n" }) }), "C:\\Python313\\python.exe");
  assert.equal(scanPython({ platform: "win32", find: py, run: () => ({ status: 1, stdout: "" }) }), "wf-found-no-python3");
  assert.equal(scanPython({ platform: "win32", find: () => { throw new Error("no py"); } }), "wf-found-no-python3");
  assert.equal(scanPython({ platform: "win32", find: () => ["D:\\py\\python.exe", []] }), "D:\\py\\python.exe", "WF_PYTHON as it is");
});

test("a Python scan leaves out what the review's scope does, from the patterns WF_EXCLUDE carries", () => {
  const globs = ["docs/**", "**/bindings.ts", "plugins/*/testdata/fixtures/**", "a?.rs", "x+y/(z)/**", "**/Cargo.lock"];
  const paths = ["docs/a.rs", "docsy/a.rs", "src/bindings.ts", "bindings.ts", "plugins/up/testdata/fixtures/f.rs", "plugins/up/deep/testdata/fixtures/f.rs", "ab.rs", "abc.rs", "x+y/(z)/q.rs", "xxy/z/q.rs", "Cargo.lock", "crate/Cargo.lock"];
  const [py, args] = python();
  const read = "import json, sys; sys.path.insert(0, sys.argv[1]); from scanlib import excluded; skip = excluded(); print(json.dumps([skip(p) for p in json.load(sys.stdin)]))";
  const out = execFileSync(py, [...args, "-I", "-c", read, join(import.meta.dirname, "..", "scripts")], { input: JSON.stringify(paths), encoding: "utf8", env: { ...process.env, WF_EXCLUDE: excludePatterns(globs) } });
  const kept = inScope(paths, globs, () => true);
  assert.deepEqual(JSON.parse(out), paths.map((p) => !kept.includes(p)));
});

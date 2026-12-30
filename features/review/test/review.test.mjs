import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { touchesDeps } from "../lib/gate.mjs";
import { ledger, ledgerToMove, OLD_LEDGER } from "../lib/ledgerrun.mjs";
import { didNotRun, excludePatterns, hotPaths, inScope, lastLine, performanceLine, performancePass, redacted, scan, statusPaths } from "../lib/scan.mjs";
import { binaryChanges, TEXT_CAP } from "../lib/changesdiff.mjs";
import { doctorSteps } from "../../setup/lib/doctor.mjs";
import { python } from "../../../shared/shell.mjs";

/** Each scan's name and exit code, as `scan` gives them, without its last error line. */
const codes = (ran) => ran.map(([name, code]) => [name, code]);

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
  assert.deepEqual(codes(result.ran), [["every", 0], ["deps", 0], ["structure", 0]]);
  assert.equal(existsSync(out("full.txt")), false);
  assert.equal(readFileSync(out("structure.txt"), "utf8"), "package.json\nsrc/a.ts\nsrc/new.ts\n");
  const diff = readFileSync(out("changes.diff"), "utf8");
  assert.match(diff, /\+two/);
  assert.match(diff, /\+new/);
  assert.match(diff, /package\.json/);
  assert.doesNotMatch(diff, /pnpm-lock/);
  assert.equal(result.depsDiff, true, "the untracked pnpm-lock.yaml");
  assert.match(readFileSync(out("deps.diff"), "utf8"), /### Not committed yet: "pnpm-lock\.yaml"\nnew file mode \d+\n@@ -0,0 \+1 @@\n\+lock\n/);
});

/** A throwaway git repo whose .gitattributes is `attributes`, with `files` committed. */
function attributed(attributes, files) {
  const root = mkdtempSync(join(tmpdir(), "wf-scan-"));
  const sh = (...args) => execFileSync("git", args, { cwd: root });
  sh("init", "-q");
  sh("config", "user.email", "t@example.test");
  sh("config", "user.name", "t");
  writeFileSync(join(root, ".gitattributes"), attributes);
  for (const [name, body] of Object.entries(files)) writeFileSync(join(root, name), body);
  sh("add", ".");
  sh("commit", "-qm", "base");
  return { root, sh };
}

const png = (n) => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, n]);

test("a light run's diff shows a text file's change that .gitattributes marks binary or -diff, and a real binary stays binary", async () => {
  const { root, sh } = attributed("*.mjs -diff\n*.ts binary\n*.png binary\n", { "a.mjs": "export const a = 1;\n", "old name.ts": "one\ntwo\nthree\nfour\nfive\nsix\n", "logo.png": png(1), "gone.png": png(2), "gone.mjs": "gone();\n" });
  writeFileSync(join(root, "a.mjs"), "export const a = run();\n");
  sh("mv", "old name.ts", "new name.ts");
  writeFileSync(join(root, "new name.ts"), "one\ntwo\nthree\nfour\nfive\nsix\nseven();\n");
  writeFileSync(join(root, "logo.png"), png(3));
  sh("rm", "-q", "gone.png", "gone.mjs");
  writeFileSync(join(root, "café.mjs"), "untracked();\n");
  writeFileSync(join(root, "icon.png"), png(4));
  await scan(root, merge(DEFAULTS, {}), { mode: "diff", since: "HEAD", light: true });
  const diff = readFileSync(join(root, ".cache/review-scan/changes.diff"), "utf8");
  assert.match(diff, /\ndiff --git a\/a\.mjs b\/a\.mjs\nindex \S+ 100644\n--- a\/a\.mjs\n\+\+\+ b\/a\.mjs\n@@ -1 \+1 @@\n-export const a = 1;\n\+export const a = run\(\);\n/);
  assert.match(diff, /rename from old name\.ts\nrename to new name\.ts\n[^]*\+seven\(\);\n/, "a rename stays a rename");
  assert.match(diff, /--- a\/gone\.mjs\n\+\+\+ \/dev\/null\n@@ -1 \+0,0 @@\n-gone\(\);\n/);
  assert.match(diff, /\+\+\+ "b\/caf\\303\\251\.mjs"\n@@ -0,0 \+1 @@\n\+untracked\(\);\n/, "git quotes the name");
  for (const binary of ["a/logo.png and b/logo.png", "a/gone.png and /dev/null", "/dev/null and b/icon.png"]) assert.ok(diff.includes(`Binary files ${binary} differ\n`), binary);
  assert.doesNotMatch(diff, /Binary files .*\.(?:mjs|ts)/);
  assert.doesNotMatch(diff, /\0/);
  assert.match(diff, /^# 3 changes show below only as "Binary files \.\.\. differ": [^\n]*\n# - a\/gone\.png b\/gone\.png\n# - a\/logo\.png b\/logo\.png\n# - a\/icon\.png b\/icon\.png\ndiff --git /, "the note names each change still binary");
  assert.equal(diff.match(/^diff --git /gm).length, 7, "each change once");
});

test("a light run's diff shows a change git converts with working-tree-encoding, as git diffs it, not the file's bytes, tracked or not", async () => {
  const { root } = attributed("*.cs -diff working-tree-encoding=UTF-16LE-BOM\n", {});
  writeFileSync(join(root, "a.cs"), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("int a = 1;\n", "utf16le")]));
  execFileSync("git", ["add", "."], { cwd: root });
  execFileSync("git", ["commit", "-qm", "code"], { cwd: root });
  writeFileSync(join(root, "a.cs"), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("int a = Evil();\n", "utf16le")]));
  writeFileSync(join(root, "new.cs"), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Untracked();\n", "utf16le")]));
  await scan(root, merge(DEFAULTS, {}), { mode: "diff", since: "HEAD", light: true });
  const diff = readFileSync(join(root, ".cache/review-scan/changes.diff"), "utf8");
  assert.match(diff, /-int a = 1;\n\+int a = Evil\(\);\n/);
  assert.match(diff, /\+\+\+ b\/new\.cs\n@@ -0,0 \+1 @@\n\+Untracked\(\);\n/, "an untracked file too");
});

test("a light run's diff leaves a change past its cap binary, and names it", async () => {
  const big = `${"x".repeat(80)}\n`.repeat(Math.ceil(TEXT_CAP / 81));
  const { root } = attributed("*.mjs -diff\n", { "big.mjs": big, "small.mjs": "small();\n" });
  writeFileSync(join(root, "big.mjs"), `${big}more();\n`);
  writeFileSync(join(root, "small.mjs"), "smaller();\n");
  await scan(root, merge(DEFAULTS, {}), { mode: "diff", since: "HEAD", light: true });
  const diff = readFileSync(join(root, ".cache/review-scan/changes.diff"), "utf8");
  assert.match(diff, /^# 1 change shows below only as "Binary files \.\.\. differ": [^\n]*past the 256 KiB [^\n]*\n# - a\/big\.mjs b\/big\.mjs\ndiff --git /);
  assert.match(diff, /Binary files a\/big\.mjs and b\/big\.mjs differ\n/);
  assert.match(diff, /-small\(\);\n\+smaller\(\);\n/, "a change after it still fits");
});

test("a light run's diff names a code file a NUL byte keeps binary, and swaps a link that became a file for the file's text", async () => {
  const { root, sh } = attributed("*.mjs -diff\n", { "zero.mjs": "ok();\n", "target.mjs": "target();\n" });
  // The link is made in git's index, as Windows may not make one on disk, and core.symlinks lets a file replace it there.
  sh("config", "core.symlinks", "true");
  const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: root, input: "target.mjs" }).toString().trim();
  sh("update-index", "--add", "--cacheinfo", `120000,${blob},link.mjs`);
  sh("commit", "-qm", "link");
  writeFileSync(join(root, "zero.mjs"), "ok();\nevil(); // \0\n");
  writeFileSync(join(root, "link.mjs"), "now();\n");
  await scan(root, merge(DEFAULTS, {}), { mode: "diff", since: "HEAD", light: true });
  const diff = readFileSync(join(root, ".cache/review-scan/changes.diff"), "utf8");
  assert.match(diff, /^# 1 change shows below [^\n]*\n# - a\/zero\.mjs b\/zero\.mjs\n/);
  assert.match(diff, /Binary files a\/zero\.mjs and b\/zero\.mjs differ\n/);
  assert.equal(diff.match(/^deleted file mode 120000\n/gm)?.length, 1, "the link's deletion once");
  assert.match(diff, /new file mode 100644\n[^]*\+now\(\);\n/);
});

test("binary changes in git's raw and numstat output: a rename's two paths, a name with a tab, and no old blob for a new file", () => {
  const z = (...parts) => `${parts.join("\0")}\0`;
  const [a, b, c, zero] = ["a".repeat(40), "b".repeat(40), "c".repeat(40), "0".repeat(40)];
  const out = z(`:100644 100644 ${a} ${zero} M`, "x.png", `:100644 100644 ${b} ${zero} R090`, "old.mjs", "new.mjs", `:000000 100644 ${zero} ${zero} A`, "tab\there.mjs", `:100644 100644 ${c} ${zero} M`, "t.ts", "-\t-\tx.png", "-\t-\t", "old.mjs", "new.mjs", "-\t-\ttab\there.mjs", "1\t1\tt.ts");
  assert.deepEqual(binaryChanges(out), [
    { was: "x.png", now: "x.png", oid: a, next: null },
    { was: "old.mjs", now: "new.mjs", oid: b, next: null },
    { was: "tab\there.mjs", now: "tab\there.mjs", oid: null, next: null },
  ]);
  assert.deepEqual(binaryChanges(z(`:100644 100644 ${a} ${zero} M`, "x.png", "-\t-\ty.png")), [{ was: "y.png", now: "y.png", oid: undefined, next: undefined }], "lists that do not pair up leave the blob unknown");
  assert.deepEqual(binaryChanges(""), []);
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
  assert.deepEqual(codes(ran), [["missing", 127], ["found", 1], ["full", 0]]);
  assert.equal(didNotRun(127), true);
  assert.equal(didNotRun(1), false);
  assert.equal(didNotRun("SIGKILL"), true);
  assert.equal(readFileSync(join(root, ".cache/review-scan/files.txt"), "utf8"), "");
  // Every scan gets what the review leaves out, so a scan of every file leaves it out too.
  assert.equal(readFileSync(join(root, ".cache/review-scan/exclude.txt"), "utf8"), excludePatterns(DEFAULTS.review.diffExclude));
});

test("a scan's errors go to its .err file, and one that failed and left no output gives its last error line, as a crashed scan's traceback ends", async () => {
  const root = repo();
  const config = merge(DEFAULTS, {
    review: {
      scans: {
        every: [
          { name: "crashed", run: 'printf "Traceback (most recent call last):\\n  File x\\n\\033[31mValueError: boom\\033[0m\\n\\n" >&2; exit 1' },
          { name: "found", run: 'echo "a finding" > "$SCAN/found.txt"; echo "warning: slow" >&2; exit 1' },
          { name: "quiet ok", run: "echo noted >&2" },
        ],
      },
    },
  });
  const { ran } = await scan(root, config, { mode: "full" });
  assert.deepEqual(ran, [["crashed", 1, "ValueError: boom"], ["found", 1, ""], ["quiet ok", 0, ""]]);
  const err = (name) => readFileSync(join(root, ".cache/review-scan", `${name}.err`), "utf8");
  assert.match(err("crashed"), /^Traceback \(most recent call last\):\n {2}File x\n/);
  assert.equal(err("found"), "warning: slow\n");
  assert.equal(err("quiet-ok"), "noted\n", "a name as a file name");
  assert.equal(existsSync(join(root, ".cache/review-scan/full.err")), false);
  assert.equal(lastLine("one\n\u0007two\r\n\n"), "?two");
  assert.equal(lastLine(""), "");
  assert.equal(lastLine("bad \u009b31m \u202eevil\u202c"), "bad ?31m ?evil?", "C1 controls and direction marks show as ?");
  assert.equal(
    redacted("GET https://bot:s3cret@registry.example/x failed\nAuthorization: Bearer abc.def\nNPM_TOKEN=npm_123 api_key: 'k1' password=hunter2\nplain line"),
    "GET https://***@registry.example/x failed\nAuthorization: ***\nNPM_TOKEN=*** api_key: '***' password=***\nplain line",
  );
});

test("a scan that names the kit's scanners in their old folder runs them from the new one, in every group", async () => {
  const root = repo();
  // Until ai:sync rewrites it, a project's scan may still name $KIT/plugins/review/scripts/; without the rewrite, test -f exits 1.
  const old = (name) => ({ name, run: 'test -f "$KIT/plugins/review/scripts/scanlib.py"' });
  const config = merge(DEFAULTS, { review: { performance: "always", scans: { every: [old("every")], full: [old("full")], structure: [old("structure")], perf: [old("perf")] } } });
  const { ran } = await scan(root, config, { mode: "full" });
  assert.deepEqual(codes(ran), [["every", 0], ["full", 0], ["structure", 0], ["perf", 0]]);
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
  assert.deepEqual(codes(light.ran), [["perf", 0]]);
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
  const { scanPython } = await import("../lib/scan.mjs");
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

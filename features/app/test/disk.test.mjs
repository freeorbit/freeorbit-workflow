import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { test } from "node:test";

import { agentBase } from "../lib/appsettings.mjs";
import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { checkAnswers } from "../../ask/lib/life/answers.mjs";
import { buildPage } from "../../ask/lib/page.mjs";
import { answersPath, askDir } from "../../ask/lib/life/store.mjs";
import { KIT_KINDS } from "../../../shared/kinds.mjs";
import { diskCheck, staleFiles, staleUnits, unitPatternProblem } from "../lib/disk.mjs";
import { markWaiting } from "../../ask/lib/view/waiting.mjs";

/** A path from the root with /, as the config writes it. */
const fromRoot = (root, path) => relative(root, path).split(sep).join("/");

/** A run with a stand-in disk: each remove frees `gain` GB. */
function run({ free = 2, gain = 0, busy = false, ignored = () => true, dryRun = false, app = {}, minimum = 10 } = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-disk-"));
  for (const path of [".cache/view/a.png", "target/tmp/x", "target/debug/incremental/y", "keep/z"]) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), "data");
  }
  const config = merge(DEFAULTS, { app, disk: { leftovers: [".cache/view", "target/tmp", "keep"], stale: { files: [], units: [] } } });
  const lines = [];
  const removed = [];
  let gb = free;
  const io = {
    free: () => gb,
    busy: () => busy,
    ignored,
    appRunning: () => false,
    remove: (path) => {
      removed.push(fromRoot(root, path));
      gb += gain;
    },
  };
  const code = diskCheck(root, config, { dryRun, minimum, log: (line) => lines.push(line), io });
  return { code, lines, removed };
}

test("the app's folder stays while a start builds its data there", () => {
  const name = `wf-disk-test-${process.pid}`;
  const state = agentBase(name);
  mkdirSync(join(state, "data.lock"), { recursive: true, mode: 0o700 });
  try {
    const { removed, lines } = run({ app: { name } });
    assert.ok(!removed.some((path) => path.includes(`${name}-agent`)), "left while its lock is fresh");
    assert.ok(lines.some((line) => line.includes("a start is building its data there")));
  } finally {
    rmSync(state, { recursive: true, force: true });
  }
});

test("enough space does nothing", () => {
  const { code, removed, lines } = run({ free: 50 });
  assert.equal(code, 0);
  assert.deepEqual(removed, []);
  assert.deepEqual(lines, ["50 GB free, need 10 GB."]);
});

test("each step stops once enough is free, and a path git does not ignore is skipped", () => {
  const { code, removed, lines } = run({ gain: 4, ignored: (path) => path !== "keep" });
  assert.equal(code, 0);
  assert.deepEqual(removed, [".cache/view", "target/tmp"], "two leftovers freed enough, so step 2 never ran");
  assert.ok(lines.includes("skip keep: not ignored by git"));
});

test("a running build holds back old build output and incremental data", () => {
  const { code, removed, lines } = run({ busy: true });
  assert.equal(code, 1);
  assert.ok(!removed.includes("target/debug/incremental"));
  assert.ok(lines.some((line) => line.startsWith("A build is running")));
});

test("a dry run removes nothing and says what it would", () => {
  const { removed, lines } = run({ dryRun: true });
  assert.deepEqual(removed, []);
  assert.ok(lines.some((line) => /^would remove \.cache\/view \(/.test(line)));
  assert.ok(lines.some((line) => /^would remove target\/debug\/incremental/.test(line)));
});

test("stale files are those untouched for the given days", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-stale-"));
  writeFileSync(join(dir, "old"), "");
  writeFileSync(join(dir, "new"), "");
  const old = (Date.now() - 8 * 86_400_000) / 1000;
  utimesSync(join(dir, "old"), old, old);
  assert.deepEqual(staleFiles(dir, 7).map((path) => path.slice(dir.length + 1)), ["old"]);
  assert.deepEqual(staleFiles(join(dir, "none"), 7), []);
});

test("with no minimum, the default, leftovers and old build output go each time, and incremental data only when space is short", () => {
  assert.equal(DEFAULTS.disk.minimumGb, 0);
  assert.equal(DEFAULTS.disk.incrementalBelowGb, 10);
  const roomy = run({ free: 500, minimum: 0, ignored: (path) => path !== "keep" });
  assert.equal(roomy.code, 0);
  assert.deepEqual(roomy.removed, [".cache/view", "target/tmp"], "incremental data stays, so the next build is not slowed");
  assert.equal(roomy.lines[0], "500 GB free.");
  assert.ok(!roomy.lines.some((line) => line.startsWith("Still short")), "no minimum, so never short");
  const tight = run({ free: 5, minimum: 0, ignored: (path) => path !== "keep" });
  assert.deepEqual(tight.removed, [".cache/view", "target/tmp", "target/debug/incremental"], "under 10 GB, incremental data goes too");
});

/** A file at `path` under `root`, last changed `days` ago. */
function aged(root, path, days) {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), "data");
  const at = (Date.now() - days * 86_400_000) / 1000;
  utimesSync(join(root, path), at, at);
}

test("a build unit folder goes whole once its newest file is older than the limit, so no unit keeps a fingerprint without its outputs", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-units-"));
  // Cargo 1.100: each unit in build/<crate>/<hash>/, its run, out, and fingerprint together.
  for (const part of ["run/a", "out/b", "fingerprint/c"]) aged(root, `target/debug/build/serde/0123456789abcdef/${part}`, 9);
  for (const part of ["run/a", "out/b"]) aged(root, `target/debug/build/serde/fedcba9876543210/${part}`, 9);
  aged(root, "target/debug/build/serde/fedcba9876543210/fingerprint/c", 1);
  // The layout before: build/<crate>-<hash>/out, which the pattern's 16-character hash does not match.
  aged(root, "target/debug/build/libc-0123456789abcdef/out/d", 9);
  const units = staleUnits(root, "target/debug/build/*/????????????????", 7).map((path) => fromRoot(root, path));
  assert.deepEqual(units, ["target/debug/build/serde/0123456789abcdef"], "the other unit has a file from yesterday, and the old layout is not matched");
  assert.deepEqual(staleUnits(root, "target/release/build/*/????????????????", 7), [], "no folder, nothing");
});

test("step 3 removes stale unit folders and loose files, from the paths the config names, and a project's old stale.dirs still counts", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-disk-units-"));
  aged(root, "target/debug/build/serde/0123456789abcdef/out/b", 9);
  aged(root, "target/debug/deps/libold.rlib", 9);
  aged(root, "target/other/old.o", 9);
  const config = merge(DEFAULTS, { disk: { leftovers: [], incremental: [], stale: { days: 7, dirs: ["target/other"] } } });
  const removed = [];
  const lines = [];
  const io = { free: () => 100, busy: () => false, ignored: () => true, appRunning: () => false, remove: (path) => removed.push(fromRoot(root, path)) };
  assert.equal(diskCheck(root, config, { minimum: 0, log: (line) => lines.push(line), io }), 0);
  assert.deepEqual(removed.sort(), ["target/debug/build/serde/0123456789abcdef", "target/debug/deps/libold.rlib", "target/other/old.o"]);
  assert.ok(lines.includes("removed 1 stale build unit from target/debug/build/*/????????????????"), lines.join("\n"));
  // A folder git does not ignore is left, as in the other steps.
  const kept = [];
  diskCheck(root, config, { minimum: 0, log: () => {}, io: { ...io, ignored: (path) => !path.startsWith("target/debug"), remove: (path) => kept.push(fromRoot(root, path)) } });
  assert.deepEqual(kept, ["target/other/old.o"]);
});

test("a unit still read by builds stays, though it was written long ago: cargo reads a unit it reuses without writing it", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-units-read-"));
  aged(root, "target/debug/build/serde/0123456789abcdef/fingerprint/c", 30);
  aged(root, "target/debug/build/serde/0123456789abcdef/out/b", 30);
  // Read yesterday, as a build's look at its fingerprint moves the access time.
  const read = (Date.now() - 86_400_000) / 1000;
  const written = (Date.now() - 30 * 86_400_000) / 1000;
  utimesSync(join(root, "target/debug/build/serde/0123456789abcdef/fingerprint/c"), read, written);
  assert.deepEqual(staleUnits(root, "target/debug/build/*/????????????????", 7), []);
});

test("a unit pattern outside the project, with . or .., or with no fixed folder first, is refused and touches nothing", () => {
  for (const bad of ["/home/x/*/????", "target/*/../..", "target/*/../../src", "./target/*", "*/build/*/??", "target//build/*", "C:target/*", "\\target/*", "target/.../*"]) {
    assert.ok(unitPatternProblem(bad), bad);
  }
  assert.equal(unitPatternProblem("target/debug/build/*/????????????????"), "");
  const root = mkdtempSync(join(tmpdir(), "wf-units-bad-"));
  aged(root, "src/main.rs", 30);
  aged(root, "target/debug/x/old", 30);
  assert.deepEqual(staleUnits(root, "target/*/../..", 7), []);
  const config = merge(DEFAULTS, { disk: { leftovers: [], incremental: [], stale: { units: ["target/*/../../src", "/tmp/*"], files: [] } } });
  const removed = [];
  const lines = [];
  diskCheck(root, config, { minimum: 0, log: (line) => lines.push(line), io: { free: () => 100, busy: () => false, ignored: () => true, appRunning: () => false, remove: (path) => removed.push(path) } });
  assert.deepEqual(removed, []);
  assert.equal(lines.filter((line) => line.startsWith("skip ") && line.includes("a unit pattern")).length, 2);
});

test("a build that starts during step 3 keeps its units", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-units-busy-"));
  aged(root, "target/debug/build/serde/0123456789abcdef/out/b", 9);
  const config = merge(DEFAULTS, { disk: { leftovers: [], incremental: [] } });
  let checks = 0;
  const removed = [];
  const code = diskCheck(root, config, { minimum: 0, log: () => {}, io: { free: () => 100, busy: () => checks++ > 0, ignored: () => true, appRunning: () => false, remove: (path) => removed.push(path) } });
  assert.deepEqual([code, removed], [1, []]);
});

test("the served folder's ask pages are not test output: a clean-up keeps them, and takes those done with past ask.keep days", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-disk-asks-"));
  const view = join(root, ".cache/view");
  const opt = (id) => ({ id, label: id, why: id });
  const page = (id) => ({ id, title: id, questions: [{ id: "q", text: "Pick?", type: "one", options: [opt("a"), opt("b")], recommended: "a", why: "w" }] });
  const back = (path, days) => utimesSync(path, new Date(Date.now() - days * 86_400_000), new Date(Date.now() - days * 86_400_000));
  for (const [id, days, answer] of [["old", 40, true], ["recent", 1, true], ["open", 40, false], ["waited", 40, false]]) {
    const { spec } = buildPage(root, view, page(id), KIT_KINDS);
    back(join(askDir(view, id), "spec.json"), days + 1);
    if (!answer) continue;
    mkdirSync(join(view, "answers"), { recursive: true });
    writeFileSync(answersPath(view, id), JSON.stringify(checkAnswers(spec, { id, hash: spec.hash, answers: { q: { choice: "a" } } }, KIT_KINDS).answers));
    back(answersPath(view, id), days);
  }
  markWaiting(view, "waited", { pid: process.pid });
  writeFileSync(join(view, "sheet.png"), "picture");
  writeFileSync(join(view, "team-questions.json"), "{}");
  const config = merge(DEFAULTS, { disk: { leftovers: [".cache/view"], stale: { files: [], units: [] } } });
  const io = { free: () => 500, busy: () => false, ignored: () => true, appRunning: () => false };
  const dry = [];
  diskCheck(root, config, { dryRun: true, minimum: 0, log: (line) => dry.push(line), io });
  assert.ok(dry.includes("would remove .cache/view, but the ask pages (0M)"), dry.join("\n"));
  assert.ok(dry.includes("would remove ask page old (answered)"), dry.join("\n"));
  assert.ok(existsSync(join(view, "sheet.png")), "a dry run removes nothing");
  const lines = [];
  diskCheck(root, config, { minimum: 0, log: (line) => lines.push(line), io });
  assert.equal(existsSync(join(view, "sheet.png")), false, "the rest of the served folder goes");
  assert.equal(existsSync(join(view, "team-questions.json")), true, "the open questions published to a team server stay, for wf question pull");
  assert.deepEqual(readdirSync(join(view, "ask")).sort(), ["open", "recent", "waited"], "an answered page past ask.keep goes; one recent, open, or waited on stays");
  assert.equal(existsSync(answersPath(view, "old")), false);
  // A leftover that names the store itself, however it is spelled, leaves it alone.
  const named = merge(DEFAULTS, { disk: { leftovers: [".cache/view/ask/", "./.cache/view/answers"], stale: { files: [], units: [] } } });
  diskCheck(root, named, { minimum: 0, log: () => {}, io });
  assert.deepEqual(readdirSync(join(view, "ask")).sort(), ["open", "recent", "waited"]);
});

test("wf disk skips a folder it cannot remove, and says why", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-disk-held-"));
  mkdirSync(join(root, ".cache/view"), { recursive: true });
  const lines = [];
  const remove = () => {
    throw Object.assign(new Error("held"), { code: "EBUSY" });
  };
  const config = merge(DEFAULTS, { disk: { leftovers: [".cache/view"], stale: { files: [], units: [] } } });
  diskCheck(root, config, { minimum: 10, log: (line) => lines.push(line), io: { free: () => 1, busy: () => false, ignored: () => true, appRunning: () => false, remove } });
  assert.ok(lines.some((line) => /^skip \.cache\/view: /.test(line)), lines.join("\n"));
});

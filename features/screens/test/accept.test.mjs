// `wf screens --accept`: what an accept takes, the marks it writes in the record, and what it leaves as another worktree
// or an older kit made it.

import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { LOST_WHY, NEVER_WHY, untilAccepted } from "../lib/due.mjs";
import { keepTime } from "../lib/times.mjs";
import { screensSpec } from "../choose.mjs";
import { acceptNames, takenBy } from "../lib/accept.mjs";
import { migrate } from "../lib/context.mjs";
import { screens } from "../lib/run.mjs";
import { afterAccept, afterDefer, fromV1, markOf, readState, recordDir, statePath, writeState } from "../lib/state.mjs";
import { markedRepo } from "./fixtures/marked.mjs";

test("a record that is not there reads as an empty one", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-screens-"));
  assert.deepEqual(readState(join(root, "none.json")), { version: 2, marks: {}, last: null, deferred: { count: 0, at: null } });
});

test("an accept marks each picture it took at the run's commit, and a chunk-end run clears a deferral", () => {
  const start = { version: 2, marks: { a: { "wide-default": "aaaaaaa1" }, b: { "wide-default": "aaaaaaa1" } }, last: "aaaaaaa1", deferred: { count: 0, at: null } };
  const deferred = afterDefer(start, "bbbbbbb2");
  assert.deepEqual(deferred.deferred, { count: 1, at: "bbbbbbb" });
  assert.deepEqual(deferred.marks, start.marks, "a deferral moves nothing else");
  // Some screens, outside chunk end: only their marks move, and the deferral stays.
  const named = afterAccept(deferred, { a: ["wide-default", "narrow-default"] }, "ccccccc3");
  assert.deepEqual(named.marks, { a: { "wide-default": "ccccccc3", "narrow-default": "ccccccc3" }, b: { "wide-default": "aaaaaaa1" } });
  assert.equal(named.deferred.count, 1);
  assert.equal(named.last, "aaaaaaa1");
  // A light run at chunk end: its screens, the last run, and no deferral.
  const light = afterAccept(named, { b: ["wide-default"] }, "ddddddd4", true);
  assert.deepEqual(light.marks.b, { "wide-default": "ddddddd4" });
  assert.deepEqual([light.last, light.deferred], ["ddddddd4", { count: 0, at: null }]);
  assert.equal(markOf(light, "a", "narrow-default"), "ccccccc3");
  assert.equal(markOf(light, "b", "narrow-default"), "origin/main", "a picture never accepted is due from the base");
  assert.equal(markOf(light, "new", "wide-default", "main"), "main");
});

test("a record from before marks keeps what each screen was due from", () => {
  const v1 = { last: "1111111", deep: "0000000", lightRuns: ["0000000..1111111"], deferred: { count: 2, at: "1111111" }, open: { c: "2222222" } };
  const accepted = { a: { "wide-default": "h", "narrow-default": "n", frame: "f" } };
  assert.deepEqual(fromV1(v1, new Map([["b", ["shell.tsx"]], ["c", ["c.tsx"]]]), ["a", "b", "c"], accepted), {
    version: 2,
    marks: {
      a: { "wide-default": "1111111", "narrow-default": "1111111" },
      b: { "wide-default": "0000000" },
      c: { "wide-default": "0000000" },
    },
    pending: ["c"],
    last: "1111111",
    deferred: { count: 2, at: "1111111" },
  }, "a: off the deep list, so the last run; b: on it, so the deep run; c: left open, so pending until accepted");
});

test("older accepted pictures keep their meaning under the new names", () => {
  assert.deepEqual(migrate({ a: { wide: "w", narrow: "n", frame: "f" } }), { a: { "wide-default": "w", "narrow-stress": "n", frame: "f" } });
});

test("an accept takes the whole run, the named screens, or all but them; a name the run lacks takes nothing", () => {
  const latest = { a: {}, b: {}, c: {} };
  assert.deepEqual(takenBy(latest, [], false), ["a", "b", "c"]);
  assert.deepEqual(takenBy(latest, ["c", "a"], false), ["a", "c"]);
  assert.deepEqual(takenBy(latest, ["b"], true), ["a", "c"]);
  assert.throws(() => takenBy(latest, ["a", "z"], false), /not in the last run: z\. Nothing was accepted/);
  assert.throws(() => takenBy(latest, [], true), /usage: wf screens --accept --except/);
  const root = mkdtempSync(join(tmpdir(), "wf-names-"));
  writeFileSync(join(root, "left.txt"), "b\n\n c \n");
  assert.deepEqual(acceptNames(["--accept", "--except", "a", "@left.txt"], root), ["a", "b", "c"]);
});

test("a partial accept marks the screens it took; those left out stay due and listed to read", async () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "wf-partial-")));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "one"], { cwd: root });
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], screens: { scope: "scope.mjs" } });
  mkdirSync(join(root, "docs/app/design"), { recursive: true });
  const rows = ["a", "b", "c"].map((name) => `| \`${name}\` | X-1 | \`s › go #/\` | it |`).join("\n");
  writeFileSync(join(root, "docs/app/design/screens.md"), `| Screen | Stories | Reach | Shows |\n| --- | --- | --- | --- |\n${rows}\n`);
  // Since the base, b changed in one place and the shell reached a; nothing has changed since HEAD.
  writeFileSync(join(root, "scope.mjs"), `export const lists = ({ state }) => state.last === "${head}" ? { light: new Map(), deep: new Map() } : { light: new Map([["b", ["b.tsx"]]]), deep: new Map([["a", ["shell.tsx"]]]) };\n`);
  const latest = join(root, ".cache/screens/latest");
  const record = recordDir(root);
  const read = (path) => JSON.parse(readFileSync(path, "utf8"));
  const shot = (mode, hashes, more = {}) => {
    mkdirSync(latest, { recursive: true });
    writeFileSync(join(latest, "hashes.json"), JSON.stringify(hashes));
    writeFileSync(join(latest, "run.json"), JSON.stringify({ mode, shots: ["wide-default"], at: head, failed: 0, unreached: [], ...more }));
    writeFileSync(join(root, ".cache/screens/to-read.json"), JSON.stringify(Object.keys(hashes).filter((name) => name !== "c").map((name) => ({ name, why: "app changed", pictures: [], framed: false }))));
  };
  const lines = [];
  const say = async (...args) => {
    lines.length = 0;
    const log = console.log;
    console.log = (line) => lines.push(String(line));
    try {
      await screens(root, config, args);
    } finally {
      console.log = log;
    }
    return lines.join("\n");
  };
  mkdirSync(record, { recursive: true });
  writeFileSync(join(record, "accepted.json"), JSON.stringify({ c: { "wide-default": "c1" } }));
  assert.equal(await say("scope", "--names", "light"), "b");
  assert.equal(await say("scope", "--names", "deep"), "a\nb\nc", "c has accepted pictures and no mark, so it waits for an accept");

  // A deep run changed a and b; c is as accepted. b has a fault, so it is left out.
  shot("deep", { a: { "wide-default": "a1" }, b: { "wide-default": "b1" }, c: { "wide-default": "c1" } });
  await assert.rejects(say("--accept", "--except", "z"), /not in the last run: z/);
  assert.deepEqual(read(join(record, "accepted.json")), { c: { "wide-default": "c1" } }, "a wrong name accepts nothing");
  assert.match(await say("--accept", "--except", "b"), /Accepted 2 screens, left 1 to read[\s\S]*Marked 2 screens at \w{7}, and the deep run as the last[\s\S]*1 changed screens left out keep their marks/);
  const state = read(statePath(root));
  assert.deepEqual(state.marks, { a: { "wide-default": head }, c: { "wide-default": head } }, "b keeps no mark, so it is due from the base");
  assert.equal(state.version, 2);
  assert.deepEqual(read(join(root, ".cache/screens/to-read.json")).map((item) => item.name), ["b"], "b is still listed to read");
  assert.equal(await say("scope", "--names", "light"), "", "b left out is pending: on the deep list only, whatever changed");
  assert.equal(await say("scope", "--names", "deep"), "b", "a left the deep list");
  assert.deepEqual(read(statePath(root)).pending, ["b"]);
  assert.match(await say("scope"), /Light: 0 screens[\s\S]*Deep: 1 screens, 0 of them only through shared code[\s\S]*1 commit now; the last chunk-end run was at \w{7}[\s\S]*due until accepted: 1 screens/);

  // b is fixed and accepted from the same run: nothing is due.
  assert.match(await say("--accept", "b"), /Accepted 1 screens\.[\s\S]*Marked 1 screens/);
  assert.equal(await say("scope", "--names", "deep"), "");
  assert.ok(!existsSync(join(root, ".cache/screens/to-read.json")), "nothing left to read");

  // A run by names, outside chunk end, also marks what it took, and a screen it could not reach.
  shot(null, { a: { "wide-default": "a2" } }, { unreached: ["c"] });
  assert.match(await say("--accept"), /Marked 2 screens at \w{7}\./);
  assert.equal(read(join(record, "accepted.json")).b["wide-default"], "b1");
});

test("an accept marks where the run was shot, takes the unchanged screens left out, and moves settled marks forward", async () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "wf-shot-at-")));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "one");
  const shotAt = git("rev-parse", "HEAD");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "two");
  const later = git("rev-parse", "HEAD");
  const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], screens: { scope: "scope.mjs" } });
  mkdirSync(join(root, "docs/app/design"), { recursive: true });
  const rows = ["a", "b", "c", "d"].map((name) => `| \`${name}\` | X-1 | \`s › go #/\` | it |`).join("\n");
  writeFileSync(join(root, "docs/app/design/screens.md"), `| Screen | Stories | Reach | Shows |\n| --- | --- | --- | --- |\n${rows}\n`);
  // From any commit, a and b are due; c and d are not.
  writeFileSync(join(root, "scope.mjs"), 'export const lists = () => ({ light: new Map([["a", ["a.tsx"]], ["b", ["b.tsx"]]]), deep: new Map() });\n');
  const record = recordDir(root);
  mkdirSync(record, { recursive: true });
  writeFileSync(join(record, "accepted.json"), JSON.stringify({ b: { "wide-default": "b0" }, c: { "wide-default": "c1" }, d: { "wide-default": "d1" } }));
  writeState({ version: 2, marks: { d: { "wide-default": shotAt } }, pending: ["gone"], last: null, deferred: { count: 1, at: "1234567" } }, statePath(root));
  const latest = join(root, ".cache/screens/latest");
  mkdirSync(latest, { recursive: true });
  // Shot at the first commit; accepted after a second. a changed, b changed, c is as accepted.
  writeFileSync(join(latest, "hashes.json"), JSON.stringify({ a: { "wide-default": "a1" }, b: { "wide-default": "b1" }, c: { "wide-default": "c1" } }));
  writeFileSync(join(latest, "run.json"), JSON.stringify({ mode: null, shots: ["wide-default"], at: shotAt, failed: 0, unreached: [] }));
  const log = console.log;
  console.log = () => {};
  try {
    await screens(root, config, ["--accept", "a"]);
  } finally {
    console.log = log;
  }
  const state = JSON.parse(readFileSync(statePath(root), "utf8"));
  assert.equal(state.marks.a["wide-default"], shotAt, "marked where the run was shot, not at the later HEAD");
  assert.equal(state.marks.c["wide-default"], shotAt, "c was left out but unchanged, so it is taken");
  assert.ok(!state.marks.b, "b changed and was left out, so it keeps no mark");
  assert.equal(state.marks.d["wide-default"], shotAt, "d is not due, so its mark moves with the accept");
  assert.deepEqual(state.pending, ["b", "gone"], "b, left out changed, is pending; one this checkout does not list stays, as another worktree may");
  assert.deepEqual(state.deferred, { count: 1, at: "1234567" }, "a run outside chunk end leaves a deferral");
  assert.deepEqual(JSON.parse(readFileSync(join(latest, "hashes.json"), "utf8")), { b: { "wide-default": "b1" } }, "only the changed screen left out stays to accept");
  assert.equal(JSON.parse(readFileSync(join(latest, "run.json"), "utf8")).at, shotAt, "and keeps where it was shot");
  assert.notEqual(later, shotAt);
});

test("an accept settles nothing from a run with uncommitted changes, never moves a mark back, holds a screen that did not shoot, and counts a chunk end once", async () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "wf-settle-")));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const commit = (m) => git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", m);
  git("init", "-q", "-b", "main");
  commit("one");
  const first = git("rev-parse", "HEAD");
  commit("two");
  const second = git("rev-parse", "HEAD");
  const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], screens: { scope: "scope.mjs" } });
  mkdirSync(join(root, "docs/app/design"), { recursive: true });
  const rows = ["a", "b", "c", "d"].map((name) => `| \`${name}\` | X-1 | \`s › go #/\` | it |`).join("\n");
  writeFileSync(join(root, "docs/app/design/screens.md"), `| Screen | Stories | Reach | Shows |\n| --- | --- | --- | --- |\n${rows}\n`);
  writeFileSync(join(root, "scope.mjs"), "export const lists = () => ({ light: new Map(), deep: new Map() });\n");
  const record = recordDir(root);
  mkdirSync(record, { recursive: true });
  writeFileSync(join(record, "accepted.json"), JSON.stringify({ b: { "wide-default": "b0" }, c: { "wide-default": "c1" }, d: { "wide-default": "d1" } }));
  const latest = join(root, ".cache/screens/latest");
  mkdirSync(latest, { recursive: true });
  const accept = async (run, hashes, args = []) => {
    writeFileSync(join(latest, "hashes.json"), JSON.stringify(hashes));
    writeFileSync(join(latest, "run.json"), JSON.stringify({ shots: ["wide-default"], failed: 0, unreached: [], ...run }));
    const log = console.log;
    console.log = () => {};
    try {
      await screens(root, config, ["--accept", ...args]);
    } finally {
      console.log = log;
    }
    return JSON.parse(readFileSync(statePath(root), "utf8"));
  };
  // c's mark is past the first commit, so an accept shot there never moves it back; d is marked at the first.
  writeState({ version: 2, marks: { c: { "wide-default": second }, d: { "wide-default": first } }, last: null, deferred: { count: 0, at: null } }, statePath(root));
  let state = await accept({ mode: "light", at: first, dirty: true, failedNames: ["a"] }, { b: { "wide-default": "b1" } }, ["--except", "b"]);
  assert.deepEqual(state.marks, { c: { "wide-default": second }, d: { "wide-default": first } }, "a run with uncommitted changes settles nothing, and b was left out");
  assert.deepEqual(state.pending, ["a", "b"], "a did not shoot and b was left out: both stay due");
  assert.equal(state.last, first);
  // A deferral at the next chunk end, then the leftovers accepted: the chunk end is not counted again.
  writeState({ ...state, deferred: { count: 1, at: "1234567" } }, statePath(root));
  state = await accept(JSON.parse(readFileSync(join(latest, "run.json"), "utf8")), { b: { "wide-default": "b1" } }, ["b"]);
  assert.deepEqual(state.deferred, { count: 1, at: "1234567" });
  assert.equal(state.last, first);
  assert.deepEqual(state.pending, ["a"]);
  // A clean run at the first commit leaves c, whose mark is not on that run's history, where it is.
  state = await accept({ mode: null, at: first }, {});
  assert.equal(state.marks.c["wide-default"], second, "never moved back");
  // A clean run at the second moves d, which nothing reached, forward to it; a, pending, stays unmarked.
  state = await accept({ mode: null, at: second }, {});
  assert.equal(state.marks.d["wide-default"], second);
  assert.ok(!state.marks.a, "a is pending, so not settled");
  await assert.rejects(accept({ mode: null, at: "HEAD" }, {}), /is not a commit id/);
});

test("a record from before marks is turned into them on the first accept, keeping what was left open", async () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "wf-v1-")));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "one"], { cwd: root });
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], screens: { scope: "scope.mjs" } });
  mkdirSync(join(root, "docs/app/design"), { recursive: true });
  const rows = ["a", "b", "c"].map((name) => `| \`${name}\` | X-1 | \`s › go #/\` | it |`).join("\n");
  writeFileSync(join(root, "docs/app/design/screens.md"), `| Screen | Stories | Reach | Shows |\n| --- | --- | --- | --- |\n${rows}\n`);
  writeFileSync(join(root, "scope.mjs"), "export const lists = () => ({ light: new Map(), deep: new Map() });\n");
  writeState({ last: head, deep: head, lightRuns: [], deferred: { count: 3, at: "1234567" }, open: { b: head.slice(0, 7) } }, statePath(root));
  const latest = join(root, ".cache/screens/latest");
  mkdirSync(latest, { recursive: true });
  writeFileSync(join(latest, "hashes.json"), JSON.stringify({ a: { "wide-default": "a1" } }));
  writeFileSync(join(latest, "run.json"), JSON.stringify({ mode: null, shots: ["wide-default"], at: head, failed: 0, unreached: [] }));
  const log = console.log;
  console.log = () => {};
  try {
    await screens(root, config, ["--accept"]);
  } finally {
    console.log = log;
  }
  const state = JSON.parse(readFileSync(statePath(root), "utf8"));
  assert.deepEqual(state, { version: 2, marks: { a: { "wide-default": head }, b: { "wide-default": head }, c: { "wide-default": head } }, pending: ["b"], last: head, deferred: { count: 3, at: "1234567" } });
});

test("a screen never accepted stays due through a deferral and a squash merge, and another run's accept does not mark it", async () => {
  const top = realpathSync.native(mkdtempSync(join(tmpdir(), "wf-never-")));
  const root = join(top, "work");
  const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  git(top, "init", "-q", "--bare", "-b", "main", "origin.git");
  git(top, "clone", "-q", join(top, "origin.git"), root);
  const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], screens: { scope: "scope.mjs" } });
  const list = (...names) => writeFileSync(join(root, "docs/app/design/screens.md"), `| Screen | Stories | Reach | Shows |\n| --- | --- | --- | --- |\n${names.map((name) => `| \`${name}\` | X-1 | \`s › go #/\` | it |\n`).join("")}`);
  mkdirSync(join(root, "docs/app/design"), { recursive: true });
  list("old");
  writeFileSync(join(root, ".gitignore"), ".cache/\n");
  // A screen is reached by a change to a file of its own name.
  writeFileSync(join(root, "scope.mjs"), 'import { execFileSync } from "node:child_process";\nexport const lists = ({ root, state, screens }) => {\n  const changed = execFileSync("git", ["diff", "--name-only", state.deep], { cwd: root, encoding: "utf8" });\n  return { light: new Map(screens.filter((s) => changed.includes(`${s.name}.tsx`)).map((s) => [s.name, [`${s.name}.tsx`]])), deep: new Map() };\n};\n');
  git(root, "add", ".");
  git(root, "commit", "-qm", "one");
  git(root, "push", "-q", "origin", "main");
  mkdirSync(recordDir(root), { recursive: true });
  writeFileSync(join(recordDir(root), "accepted.json"), JSON.stringify({ old: { "wide-default": "o1" } }));
  writeState({ version: 2, marks: { old: { "wide-default": git(root, "rev-parse", "HEAD") } }, last: null, deferred: { count: 0, at: null } }, statePath(root));
  const say = async (...args) => {
    const lines = [];
    const log = console.log;
    console.log = (line) => lines.push(String(line));
    try {
      await screens(root, config, args);
    } finally {
      console.log = log;
    }
    return lines.join("\n");
  };

  git(root, "switch", "-qc", "chunk");
  list("old", "fresh");
  writeFileSync(join(root, "fresh.tsx"), "x");
  git(root, "add", ".");
  assert.equal(await say("scope", "--names", "light"), "fresh", "while the change is open, as before");
  await say("--defer");
  git(root, "commit", "-qm", "chunk");
  git(root, "switch", "-q", "main");
  git(root, "merge", "-q", "--squash", "chunk");
  git(root, "commit", "-qm", "chunk, squashed");
  git(root, "push", "-q", "origin", "main");
  assert.equal(await say("scope", "--names", "deep"), "fresh", "still due once origin/main holds it");
  assert.equal(await say("scope", "--names", "light"), "", "on the deep list only, as no change reaches it");
  assert.match(await say("scope"), /Deep: 1 screens, 0 of them only through shared code[\s\S]*Never accepted, so due until accepted: 1 screens\.\n  fresh/);
  const page = await screensSpec(root, config);
  assert.equal(page.recommended, "deep");
  assert.match(page.why, /1 screen never accepted/);
  assert.doesNotMatch(page.why, /shared code/);
  const stats = Object.fromEntries(page.blocks.find((block) => block.type === "stats").items.map((item) => [item.label, item.value]));
  assert.deepEqual([stats["Never accepted"], stats["Only through shared code"]], ["1", "0"]);
  // A light run with no screens would shoot nothing, so it is not offered, and no option names it.
  assert.deepEqual(page.runs.map((run) => run.id), ["deep", "defer"]);
  assert.match(page.intro, /so there is no light run/);
  assert.ok(page.modifiers.every((m) => !m.runs.includes("light")));
  // No run was timed here, so the time says it is a guess; once one is, the page reckons from it.
  assert.equal(stats["The times"], "a guess");
  assert.match(page.runs[0].time, /^about 1 min, a guess$/);
  assert.match(await say("scope"), /The times are a guess of 3 s a screen; no review run was timed here yet\./);
  keepTime(root, { screens: 310, ms: 310 * 5400, jobs: 3, show: "virtual" });
  const timed = await screensSpec(root, config);
  assert.equal(timed.runs[0].time, "about 1 min");
  assert.equal(Object.fromEntries(timed.blocks.find((block) => block.type === "stats").items.map((item) => [item.label, item.value]))["The times"], "5.4 s a screen");
  assert.match(await say("scope"), /The times are as the last review run went: 5\.4 s a screen, 3 at once\./);

  // An accept of another screen does not settle it.
  const latest = join(root, ".cache/screens/latest");
  mkdirSync(latest, { recursive: true });
  const accept = async (hashes) => {
    writeFileSync(join(latest, "hashes.json"), JSON.stringify(hashes));
    writeFileSync(join(latest, "run.json"), JSON.stringify({ mode: null, shots: ["wide-default"], at: git(root, "rev-parse", "HEAD"), failed: 0, unreached: [] }));
    await say("--accept");
  };
  await accept({ old: { "wide-default": "o2" } });
  assert.ok(!JSON.parse(readFileSync(statePath(root), "utf8")).marks.fresh, "never shot, so never marked");
  assert.equal(await say("scope", "--names", "deep"), "fresh");
  await accept({ fresh: { "wide-default": "f1" } });
  assert.equal(await say("scope", "--names", "deep"), "", "an accept takes it");
});

test("a narrow accept clears no Default, an accepted picture with no mark is lost, and a junk entry is no accepted picture", () => {
  const due = (marks, kept) => untilAccepted([{ name: "a", reach: "`s › go #/`" }], { marks: { a: marks } }, kept === undefined ? {} : { a: kept }, ["wide-default"]).get("a");
  assert.equal(due({ "wide-default": "x", "narrow-default": "x" }, { "narrow-default": "n" }), NEVER_WHY, "marked by settling, only Narrow ever taken");
  assert.equal(due({ "narrow-default": "x" }, { "wide-default": "w" }), LOST_WHY);
  for (const junk of ["x", false, {}, { frame: "f" }, { "wide-default": 1 }]) assert.equal(due({ "wide-default": "x" }, junk), NEVER_WHY, JSON.stringify(junk));
});

test("a mark's commit outlives its squash-merged branch and git's cleanup, and its ref goes when no mark names it", async () => {
  const { root, git, say, accept } = markedRepo();
  git("switch", "-qc", "chunk");
  writeFileSync(join(root, "a.tsx"), "x");
  git("add", ".");
  git("commit", "-qm", "chunk");
  const tip = git("rev-parse", "HEAD");
  await accept({ a: { "wide-default": "a2" } });
  git("switch", "-q", "main");
  git("merge", "-q", "--squash", "chunk");
  git("commit", "-qm", "squashed");
  git("branch", "-D", "chunk");
  git("reflog", "expire", "--expire-unreachable=now", "--expire=now", "--all");
  git("gc", "--quiet", "--prune=now");
  assert.equal(git("cat-file", "-t", tip), "commit", "kept by its ref");
  assert.equal(await say("scope", "--names", "deep"), "", "nothing changed, so nothing is due");
  await accept({ a: { "wide-default": "a3" }, b: { "wide-default": "b3" } });
  const pins = git("for-each-ref", "--format=%(objectname)", "refs/wf/marks/");
  assert.equal(pins, git("rev-parse", "HEAD"), "one ref a commit the marks name");
});

test("a deferral pins the marks a record from an older kit holds", async () => {
  const { git, head, say } = markedRepo();
  assert.equal(git("for-each-ref", "refs/wf/marks/"), "");
  await say("--defer");
  assert.equal(git("for-each-ref", "--format=%(objectname)", "refs/wf/marks/"), head);
});

test("a mark another worktree changed while an accept worked is not settled over", async () => {
  const { root, git, accept } = markedRepo('import { readFileSync, writeFileSync } from "node:fs";\nexport const lists = ({ root }) => {\n  const path = `${root}/.cache/screens/state.json`;\n  const state = JSON.parse(readFileSync(path, "utf8"));\n  state.marks.b = { "wide-default": null };\n  writeFileSync(path, JSON.stringify(state));\n  return { light: new Map(), deep: new Map() };\n};\n');
  git("commit", "-qm", "two", "--allow-empty");
  await accept({ a: { "wide-default": "a2" } });
  assert.deepEqual(JSON.parse(readFileSync(statePath(root), "utf8")).marks.b, { "wide-default": null }, "still lost");
});

test("a version 1 record whose deep mark was lost leaves every screen due, through a deferral too", async () => {
  const { root, head, say } = markedRepo();
  writeState({ last: head, deep: "0123456789abcdef0123456789abcdef01234567", lightRuns: [], deferred: { count: 0, at: null } }, statePath(root));
  await say("--defer");
  assert.equal(await say("scope", "--names", "deep"), "a\nb");
});

test("an accept on a branch without a pending screen leaves it pending for the branch that has it", async () => {
  const { root, git, file, say, accept } = markedRepo();
  const marks = JSON.parse(readFileSync(statePath(root), "utf8"));
  writeState({ ...marks, pending: ["b"] }, statePath(root));
  assert.equal(await say("scope", "--names", "deep"), "b");
  git("switch", "-qc", "without-b");
  writeFileSync(file, readFileSync(file, "utf8").split("\n").filter((line) => !line.includes("`b`")).join("\n"));
  git("commit", "-qam", "no b here");
  assert.equal(await say("scope", "--names", "deep"), "", "not due where it is not listed");
  await accept({ a: { "wide-default": "a2" } });
  assert.deepEqual(JSON.parse(readFileSync(statePath(root), "utf8")).pending, ["b"]);
  git("switch", "-q", "main");
  assert.equal(await say("scope", "--names", "deep"), "b", "still due: no accept took it");
});

test("a record from before marks keeps a screen left open that this branch does not list", () => {
  assert.deepEqual(fromV1({ last: "1111111", deep: "0000000", open: { b: "2222222" } }, new Map(), ["a"]).pending, ["b"]);
});

test("a pending screen is cleared only by an accept that takes its Default: not one that could not reach it, left it out, or took its Narrow", async () => {
  const unreachedHere = markedRepo();
  const kept = () => JSON.parse(readFileSync(statePath(unreachedHere.root), "utf8"));
  writeState({ ...kept(), pending: ["b"] }, statePath(unreachedHere.root));
  writeFileSync(unreachedHere.file, readFileSync(unreachedHere.file, "utf8").replace(/^\| `b`.*$/m, "| `b` | X-1 | none, CH-40: later | it |"));
  assert.equal(await unreachedHere.say("scope", "--names", "deep"), "", "held only where it can be shot");
  assert.deepEqual(afterAccept({ version: 2, marks: {}, pending: ["b"] }, { b: ["wide-default"] }, "x", false, { unreached: ["b"] }).pending, ["b"]);
  assert.deepEqual(afterAccept({ version: 2, marks: {}, pending: ["b"] }, { b: ["narrow-default"] }, "x").pending, ["b"]);

  const { root, say, git } = markedRepo();
  writeState({ ...JSON.parse(readFileSync(statePath(root), "utf8")), pending: ["b"] }, statePath(root));
  const latest = join(root, ".cache/screens/latest");
  mkdirSync(latest, { recursive: true });
  writeFileSync(join(latest, "hashes.json"), JSON.stringify({ a: { "wide-default": "a2" }, b: { "wide-default": "b1" } }));
  writeFileSync(join(latest, "run.json"), JSON.stringify({ mode: null, shots: ["wide-default"], at: git("rev-parse", "HEAD"), failed: 0, unreached: [] }));
  assert.match(await say("--accept", "--except", "b"), /Accepted 1 screens[\s\S]*1 unchanged screens left out/);
  assert.deepEqual(JSON.parse(readFileSync(statePath(root), "utf8")).pending, ["b"], "unchanged, and left out by name");
  await say("--accept", "b");
  assert.ok(!JSON.parse(readFileSync(statePath(root), "utf8")).pending, "taken by name");
});

/** A scope module that writes as another worktree would, while the accept works. */
const meanwhile = (body) => `import { readFileSync, writeFileSync } from "node:fs";
export const lists = ({ root }) => {
  const at = (file) => root + "/.cache/screens/" + file;
  const edit = (file, change) => {
    const value = JSON.parse(readFileSync(at(file), "utf8"));
    change(value);
    writeFileSync(at(file), JSON.stringify(value));
  };
  ${body}
  return { light: new Map(), deep: new Map() };
};
`;

/** Shoot a, changed, and b, unchanged, in a repository whose screen c is there only to be settled. */
function raced(body) {
  const repo = markedRepo(meanwhile(body));
  writeFileSync(repo.file, `${readFileSync(repo.file, "utf8")}| \`c\` | X-1 | \`s › go #/\` | it |\n`);
  writeFileSync(join(repo.record, "accepted.json"), JSON.stringify({ a: { "wide-default": "a1" }, b: { "wide-default": "b1" }, c: { "wide-default": "c1" } }));
  const state = JSON.parse(readFileSync(statePath(repo.root), "utf8"));
  writeState({ ...state, marks: { ...state.marks, c: { "wide-default": repo.head } } }, statePath(repo.root));
  return repo;
}

test("an unchanged screen another worktree accepted or held while an accept worked is left as that made it", async () => {
  const taken = raced('edit("accepted.json", (all) => { all.b = { "wide-default": "b2" }; });');
  await taken.accept({ a: { "wide-default": "a2" }, b: { "wide-default": "b1" } });
  assert.equal(JSON.parse(readFileSync(join(taken.record, "accepted.json"), "utf8")).b["wide-default"], "b2", "not put back");
  const held = raced('edit("state.json", (state) => { state.pending = ["b"]; });');
  await held.accept({ a: { "wide-default": "a2" }, b: { "wide-default": "b1" } });
  assert.deepEqual(JSON.parse(readFileSync(statePath(held.root), "utf8")).pending, ["b"], "still held");
});

test("a run shot while an accept waited is not deleted by it, and nothing is written", async () => {
  const { record, root, accept } = raced('writeFileSync(at("latest/run.json"), JSON.stringify({ mode: "deep" }));');
  await assert.rejects(accept({ a: { "wide-default": "a2" } }), /another run was shot/);
  assert.equal(JSON.parse(readFileSync(join(record, "accepted.json"), "utf8")).a["wide-default"], "a1");
  assert.ok(existsSync(join(root, ".cache/screens/latest/hashes.json")));
});

test("a deferral made while an accept converts a record from before marks is kept", async () => {
  const repo = raced('edit("state.json", (state) => { state.deferred = { count: 1, at: "1234567" }; state.open = { b: "1234567" }; });');
  writeState({ last: repo.head, deep: repo.head, lightRuns: [], open: {}, deferred: { count: 0, at: null } }, statePath(repo.root));
  await repo.accept({ a: { "wide-default": "a2" } });
  const state = JSON.parse(readFileSync(statePath(repo.root), "utf8"));
  assert.deepEqual([state.deferred.count, state.pending], [1, ["b"]]);
});

test("a record git cannot check leaves the accepted pictures as they were", async () => {
  const repo = raced('writeFileSync(at("state.json"), "{");');
  await assert.rejects(repo.accept({ a: { "wide-default": "a2" } }));
  assert.equal(JSON.parse(readFileSync(join(repo.record, "accepted.json"), "utf8")).a["wide-default"], "a1");
});

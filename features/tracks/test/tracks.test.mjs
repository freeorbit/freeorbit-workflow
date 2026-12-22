import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { reviewedAfter } from "../../review/lib/gate.mjs";
import { chunkRow, outsideQuick, runTrack, steps } from "../lib/tracks.mjs";

const LEDGER = "Last reviewed: abc1234 on 2026-11-09\n";

// Every outside call is a stand-in: commands pass unless named in `failing`.
function io({ branch = "core/x", head = "abc1234", files = [], failing = [], texts = {} } = {}) {
  const ran = [];
  const result = (cmd) => {
    ran.push(cmd);
    return { status: failing.some((part) => cmd.includes(part)) ? 1 : 0 };
  };
  return { ran, sh: result, wf: (args) => result(`npx wf ${args.join(" ")}`), read: (path) => texts[path] ?? "", branch: () => branch, head: () => head, files: () => files, reviewedAfter: () => false };
}

function run(config, phase, args, stub) {
  const out = [];
  const code = runTrack("/nowhere", config, phase, args, stub, (line) => out.push(line));
  return { code, out };
}

test("a quick change outside the quick paths is a chunk", () => {
  const config = merge(DEFAULTS, {});
  assert.deepEqual(outsideQuick(["docs/a.md", "README.md", "plugins/p/README.md", "tools/x.mjs", "src/main.rs", "plugins/p/ui/App.svelte"], config), ["src/main.rs", "plugins/p/ui/App.svelte"]);
});

test("wf done quick fails on the base branch and on app code, and skips an unset check", () => {
  const config = merge(DEFAULTS, {});
  const { code, out } = run(config, "done", ["quick"], io({ branch: "main", files: ["src/main.rs"] }));
  assert.equal(code, 1);
  assert.match(out[0], /^FAIL on a work branch/);
  assert.match(out[1], /^FAIL .*src\/main\.rs: use the chunk track/);
  assert.match(out[2], /^SKIP the project's quick check/);
  assert.match(out.at(-1), /^2 to fix/);
});

test("wf done quick passes and runs the project's quick check", () => {
  const config = merge(DEFAULTS, { tracks: { check: "pnpm check" } });
  const stub = io({ files: ["docs/a.md"] });
  const { code, out } = run(config, "done", ["quick"], stub);
  assert.equal(code, 0);
  assert.ok(stub.ran.includes("pnpm check"));
  assert.ok(out.every((line) => !line.startsWith("FAIL")));
});

test("wf ready chunk finds the row, and says when the chunk is already done", () => {
  const config = merge(DEFAULTS, {});
  const head = "| Chunk | Title | Who | Status |\n| --- | --- | --- | --- |\n";
  const texts = { [config.buildOrder.file]: `${head}| 35i | Ask the assistant | developer:frontend | Not started |\n`, [config.buildOrder.done]: `${head}| 35h | Steps | developer | Done |\n` };
  assert.equal(chunkRow([texts[config.buildOrder.file]], "35i").title, "Ask the assistant");
  assert.equal(chunkRow([texts[config.buildOrder.file]], "35i").who, "developer:frontend");
  assert.equal(run(config, "ready", ["chunk", "35i"], io({ texts })).code, 0);
  const done = run(config, "ready", ["chunk", "35h"], io({ texts }));
  assert.equal(done.code, 1);
  assert.ok(done.out.some((line) => line.includes("35h is already done")));
  const unnamed = run(config, "ready", ["chunk"], io({ texts }));
  assert.ok(unnamed.out.some((line) => line.startsWith("FAIL the chunk is named")));
  assert.ok(unnamed.out.some((line) => line.startsWith("ASK ")));
});

test("a follow-up takes a chunk already done, leaves its row where it is, and is refused for one still open", () => {
  const config = merge(DEFAULTS, {});
  const head = "| Chunk | Title | Who | Status | Waits on |\n| --- | --- | --- | --- | --- |\n";
  const texts = { [config.buildOrder.file]: `${head}| 35i | Ask | developer | Not started | 35g |\n`, [config.buildOrder.done]: `${head}| 35h | Steps | developer | Done | 35g |\n` };
  const ready = run(config, "ready", ["chunk", "35h", "--follow-up"], io({ texts }));
  assert.ok(ready.out.some((line) => line === "OK   its row is in the build order: 35h is done: a follow-up"));
  assert.ok(ready.out.some((line) => line.startsWith("SKIP every row it waits on is done: a follow-up")));
  const open = run(config, "ready", ["chunk", "35i", "--follow-up"], io({ texts }));
  assert.ok(open.out.some((line) => /FAIL its row is in the build order: 35i is not in .*leave out --follow-up/.test(line)));
  const done = run(config, "done", ["chunk", "35h", "--follow-up"], io({ texts }));
  assert.ok(!done.out.some((line) => line.includes("row moved")), "no row to move");
  assert.ok(run(config, "done", ["chunk", "35h"], io({ texts })).out.some((line) => line.includes("row moved")));
  const told = run(config, "ready", ["chunk", "35h"], io({ texts }));
  assert.ok(told.out.some((line) => line.includes("a fix to it is a follow-up: wf ready chunk 35h --follow-up")));
  assert.equal(run(config, "ready", ["quick", "--follow-up"], io({ texts })).code, 2, "only a chunk has follow-ups");
  assert.equal(run(config, "ready", ["chunk", "--follow-up", "35h"], io({ texts })).code, 0, "a flag before the chunk");
  const openDone = run(config, "done", ["chunk", "35i", "--follow-up"], io({ texts }));
  assert.equal(openDone.code, 1, "wf done refuses a follow-up to a chunk still open");
  assert.ok(openDone.out.some((line) => /^FAIL a follow-up's chunk is done: 35i is not in/.test(line)));
  assert.equal(run(config, "done", ["chunk", "35h", "--follow-up", "--follow-up"], io({ texts })).code, 2);
});

test("wf done chunk needs the review at HEAD, the full check, and the screen gate when there is a screen list", () => {
  const config = merge(DEFAULTS, { tracks: { fullCheck: "pnpm check --all" }, screens: { scope: "tools/design/screen-scope.mjs" } });
  const texts = { [config.logs.ledger]: LEDGER };
  const stub = io({ texts });
  assert.equal(run(config, "done", ["chunk", "35i"], stub).code, 0);
  assert.ok(stub.ran.includes("pnpm check --all"));
  assert.ok(stub.ran.includes("npx wf screens --gate 35i"));
  assert.ok(stub.ran.includes("npx wf signoffs --chunk 35i"), "only the chunk's own questions hold its merge");
  assert.ok(stub.ran.includes("npx wf ask model-check --chunk 35i"), "the chunk's data models are checked against its migrations");
  const drift = run(config, "done", ["chunk", "35i"], io({ texts, failing: ["model-check"] }));
  assert.ok(drift.out.some((line) => line.startsWith("FAIL each data model the chunk approved")));
  const stale = run(config, "done", ["chunk", "35i"], io({ texts, head: "def5678" }));
  assert.ok(stale.out.some((line) => line.startsWith("FAIL the code review covers HEAD")));
  const gate = run(config, "done", ["chunk", "35i"], io({ texts, failing: ["--gate"] }));
  assert.equal(gate.code, 1);
});

test("wf ready chunk runs the screen gate for chunk start, where a frame waiting on this chunk is the plan", () => {
  const config = merge(DEFAULTS, { screens: { scope: "tools/design/screen-scope.mjs" } });
  const stub = io({ texts: { [config.logs.ledger]: LEDGER } });
  run(config, "ready", ["chunk", "35i"], stub);
  assert.ok(stub.ran.includes("npx wf screens --gate 35i --start"), stub.ran.join("\n"));
});

test("an unknown track prints the usage", () => {
  assert.equal(run(merge(DEFAULTS, {}), "ready", ["huge"], io()).code, 2);
});

test("an unsafe chunk argument is refused before anything runs", () => {
  const stub = io();
  assert.equal(run(merge(DEFAULTS, {}), "done", ["chunk", "35i; rm -rf ~"], stub).code, 2);
  assert.deepEqual(stub.ran, []);
});

test("the area track asks its questions and checks the docs when done", () => {
  const stub = io();
  const ready = run(merge(DEFAULTS, {}), "ready", ["area"], stub);
  assert.equal(ready.code, 0);
  assert.equal(ready.out.filter((line) => line.startsWith("ASK ")).length, 2);
  run(merge(DEFAULTS, {}), "done", ["area"], stub);
  assert.deepEqual(stub.ran, ["npx wf doc:check", "npx wf id --clashes"]);
});

test("the review gate passes at a commit followed only by ledger edits, on HEAD's history", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-tracks-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();
  // With nothing left out of the review, only the ledger's own files may follow the run.
  const config = merge(DEFAULTS, { review: { diffExclude: [] } });
  const ledgerPath = config.logs.ledger;
  const commit = (file, text, message) => {
    mkdirSync(join(root, dirname(file)), { recursive: true });
    writeFileSync(join(root, file), text);
    git("add", "."); git("commit", "-qm", message);
    return git("rev-parse", "--short", "HEAD");
  };
  const gate = () => {
    const out = [];
    runTrack(root, config, "done", ["chunk", "35i"], { sh: () => ({ status: 0 }), wf: () => ({ status: 0 }), read: () => readFileSync(join(root, ledgerPath), "utf8"), branch: () => "core/x" }, (line) => out.push(line));
    return out.find((line) => line.includes("the code review covers HEAD"));
  };
  git("init", "-q", "-b", "main");
  const code = commit("app.rs", "fn main() {}\n", "code");
  // Exact HEAD: the ledger edit is left uncommitted.
  mkdirSync(join(root, dirname(ledgerPath)), { recursive: true });
  writeFileSync(join(root, ledgerPath), `Last reviewed: none.\nDeferred: 1 times, last at ${code} on 2026-11-13.\n`);
  assert.match(gate(), /^OK/);
  // The deferral committed after the commit it names, then a review's ledger edits.
  commit(ledgerPath, `Last reviewed: none.\nDeferred: 1 times, last at ${code} on 2026-11-13.\n`, "defer");
  assert.match(gate(), /^OK/);
  commit(config.logs.ledgerClosed, "closed\n", "close a finding");
  commit(`${config.logs.ledgerClosedDetails}/2026-W46.md`, "details\n", "file its details");
  assert.match(gate(), /^OK/, "the closed details folder is the ledger's too");
  commit(`${config.logs.ledgerClosedDetails}-old.md`, "x\n", "a file beside the folder");
  assert.match(gate(), /^FAIL/, "a name that only starts like the folder is not in it");
  git("reset", "-q", "--hard", "HEAD~1");
  // Any other file after it fails.
  commit("app.rs", "fn main() { 1; }\n", "more code");
  assert.match(gate(), /^FAIL/);
  // A commit not on HEAD's history fails, though only the ledger follows it on its own branch.
  git("checkout", "-qb", "side", code);
  const side = commit("side.rs", "\n", "side");
  git("checkout", "-q", "main");
  commit(ledgerPath, `Last reviewed: ${side} on 2026-11-13, diff.\nDeferred: none.\n`, "review elsewhere");
  assert.match(gate(), /^FAIL/);
  assert.equal(reviewedAfter(root, config)("0000000"), false);
});

test("a detached HEAD is not a work branch", () => {
  const { out } = run(merge(DEFAULTS, {}), "ready", ["quick"], io({ branch: "" }));
  assert.match(out[0], /^FAIL on a work branch, not the base: not on a branch/);
});

test("a test-data spec or a story file is not a quick change, though it is under docs", async () => {
  const config = merge(DEFAULTS, { stories: { files: ["docs/app/user-stories.md"] } });
  assert.deepEqual(outsideQuick(["docs/workflow/x.md", "docs/plugins/downlink/test-data/prepare.md", "docs/app/user-stories.md", "README.md"], config), ["docs/plugins/downlink/test-data/prepare.md", "docs/app/user-stories.md"]);
});

test("a chunk ends only when its acceptance lines are proven, walked, left to a later chunk, or disputed; warn and off ease a project in", async () => {
  const run = (mode, status) => {
    const cfg = merge(DEFAULTS, { areas: [{ id: "uplink", prefix: "GM", docs: "docs/plugins/uplink" }], testdata: { chunkChecks: mode } });
    const io = { read: (p) => (p === "docs/plugins/uplink/test-data/README.md" ? "# Spec" : ""), wf: (args) => ({ status: args.join(" ") === "testdata trace --chunk 37d" ? status : 0 }) };
    const step = steps("/nowhere", cfg, "chunk", "done", "37d", io).find((s) => Array.isArray(s) && s[0].startsWith("every acceptance line"));
    return step[1]();
  };
  assert.equal(run("fail", 0).status, "OK");
  assert.equal(run("fail", 1).status, "FAIL");
  assert.match(run("warn", 1).note, /is warn/);
  assert.equal(run("warn", 1).status, "OK");
  assert.equal(run("off", 1).status, "SKIP");
});

test("the chunk end carries the count of low-risk lines with no test into wf done", async () => {
  const cfg = merge(DEFAULTS, { areas: [{ id: "uplink", prefix: "GM", docs: "docs/plugins/uplink" }] });
  const io = { read: (p) => (p.endsWith("test-data/README.md") ? "# Spec" : ""), wf: () => ({ status: 0, stdout: "  low-risk lines no test cites, not gated: 78 (--all lists them)\n" }) };
  const step = steps("/nowhere", cfg, "chunk", "done", "38j", io).find((s) => Array.isArray(s) && s[0].startsWith("every acceptance line"));
  assert.deepEqual(step[1](), { status: "OK", note: "78 low-risk lines have no test, not gated" });
  const one = { ...io, wf: () => ({ status: 0, stdout: "  low-risk lines no test cites, not gated: 1\n" }) };
  assert.equal(steps("/nowhere", cfg, "chunk", "done", "38j", one).find((s) => Array.isArray(s) && s[0].startsWith("every acceptance line"))[1]().note, "1 low-risk line has no test, not gated");
  const warn = merge(cfg, { testdata: { chunkChecks: "warn" } });
  const held = { ...io, wf: () => ({ status: 1, stdout: "  low-risk lines no test cites, not gated: 78 (--all lists them)\n  held by the chunk end and proven by nothing: 23\n" }) };
  assert.match(steps("/nowhere", warn, "chunk", "done", "38j", held).find((s) => Array.isArray(s) && s[0].startsWith("every acceptance line"))[1]().note, /is warn: .*; 78 low-risk lines have no test, not gated$/);
});

test("a chunk-end trace that could not run fails, in warn mode too, and says why", async () => {
  const cfg = merge(DEFAULTS, { areas: [{ id: "uplink", prefix: "GM", docs: "docs/plugins/uplink" }], testdata: { chunkChecks: "warn" } });
  const io = { read: (p) => (p.endsWith("test-data/README.md") ? "# Spec" : ""), wf: () => ({ status: 2, stdout: "No row for 37d in the build order or the done list.\n" }) };
  const step = steps("/nowhere", cfg, "chunk", "done", "37d", io).find((s) => Array.isArray(s) && s[0].startsWith("every acceptance line"));
  const result = step[1]();
  assert.equal(result.status, "FAIL");
  assert.match(result.note, /could not run: No row for 37d/);
});

test("wf done checks the IDs the branch adds: a pass says its notes, a clash names the ID and branch, an error says it could not check", () => {
  const config = merge(DEFAULTS, {});
  const gate = (stdout, status, stderr = "") => {
    const stub = { ...io(), wf: (args) => (args[0] === "id" ? { status, stdout, stderr } : { status: 0 }) };
    return run(config, "done", ["quick"], stub).out.find((line) => line.includes("no ID this branch adds"));
  };
  assert.equal(gate("Could not fetch origin, so this checked the branches as last fetched.\nNo ID this branch adds is taken on main or on an open branch.\n", 0), "OK   no ID this branch adds is taken on main or an open branch: Could not fetch origin, so this checked the branches as last fetched.");
  assert.equal(gate("D-GM-156: also new on origin/uplink/37s\n1 ID clashes: renumber them here to the next ones free on every branch, then run this again.\n", 1), "FAIL no ID this branch adds is taken on main or an open branch: D-GM-156: also new on origin/uplink/37s; renumber them to the next ones free on every branch");
  assert.match(gate("", 1, "Error: git grep failed: fatal: bad object\n"), /^FAIL .*: `wf id --clashes` could not check: Error: git grep failed: fatal: bad object$/);
});

test("a track with no base to diff from says it cannot find the merge base", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-tracks-"));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  const out = [];
  runTrack(root, merge(DEFAULTS, { design: { base: "trunk" } }), "done", ["quick"], { wf: () => ({ status: 0 }) }, (line) => out.push(line));
  assert.ok(out.some((line) => line.includes("cannot find the merge base")));
});

test("the sign-off gate names a pull request's missing track, not open needs lines", () => {
  const config = merge(DEFAULTS, {});
  const stub = { ...io({ files: ["docs/a.md"] }), wf: (args) => (args[0] === "signoffs" ? { status: 1, stdout: "No open sign-offs.\nthe pull request: the body has no Track: line; add one\n" } : { status: 0, stdout: "" }) };
  const { out } = run(config, "done", ["quick"], stub);
  assert.ok(out.includes("FAIL no open sign-offs: the pull request's track: the body has no Track: line; add one"), out.join("\n"));
});

test("once every check of wf done chunk passed, testdata writes the chunk's proof file; a failing run writes nothing", () => {
  const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }] });
  const texts = { "docs/app/test-data/README.md": "# Test data\n" };
  const stub = (failing = []) => {
    const base = io({ texts, failing });
    return { ...base, featuresOn: new Set(["testdata"]), wf: (args) => (base.ran.push(`npx wf ${args.join(" ")}`), args[1] === "proof" ? { status: 0, stdout: "docs/log/proof/35h.md: wrote 35h's proof; commit it with the chunk.\n" } : { status: failing.some((part) => args.join(" ").includes(part)) ? 1 : 0, stdout: "" }) };
  };
  const passed = stub();
  const { code, out } = run(config, "done", ["chunk", "35h"], passed);
  assert.equal(code, 0, out.join("\n"));
  assert.ok(out.includes("WROTE testdata's record of the chunk end: docs/log/proof/35h.md: wrote 35h's proof; commit it with the chunk."));
  assert.ok(passed.ran.includes("npx wf testdata proof --chunk 35h"));
  const failed = stub(["doc:check"]);
  run(config, "done", ["chunk", "35h"], failed);
  assert.ok(!failed.ran.some((line) => line.includes("testdata proof")), "a run with a failing check writes no proof");
  const quick = stub();
  run(config, "done", ["quick"], { ...quick, files: () => ["docs/a.md"] });
  assert.ok(!quick.ran.some((line) => line.includes("testdata proof")), "only a chunk has a proof");
});

test("wf done chunk names the chunk it is closing to the checks it runs, and nothing else does", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-tracks-closing-"));
  const said = (track, phase, gate, key, chunk) => {
    const cfg = merge(DEFAULTS, { tracks: { [key]: 'test "${WF_CLOSING:-none}" = CH-02' } });
    return steps(root, cfg, track, phase, chunk).find((step) => Array.isArray(step) && step[0] === gate)[1]().status;
  };
  assert.equal(said("chunk", "done", "the project's full check passes", "fullCheck", "CH-02"), "OK");
  assert.equal(said("quick", "done", "the project's quick check passes", "check", undefined), "FAIL");
});

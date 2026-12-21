// Removing ask pages: which a clean-up may take (features/ask/lib/life/prune.mjs), and
// `wf ask remove` and `wf ask prune` in a project.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { checkAnswers } from "../lib/life/answers.mjs";
import { runAsk } from "../lib/command.mjs";
import { keepRound, writeLive } from "../lib/life/live.mjs";
import { buildPage } from "../lib/page.mjs";
import { prunable } from "../lib/life/prune.mjs";
import { answersPath, archivePath, askDir, historyDir } from "../lib/life/store.mjs";
import { KIT_KINDS } from "../../../shared/kinds.mjs";
import { markWaiting } from "../lib/view/waiting.mjs";

process.env.WF_ASK_NO_SERVER = "1";
process.env.WF_STATE_DIR = mkdtempSync(join(tmpdir(), "wf-ask-prune-state-"));

const DAY = 86_400_000;
const opt = (id) => ({ id, label: id, why: `${id}, as it says.` });
const page = (id, extra = {}) => ({ id, title: id, questions: [{ id: "q", text: "Pick?", type: "one", options: [opt("a"), opt("b")], recommended: "a", why: "It reads best." }], ...extra });
const status = (id) => ({ id, title: id, template: "status", live: true, blocks: [{ type: "stats", items: [{ label: "Flows", value: "0 of 1" }] }], questions: [] });

/** Every file under a page's three places, set to `days` ago. */
function age(view, id, days) {
  const at = new Date(Date.now() - days * DAY);
  const walk = (path) => {
    if (!existsSync(path)) return;
    if (statSync(path).isDirectory()) for (const name of readdirSync(path)) walk(join(path, name));
    utimesSync(path, at, at);
  };
  for (const path of [askDir(view, id), answersPath(view, id), historyDir(view, id)]) walk(path);
  // The build stays before its answers, as it was, or the answers would not count.
  const spec = join(askDir(view, id), "spec.json");
  if (existsSync(spec)) utimesSync(spec, new Date(at - 60_000), new Date(at - 60_000));
}

function build(view, root, raw) {
  return buildPage(root, view, raw, KIT_KINDS).spec;
}

function answer(view, spec) {
  // Answers count only when sent after the build, so the build is put a minute back first.
  const past = new Date(Date.now() - 60_000);
  utimesSync(join(askDir(view, spec.id), "spec.json"), past, past);
  const { answers } = checkAnswers(spec, { id: spec.id, hash: spec.hash, answers: { q: { choice: "a" } } }, KIT_KINDS);
  mkdirSync(join(view, "answers"), { recursive: true });
  writeFileSync(answersPath(view, spec.id), JSON.stringify(answers));
  keepRound(view, spec, answers);
}

/** A served folder with one page of each kind a clean-up decides about. */
function store() {
  const root = mkdtempSync(join(tmpdir(), "wf-ask-prune-"));
  const view = join(root, ".cache/view");
  for (const id of ["old-answered", "new-answered", "waited-on"]) {
    answer(view, build(view, root, page(id)));
    if (id !== "new-answered") age(view, id, 40);
  }
  build(view, root, page("old-open"));
  age(view, "old-open", 40);
  build(view, root, page("old-archived"));
  age(view, "old-archived", 40);
  // The mark covers the page as it was asked: the spec's time, which stays.
  writeFileSync(archivePath(view, "old-archived"), JSON.stringify({ asked: new Date(statSync(join(askDir(view, "old-archived"), "spec.json")).mtimeMs).toISOString() }));
  const archivedAt = new Date(Date.now() - 40 * DAY);
  utimesSync(archivePath(view, "old-archived"), archivedAt, archivedAt);
  for (const [id, state] of [["old-finished", "done"], ["old-running", "running"]]) {
    build(view, root, status(id));
    writeLive(view, id, { state, step: "", progress: null, log: [], blocks: [], at: new Date().toISOString() });
    age(view, id, 40);
  }
  // Answers kept after their page went.
  writeFileSync(answersPath(view, "gone-page"), "{}");
  age(view, "gone-page", 40);
  markWaiting(view, "waited-on", { pid: process.pid });
  age(view, "waited-on", 40);
  return { root, view };
}

test("a clean-up takes the pages done with and untouched for the days given, never one still asked or waited on", () => {
  const { view } = store();
  const { go, kept } = prunable(view, 30);
  assert.deepEqual(go.map(({ id, why }) => [id, why]), [["gone-page", "left over"], ["old-answered", "answered"], ["old-archived", "archived"], ["old-finished", "finished"]]);
  assert.deepEqual(kept, [{ id: "new-answered", why: "recent" }, { id: "old-open", why: "still asked" }, { id: "old-running", why: "still asked" }, { id: "waited-on", why: "waited on" }]);
  assert.deepEqual(prunable(view, 30, { isAlive: () => false }).go.map((g) => g.id).includes("waited-on"), true, "a mark whose agent ended holds nothing");
  assert.deepEqual(prunable(view, 0).go.map((g) => g.id).includes("new-answered"), true, "0 days takes an answered page at once");
});

test("wf ask remove and prune, in a project", async () => {
  const { root, view } = store();
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow/config.json"), "{}");
  writeFileSync(join(root, "package.json"), "{}");
  spawnSync("git", ["init", "-q"], { cwd: root });
  const cwd = process.cwd();
  process.chdir(root);
  try {
    const out = [];
    const log = (line) => out.push(line);
    assert.equal(await runAsk(["remove", "old-open"], log), 1);
    assert.match(out.at(-1), /1 of its questions are still open\. Remove it anyway with --force/);
    assert.equal(await runAsk(["remove", "waited-on", "--force"], log), 1, "not even with --force");
    assert.match(out.at(-1), /an agent waits on it/);
    await assert.rejects(runAsk(["remove", "no-such"], log), /no ask page no-such here/);
    assert.equal(await runAsk(["remove", "old-open", "--force"], log), 0);
    assert.equal(existsSync(askDir(view, "old-open")), false);
    assert.equal(await runAsk(["remove", "new-answered"], log), 0, "an answered page goes without --force");
    for (const path of [askDir(view, "new-answered"), answersPath(view, "new-answered"), historyDir(view, "new-answered")]) assert.equal(existsSync(path), false, path);

    assert.equal(await runAsk(["prune", "--days", "x"], log), 2);
    out.length = 0;
    assert.equal(await runAsk(["prune", "--dry-run"], log), 0);
    assert.deepEqual(out.slice(0, -1), ["would remove gone-page (left over)", "would remove old-answered (answered)", "would remove old-archived (archived)", "would remove old-finished (finished)"]);
    assert.match(out.at(-1), /^4 would go, of pages untouched for 30 days; kept 1 still asked, 1 waited on\. A page still asked goes with npx wf ask remove <id> --force\.$/);
    assert.equal(existsSync(askDir(view, "old-answered")), true, "a dry run removes nothing");
    out.length = 0;
    assert.equal(await runAsk(["prune"], log), 0);
    assert.match(out.at(-1), /^Removed 4, of pages untouched for 30 days/);
    assert.deepEqual(readdirSync(join(view, "ask")).sort(), ["old-running", "waited-on"]);
  } finally {
    process.chdir(cwd);
  }
});

test("with a team server named and no token, prune keeps the pages there and says why, and wf disk leaves them, offline", async () => {
  const { root, view } = store();
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify({ teamServer: { url: "https://asks.example.com", project: "atlas", tokenEnv: "WF_PRUNE_NO_TOKEN" } }));
  writeFileSync(join(root, "package.json"), "{}");
  spawnSync("git", ["init", "-q"], { cwd: root });
  delete process.env.WF_PRUNE_NO_TOKEN;
  const cwd = process.cwd();
  process.chdir(root);
  try {
    const out = [];
    assert.equal(await runAsk(["prune"], (line) => out.push(line)), 1);
    assert.match(out[0], /^The pages on the team server stay: WF_PRUNE_NO_TOKEN is not set/);
    assert.equal(existsSync(askDir(view, "old-answered")), true, "a page there stays here too");
    assert.equal(existsSync(answersPath(view, "gone-page")), false, "one only here still goes");
    const { diskCheck } = await import("../../app/lib/disk.mjs");
    const { loadConfig } = await import("../../config/lib/config.mjs");
    const lines = [];
    diskCheck(root, loadConfig(root), { minimum: 0, log: (line) => lines.push(line), io: { free: () => 500, busy: () => false, ignored: () => true, appRunning: () => false } });
    assert.ok(lines.some((line) => /3 ask pages on the team server: npx wf ask prune removes them there too\./.test(line)), lines.join("\n"));
    assert.equal(existsSync(askDir(view, "old-answered")), true);
  } finally {
    process.chdir(cwd);
  }
});

// A `wf ask wait` already running when its page is rebuilt with --replace
// still wakes when the rebuilt page is answered (#224): the agent asked again,
// and the person's Send on the new page is the answer it waits for.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";

import { runAsk } from "../lib/command.mjs";
import { EXAMPLES } from "../lib/command/build.mjs";
import { answersPath, askDir, specFollower } from "../lib/life/store.mjs";

process.env.WF_ASK_NO_SERVER = "1";
process.env.WF_STATE_DIR = mkdtempSync(join(tmpdir(), "wf-ask-state-"));
after(() => rmSync(process.env.WF_STATE_DIR, { recursive: true, force: true }));

/** A throwaway project with git and a kit config, made the current folder until the test ends. */
function project(t) {
  const root = mkdtempSync(join(tmpdir(), "wf-ask-rebuild-"));
  const cwd = process.cwd();
  const session = process.env.CLAUDE_CODE_HOST_SESSION_ID;
  t.after(() => {
    process.chdir(cwd);
    if (session === undefined) delete process.env.CLAUDE_CODE_HOST_SESSION_ID;
    else process.env.CLAUDE_CODE_HOST_SESSION_ID = session;
    rmSync(root, { recursive: true, force: true });
  });
  writeFileSync(join(root, "package.json"), "{}");
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow/config.json"), "{}");
  spawnSync("git", ["init", "-q"], { cwd: root });
  process.chdir(root);
  return { root, view: join(root, ".cache/view") };
}

const RANK = () => ({ ...JSON.parse(readFileSync(join(EXAMPLES, "rank.json"), "utf8")), id: "try-wait" });

test("a running wait wakes when the page it waits on is rebuilt with --replace and then answered", async (t) => {
  const { root, view } = project(t);
  const out = [];
  const log = (line) => out.push(line);

  const spec = RANK();
  writeFileSync(join(root, "try-wait.json"), JSON.stringify(spec));
  assert.equal(await runAsk(["page", join(root, "try-wait.json")], log), 0);
  const first = JSON.parse(readFileSync(join(view, "ask/try-wait/spec.json"), "utf8")).hash;

  const waiting = runAsk(["wait", "try-wait", "--timeout", "4"], log);
  await new Promise((done) => setTimeout(done, 300));

  // The agent changes the page and builds it again while its wait runs.
  writeFileSync(join(root, "try-wait.json"), JSON.stringify({ ...spec, prompt: `${spec.prompt} Drag to reorder.` }));
  assert.equal(await runAsk(["page", join(root, "try-wait.json"), "--replace"], log), 0);
  const rebuilt = JSON.parse(readFileSync(join(view, "ask/try-wait/spec.json"), "utf8")).hash;
  assert.notEqual(rebuilt, first, "the rebuild changed the page");

  // The person answers the rebuilt page and presses Send.
  const file = answersPath(view, "try-wait");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ id: "try-wait", hash: rebuilt, submitted: new Date().toISOString(), answers: { order: { order: ["labels", "search", "offline"] } } }));
  const later = (Date.now() + 1000) / 1000;
  utimesSync(file, later, later);

  assert.equal(await waiting, 0, `the running wait woke on the Send: ${out.join("\n")}`);
  assert.match(out.join("\n"), /order: Labels → Search → Offline mode/);
  assert.match(out.join("\n"), /try-wait was built again while this waited; it now waits on the new page\./);
});

test("a running wait stops, and says why, when another session builds its page again", async (t) => {
  const { root } = project(t);
  const out = [];
  const log = (line) => out.push(line);
  const spec = RANK();
  writeFileSync(join(root, "try-wait.json"), JSON.stringify(spec));
  process.env.CLAUDE_CODE_HOST_SESSION_ID = "local_first1";
  assert.equal(await runAsk(["page", join(root, "try-wait.json")], log), 0);
  const waiting = runAsk(["wait", "try-wait", "--timeout", "4"], log);
  await new Promise((done) => setTimeout(done, 300));
  process.env.CLAUDE_CODE_HOST_SESSION_ID = "local_other1";
  writeFileSync(join(root, "try-wait.json"), JSON.stringify({ ...spec, prompt: "Another session's question." }));
  assert.equal(await runAsk(["page", join(root, "try-wait.json"), "--replace"], log), 0);
  assert.equal(await waiting, 1, out.join("\n"));
  assert.match(out.join("\n"), /try-wait: another session \(local_other1\) built it again, so its answers are not this wait's\. This wait stops/);
});

test("the follower's first look sees a rebuild from before the wait began, and a failed read is tried again", async (t) => {
  const { root, view } = project(t);
  const spec = RANK();
  writeFileSync(join(root, "try-wait.json"), JSON.stringify(spec));
  assert.equal(await runAsk(["page", join(root, "try-wait.json")], () => {}), 0);
  const held = JSON.parse(readFileSync(join(view, "ask/try-wait/spec.json"), "utf8"));
  writeFileSync(join(root, "try-wait.json"), JSON.stringify({ ...spec, prompt: "Built again first." }));
  assert.equal(await runAsk(["page", join(root, "try-wait.json"), "--replace"], () => {}), 0);
  const follow = specFollower(view, "try-wait");
  assert.notEqual(follow(held)?.hash, undefined, "the rebuild before the follower began is followed");
  const file = join(askDir(view, "try-wait"), "spec.json");
  const good = readFileSync(file, "utf8");
  const again = specFollower(view, "try-wait");
  writeFileSync(file, "{ half written");
  assert.equal(again(held), null, "a read that fails gives nothing yet");
  writeFileSync(file, good);
  const later = (Date.now() + 2000) / 1000;
  utimesSync(file, later, later);
  assert.equal(again(held)?.hash, JSON.parse(good).hash, "and is tried again");
});

test("a wait that began before the agent suggested a setting names what of it was picked", async (t) => {
  const { addMore } = await import("../lib/life/more.mjs");
  const { root, view } = project(t);
  const out = [];
  const log = (line) => out.push(line);
  writeFileSync(join(root, "s.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(EXAMPLES, "settings.json"), "utf8")), id: "try-settings" }));
  assert.equal(await runAsk(["page", join(root, "s.json")], log), 0, out.join("\n"));
  const spec = JSON.parse(readFileSync(join(view, "ask/try-settings/spec.json"), "utf8"));
  const waiting = runAsk(["wait", "try-settings", "--timeout", "4"], log);
  await new Promise((done) => setTimeout(done, 300));
  const value = [{ name: "test", command: "npm test" }];
  addMore(view, spec, "git", { recommend: [{ row: "git", id: "check.steps", value, why: "x", field: { id: "check.steps", keys: ["check", "steps"], label: "Check steps", help: "", kind: "whole", options: [], must: false, needs: null, start: null, value: [], normal: [], care: "", offers: [{ value, was: [], diff: ["+ test"] }] } }] });
  const file = answersPath(view, "try-settings");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ id: "try-settings", hash: spec.hash, submitted: new Date().toISOString(), answers: { git: { fields: { "check.steps": value } } } }));
  // An answer counts once it is newer than the agent's reply.
  const later = (Date.now() + 1000) / 1000;
  utimesSync(file, later, later);
  assert.equal(await waiting, 0, out.join("\n"));
  assert.match(out.join("\n"), /check\.steps: as the agent suggested, .*npm test/);
  assert.doesNotMatch(out.join("\n"), /object Object/);
});

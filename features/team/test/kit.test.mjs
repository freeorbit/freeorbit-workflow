// The kit with a team server: wf ask page publishes, wait waits on the
// server and keeps a copy of the answers, and more, reply, and live go to it.
// A project with no `teamServer.url` works alone, as before.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { runAsk } from "../../ask/lib/index.mjs";
import { teamFor } from "../lib/client.mjs";
import { teamServe } from "../lib/server.mjs";
import { codeFolders } from "../../../test/fixtures/kit.mjs";
import { repoWithWorktree } from "../../../shared/test/fixtures/worktree.mjs";

process.env.WF_ASK_NO_SERVER = "1";
process.env.WF_STATE_DIR = mkdtempSync(join(tmpdir(), "wf-team-kit-state-"));
const ADMIN = "b".repeat(40);
const opt = (id) => ({ id, label: id.toUpperCase(), why: `${id}, as it says.` });
const page = (id, extra = {}) => ({ id, title: id, questions: [{ id: "q1", text: "Pick?", type: "one", options: [opt("a"), opt("b")], recommended: "a", why: "w" }], ...extra });

/** A port free now, so the server's public address can name it before it starts. */
const freePort = () => new Promise((done) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); }); });
function call(port, path, { method = "GET", headers = {}, body } = {}) {
  return new Promise((done, fail) => {
    const req = httpRequest({ host: "127.0.0.1", port, path, method, headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) } }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => done({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) }));
    });
    req.on("error", fail);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

test("a project turns the team server on with its config; with none, it works alone", () => {
  assert.equal(teamFor({ teamServer: { url: "", project: "", tokenEnv: "WF_TEAM_TOKEN" } }, {}), null);
  assert.throws(() => teamFor({ teamServer: { url: "https://asks.example.com", project: "atlas", tokenEnv: "WF_TEAM_TOKEN" } }, {}), /WF_TEAM_TOKEN is not set/);
  assert.throws(() => teamFor({ teamServer: { url: "http://asks.example.com", project: "atlas", tokenEnv: "T" } }, { T: "x".repeat(40) }), /https:/);
  assert.deepEqual(teamFor({ teamServer: { url: "https://asks.example.com/", project: "atlas", tokenEnv: "T" } }, { T: "x".repeat(40) }), { server: "https://asks.example.com", project: "atlas", token: "x".repeat(40) });
  assert.equal(teamFor({ teamServer: { url: "http://127.0.0.1:9", project: "atlas", tokenEnv: "T" } }, { T: "x".repeat(40) }).server, "http://127.0.0.1:9", "plain http only on this machine, for a try");
});

test("with a team server: page publishes, wait wakes on an ask and on answers, and more, reply, and live go there", async () => {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const s = await teamServe({ dir: mkdtempSync(join(tmpdir(), "wf-team-srv-")), origin, port, host: "127.0.0.1", adminToken: ADMIN, secureCookie: false, log: () => {} });
  const headers = (extra) => ({ Host: `127.0.0.1:${port}`, Origin: origin, ...extra });
  const enroll = async (what) => {
    const { link } = (await call(port, "/__team/invite", { method: "POST", headers: headers({ Authorization: `Bearer ${ADMIN}` }), body: what })).json();
    const res = await call(port, "/__team/join", { method: "POST", headers: headers(), body: { code: link.split("#")[1], password: "correct horse battery" } });
    return { cookie: res.headers["set-cookie"][0].split(";")[0], token: res.json().token };
  };
  const sam = await enroll({ name: "sam", role: "developer", projects: ["atlas"] });
  const glen = await enroll({ name: "glen", client: true, projects: ["atlas"] });
  const root = mkdtempSync(join(tmpdir(), "wf-team-proj-"));
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify({ teamServer: { url: origin, project: "atlas", tokenEnv: "WF_TEAM_TOKEN_TEST" } }));
  writeFileSync(join(root, "package.json"), "{}");
  spawnSync("git", ["init", "-q"], { cwd: root });
  process.env.WF_TEAM_TOKEN_TEST = sam.token;
  const cwd = process.cwd();
  process.chdir(root);
  try {
    const out = [];
    const log = (line) => out.push(line);
    writeFileSync(join(root, "p.json"), JSON.stringify(page("for-glen", { for: ["client"], live: true })));
    assert.equal(await runAsk(["page", "p.json"], log), 0);
    assert.match(out.join("\n"), new RegExp(`Team: ${origin}/atlas/ask/for-glen/`));
    // The client sees it, as the server drew it.
    const html = await call(port, "/atlas/ask/for-glen/", { headers: headers({ Cookie: glen.cookie }) });
    assert.equal(html.status, 200);
    const pageToken = html.text.match(/name="wf-token" content="([^"]+)"/)[1];
    const spec = JSON.parse(readFileSync(join(root, ".cache/view/ask/for-glen/spec.json"), "utf8"));
    // An ask for more wakes the wait, once.
    out.length = 0;
    const asked = runAsk(["wait", "for-glen", "--timeout", "8"], log);
    await new Promise((r) => setTimeout(r, 300));
    const items = (await call(port, "/__hub/inbox", { headers: headers({ Cookie: glen.cookie }) })).json().items;
    assert.ok(items[0].waitingSince, "the client's inbox says the agent waits");
    await call(port, "/__ask/atlas/more/for-glen", { method: "POST", headers: headers({ Cookie: glen.cookie, "X-WF-Token": pageToken }), body: { question: "q1", text: "Why a?" } });
    assert.equal(await asked, 0);
    assert.match(out.join("\n"), /More asked on the page for-glen, while the person answers:\n- q1 \(Pick\?\): “Why a\?”/);
    assert.equal(await runAsk(["more", "for-glen", "q1", "--text", "Because", "it", "reads", "best."], log), 0);
    const state = (await call(port, "/__team/api/atlas/for-glen", { headers: headers({ Authorization: `Bearer ${sam.token}` }) })).json();
    assert.equal(state.more.replies.q1[0].blocks[0].source, "Because it reads best.");
    assert.deepEqual(state.untold, [], "told once");
    assert.equal(await runAsk(["reply", "for-glen", "q1", "Is", "a", "fine?"], log), 0);
    assert.equal(await runAsk(["live", "for-glen", "--step", "Flow 2", "--progress", "2/5"], log), 0);
    const after = (await call(port, "/__team/api/atlas/for-glen", { headers: headers({ Authorization: `Bearer ${sam.token}` }) })).json();
    assert.equal(after.replies.q1[0].text, "Is a fine?");
    assert.equal((await call(port, "/__ask/atlas/live/for-glen", { headers: headers({ Cookie: glen.cookie }) })).json().live.step, "Flow 2");
    // The client answers; wait brings the answers down and keeps a copy.
    out.length = 0;
    const answered = runAsk(["wait", "for-glen", "--timeout", "8"], log);
    await new Promise((r) => setTimeout(r, 300));
    const sent = await call(port, "/__ask/atlas/answers/for-glen", { method: "POST", headers: headers({ Cookie: glen.cookie, "X-WF-Token": pageToken }), body: { id: "for-glen", hash: spec.hash, answers: { q1: { choice: "b", reply: "Yes" } } } });
    assert.equal(sent.status, 200);
    assert.equal(await answered, 0);
    assert.match(out.join("\n"), /\*\*q1\*\* Pick\?: \*\*b\*\* B/);
    assert.ok(existsSync(join(root, ".cache/view/answers/for-glen.json")), "a copy is kept");
    out.length = 0;
    assert.equal(await runAsk(["answers", "for-glen"], log), 0);
    assert.match(out.join("\n"), /\*\*b\*\* B/);
    // Built again with --replace while a wait runs: the wait follows the new page and wakes on its answers (#224).
    writeFileSync(join(root, "r.json"), JSON.stringify(page("rebuilt", { for: ["client"] })));
    assert.equal(await runAsk(["page", "r.json"], log), 0);
    out.length = 0;
    const following = runAsk(["wait", "rebuilt", "--timeout", "8"], log);
    await new Promise((r) => setTimeout(r, 300));
    writeFileSync(join(root, "r.json"), JSON.stringify(page("rebuilt", { for: ["client"], title: "Rebuilt, with a better title" })));
    assert.equal(await runAsk(["page", "r.json", "--replace"], log), 0);
    const again = JSON.parse(readFileSync(join(root, ".cache/view/ask/rebuilt/spec.json"), "utf8")).hash;
    const rebuiltToken = (await call(port, "/atlas/ask/rebuilt/", { headers: headers({ Cookie: glen.cookie }) })).text.match(/name="wf-token" content="([^"]+)"/)[1];
    const resent = await call(port, "/__ask/atlas/answers/rebuilt", { method: "POST", headers: headers({ Cookie: glen.cookie, "X-WF-Token": rebuiltToken }), body: { id: "rebuilt", hash: again, answers: { q1: { choice: "a" } } } });
    assert.equal(resent.status, 200);
    assert.equal(await following, 0, out.join("\n"));
    assert.match(out.join("\n"), /rebuilt was built again while this waited; it now waits on the new page\./);
    assert.match(out.join("\n"), /\*\*q1\*\* Pick\?: \*\*a\*\* A/);
    // Built here only, then built again for the team server while a local wait runs: that wait stops and says to wait again.
    writeFileSync(join(root, "m.json"), JSON.stringify(page("moved")));
    assert.equal(await runAsk(["page", "m.json", "--local"], log), 0);
    out.length = 0;
    const local = runAsk(["wait", "moved", "--timeout", "8"], log);
    await new Promise((r) => setTimeout(r, 300));
    writeFileSync(join(root, "m.json"), JSON.stringify(page("moved", { title: "Moved to the team" })));
    assert.equal(await runAsk(["page", "m.json", "--replace"], log), 0);
    assert.equal(await local, 1, out.join("\n"));
    assert.match(out.join("\n"), /moved: it was built again for the team server, where this wait does not look\. This wait stops; run npx wf ask wait moved again/);
    // Without the token, the kit says so before it tries.
    delete process.env.WF_TEAM_TOKEN_TEST;
    await assert.rejects(runAsk(["page", "p.json"], log), /WF_TEAM_TOKEN_TEST is not set/);
  } finally {
    process.chdir(cwd);
    await s.close();
  }
});

test("wf team: an admin invites and revokes from their kit; serve starts from the host's settings", async () => {
  const { runTeam, serveSettings } = await import("../lib/command.mjs");
  assert.throws(() => serveSettings({}), /WF_TEAM_ORIGIN/);
  assert.throws(() => serveSettings({ WF_TEAM_ORIGIN: "http://asks.example.com", WF_TEAM_ADMIN_TOKEN: "c".repeat(40) }), /plain HTTP is refused/);
  assert.throws(() => serveSettings({ WF_TEAM_ORIGIN: "https://asks.example.com" }), /WF_TEAM_ADMIN_TOKEN/);
  assert.deepEqual(serveSettings({ WF_TEAM_ORIGIN: "https://asks.example.com", WF_TEAM_ADMIN_TOKEN: "c".repeat(40), PORT: "9000" }), { origin: "https://asks.example.com", dir: "/data", port: 9000, adminToken: "c".repeat(40) });
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const s = await teamServe({ dir: mkdtempSync(join(tmpdir(), "wf-team-cmd-")), origin, port, host: "127.0.0.1", adminToken: ADMIN, secureCookie: false, log: () => {} });
  const root = mkdtempSync(join(tmpdir(), "wf-team-cmd-proj-"));
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify({ teamServer: { url: origin, project: "atlas", tokenEnv: "WF_TEAM_ADMIN_TEST" } }));
  writeFileSync(join(root, "package.json"), "{}");
  spawnSync("git", ["init", "-q"], { cwd: root });
  process.env.WF_TEAM_ADMIN_TEST = ADMIN;
  const cwd = process.cwd();
  process.chdir(root);
  try {
    const out = [];
    const log = (line) => out.push(line);
    assert.equal(await runTeam(["invite", "ana", "--role", "designer"], log), 0);
    assert.match(out.join("\n"), new RegExp(`ana, designer on atlas: ${origin}/__team/join#\\S{40,}`));
    assert.equal(await runTeam(["invite", "glen", "--client", "--days", "14"], log), 0);
    assert.match(out.join("\n"), /glen, the client, on atlas for 14 days:/);
    assert.equal(await runTeam(["invite", "x"], log), 2, "a role, or --client");
    assert.equal(await runTeam(["members"], log), 0);
    assert.match(out.at(-1), /No one has joined yet/);
    assert.equal(await runTeam(["revoke", "ana"], log), 0);
    await assert.rejects(runTeam(["revoke", "nobody"], log), /nobody is not a member/);
  } finally {
    process.chdir(cwd);
    delete process.env.WF_TEAM_ADMIN_TEST;
    await s.close();
  }
});

test("a question left for later goes to the team server; its role answers it there, and pull brings the answer to the log", async () => {
  const { DEFAULTS } = await import("../../config/lib/defaults.mjs");
  const { emptyOpen, emptyResolved } = await import("../../docs/lib/logs/questions.mjs");
  const { runTeamQuestion } = await import("../lib/questions.mjs");
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const s = await teamServe({ dir: mkdtempSync(join(tmpdir(), "wf-team-q-")), origin, port, host: "127.0.0.1", adminToken: ADMIN, secureCookie: false, log: () => {} });
  const headers = (extra) => ({ Host: `127.0.0.1:${port}`, Origin: origin, ...extra });
  const enroll = async (what) => {
    const { link } = (await call(port, "/__team/invite", { method: "POST", headers: headers({ Authorization: `Bearer ${ADMIN}` }), body: what })).json();
    const res = await call(port, "/__team/join", { method: "POST", headers: headers(), body: { code: link.split("#")[1], password: "correct horse battery" } });
    return { cookie: res.headers["set-cookie"][0].split(";")[0], token: res.json().token };
  };
  const dev = await enroll({ name: "dev", role: "developer", projects: ["atlas"] });
  const ana = await enroll({ name: "ana", role: "designer", projects: ["atlas"] });
  const root = mkdtempSync(join(tmpdir(), "wf-team-q-proj-"));
  mkdirSync(join(root, ".workflow"));
  mkdirSync(join(root, "docs/log"), { recursive: true });
  writeFileSync(join(root, DEFAULTS.logs.openQuestions), emptyOpen({ decisions: "decisions", resolved: "questions-resolved.md" }));
  writeFileSync(join(root, DEFAULTS.logs.questionsResolved), emptyResolved({ decisions: "decisions", open: "open-questions.md" }));
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify({ teamServer: { url: origin, project: "atlas", tokenEnv: "WF_TEAM_Q_TEST" } }));
  writeFileSync(join(root, "package.json"), "{}");
  spawnSync("git", ["init", "-q"], { cwd: root });
  const cwd = process.cwd();
  process.chdir(root);
  try {
    const out = [];
    const log = (line) => out.push(line);
    process.env.WF_TEAM_Q_TEST = dev.token;
    writeFileSync(join(root, "p.json"), JSON.stringify(page("layout")));
    assert.equal(await runAsk(["page", "p.json"], log), 0);
    const spec = JSON.parse(readFileSync(join(root, ".cache/view/ask/layout/spec.json"), "utf8"));
    writeFileSync(join(root, "back.json"), JSON.stringify({ id: "layout", hash: spec.hash, answers: { q1: { decide: "later", for: "designer", note: "Ask Ana" } } }));
    assert.equal(await runAsk(["import", "back.json"], log), 0);
    out.length = 0;
    assert.equal(await runAsk(["record", "layout"], log), 0);
    assert.match(out.join("\n"), /q1: open question Q-001, for designer/);
    assert.match(out.join("\n"), new RegExp(`Q-001: on the team server for designer, at ${origin}/atlas/ask/oq-q-001/`));
    // The designer sees it at once, merged or not.
    process.env.WF_TEAM_Q_TEST = ana.token;
    out.length = 0;
    assert.equal(await runTeamQuestion(["inbox"], log), 0);
    assert.match(out.join("\n"), /Q-001: Pick\? .*oq-q-001/);
    const html = await call(port, "/atlas/ask/oq-q-001/", { headers: headers({ Cookie: ana.cookie }) });
    const pageToken = html.text.match(/name="wf-token" content="([^"]+)"/)[1];
    const oq = JSON.parse(readFileSync(join(root, ".cache/view/ask/oq-q-001/spec.json"), "utf8"));
    // The page keeps the note and who asked ahead of the options, and says the branch it came from.
    assert.match(oq.questions[0].detail, /^Note: Ask Ana From layout\. Asked with: A \(a, as it says\.\); B/);
    assert.ok(oq.asker?.commit !== undefined, "the page says the work it came from");
    assert.equal((await call(port, "/__ask/atlas/answers/oq-q-001", { method: "POST", headers: headers({ Cookie: ana.cookie, "X-WF-Token": pageToken }), body: { id: "oq-q-001", hash: oq.hash, answers: { answer: { text: "Tabs", note: "as in the frame." } } } })).status, 200);
    // The asker pulls the answer into the log on their branch, its note with it.
    process.env.WF_TEAM_Q_TEST = dev.token;
    out.length = 0;
    assert.equal(await runTeamQuestion(["pull"], log), 0);
    assert.match(out.join("\n"), /Q-001: ana answered: “Tabs \(note: as in the frame\.\)”/);
    assert.match(readFileSync(join(root, DEFAULTS.logs.openQuestions), "utf8"), /- \*\*Q-001\.\*\* Revisit when: the next ask about layout\n {2}- Note: Ask Ana\n {2}- Answer \(ana, on the team server, \d{4}-\d{2}-\d{2}\): Tabs \(note: as in the frame\.\)/);
    out.length = 0;
    assert.equal(await runTeamQuestion(["pull"], log), 0);
    assert.match(out.join("\n"), /No new answers/, "an answer is brought in once");
    // Published again as it is, the page is left alone: its answer stays, and no one is told of it again.
    out.length = 0;
    assert.equal(await runTeamQuestion(["publish", "Q-001"], log), 0);
    assert.match(out.join("\n"), /Q-001: already on the team server as it is, for designer/);
    assert.equal((await call(port, "/__team/api/atlas/oq-q-001", { headers: headers({ Authorization: `Bearer ${dev.token}` }) })).json().state, "answered");
    // Resolved, its page leaves the team server, so it waits in no one's inbox.
    const { closeQuestion } = await import("../lib/questions.mjs");
    out.length = 0;
    await closeQuestion(root, JSON.parse(readFileSync(join(root, ".workflow/config.json"), "utf8")), "Q-001", log);
    assert.match(out.join("\n"), /Q-001: its page left the team server/);
    assert.equal((await call(port, "/__team/api/atlas/oq-q-001", { headers: headers({ Authorization: `Bearer ${dev.token}` }) })).status, 404);
    assert.equal(JSON.parse(readFileSync(join(root, ".cache/view/team-questions.json"), "utf8"))["Q-001"], undefined);
  } finally {
    process.chdir(cwd);
    delete process.env.WF_TEAM_Q_TEST;
    await s.close();
  }
});

test("a question left for later is recorded with no token, and publish brings an answer in before it sends the reworded question", async () => {
  const { DEFAULTS } = await import("../../config/lib/defaults.mjs");
  const { emptyOpen, emptyResolved } = await import("../../docs/lib/logs/questions.mjs");
  const { runTeamQuestion } = await import("../lib/questions.mjs");
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const s = await teamServe({ dir: mkdtempSync(join(tmpdir(), "wf-team-q2-")), origin, port, host: "127.0.0.1", adminToken: ADMIN, secureCookie: false, log: () => {} });
  const headers = (extra) => ({ Host: `127.0.0.1:${port}`, Origin: origin, ...extra });
  const enroll = async (what) => {
    const { link } = (await call(port, "/__team/invite", { method: "POST", headers: headers({ Authorization: `Bearer ${ADMIN}` }), body: what })).json();
    const res = await call(port, "/__team/join", { method: "POST", headers: headers(), body: { code: link.split("#")[1], password: "correct horse battery" } });
    return { cookie: res.headers["set-cookie"][0].split(";")[0], token: res.json().token };
  };
  const dev = await enroll({ name: "dev", role: "developer", projects: ["atlas"] });
  const ana = await enroll({ name: "ana", role: "designer", projects: ["atlas"] });
  const root = mkdtempSync(join(tmpdir(), "wf-team-q2-proj-"));
  mkdirSync(join(root, ".workflow"));
  mkdirSync(join(root, "docs/log"), { recursive: true });
  const openLog = join(root, DEFAULTS.logs.openQuestions);
  writeFileSync(openLog, emptyOpen({ decisions: "decisions", resolved: "questions-resolved.md" }));
  writeFileSync(join(root, DEFAULTS.logs.questionsResolved), emptyResolved({ decisions: "decisions", open: "open-questions.md" }));
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify({ teamServer: { url: origin, project: "atlas", tokenEnv: "WF_TEAM_Q2_TEST" } }));
  writeFileSync(join(root, "package.json"), "{}");
  spawnSync("git", ["init", "-q"], { cwd: root });
  const cwd = process.cwd();
  process.chdir(root);
  try {
    const out = [];
    const log = (line) => out.push(line);
    // Built and answered, then recorded with no token: the row is written, and the command says how to send it.
    process.env.WF_TEAM_Q2_TEST = dev.token;
    writeFileSync(join(root, "p.json"), JSON.stringify(page("nav")));
    assert.equal(await runAsk(["page", "p.json"], log), 0);
    const spec = JSON.parse(readFileSync(join(root, ".cache/view/ask/nav/spec.json"), "utf8"));
    writeFileSync(join(root, "back.json"), JSON.stringify({ id: "nav", hash: spec.hash, answers: { q1: { decide: "later", for: "designer" } } }));
    assert.equal(await runAsk(["import", "back.json"], log), 0);
    delete process.env.WF_TEAM_Q2_TEST;
    out.length = 0;
    assert.equal(await runAsk(["record", "nav"], log), 1);
    assert.match(out.join("\n"), /q1: open question Q-001, for designer/);
    assert.match(out.join("\n"), /Q-001: not on the team server yet: WF_TEAM_Q2_TEST is not set.*npx wf question publish Q-001/);
    assert.match(readFileSync(openLog, "utf8"), /\| Q-001 \| Pick\? \| designer \|/);
    // Sent later, from the log's words alone, since no page of it was published from here.
    process.env.WF_TEAM_Q2_TEST = dev.token;
    out.length = 0;
    assert.equal(await runTeamQuestion(["publish", "Q-001"], log), 0);
    assert.match(out.join("\n"), /Q-001: no page of it was published from here, so it goes with the log's words and note/);
    assert.match(out.join("\n"), /Q-001: on the team server for designer/);
    // The designer answers; then the asker rewords the row and sends it again: the answer is brought in first, not lost.
    const html = await call(port, "/atlas/ask/oq-q-001/", { headers: headers({ Cookie: ana.cookie }) });
    const pageToken = html.text.match(/name="wf-token" content="([^"]+)"/)[1];
    const oq = JSON.parse(readFileSync(join(root, ".cache/view/ask/oq-q-001/spec.json"), "utf8"));
    assert.equal((await call(port, "/__ask/atlas/answers/oq-q-001", { method: "POST", headers: headers({ Cookie: ana.cookie, "X-WF-Token": pageToken }), body: { id: "oq-q-001", hash: oq.hash, answers: { answer: { decide: "later", for: "owner", note: "The owner knows." } } } })).status, 200);
    writeFileSync(openLog, readFileSync(openLog, "utf8").replace("| Q-001 | Pick? |", "| Q-001 | Pick a nav? |"));
    out.length = 0;
    assert.equal(await runTeamQuestion(["publish", "Q-001"], log), 0);
    assert.match(out.join("\n"), /Q-001: ana left it for later again, for owner\. Change its Needs to owner, then npx wf question publish Q-001/);
    assert.doesNotMatch(out.join("\n"), /on the team server for designer/, "not sent again to the role that passed it on");
    assert.match(readFileSync(openLog, "utf8"), /- Answer \(ana, on the team server, \d{4}-\d{2}-\d{2}\): left it for later again, for owner \(note: The owner knows\.\)/);
    writeFileSync(openLog, readFileSync(openLog, "utf8").replace("| Q-001 | Pick a nav? | designer |", "| Q-001 | Pick a nav? | owner |"));
    out.length = 0;
    assert.equal(await runTeamQuestion(["publish", "Q-001"], log), 0);
    assert.match(out.join("\n"), /Q-001: on the team server for owner/);
    const kept = JSON.parse(readFileSync(join(root, ".cache/view/team-questions.json"), "utf8"));
    assert.equal(kept["Q-001"].pulled, null, "the changed page is asked again, so its answer comes in again");
    // A page published there again since, such as another branch's question of the same ID, is never removed by resolve.
    const { closeQuestion } = await import("../lib/questions.mjs");
    const config = JSON.parse(readFileSync(join(root, ".workflow/config.json"), "utf8"));
    const keptFile = join(root, ".cache/view/team-questions.json");
    writeFileSync(keptFile, JSON.stringify({ "Q-001": { ...kept["Q-001"], hash: "0".repeat(64) } }));
    out.length = 0;
    await closeQuestion(root, config, "Q-001", log);
    assert.match(out.join("\n"), /Q-001: oq-q-001 on the team server was published again since, from elsewhere, so it is not this question's page now; it stays there/);
    const state = (await call(port, "/__team/api/atlas/oq-q-001", { headers: headers({ Authorization: `Bearer ${dev.token}` }) })).json();
    assert.ok(state.hash, "the page stays");
    // Gone from the server, a resolve says so and forgets it, and publish sends it again.
    assert.equal(await runTeamQuestion(["publish", "Q-001"], log), 0);
    assert.equal((await call(port, `/__team/api/atlas/oq-q-001?hash=${state.hash}&force=1`, { method: "DELETE", headers: headers({ Authorization: `Bearer ${ADMIN}` }) })).status, 200);
    out.length = 0;
    assert.equal(await runTeamQuestion(["publish", "Q-001"], log), 0);
    assert.match(out.join("\n"), /Q-001: its page is no longer on the team server\.[\s\S]*Q-001: on the team server for owner/);
    assert.equal((await call(port, `/__team/api/atlas/oq-q-001?hash=${state.hash}&force=1`, { method: "DELETE", headers: headers({ Authorization: `Bearer ${ADMIN}` }) })).status, 200);
    out.length = 0;
    await closeQuestion(root, config, "Q-001", log);
    assert.match(out.join("\n"), /Q-001: its page was already gone from the team server/);
    assert.deepEqual(JSON.parse(readFileSync(keptFile, "utf8")), {});
  } finally {
    process.chdir(cwd);
    delete process.env.WF_TEAM_Q2_TEST;
    await s.close();
  }
});

test("an unreachable team server says what to check, and wait stops on a page published from elsewhere", async () => {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const root = mkdtempSync(join(tmpdir(), "wf-team-down-"));
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify({ teamServer: { url: origin, project: "atlas", tokenEnv: "WF_TEAM_DOWN_TEST" } }));
  writeFileSync(join(root, "package.json"), "{}");
  spawnSync("git", ["init", "-q"], { cwd: root });
  process.env.WF_TEAM_DOWN_TEST = "d".repeat(40);
  const cwd = process.cwd();
  process.chdir(root);
  try {
    const log = () => {};
    writeFileSync(join(root, "p.json"), JSON.stringify(page("down")));
    await assert.rejects(runAsk(["page", "p.json"], log), /did not answer .*check teamServer\.url and your connection/);
    // Up now, with another page of the same id published: wait says so and stops.
    const s = await teamServe({ dir: mkdtempSync(join(tmpdir(), "wf-team-up-")), origin, port, host: "127.0.0.1", adminToken: ADMIN, secureCookie: false, log: () => {} });
    try {
      process.env.WF_TEAM_DOWN_TEST = ADMIN;
      writeFileSync(join(root, "q.json"), JSON.stringify(page("down", { title: "Another" })));
      await runAsk(["page", "q.json"], log);
      writeFileSync(join(root, "p.json"), JSON.stringify(page("down")));
      const { buildPage } = await import("../../ask/lib/page.mjs");
      const { KIT_KINDS } = await import("../../../shared/kinds.mjs");
      buildPage(root, join(root, ".cache/view"), page("down"), KIT_KINDS);
      const out = [];
      assert.equal(await runAsk(["wait", "down", "--timeout", "3"], (l) => out.push(l)), 1);
      assert.match(out.join("\n"), /on the team server is another one/);
    } finally {
      await s.close();
    }
  } finally {
    process.chdir(cwd);
    delete process.env.WF_TEAM_DOWN_TEST;
  }
});

test("a page can stay on this machine, with --local or the spec's local, though the config names a team server", async () => {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const s = await teamServe({ dir: mkdtempSync(join(tmpdir(), "wf-team-local-")), origin, port, host: "127.0.0.1", adminToken: ADMIN, secureCookie: false, log: () => {} });
  const root = mkdtempSync(join(tmpdir(), "wf-team-local-proj-"));
  mkdirSync(join(root, ".workflow"));
  // Open prints the address, so the test opens no browser.
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify({ teamServer: { url: origin, project: "atlas", tokenEnv: "WF_TEAM_LOCAL_TEST" }, ask: { open: "print" } }));
  writeFileSync(join(root, "package.json"), "{}");
  spawnSync("git", ["init", "-q"], { cwd: root });
  const cwd = process.cwd();
  process.chdir(root);
  try {
    const out = [];
    const log = (line) => out.push(line);
    // No token is needed for a page that stays here.
    delete process.env.WF_TEAM_LOCAL_TEST;
    writeFileSync(join(root, "p.json"), JSON.stringify(page("here", { live: true })));
    // --local before the spec reads as well as after it.
    assert.equal(await runAsk(["page", "--local", "p.json"], log), 0);
    const said = out.join("\n");
    assert.match(said, /Open: http:\/\/127\.0\.0\.1:\d+\/.*\/ask\/here\/index\.html/);
    assert.doesNotMatch(said, /Team:/);
    assert.equal(JSON.parse(readFileSync(join(root, ".cache/view/ask/here/spec.json"), "utf8")).local, true, "the page remembers it stays here");
    const hash = JSON.parse(readFileSync(join(root, ".cache/view/ask/here/spec.json"), "utf8")).hash;
    // Every later command reads that from the page: wait, live, reply, more, and open stay here too, with no token asked for.
    out.length = 0;
    assert.equal(await runAsk(["wait", "here", "--timeout", "0.5"], log), 3);
    assert.equal(await runAsk(["live", "here", "--step", "Flow 1"], log), 0);
    assert.doesNotMatch(out.at(-1), /team server/);
    assert.equal(await runAsk(["reply", "here", "q1", "Why?"], log), 0);
    assert.match(out.at(-1), /replied under q1 \(1 reply\)/);
    assert.equal(await runAsk(["more", "here", "q1", "--text", "Because."], log), 0);
    assert.doesNotMatch(out.at(-1), /team server/);
    assert.equal(await runAsk(["open", "here"], log), 0);
    assert.doesNotMatch(out.join("\n"), new RegExp(origin));
    // The spec's own local does the same, for a page that is always this machine's, such as one to export.
    out.length = 0;
    writeFileSync(join(root, "q.json"), JSON.stringify(page("always-here", { local: true })));
    assert.equal(await runAsk(["page", "q.json"], log), 0);
    assert.doesNotMatch(out.join("\n"), /Team:/);
    assert.equal(await runAsk(["export", "always-here"], log), 0);
    // Nothing reached the server.
    process.env.WF_TEAM_LOCAL_TEST = ADMIN;
    assert.equal((await call(port, "/__team/api/atlas/here", { headers: { Host: `127.0.0.1:${port}`, Authorization: `Bearer ${ADMIN}` } })).status, 404);
    // Without --local, the next build of the same page goes to the team server again, as the same page: its hash, and the reply, stay.
    out.length = 0;
    assert.equal(await runAsk(["page", "p.json"], log), 0);
    assert.match(out.join("\n"), /Team: /);
    const team = JSON.parse(readFileSync(join(root, ".cache/view/ask/here/spec.json"), "utf8"));
    assert.deepEqual([team.local, team.hash], [undefined, hash], "where a page lives is not part of the page");
    assert.ok(existsSync(join(root, ".cache/view/ask/here/replies.json")), "the reply stays with the same page");
    // Back to --local: the copy on the team server stays, and the build says so.
    out.length = 0;
    assert.equal(await runAsk(["page", "p.json", "--local"], log), 0);
    assert.match(out.join("\n"), /here: built here only\. Its copy on the team server stays/);
    // Removed, a page goes from the team server first, then from here.
    out.length = 0;
    writeFileSync(join(root, "g.json"), JSON.stringify(page("gone")));
    assert.equal(await runAsk(["page", "g.json"], log), 0);
    assert.equal(await runAsk(["remove", "gone", "--force"], log), 0);
    assert.match(out.at(-1), /^Removed gone, here and on the team server/);
    assert.equal(existsSync(join(root, ".cache/view/ask/gone")), false);
    assert.equal((await call(port, "/__team/api/atlas/gone", { headers: { Host: `127.0.0.1:${port}`, Authorization: `Bearer ${ADMIN}` } })).status, 404);
    // A local that is not true is the spec's problem, said before any token is asked for.
    delete process.env.WF_TEAM_LOCAL_TEST;
    writeFileSync(join(root, "bad.json"), JSON.stringify(page("bad", { local: "yes" })));
    await assert.rejects(runAsk(["page", "bad.json"], log), /local is true, for a page kept on this machine/);
  } finally {
    process.chdir(cwd);
    delete process.env.WF_TEAM_LOCAL_TEST;
    await s.close();
  }
});

test("the team token is read from a .env git ignores, as the board's is, and never from one git could commit", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-team-env-"));
  spawnSync("git", ["init", "-q"], { cwd: root });
  const config = { teamServer: { url: "https://asks.example.com", project: "atlas", tokenEnv: "WF_TEAM_TOKEN" } };
  writeFileSync(join(root, ".env"), `WF_TEAM_TOKEN=${"e".repeat(40)}\n`);
  assert.throws(() => teamFor(config, {}, root), /\.env is not in \.gitignore, so WF_TEAM_TOKEN is not read from it/);
  writeFileSync(join(root, ".gitignore"), ".env\n");
  assert.equal(teamFor(config, {}, root).token, "e".repeat(40));
  assert.equal(teamFor(config, { WF_TEAM_TOKEN: "f".repeat(40) }, root).token, "f".repeat(40), "the environment comes first");
  spawnSync("git", ["add", "-f", ".env"], { cwd: root });
  assert.throws(() => teamFor(config, {}, root), /\.env is tracked by git/);
  assert.throws(() => teamFor(config, {}, mkdtempSync(join(tmpdir(), "wf-team-noenv-"))), /WF_TEAM_TOKEN is not set: put the token .* in a gitignored \.env/);
});
test("the team server reads the main checkout's token only when its config names the same server", (t) => {
  const { dir, main, tree } = repoWithWorktree("WF_TEAM_TOKEN=from-main\n");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const team = (url) => ({ teamServer: { url, project: "demo" } });
  const write = (root, config) => {
    spawnSync("mkdir", ["-p", join(root, ".workflow")]);
    writeFileSync(join(root, ".workflow", "config.json"), JSON.stringify(config));
  };
  write(main, team("https://asks.example.com"));
  assert.equal(teamFor(team("https://asks.example.com"), {}, tree).token, "from-main");
  assert.throws(() => teamFor(team("https://elsewhere.example"), {}, tree), /not read for WF_TEAM_TOKEN/);
  assert.throws(() => teamFor({ teamServer: { url: "https://asks.example.com", project: "demo", tokenEnv: "OTHER" } }, {}, tree), /OTHER is not set/);
});


test("the team server's image copies every folder of code the package ships", () => {
  // A folder of code left out of the image is an import that fails when the server starts.
  const pkg = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8"));
  const docker = readFileSync(new URL("../templates/team-server/Dockerfile", import.meta.url), "utf8");
  // Worked out from what the package ships, so a new folder of code fails here until the image copies it.
  const code = codeFolders();
  assert.ok(code.includes("features") && code.includes("shared"), code.join(", "));
  for (const folder of code) assert.match(docker, new RegExp(`^COPY ${folder} \\./${folder}$`, "m"), `${folder} is shipped but not copied into the image`);
});

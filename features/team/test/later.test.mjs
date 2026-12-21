// Questions left for later on a team server: those one record leaves on one
// page go as one page, each question as it was asked, with where they came
// from; each answer comes back under its own Q-ID, once, from any clone of
// the branch; and the page leaves once none of its questions is open.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { runAsk } from "../../ask/lib/command.mjs";
import { buildPage } from "../../ask/lib/page.mjs";
import { loadConfig } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { emptyOpen, emptyResolved, resolveQuestion } from "../../docs/lib/logs/questions.mjs";
import { kindsFor } from "../../../shared/kinds.mjs";
import { publishPage, teamFor } from "../lib/client.mjs";
import { laterPageId } from "../lib/later.mjs";
import { closeQuestion, runTeamQuestion } from "../lib/questions.mjs";
import { teamServe } from "../lib/server.mjs";

process.env.WF_ASK_NO_SERVER = "1";
process.env.WF_STATE_DIR = mkdtempSync(join(tmpdir(), "wf-later-state-"));
const ADMIN = "c".repeat(40);
const TOKEN = "WF_TEAM_LATER_TEST";

const freePort = () => new Promise((done) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); }); });
function call(port, path, { method = "GET", headers = {}, body } = {}) {
  return new Promise((done, fail) => {
    const req = httpRequest({ host: "127.0.0.1", port, path, method, headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) } }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => done({ status: res.statusCode, text, json: () => JSON.parse(text), headers: res.headers }));
    });
    req.on("error", fail);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

/** A team server, a developer and a designer on it, and a project whose kit names it, run from inside the project. */
async function setup(t) {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const s = await teamServe({ dir: mkdtempSync(join(tmpdir(), "wf-later-srv-")), origin, port, host: "127.0.0.1", adminToken: ADMIN, secureCookie: false, log: () => {} });
  const headers = (extra) => ({ Host: `127.0.0.1:${port}`, Origin: origin, ...extra });
  const enroll = async (what) => {
    const { link } = (await call(port, "/__team/invite", { method: "POST", headers: headers({ Authorization: `Bearer ${ADMIN}` }), body: what })).json();
    const res = await call(port, "/__team/join", { method: "POST", headers: headers(), body: { code: link.split("#")[1], password: "correct horse battery" } });
    return { cookie: res.headers["set-cookie"][0].split(";")[0], token: res.json().token };
  };
  const dev = await enroll({ name: "dev", role: "developer", projects: ["atlas"] });
  const ana = await enroll({ name: "ana", role: "designer", projects: ["atlas"] });
  const root = mkdtempSync(join(tmpdir(), "wf-later-proj-"));
  mkdirSync(join(root, ".workflow"));
  mkdirSync(join(root, "docs/log"), { recursive: true });
  const openLog = join(root, DEFAULTS.logs.openQuestions);
  writeFileSync(openLog, emptyOpen({ decisions: "decisions", resolved: "questions-resolved.md" }));
  writeFileSync(join(root, DEFAULTS.logs.questionsResolved), emptyResolved({ decisions: "decisions", open: "open-questions.md" }));
  const config = { teamServer: { url: origin, project: "atlas", tokenEnv: TOKEN } };
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify(config));
  writeFileSync(join(root, "package.json"), "{}");
  spawnSync("git", ["init", "-q", "-b", "work/route"], { cwd: root });
  const cwd = process.cwd();
  process.chdir(root);
  process.env[TOKEN] = dev.token;
  t.after(async () => {
    process.chdir(cwd);
    delete process.env[TOKEN];
    await s.close();
  });
  const out = [];
  const log = (line) => out.push(line);
  const said = () => out.splice(0).join("\n");
  /** Answer a page on the server as a person, through its own page and token, as their browser does. */
  const answer = async (who, id, answers) => {
    const html = await call(port, `/atlas/ask/${id}/`, { headers: headers({ Cookie: who.cookie }) });
    const pageToken = html.text.match(/name="wf-token" content="([^"]+)"/)[1];
    const spec = (await call(port, `/__team/api/atlas/${id}?spec=1`, { headers: headers({ Authorization: `Bearer ${dev.token}` }) })).json().spec;
    const res = await call(port, `/__ask/atlas/answers/${id}`, { method: "POST", headers: headers({ Cookie: who.cookie, "X-WF-Token": pageToken }), body: { id, hash: spec.hash, answers } });
    assert.equal(res.status, 200, res.text);
  };
  const state = async (id) => call(port, `/__team/api/atlas/${id}?spec=1`, { headers: headers({ Authorization: `Bearer ${dev.token}` }) });
  /** Where each of a page's questions left for later stands, as its page says it, with the inbox line's counts. */
  const stands = async (id) => {
    const html = (await call(port, `/atlas/ask/${id}/`, { headers: headers({ Cookie: ana.cookie }) })).text;
    const data = JSON.parse(html.match(/<script type="application\/json" id="ask-data">([\s\S]*?)<\/script>/)[1]);
    const line = (await call(port, "/__hub/inbox", { headers: headers({ Authorization: `Bearer ${dev.token}` }) })).json().items.find((i) => i.id === id)?.later;
    const each = Object.fromEntries(Object.values(data.spec.later.questions).map((q) => [q.qid, data.laterState?.[q.qid.toLowerCase()]?.state ?? ""]));
    assert.equal(line.pulled, Object.values(each).filter((s) => s === "pulled").length, "the inbox counts what the page says");
    assert.equal(line.resolved, Object.values(each).filter((s) => s === "resolved").length);
    assert.ok(Object.values(data.laterState ?? {}).every((s) => !("by" in s)), "the page says no one's name");
    return each;
  };
  /** Whether a page is archived there: out of the inbox, and kept. */
  const archived = async (id) => ((await call(port, "/__hub/inbox?archived=all", { headers: headers({ Authorization: `Bearer ${dev.token}` }) })).json().archived ?? []).some((i) => i.id === id);
  return { port, origin, headers, dev, ana, root, openLog, config: { ...DEFAULTS, ...config }, log, said, answer, state, archived, stands };
}

const why = (id) => ({ id, label: id.toUpperCase(), why: `${id}, as it says.` });
const routePage = {
  id: "route",
  title: "Route for the safe walk",
  intro: "Which way the walk goes, and what it shows.",
  chunk: "CH-35",
  questions: [
    { id: "path", text: "Which path?", type: "one", options: [why("park"), why("street")], recommended: "park", why: "Quieter.", more: [{ type: "text", text: "The park closes at dusk." }] },
    { id: "map", text: "Which map style?", type: "one", options: [why("plain"), why("satellite")], recommended: "plain", why: "Faster.", role: "designer" },
    { id: "length", text: "How long is the walk?", type: "text" },
  ],
};

test("two questions left for later on one page go as one page, each as it was asked, and each answer comes back to its own row once", async (t) => {
  const { root, openLog, config, log, said, answer, state, archived, stands, ana, dev, port, headers } = await setup(t);
  writeFileSync(join(root, "p.json"), JSON.stringify(routePage));
  assert.equal(await runAsk(["page", "p.json"], log), 0);
  const spec = JSON.parse(readFileSync(join(root, ".cache/view/ask/route/spec.json"), "utf8"));
  writeFileSync(join(root, "back.json"), JSON.stringify({ id: "route", hash: spec.hash, answers: { path: { decide: "later", for: "designer", note: "Ask Ana" }, map: { decide: "later" }, length: { text: "Two miles." } } }));
  assert.equal(await runAsk(["import", "back.json"], log), 0);
  said();
  assert.equal(await runAsk(["record", "route"], log), 0);
  const page = laterPageId("route", ["Q-001", "Q-002"], "work/route");
  assert.match(said(), new RegExp(`Q-001, Q-002: on the team server for designer, at .*/atlas/ask/${page}/`));
  assert.match(readFileSync(openLog, "utf8"), /- \*\*Q-001\.\*\* Note: Ask Ana\n {2}- Asked on the ask page route, question path\./);

  // The page holds each question as it was asked, with where they came from, and names the Q-IDs it answers.
  const there = (await state(page)).json().spec;
  const [first, second] = there.questions;
  assert.deepEqual([first.id, first.type, first.options.map((o) => o.why), first.recommended, first.why], ["q-001", "one", ["park, as it says.", "street, as it says."], "park", "Quieter."]);
  assert.match(first.detail, /Left for later: Ask Ana/);
  assert.equal(first.more.length, 1, "its details come with it");
  assert.equal(second.role, "designer");
  assert.deepEqual(there.later.questions["q-001"], { qid: "Q-001", needs: "designer", chunk: "CH-35", text: "Which path?" });
  assert.equal(there.later.source.id, "route");
  assert.equal(there.asker.branch, "work/route");
  const where = there.sections[0];
  assert.equal(where.title, "Where these came from");
  assert.ok(where.blocks.some((b) => b.type === "table" && JSON.stringify(b).includes("Two miles.")), "the answer given beside them shows");
  assert.equal(there.chunk, "CH-35");

  // The designer's inbox lists it with where it came from.
  process.env[TOKEN] = ana.token;
  assert.equal(await runTeamQuestion(["inbox"], log), 0);
  assert.match(said(), new RegExp(`Q-001, Q-002: Left for later: Route for the safe walk .*${page}`));

  // One answer at a time: each goes under its own row, once.
  await answer(ana, page, { "q-001": { choice: "street", note: "The park is dark." } });
  process.env[TOKEN] = dev.token;
  assert.equal(await runTeamQuestion(["pull"], log), 0);
  assert.match(said(), /Q-001: ana answered: “street STREET \(note: The park is dark\.\)”/);
  assert.match(readFileSync(openLog, "utf8"), /- Asked on the ask page route, question path\.\n {2}- Answer \(ana, on the team server, \d{4}-\d{2}-\d{2}\): street STREET \(note: The park is dark\.\)/);
  assert.equal(await runTeamQuestion(["pull"], log), 0);
  assert.match(said(), /No new answers/);
  // The page and the inbox say the answer was brought in.
  assert.deepEqual(await stands(page), { "Q-001": "pulled", "Q-002": "" });
  // Another clone of the branch finds the page on the server, and notes nothing twice.
  rmSync(join(root, ".cache/view/team-questions.json"));
  assert.equal(await runTeamQuestion(["pull"], log), 0);
  assert.match(said(), /No new answers/);
  assert.equal(readFileSync(openLog, "utf8").match(/Answer \(ana/g).length, 1);
  // Sent again as it is, it is already there.
  assert.equal(await runTeamQuestion(["publish", "Q-001"], log), 0);
  assert.match(said(), new RegExp(`Q-001: already on the team server for designer, at .*${page}/`));

  // Resolved one at a time: the page stays while one of its questions is open, and leaves with the last.
  resolveQuestion(root, config, "Q-001", "none: answered on the team server", "2026-12-19");
  // The answer it was brought goes with it to the resolved log, so who said what stays in the repository.
  assert.match(readFileSync(join(root, DEFAULTS.logs.questionsResolved), "utf8"), /\| Q-001 \| Which path\? \|.*\n\n- \*\*Q-001\.\*\* Answer \(ana, on the team server, \d{4}-\d{2}-\d{2}\): street STREET \(note: The park is dark\.\)\n/);
  await closeQuestion(root, config, "Q-001", log);
  assert.match(said(), /Q-001: its page stays on the team server for Q-002, still open/);
  assert.deepEqual(await stands(page), { "Q-001": "resolved", "Q-002": "" }, "the page says Q-001 is resolved while Q-002 waits");
  await answer(ana, page, { "q-001": { choice: "street" }, "q-002": { choice: "plain" } });
  assert.equal(await runTeamQuestion(["pull"], log), 0);
  assert.match(said(), /Q-002: ana answered: “plain PLAIN \(recommended\)”/);
  const beforeResolve = readFileSync(openLog, "utf8");
  resolveQuestion(root, config, "Q-002", "none: answered on the team server", "2026-12-19");
  await closeQuestion(root, config, "Q-002", log);
  assert.match(said(), /Q-002: its page is archived on the team server, as its questions are resolved; it is out of the inbox, and kept/);
  assert.equal((await state(page)).status, 200, "kept, with its answers");
  assert.ok(await archived(page));
  // Reopened, as a log put back with git: its archived page is not where it waits, so publish sends it again.
  writeFileSync(openLog, beforeResolve);
  assert.equal(await runTeamQuestion(["publish", "Q-002"], log), 0);
  assert.match(said(), /Q-002: on the team server for designer/);
  assert.ok(!(await archived(laterPageId("route", ["Q-002"], "work/route"))), "it is in the inbox again");
  writeFileSync(openLog, readFileSync(openLog, "utf8").replace(/\| Q-002 \|[^\n]*\n/, ""));
  // Recorded again, nothing is left for later twice.
  assert.equal(await runAsk(["record", "route"], log), 0);
  assert.doesNotMatch(said(), /open question Q-00[34]/);
});

test("a question recorded with no token is sent later as it was asked, and one passed on to another role waits for its Needs", async (t) => {
  const { root, openLog, config, log, said, answer, state, ana, dev, port, headers } = await setup(t);
  writeFileSync(join(root, "p.json"), JSON.stringify(routePage));
  assert.equal(await runAsk(["page", "p.json"], log), 0);
  const spec = JSON.parse(readFileSync(join(root, ".cache/view/ask/route/spec.json"), "utf8"));
  writeFileSync(join(root, "back.json"), JSON.stringify({ id: "route", hash: spec.hash, answers: { path: { decide: "later", for: "designer" } } }));
  assert.equal(await runAsk(["import", "back.json"], log), 0);
  delete process.env[TOKEN];
  said();
  assert.equal(await runAsk(["record", "route"], log), 1);
  assert.match(said(), /Q-001: not on the team server yet: WF_TEAM_LATER_TEST is not set.*npx wf question publish Q-001/);
  process.env[TOKEN] = dev.token;
  assert.equal(await runTeamQuestion(["publish", "Q-001"], log), 0);
  const page = laterPageId("route", ["Q-001"], "work/route");
  assert.match(said(), new RegExp(`Q-001: on the team server for designer, at .*${page}/`));
  assert.deepEqual((await state(page)).json().spec.questions[0].options.map((o) => o.id), ["park", "street"], "sent as it was asked on its page");

  // Passed on to the owner: brought in, and not sent again to the designer.
  await answer(ana, page, { "q-001": { decide: "later", for: "owner", again: "chunk:CH-40", note: "The owner knows." } });
  assert.equal(await runTeamQuestion(["publish", "Q-001"], log), 0);
  const words = said();
  assert.match(words, /Q-001: ana left it for later again, for owner\. They asked for it again when CH-40 starts: CH-40 is not a chunk the build order has still to do, so it stays where it is\. Change its Needs to owner, then npx wf question publish Q-001/);
  assert.match(readFileSync(openLog, "utf8"), /left it for later again, for owner, asked again when CH-40 starts \(note: The owner knows\.\)/);
  assert.doesNotMatch(words, /on the team server for/);
  writeFileSync(openLog, readFileSync(openLog, "utf8").replace("| Q-001 | Which path? | designer |", "| Q-001 | Which path? | owner |"));
  assert.equal(await runTeamQuestion(["publish", "Q-001"], log), 0);
  assert.match(said(), /Q-001: on the team server for owner/);
  const now = (await state(page)).json().spec;
  assert.equal(now.questions[0].role, "owner");
  assert.equal(now.questions[0].options.length, 2, "still as it was asked");

  // Gone from the server: resolve says so and forgets it.
  assert.equal((await call(port, `/__team/api/atlas/${page}?hash=${now.hash}&force=1`, { method: "DELETE", headers: headers({ Authorization: `Bearer ${ADMIN}` }) })).status, 200);
  resolveQuestion(root, config, "Q-001", "none: decided in chat", "2026-12-19");
  await closeQuestion(root, config, "Q-001", log);
  assert.match(said(), /Q-001: its page was already gone from the team server/);
  assert.deepEqual(JSON.parse(readFileSync(join(root, ".cache/view/team-questions.json"), "utf8")), {});
});

test("a page from before v2.4.0, one question each, is still pulled, and sent again as a page of the new shape", async (t) => {
  const { root, openLog, log, said, answer, state, archived, ana, dev } = await setup(t);
  writeFileSync(join(root, "p.json"), JSON.stringify(routePage));
  assert.equal(await runAsk(["page", "p.json"], log), 0);
  const spec = JSON.parse(readFileSync(join(root, ".cache/view/ask/route/spec.json"), "utf8"));
  writeFileSync(join(root, "back.json"), JSON.stringify({ id: "route", hash: spec.hash, answers: { path: { decide: "later", for: "designer" } } }));
  assert.equal(await runAsk(["import", "back.json"], log), 0);
  delete process.env[TOKEN];
  assert.equal(await runAsk(["record", "route"], log), 1);
  process.env[TOKEN] = dev.token;
  // The page v2.3.0 published: oq-q-001, its one question "answer", kept with its hash.
  const config = loadConfig(root);
  const team = teamFor(config, process.env, root);
  const view = join(root, ".cache/view");
  const old = buildPage(root, view, { id: "oq-q-001", title: "Q-001: Which path?", for: ["designer"], questions: [{ id: "answer", text: "Which path?", type: "text", role: "designer" }] }, kindsFor(config), {}, {}).spec;
  await publishPage(team, view, old, { kinds: kindsFor(config), config: null, name: "atlas" });
  writeFileSync(join(view, "team-questions.json"), JSON.stringify({ "Q-001": { page: "oq-q-001", role: "designer", at: "2026-12-18T00:00:00Z", pulled: null, hash: old.hash } }));
  await answer(ana, "oq-q-001", { answer: { text: "The street." } });
  said();
  assert.equal(await runTeamQuestion(["pull"], log), 0);
  assert.match(said(), /Q-001: ana answered: “The street\.”/);
  assert.match(readFileSync(openLog, "utf8"), /Answer \(ana, on the team server, [\d-]+\): The street\./);
  // Its hash kept here no longer the page's: published again since, from elsewhere, so it is not this question's.
  const keptPath = join(view, "team-questions.json");
  const keptNow = readFileSync(keptPath, "utf8");
  writeFileSync(keptPath, JSON.stringify({ "Q-001": { page: "oq-q-001", role: "designer", pulled: null, hash: "0".repeat(12) } }));
  assert.equal(await runTeamQuestion(["pull"], log), 0);
  assert.match(said(), /Q-001: oq-q-001 on the team server was published again since, from elsewhere/);
  // No hash kept at all, as a kit before v2.3.0 left it: resolve leaves its page.
  writeFileSync(keptPath, JSON.stringify({ "Q-001": { page: "oq-q-001", role: "designer", pulled: null } }));
  await closeQuestion(root, { ...config }, "Q-001", log);
  assert.match(said(), /Q-001: its page oq-q-001 was published by an older kit, which kept no hash of it/);
  writeFileSync(keptPath, keptNow);
  // Sent again, it goes as the new shape, and the old page leaves.
  assert.equal(await runTeamQuestion(["publish", "Q-001"], log), 0);
  assert.match(said(), new RegExp(`Q-001: on the team server for designer, at .*${laterPageId("route", ["Q-001"], "work/route")}/`));
  assert.ok(await archived("oq-q-001"), "the old page is archived: out of the inbox, and kept");
});

test("a client's questions go on a page of their own, which shows no answer of the team's, and the server takes only the kit's later", async () => {
  const { laterPage } = await import("../lib/later.mjs");
  const { specProblem, laterProblem } = await import("../lib/check.mjs");
  const root = mkdtempSync(join(tmpdir(), "wf-later-unit-"));
  writeFileSync(join(root, "package.json"), "{}");
  const view = join(root, ".cache/view");
  const source = buildPage(root, view, routePage, kindsFor(DEFAULTS), {}, {}).spec;
  const answers = { answers: { length: { text: "Two miles." } } };
  const item = (qid, needs, question) => ({ qid, needs, chunk: "CH-35", text: question.text, note: "", question });
  const team = laterPage({ source: { spec: source, answers, onServer: true }, items: [item("Q-001", "designer", source.questions[0])], branch: "work/route", link: "https://asks.example.com/atlas/ask/route/", date: "2026-12-19" });
  assert.match(JSON.stringify(team.raw.sections), /Two miles\./);
  assert.match(JSON.stringify(team.raw.sections), /Open the page they came from/);
  assert.match(JSON.stringify(team.raw.sections), /Which way the walk goes/, "the team sees the source page's intro");
  // A follow-up says the question it followed and its answer, to the team; a client's page says neither, nor the team's page, intro, or branch.
  const follow = { ...source.questions[1], showIf: { question: "length", is: null } };
  const both = { answers: { length: { text: "Two miles." } } };
  const teamFollow = laterPage({ source: { spec: source, answers: both, onServer: true }, items: [item("Q-003", "designer", follow)], branch: "work/route", team: null, date: "2026-12-19" });
  assert.match(teamFollow.carried["q-003"].detail, /Asked after “How long is the walk\?”, answered “Two miles\.”/);
  const client = laterPage({ source: { spec: source, answers: both, onServer: true }, items: [item("Q-002", "client", follow)], branch: "work/route", link: "https://asks.example.com/atlas/ask/route/", date: "2026-12-19" });
  const shown = JSON.stringify(client);
  assert.doesNotMatch(shown, /Two miles\.|Open the page|Which way the walk goes|Route for the safe walk|work\/route|"route"/, "a client sees neither the team's answers, nor its page, intro, title, or branch");
  assert.notEqual(team.raw.id, client.raw.id);
  // The server's copy of a question, which says what the team answered before it, goes to a client without its detail.
  const copy = { ...source.questions[1], detail: "Asked after “How long is the walk?”, answered “Two miles, secret budget.”." };
  const fromServer = laterPage({ source: null, items: [{ ...item("Q-004", "client", copy), fromServer: true }], branch: "work/route", team: null, date: "2026-12-19" });
  assert.doesNotMatch(JSON.stringify(fromServer), /secret budget/);
  // A page for a client named in Needs, not of the team's roles, is a client's page too.
  const named = laterPage({ source: { spec: source, answers: both, onServer: true }, items: [item("Q-005", "glen", follow)], branch: "work/route", team: null, date: "2026-12-19", isTeam: (n) => ["owner", "designer"].includes(n) });
  assert.doesNotMatch(JSON.stringify(named), /Two miles\.|Which way the walk goes/);
  // Built, the page passes the server's check; a later the kit did not make does not.
  const built = buildPage(root, view, team.raw, kindsFor(DEFAULTS), {}, { carried: team.carried, later: team.later }).spec;
  assert.equal(specProblem(built, built.id), "");
  assert.match(laterProblem({ ...built.later, questions: { "q-999": { qid: "Q-999", needs: "owner", chunk: "none", text: "?" } } }, built.questions), /q-999: a question left for later names/);
  assert.match(laterProblem({ source: { id: "../x" }, questions: {} }, built.questions), /the source page's id/);
});

test("a carried question's pictures are those its page was asked with, whatever the project holds now, and none come from the server", async () => {
  const { laterPage } = await import("../lib/later.mjs");
  const root = mkdtempSync(join(tmpdir(), "wf-later-pics-"));
  writeFileSync(join(root, "package.json"), "{}");
  mkdirSync(join(root, "shots"));
  const PNG = (n) => Buffer.from(`iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==`, "base64").map((b, i) => (i === 40 ? n : b));
  writeFileSync(join(root, "shots/a.png"), PNG(1));
  const view = join(root, ".cache/view");
  const raw = { id: "shot", title: "The shot", questions: [{ id: "keep", text: "Keep this screen?", type: "one", options: [why("yes"), why("no")], recommended: "yes", why: "It works.", pictures: [{ image: "shots/a.png", label: "Now" }] }] };
  const source = buildPage(root, view, raw, kindsFor(DEFAULTS), {}, {}).spec;
  // The project's screen is shot again before the question is sent.
  writeFileSync(join(root, "shots/a.png"), PNG(2));
  const item = { qid: "Q-001", needs: "designer", chunk: "none", text: "Keep this screen?", note: "", question: source.questions[0] };
  const page = laterPage({ source: { spec: source, answers: null, onServer: false, dir: join(view, "ask/shot") }, items: [item], branch: "b", team: null, date: "2026-12-19" });
  const built = buildPage(root, view, page.raw, kindsFor(DEFAULTS), {}, { carried: page.carried, later: page.later }).spec;
  const pic = built.questions[0].pictures[0];
  assert.deepEqual(readFileSync(join(view, "ask", built.id, pic.src)), PNG(1), "the picture it was asked with");
  assert.equal(pic.from, undefined, "where it was copied from is not part of the page");
  const fromServer = laterPage({ source: null, items: [{ ...item, fromServer: true }], branch: "b", team: null, date: "2026-12-19" });
  assert.deepEqual(fromServer.carried["q-001"].pictures, [], "a path another machine names is never read");
});

test("an answer is said whole, a grid's or a form's by each part, and one not finished is not brought in", async () => {
  const { answerWords } = await import("../../ask/lib/life/later.mjs");
  const { answered } = await import("../../ask/lib/life/answers.mjs");
  const grid = { id: "g", type: "grid", options: [{ id: "keep", label: "Keep" }, { id: "drop", label: "Drop" }], rows: [{ id: "a", label: "Alpha" }, { id: "b", label: "Beta" }] };
  assert.equal(answerWords({ rows: { a: "keep", b: "drop" } }, grid), "Alpha: Keep; Beta: Drop");
  assert.equal(answered({ rows: { a: "keep" } }, grid), false, "half a grid waits for the rest");
  assert.equal(answerWords({ fields: { name: "Ana", tags: ["x", "y"] } }, { id: "f", type: "form", fields: [{ id: "name", label: "Name" }, { id: "tags", label: "Tags" }] }), "Name: Ana; Tags: x, y");
  assert.equal(answerWords({ text: "Yes\u001b[2J", note: "ok" }), "Yes\uFFFD[2J (note: ok)", "someone else's words are one printable line");
});

test("only a person's own page answers their Q-ID: another member's page naming it is not brought in", async (t) => {
  const { root, openLog, log, said, answer, ana, dev, origin } = await setup(t);
  const { laterPage } = await import("../lib/later.mjs");
  writeFileSync(join(root, "p.json"), JSON.stringify(routePage));
  assert.equal(await runAsk(["page", "p.json"], log), 0);
  const spec = JSON.parse(readFileSync(join(root, ".cache/view/ask/route/spec.json"), "utf8"));
  writeFileSync(join(root, "back.json"), JSON.stringify({ id: "route", hash: spec.hash, answers: { path: { decide: "later", for: "designer" } } }));
  assert.equal(await runAsk(["import", "back.json"], log), 0);
  assert.equal(await runAsk(["record", "route"], log), 0);
  // Ana publishes a page of her own that names Q-001 with its words and the branch, and answers it.
  const config = loadConfig(root);
  const view = join(root, ".cache/view");
  const forged = laterPage({ source: null, items: [{ qid: "Q-001", needs: "designer", chunk: "CH-35", text: "Which path?", note: "", question: null }], branch: "elsewhere", team: null, date: "2026-12-19" });
  const built = buildPage(root, view, { ...forged.raw, id: "oq-forged-abc123" }, kindsFor(config), {}, { asker: { project: "p", branch: "work/route" }, later: forged.later }).spec;
  await publishPage({ server: origin, project: "atlas", token: ana.token }, view, built, { kinds: kindsFor(config), config: null, name: "atlas" });
  await answer(ana, "oq-forged-abc123", { "q-001": { text: "Ana's word for it." } });
  process.env[TOKEN] = dev.token;
  said();
  assert.equal(await runTeamQuestion(["pull"], log), 0);
  assert.match(said(), /No new answers/);
  assert.doesNotMatch(readFileSync(openLog, "utf8"), /Ana's word/);
  // Ana publishes over the developer's own page id: it is hers now, and the kept file no longer vouches for it.
  const own = laterPageId("route", ["Q-001"], "work/route");
  const over = buildPage(root, view, { ...forged.raw, id: own }, kindsFor(config), {}, { asker: { project: "p", branch: "work/route" }, later: forged.later }).spec;
  await publishPage({ server: origin, project: "atlas", token: ana.token }, view, over, { kinds: kindsFor(config), config: null, name: "atlas" });
  await answer(ana, own, { "q-001": { text: "Ana's word for it." } });
  process.env[TOKEN] = dev.token;
  assert.equal(await runTeamQuestion(["pull"], log), 0);
  assert.match(said(), new RegExp(`Q-001: ${own} on the team server was published again since, from elsewhere`));
  assert.doesNotMatch(readFileSync(openLog, "utf8"), /Ana's word/);
});

test("a question sent again on a page of its own leaves its first page to the others: each page goes with its last open question", async (t) => {
  const { root, config, log, said, answer, state, archived, ana, dev, openLog } = await setup(t);
  writeFileSync(join(root, "p.json"), JSON.stringify(routePage));
  assert.equal(await runAsk(["page", "p.json"], log), 0);
  const spec = JSON.parse(readFileSync(join(root, ".cache/view/ask/route/spec.json"), "utf8"));
  writeFileSync(join(root, "back.json"), JSON.stringify({ id: "route", hash: spec.hash, answers: { path: { decide: "later", for: "designer" }, map: { decide: "later", for: "designer" } } }));
  assert.equal(await runAsk(["import", "back.json"], log), 0);
  assert.equal(await runAsk(["record", "route"], log), 0);
  const first = laterPageId("route", ["Q-001", "Q-002"], "work/route");
  await answer(ana, first, { "q-001": { decide: "later", for: "owner" } });
  process.env[TOKEN] = dev.token;
  assert.equal(await runTeamQuestion(["pull"], log), 0);
  writeFileSync(openLog, readFileSync(openLog, "utf8").replace("| Q-001 | Which path? | designer |", "| Q-001 | Which path? | owner |"));
  said();
  assert.equal(await runTeamQuestion(["publish", "Q-001"], log), 0);
  const second = laterPageId("route", ["Q-001"], "work/route");
  assert.match(said(), new RegExp(`Q-001: on the team server for owner, at .*${second}/`));
  resolveQuestion(root, config, "Q-002", "none: decided in chat", "2026-12-19");
  await closeQuestion(root, config, "Q-002", log);
  assert.match(said(), /Q-002: its page is archived on the team server/);
  assert.ok(await archived(first));
  assert.ok(!(await archived(second)), "Q-001's own page stays in the inbox while it is open");
  resolveQuestion(root, config, "Q-001", "none: decided in chat", "2026-12-19");
  await closeQuestion(root, config, "Q-001", log);
  assert.ok(await archived(second));
});

test("a question reworded in the log is noted by doc:check and pull, and publish sends its page again with the new words, marked reworded", async (t) => {
  const { root, openLog, config, log, said, answer, state, stands, ana, dev, port, headers } = await setup(t);
  const { laterWarnings } = await import("../lib/docchecks.mjs");
  writeFileSync(join(root, "p.json"), JSON.stringify(routePage));
  assert.equal(await runAsk(["page", "p.json"], log), 0);
  const spec = JSON.parse(readFileSync(join(root, ".cache/view/ask/route/spec.json"), "utf8"));
  writeFileSync(join(root, "back.json"), JSON.stringify({ id: "route", hash: spec.hash, answers: { path: { decide: "later", for: "designer" }, map: { decide: "later", for: "designer" } } }));
  assert.equal(await runAsk(["import", "back.json"], log), 0);
  assert.equal(await runAsk(["record", "route"], log), 0);
  const page = laterPageId("route", ["Q-001", "Q-002"], "work/route");
  await answer(ana, page, { "q-002": { choice: "plain" } });
  const check = () => laterWarnings({ config, root, tracked: [config.logs.openQuestions], files: () => readFileSync(openLog, "utf8") });
  assert.deepEqual(check(), []);
  writeFileSync(openLog, readFileSync(openLog, "utf8").replace("| Q-001 | Which path? |", "| Q-001 | Which path, after dark? |"));
  assert.match(check()[0], /Q-001's words changed since its page went to the team server; npx wf question publish Q-001 sends it again, marked reworded/);
  process.env[TOKEN] = dev.token;
  said();
  // Sent again with no pull first: the answers its other questions were given come in before the page changes.
  assert.equal(await runTeamQuestion(["publish", "Q-001"], log), 0);
  const sent = said();
  assert.match(sent, /Q-002: ana answered/, "the answer given comes in first");
  assert.match(sent, new RegExp(`Q-001: on the team server with its new words, marked reworded, at .*${page}/`));
  const now = (await state(page)).json().spec;
  const q = now.questions.find((each) => each.id === "q-001");
  assert.equal(q.text, "Which path, after dark?");
  assert.match(q.detail, /^Reworded \d{4}-\d{2}-\d{2}; it asked: “Which path\?”\./);
  assert.equal(q.options.length, 2, "still as it was asked");
  assert.equal(now.later.questions["q-001"].text, "Which path, after dark?");
  assert.equal(now.sections[0].title, "Where these came from", "its sections stay");
  assert.deepEqual(check(), [], "sent with the log's words now");
  assert.deepEqual(await stands(page), { "Q-001": "", "Q-002": "pulled" }, "a reworded question starts again; the others stand as they were");
  assert.equal(await runTeamQuestion(["publish", "Q-001"], log), 0);
  assert.match(said(), /Q-001: already on the team server for designer/);
  // An answer given to the old words does not come back under the new ones.
  await answer(ana, page, { "q-001": { choice: "park" } });
  writeFileSync(openLog, readFileSync(openLog, "utf8").replace("| Q-001 | Which path, after dark? |", "| Q-001 | Which path, in the rain? |"));
  assert.equal(await runTeamQuestion(["publish", "Q-001"], log), 0);
  const html = (await call(port, `/atlas/ask/${page}/`, { headers: headers({ Cookie: ana.cookie }) })).text;
  const data = JSON.parse(html.match(/<script type="application\/json" id="ask-data">([\s\S]*?)<\/script>/)[1]);
  assert.equal(data.working?.answers?.["q-001"], undefined, "the reworded question starts empty");
  assert.equal((await stands(page))["Q-001"], "", "and with no state, though its answer to the old words came in");
  assert.match(readFileSync(openLog, "utf8"), /Answer \(ana, on the team server, [\d-]+\): park PARK/, "its answer to the old words came in first");
});

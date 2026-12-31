// The shared server and hub in features/ask/lib/view: what it serves, to whom, and how a
// second start, an older server, and the launch.json entry are handled.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { Agent, createServer, request } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";

import { askState, checkAnswers } from "../lib/life/answers.mjs";
import { EXAMPLES } from "../lib/command/build.mjs";
import { runView } from "../lib/view/command.mjs";
import { buildPage, exportHtml, pageHtml } from "../lib/page.mjs";
import { answersPath, archivedAsked, archivePath, readSpec } from "../lib/life/store.mjs";
import { serve, servedFile } from "../lib/view/serve.mjs";
import { clearWaiting, markWaiting } from "../lib/view/waiting.mjs";
import { readSettings, settingsFile, writeSettings } from "../lib/view/settings.mjs";
import { asker, ensureHub, hubBroken, hubUp, keptToken, olderVersion, projects, register, stateDir } from "../lib/view/hub.mjs";
import { KIT_KINDS } from "../../../shared/kinds.mjs";
import { projectKey, SERVER, withViewServer } from "../lib/view/view.mjs";

// A port no program holds, from the system: a random one could fall in the range
// the system lends to outgoing connections, as many tests at once make in CI.
const freePort = () =>
  new Promise((done, fail) => {
    const probe = createServer().once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });

const here = dirname(fileURLToPath(import.meta.url));
// No shared server is started, and the registry is a throwaway one.
process.env.WF_ASK_NO_SERVER = "1";
process.env.WF_STATE_DIR = mkdtempSync(join(tmpdir(), "wf-view-state-"));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const example = (name) => JSON.parse(readFileSync(join(EXAMPLES, `${name}.json`), "utf8"));

/** A project with every picture an example names, so its page builds. */
function project(...specs) {
  const root = mkdtempSync(join(tmpdir(), "wf-view-"));
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      if (typeof v.image === "string" && !existsSync(join(root, v.image))) {
        mkdirSync(dirname(join(root, v.image)), { recursive: true });
        writeFileSync(join(root, v.image), PNG);
      }
      Object.values(v).forEach(walk);
    }
  };
  specs.forEach(walk);
  return { root, view: join(root, ".cache/view") };
}

test("the server serves each project at its key, swaps in its token, and takes answers only from its own pages", async () => {
  const raw = example("decision");
  const { root, view } = project(raw);
  const { spec } = buildPage(root, view, raw, KIT_KINDS, {}, { asker: { project: "demo", branch: "main", worktree: "", session: "local_abc12345" } });
  mkdirSync(join(view, "answers"), { recursive: true });
  writeFileSync(join(root, "secret.txt"), "no");
  const key = projectKey(root);
  const logs = [];
  const find = (k) => (k === key ? { key, view, name: "demo", kinds: KIT_KINDS } : null);
  writeFileSync(join(view, "ask", spec.id, "p", "evil.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><script>fetch("/")</script></svg>');
  const { port, token, pageToken, close } = await serve({ resolve: find, list: () => [{ key, view, name: "demo" }], check: checkAnswers, stateOf: askState, port: 0, version: "x", log: (line) => logs.push(line) });
  const base = `http://127.0.0.1:${port}`;
  try {
    assert.deepEqual(await (await fetch(`${base}/__hub`)).json(), { hub: "freeorbit-workflow", version: "x", pid: process.pid, port, notify: false });
    const served = await fetch(`${base}/${key}/ask/${spec.id}/`);
    const page = await served.text();
    const mine = pageToken(key, spec.id);
    assert.notEqual(mine, token, "a page never holds the server's own secret");
    assert.match(page, new RegExp(`<meta name="wf-token" content="${mine}">`));
    assert.match(served.headers.get("content-security-policy"), /connect-src 'self'/);
    // Any other file runs sandboxed, in no origin, so its script reads no page's token.
    const svg = await fetch(`${base}/${key}/ask/${spec.id}/p/evil.svg`);
    assert.match(svg.headers.get("content-security-policy"), /^sandbox allow-scripts;.*connect-src 'none'/);
    assert.match(page, new RegExp(`"key":"${key}"`));
    assert.equal((await fetch(`${base}/${key}/ask/${spec.id}/p/1.png`)).headers.get("content-type"), "image/png");
    assert.equal((await fetch(`${base}/other-123456/ask/${spec.id}/`)).status, 404, "an unknown project");
    assert.deepEqual(await (await fetch(`${base}/__ask/${key}/version/${spec.id}`)).json(), { hash: spec.hash });
    assert.equal((await fetch(`${base}/${key}/..%2f..%2fsecret.txt`)).status, 404);
    const post = (body, headers = {}, k = key) => fetch(`${base}/__ask/${k}/answers/${spec.id}`, { method: "POST", headers: { "Content-Type": "application/json", "X-WF-Token": mine, ...headers }, body: JSON.stringify(body) });
    const answers = { id: spec.id, hash: spec.hash, answers: { layout: { choice: "tabs" } } };
    assert.equal((await post(answers, { "X-WF-Token": "wrong" })).status, 403);
    assert.equal((await post(answers, { "X-WF-Token": pageToken(key, "another-page") })).status, 403, "another page's token answers only that page");
    assert.equal((await post(answers, { Origin: "http://evil.test" })).status, 403);
    assert.equal((await post(answers, {}, "other-123456")).status, 404);
    assert.equal((await post({ ...answers, answers: { layout: { choice: "grid" } } })).status, 422);
    const ok = await post(answers);
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: true, partial: true, open: ["empty"] });
    assert.equal(JSON.parse(readFileSync(answersPath(view, spec.id), "utf8")).answers.layout.choice, "tabs");
    assert.equal((await fetch(`${base}/${key}/answers/${spec.id}.json`)).status, 403);
    assert.equal((await fetch(`${base}/${key}/ANSWERS/${spec.id}.json`)).status, process.platform === "linux" ? 404 : 403, "the answers folder in any case");
    // Windows keeps no POSIX modes; the user's own profile keeps the answers there.
    if (process.platform !== "win32") assert.equal(statSync(answersPath(view, spec.id)).mode & 0o777, 0o600, "answers are this user's alone");
    const { items } = await (await fetch(`${base}/__hub/inbox`)).json();
    assert.deepEqual(items.map((i) => `${i.id} ${i.state} ${i.open}/${i.questions} ${i.asker.session} ${i.href}`), [`chunk-12-layout partial 1/2 local_abc12345 /${key}/ask/chunk-12-layout/`]);
    assert.match(await (await fetch(`${base}/`)).text(), /<title>Asks<\/title>/);
    // A broken spec in one project is skipped and leaves the server up for every other.
    writeFileSync(join(view, "ask", spec.id, "spec.json"), "{ not json");
    assert.equal((await fetch(`${base}/__ask/${key}/version/${spec.id}`)).status, 404);
    assert.equal((await fetch(`${base}/__hub/inbox`)).status, 200);
    assert.deepEqual((await (await fetch(`${base}/__hub/inbox`)).json()).items, []);
    writeFileSync(join(view, "ask", spec.id, "spec.json"), JSON.stringify(spec));
    assert.equal((await fetch(`${base}/__hub/stop`, { method: "POST" })).status, 403, "stop needs the token");
    assert.equal((await fetch(`${base}/__hub/stop`, { method: "POST", headers: { "X-WF-Token": mine }, signal: AbortSignal.timeout(2000) })).status, 403, "a page's token cannot stop the server");
    // A page on another name that resolves here cannot reach the server.
    const other = await new Promise((done) => request({ host: "127.0.0.1", port, path: `/${key}/ask/${spec.id}/`, headers: { Host: "evil.test" } }, (res) => { res.resume(); done(res.statusCode); }).end());
    assert.equal(other, 403);
    assert.match(logs.join("\n"), new RegExp(`answers for ${key}/chunk-12-layout: 1 of 2 still open`));
  } finally {
    await close();
  }
});

test("a page sent and opened again carries the answers sent, from the server, so it does not come back empty", async () => {
  // A page about the server may quote its mark; only the page's own tag is swapped.
  const raw = { ...example("decision"), title: "Where __WF_ASK_ANSWERS__ goes" };
  const { root, view } = project(raw);
  const { spec } = buildPage(root, view, raw, KIT_KINDS);
  const key = projectKey(root);
  const find = (k) => (k === key ? { key, view, name: "demo", kinds: KIT_KINDS } : null);
  const { port, pageToken, close } = await serve({ resolve: find, list: () => [], check: checkAnswers, stateOf: askState, port: 0, log: () => {} });
  const base = `http://127.0.0.1:${port}`;
  const sent = async () => JSON.parse((await (await fetch(`${base}/${key}/ask/${spec.id}/`)).text()).match(/<script type="application\/json" id="wf-answers">(.*?)<\/script>/s)[1]);
  try {
    assert.equal(await sent(), null, "nothing sent yet");
    // A note that closes the script tag, or names a mark the server swaps, stays text: escaped, and swapped for nothing.
    const answers = { id: spec.id, hash: spec.hash, submitted: "2026-12-17T01:02:03.000Z", answers: { layout: { choice: "tabs", note: "</script><b>x __WF_ASK_SETTINGS__ __WF_ASK_TOKEN__" } } };
    const ok = await fetch(`${base}/__ask/${key}/answers/${spec.id}`, { method: "POST", headers: { "Content-Type": "application/json", "X-WF-Token": pageToken(key, spec.id) }, body: JSON.stringify(answers) });
    assert.equal(ok.status, 200);
    const html = await (await fetch(`${base}/${key}/ask/${spec.id}/`)).text();
    assert.doesNotMatch(html, /<\/script><b>x/);
    assert.deepEqual(await sent(), { hash: spec.hash, submitted: answers.submitted, answers: answers.answers });
    assert.equal(JSON.parse(html.match(/<script type="application\/json" id="ask-data">(.*?)<\/script>/s)[1]).spec.title, raw.title);
    assert.match(html, /"note":"\\u003c\/script>\\u003cb>x __WF_ASK_SETTINGS__ __WF_ASK_TOKEN__"/, "a mark in an answer is text");
    assert.ok(JSON.parse(html.match(/<script type="application\/json" id="wf-settings">(.*?)<\/script>/s)[1]).keys, "the settings are still the settings");
    const head = await fetch(`${base}/${key}/ask/${spec.id}/`, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.match(head.headers.get("content-type"), /^text\/html/);
    // The agent's reply after the send makes the page wait again, but what was sent still shows.
    writeFileSync(join(view, "ask", spec.id, "replies.json"), "{}");
    assert.equal(askState(view, spec.id, spec).state, "waiting");
    assert.deepEqual((await sent()).answers, answers.answers);
    // Built again with other questions, the page is another one: what was sent to the old one is not its answers.
    buildPage(root, view, { ...raw, questions: raw.questions.slice(0, 1) }, KIT_KINDS);
    assert.equal(await sent(), null);
  } finally {
    await close();
  }
});

test("only a served page takes the answers from the server: an export and a team server's page carry none", () => {
  const raw = example("decision");
  const { root, view } = project(raw);
  const { spec } = buildPage(root, view, raw, KIT_KINDS);
  const held = (html) => html.match(/<script type="application\/json" id="wf-answers">(.*?)<\/script>/s)[1];
  assert.equal(held(readFileSync(join(view, "ask", spec.id, "index.html"), "utf8")), "__WF_ASK_ANSWERS__");
  assert.equal(held(exportHtml(view, spec, KIT_KINDS, null)), "null");
  assert.equal(held(pageHtml({ spec, kinds: KIT_KINDS, offline: false, collab: { me: { name: "a" } } }, "t")), "null");
});

test("a page asks the server for a desktop notification with its own token; the inbox has one too, and no other origin may", async () => {
  const raw = example("decision");
  const { root, view } = project(raw);
  const { spec } = buildPage(root, view, raw, KIT_KINDS, {}, {});
  const key = projectKey(root);
  const shown = [];
  const find = (k) => (k === key ? { key, view, name: "demo", kinds: KIT_KINDS } : null);
  const { port, pageToken, close } = await serve({ resolve: find, list: () => [], check: checkAnswers, stateOf: askState, port: 0, log: () => {}, desktop: (title, body) => { shown.push([title, body]); return true; } });
  const base = `http://127.0.0.1:${port}`;
  const post = (body, tok, headers = {}) => fetch(`${base}/__hub/notify`, { method: "POST", headers: { "Content-Type": "application/json", "X-WF-Token": tok, ...headers }, body: JSON.stringify(body) });
  try {
    assert.equal((await (await fetch(`${base}/__hub`)).json()).notify, true);
    assert.equal((await post({ key, id: spec.id, title: "T", body: "B" }, pageToken(key, spec.id))).status, 200);
    assert.equal((await post({ key, id: spec.id, title: "T2" }, "wrong")).status, 403);
    assert.equal((await post({ key, id: "no-such-page", title: "T3" }, pageToken(key, "no-such-page"))).status, 403);
    assert.equal((await post({ key: "__hub", id: "inbox", title: "T4", body: "" }, pageToken("__hub", "inbox"))).status, 200);
    assert.equal((await post({ key, id: spec.id, title: "T5" }, pageToken(key, spec.id), { Origin: "http://evil.test" })).status, 403);
    assert.match(await (await fetch(`${base}/`)).text(), new RegExp(`<meta name="wf-token" content="${pageToken("__hub", "inbox")}">`));
    assert.deepEqual(shown, [["T", "B"], ["T4", ""]]);
  } finally {
    await close();
  }
});

test("the server keeps the ask pages' settings in a file, puts them in each page it serves, and takes them only from its own pages", async () => {
  const raw = example("decision");
  const { root, view } = project(raw);
  const { spec } = buildPage(root, view, raw, KIT_KINDS, {}, {});
  const key = projectKey(root);
  const file = settingsFile(mkdtempSync(join(tmpdir(), "wf-settings-")));
  const find = (k) => (k === key ? { key, view, name: "demo", kinds: KIT_KINDS } : null);
  const { port, pageToken, close } = await serve({ resolve: find, list: () => [], check: checkAnswers, stateOf: askState, port: 0, log: () => {}, settings: { read: () => readSettings(file), write: (value) => writeSettings(value, file) } });
  const base = `http://127.0.0.1:${port}`;
  const post = (body, tok, headers = {}) => fetch(`${base}/__hub/settings`, { method: "POST", headers: { "Content-Type": "application/json", "X-WF-Token": tok, ...headers }, body: JSON.stringify(body) });
  const look = { theme: "slate", accent: "teal", mode: "dark" };
  try {
    assert.deepEqual((await (await fetch(`${base}/__hub/settings`)).json()).settings, {});
    assert.equal((await post({ key, id: spec.id, settings: { "wf-ask:look": look, "wf-ask:notify": true } }, pageToken(key, spec.id))).status, 200);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { "wf-ask:look": look, "wf-ask:notify": true });
    if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600, "for this user alone");
    // Each page served, and the inbox, carry them, ready before any script reads its storage.
    const page = await (await fetch(`${base}/${key}/ask/${spec.id}/`)).text();
    const served = (html) => JSON.parse(html.match(/<script type="application\/json" id="wf-settings">(.*?)<\/script>/)[1]);
    assert.deepEqual(served(page), { keys: ["wf-ask:look", "wf-ask:notify", "wf-ask:inbox", "wf-ask:own"], settings: { "wf-ask:look": look, "wf-ask:notify": true } }, "with the keys the server keeps, so the page holds one list");
    assert.deepEqual(served(await (await fetch(`${base}/`)).text()).settings["wf-ask:look"], look);
    // From the inbox, with the hub's token: only what changed is sent, so the look another tab set stays; null drops a key.
    assert.equal((await post({ key: "__hub", id: "inbox", settings: { "wf-ask:inbox": { project: "a" }, "wf-ask:notify": null } }, pageToken("__hub", "inbox"))).status, 200);
    assert.deepEqual(readSettings(file), { "wf-ask:look": look, "wf-ask:inbox": { project: "a" } });
    // A $ in a value is text: a replacement pattern such as $' or $` never copies the page into the settings.
    const dollars = { theme: "$'", accent: "$`", mode: "$&$$" };
    assert.equal((await post({ key, id: spec.id, settings: { "wf-ask:look": dollars } }, pageToken(key, spec.id))).status, 200);
    const again = await (await fetch(`${base}/${key}/ask/${spec.id}/`)).text();
    assert.deepEqual(served(again).settings["wf-ask:look"], dollars);
    assert.equal(again.split('id="wf-settings"').length, 2, "the page is not copied into itself");
    // Refused: a wrong token, another origin, a key the server does not keep, too large, and a value that would end the script.
    assert.equal((await post({ key, id: spec.id, settings: {} }, "wrong")).status, 403);
    assert.equal((await post({ key, id: spec.id, settings: {} }, pageToken(key, spec.id), { Origin: "http://evil.test" })).status, 403);
    assert.equal((await post({ key, id: spec.id, settings: { "wf-ask:notified": [] } }, pageToken(key, spec.id))).status, 422);
    assert.equal((await post({ key, id: spec.id, settings: { "wf-ask:look": { theme: "x".repeat(17 * 1024) } } }, pageToken(key, spec.id))).status, 413);
    assert.equal((await post({ key, id: spec.id, settings: { "wf-ask:look": { theme: "</script><script>alert(1)</script>" } } }, pageToken(key, spec.id))).status, 200);
    assert.doesNotMatch(await (await fetch(`${base}/${key}/ask/${spec.id}/`)).text(), /<\/script><script>alert/);
    // A page that is not this server's, or not there, is refused.
    assert.equal((await post({ key, id: "no-such-page", settings: {} }, pageToken(key, "no-such-page"))).status, 403);
    assert.equal((await post({ key, id: spec.id, settings: ["a"] }, pageToken(key, spec.id))).status, 422);
    // A settings file that is not settings, or larger than settings can be, reads as none, so no page breaks on it.
    writeFileSync(file, "not json");
    assert.deepEqual(readSettings(file), {});
    writeFileSync(file, JSON.stringify({ "wf-ask:look": { theme: "x".repeat(20 * 1024) } }));
    assert.deepEqual(readSettings(file), {});
  } finally {
    await close();
  }
});

test("a body too large is refused once it is all sent, and the connection takes the next request", async () => {
  const { port, pageToken, close } = await serve({ resolve: () => null, list: () => [], check: checkAnswers, stateOf: askState, port: 0, log: () => {} });
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  const headers = { "Content-Type": "application/json", "X-WF-Token": pageToken("__hub", "inbox") };
  // Sends the parts one at a time, the server answering another request between them, so it has read each before the next.
  const post = async (parts) => {
    const req = request({ port, host: "127.0.0.1", path: "/__hub/settings", method: "POST", agent, headers: { ...headers, "Content-Length": parts.join("").length } });
    const reply = new Promise((done, fail) => {
      req.on("error", fail).once("response", (res) => {
        const sent = req.writableEnded;
        let text = "";
        res.setEncoding("utf8").on("data", (d) => { text += d; }).once("error", fail).once("end", () => done({ status: res.statusCode, body: JSON.parse(text), sent, reused: req.reusedSocket }));
      });
    });
    reply.catch(() => {});
    for (const part of parts.slice(0, -1)) {
      // A server that hangs up early leaves the write unanswered, so the reply ends the wait too.
      await Promise.race([new Promise((done) => { req.write(part, done); }), reply]);
      await (await fetch(`http://127.0.0.1:${port}/__hub`)).text();
    }
    req.end(parts.at(-1));
    return reply;
  };
  try {
    const part = "x".repeat(20 * 1024);
    assert.deepEqual(await post([part, part, part]), { status: 413, body: { error: "settings are at most 16 KB" }, sent: true, reused: false });
    const next = await post([JSON.stringify({ key: "__hub", id: "inbox", settings: {} })]);
    assert.equal(next.status, 200);
    assert.equal(next.reused, true, "on the same connection, which the server said it keeps");
  } finally {
    agent.destroy();
    await close();
  }
});

test("an ask archived in the inbox leaves it, and the asks menu, until it is asked again; only the inbox's token may archive", async () => {
  const raw = example("decision");
  const { root, view } = project(raw);
  const { spec } = buildPage(root, view, raw, KIT_KINDS, {}, {});
  const key = projectKey(root);
  const entry = { key, view, name: "demo", kinds: KIT_KINDS };
  const { port, pageToken, close } = await serve({ resolve: (k) => (k === key ? entry : null), list: () => [entry], check: checkAnswers, stateOf: askState, port: 0, log: () => {} });
  const base = `http://127.0.0.1:${port}`;
  const inboxOf = async (query = "") => (await fetch(`${base}/__hub/inbox${query}`)).json();
  const ids = async (query = "") => (await inboxOf(query)).items.map((i) => i.id);
  const post = (body, tok, headers = {}) => fetch(`${base}/__hub/archive`, { method: "POST", headers: { "Content-Type": "application/json", "X-WF-Token": tok, ...headers }, body: JSON.stringify(body) });
  const inboxToken = pageToken("__hub", "inbox");
  try {
    const { asked } = (await inboxOf()).items[0];
    assert.deepEqual(await ids(), [spec.id]);
    // Refused: a page's own token, another origin, a page not there, a body that is not one, a GET, and text.
    assert.equal((await post({ key, id: spec.id, asked, archived: true }, pageToken(key, spec.id))).status, 403);
    assert.equal((await post({ key, id: spec.id, asked, archived: true }, inboxToken, { Origin: "http://evil.test" })).status, 403);
    assert.equal((await post({ key, id: "no-such-page", asked, archived: true }, inboxToken)).status, 422);
    assert.equal((await post({ key, id: "../../x", asked, archived: true }, inboxToken)).status, 422);
    assert.equal((await post({ key, id: spec.id, asked, archived: "yes" }, inboxToken)).status, 422);
    assert.equal((await fetch(`${base}/__hub/archive`)).status, 405);
    assert.equal((await post({ key, id: spec.id, asked, archived: true }, inboxToken, { "Content-Type": "text/plain" })).status, 415);
    // Asked again since it was shown: the newer page is not archived unseen.
    assert.equal((await post({ key, id: spec.id, asked: "2000-01-01T00:00:00.000Z", archived: true }, inboxToken)).status, 409);
    assert.deepEqual(await ids(), [spec.id], "nothing archived yet");
    // Archived: out of the inbox and the asks menu's short list; with all, apart.
    assert.equal((await post({ key, id: spec.id, asked, archived: true }, inboxToken)).status, 200);
    const both = await inboxOf("?archived=all");
    assert.deepEqual([await ids(), await ids("?limit=30"), both.items.length, both.archived.map((i) => i.id)], [[], [], 0, [spec.id]]);
    // An agent that starts waiting on it brings it back while it waits; one waiting cannot be archived.
    markWaiting(view, spec.id);
    assert.deepEqual(await ids(), [spec.id], "an agent waits on it, so it shows");
    assert.equal((await post({ key, id: spec.id, asked, archived: false }, inboxToken)).status, 200);
    const refused = await post({ key, id: spec.id, asked, archived: true }, inboxToken);
    assert.deepEqual([refused.status, (await refused.json()).error], [409, "an agent is waiting on it; answer it, or stop the agent, first"]);
    clearWaiting(view, spec.id);
    // Archived, then asked again: the archive covered the page as it was, so it shows again.
    assert.equal((await post({ key, id: spec.id, asked, archived: true }, inboxToken)).status, 200);
    assert.deepEqual(await ids(), []);
    await new Promise((r) => setTimeout(r, 20));
    buildPage(root, view, { ...raw, title: `${raw.title} again` }, KIT_KINDS, {}, {});
    assert.deepEqual(await ids(), [spec.id], "asked again, it is back");
  } finally {
    await close();
  }
});

test("Archive answered archives several asks in one request, skips what may not go, and Undo brings them all back", async () => {
  const opt = (id) => ({ id, label: id.toUpperCase(), why: `${id}, as it says.` });
  const page = (id) => ({ id, title: `Page ${id}`, questions: [{ id: "q1", text: "First?", options: [opt("a"), opt("b")], recommended: "a", why: "w" }] });
  const { root, view } = project(page("one"));
  const specs = ["one", "two", "three", "four"].map((id) => buildPage(root, view, page(id), KIT_KINDS, {}, {}).spec);
  // One, two, and three are answered; four is not.
  for (const spec of specs.slice(0, 3)) {
    mkdirSync(dirname(answersPath(view, spec.id)), { recursive: true });
    writeFileSync(answersPath(view, spec.id), JSON.stringify({ id: spec.id, hash: spec.hash, submitted: new Date().toISOString(), answers: { q1: { choice: "a" } } }));
  }
  const key = projectKey(root);
  const entry = { key, view, name: "demo", kinds: KIT_KINDS };
  const { port, pageToken, close } = await serve({ resolve: (k) => (k === key ? entry : null), list: () => [entry], check: checkAnswers, stateOf: askState, port: 0, log: () => {} });
  const base = `http://127.0.0.1:${port}`;
  const inbox = async () => (await (await fetch(`${base}/__hub/inbox`)).json()).items;
  const post = (body) => fetch(`${base}/__hub/archive`, { method: "POST", headers: { "Content-Type": "application/json", "X-WF-Token": pageToken("__hub", "inbox") }, body: JSON.stringify(body) });
  try {
    const items = await inbox();
    const asked = Object.fromEntries(items.map((i) => [i.id, i.asked]));
    // An agent waits on three, and two was asked again since the inbox showed it: both are skipped, each said why.
    markWaiting(view, "three");
    const batch = ["one", "two", "three", "four"].map((id) => ({ key, id, asked: id === "two" ? "2000-01-01T00:00:00.000Z" : asked[id] }));
    const res = await post({ items: batch, archived: true });
    assert.equal(res.status, 200);
    const got = await res.json();
    assert.deepEqual(got.archived.map((i) => i.id), ["one"]);
    assert.deepEqual(got.skipped.map((i) => [i.id, i.why]), [["two", "it was asked again since; look at it first"], ["three", "an agent is waiting on it; answer it, or stop the agent, first"], ["four", "it is not answered"]]);
    assert.deepEqual((await inbox()).map((i) => i.id).sort(), ["four", "three", "two"]);
    // Undo: the same list, archived false, brings back those it archived.
    clearWaiting(view, "three");
    const back = await post({ items: got.archived, archived: false });
    assert.deepEqual([back.status, (await back.json()).restored.map((i) => i.id)], [200, ["one"]]);
    assert.equal((await inbox()).length, 4);
    // A batch is a list of pages, at most 200.
    assert.equal((await post({ items: [], archived: true })).status, 422);
    assert.equal((await post({ items: Array.from({ length: 201 }, () => batch[0]), archived: true })).status, 422);
    assert.equal((await post({ items: "one", archived: true })).status, 422);
  } finally {
    await close();
  }
});

test("an archive mark that is not one covers nothing", () => {
  const view = mkdtempSync(join(tmpdir(), "wf-archive-"));
  mkdirSync(join(view, "ask", "x"), { recursive: true });
  assert.equal(archivedAsked(view, "x"), null);
  writeFileSync(archivePath(view, "x"), "not json");
  assert.equal(archivedAsked(view, "x"), null);
  writeFileSync(archivePath(view, "x"), JSON.stringify({ asked: 5 }));
  assert.equal(archivedAsked(view, "x"), null);
  writeFileSync(archivePath(view, "x"), JSON.stringify({ asked: "2026-11-21T00:00:00.000Z" }));
  assert.equal(archivedAsked(view, "x"), "2026-11-21T00:00:00.000Z");
});

test("the registry keeps projects by key, and drops a root that is no longer a project", () => {
  const a = mkdtempSync(join(tmpdir(), "wf-ask-reg-"));
  const b = mkdtempSync(join(tmpdir(), "wf-ask-reg-"));
  for (const root of [a, b]) {
    mkdirSync(join(root, ".workflow"));
    writeFileSync(join(root, ".workflow/config.json"), "{}");
  }
  const env = { WF_STATE_DIR: mkdtempSync(join(tmpdir(), "wf-ask-state-")) };
  const ka = register(a, env);
  const kb = register(b, env);
  assert.notEqual(ka, kb);
  assert.deepEqual(Object.keys(projects(env)).sort(), [ka, kb].sort());
  rmSync(join(b, ".workflow"), { recursive: true });
  assert.deepEqual(Object.keys(projects(env)), [ka]);
});

test("a page built before the kit is installed, with no config, is served; a root with neither is not a project", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-ask-new-"));
  const env = { WF_STATE_DIR: mkdtempSync(join(tmpdir(), "wf-ask-state-")) };
  const key = register(root, env);
  assert.deepEqual(projects(env), {}, "nothing there yet");
  mkdirSync(join(root, ".cache", "view", "ask", "setup"), { recursive: true });
  assert.deepEqual(Object.keys(projects(env)), [key]);
});

test("who asks names the repository, the branch, the worktree, and the session", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-ask-who-"));
  spawnSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  const who = asker(root, { CLAUDE_CODE_HOST_SESSION_ID: "local_1234abcd" });
  assert.equal(who.branch, "main");
  assert.equal(who.worktree, "");
  assert.equal(who.session, "local_1234abcd");
});

test("a served file stays in the folder", () => {
  const { view } = project();
  mkdirSync(join(view, "a"), { recursive: true });
  writeFileSync(join(view, "a/index.html"), "x");
  assert.equal(servedFile(view, "/a/"), realpathSync.native(join(view, "a/index.html")), "the real path, as on macOS where /var is /private/var, and Windows' long names");
  assert.equal(servedFile(view, "/../x"), null);
  assert.equal(servedFile(view, "/%E0%A4%A"), null);
});

test("view setup replaces the old python server and keeps the project's own entries", () => {
  const old = { version: "0.0.1", configurations: [{ name: "web", port: 5173 }, { name: "ask-pages", runtimeExecutable: "python3", runtimeArgs: ["-m", "http.server", "8765"], port: 8765 }] };
  const now = JSON.parse(withViewServer(JSON.stringify(old)));
  assert.deepEqual(now.configurations, [{ name: "web", port: 5173 }, SERVER]);
  const theirs = { version: "0.0.1", configurations: [{ name: "ask-pages", runtimeExecutable: "node", runtimeArgs: ["mine.js"], port: 9000 }] };
  assert.deepEqual(JSON.parse(withViewServer(JSON.stringify(theirs))), theirs, "a project's own server of that name is theirs");
});

test("a second start finds the shared server and reuses it, and stop ends it", async () => {
  const port = await freePort();
  const env = { ...process.env, WF_ASK_NO_SERVER: "" };
  const first = await ensureHub({ port, env });
  try {
    assert.equal(first.hub, "freeorbit-workflow");
    const second = await ensureHub({ port, env });
    assert.equal(second.pid, first.pid, "the same server");
    const out = [];
    assert.equal(await runView(["stop", "--port", String(port)], (line) => out.push(line)), 0);
    assert.match(out.join(), /stopped/);
    for (let i = 0; i < 20 && (await hubUp(port)); i++) await new Promise((done) => setTimeout(done, 100));
    assert.equal(await hubUp(port), null);
  } finally {
    // A failed assertion still ends the detached server, which would otherwise run on for its idle time.
    if (await hubUp(port)) process.kill(first.pid);
  }
});

test("a server older than the kit is started again on the kit, with the token its open pages hold", async () => {
  assert.equal(olderVersion("0.69.1", "0.69.2"), true);
  assert.equal(olderVersion("0.69.2", "0.69.2"), false);
  assert.equal(olderVersion("0.70.0", "0.69.9"), false, "a newer server is left alone");
  assert.equal(olderVersion("0.9.0", "0.10.0"), true, "by number, not by letter");
  assert.equal(olderVersion(undefined, "0.69.2"), false);
  const port = await freePort();
  const env = { ...process.env, WF_ASK_NO_SERVER: "", WF_STATE_DIR: mkdtempSync(join(tmpdir(), "wf-ask-old-")) };
  // An old server, as an earlier kit left it: its record in the state folder, its own token.
  const old = await serve({ resolve: () => null, list: () => [], check: checkAnswers, stateOf: askState, port, log: () => {}, version: "0.0.1", onStop: () => old.close() });
  writeFileSync(join(stateDir(env), "view-hub.json"), JSON.stringify({ pid: process.pid, port, token: old.token, version: "0.0.1" }));
  assert.equal(keptToken(port, env), old.token);
  assert.equal(keptToken(port + 1, env), undefined, "another port's token is not this one's");
  const kit = JSON.parse(readFileSync(join(here, "../../../package.json"), "utf8")).version;
  try {
    const now = await ensureHub({ port, env });
    assert.equal(now.version, kit, "the kit's own server answers now");
    assert.notEqual(now.pid, process.pid);
    assert.equal(JSON.parse(readFileSync(join(stateDir(env), "view-hub.json"), "utf8")).token, old.token, "with the token before, so an open page can still send");
    assert.equal((await ensureHub({ port, env })).pid, now.pid, "and it is not started again");
  } finally {
    const hub = JSON.parse(readFileSync(join(stateDir(env), "view-hub.json"), "utf8"));
    await fetch(`http://127.0.0.1:${port}/__hub/stop`, { method: "POST", headers: { "X-WF-Token": hub.token }, signal: AbortSignal.timeout(2000) }).catch(() => null);
    await old.close().catch(() => null);
    for (let i = 0; i < 20 && (await hubUp(port)); i++) await new Promise((done) => setTimeout(done, 100));
  }
});

test("a server at the kit's version whose own kit is gone is started again on the kit, with its token", async () => {
  const kit = JSON.parse(readFileSync(join(here, "../../../package.json"), "utf8")).version;
  const gone = join(tmpdir(), "wf-removed-worktree", "node_modules", "freeorbit-workflow");
  assert.equal(await hubBroken({ kit: join(here, "../../..") }), false, "this kit's folder is whole");
  assert.equal(await hubBroken({ kit: gone }), true);
  // As a hub from a worktree since removed answers: /__hub at this version, every page failing; and one from before /__hub named its kit.
  const failing = [[/^\/$/, (req, res) => { res.writeHead(500); res.end(); }]];
  for (const [what, opts] of [["names its kit", { kit: gone }], ["names none, and its front page fails", { extra: failing }]]) {
    const port = await freePort();
    const env = { ...process.env, WF_ASK_NO_SERVER: "", WF_STATE_DIR: mkdtempSync(join(tmpdir(), "wf-ask-gone-")) };
    const broken = await serve({ resolve: () => null, list: () => [], check: checkAnswers, stateOf: askState, port, log: () => {}, version: kit, onStop: () => broken.close(), ...opts });
    writeFileSync(join(stateDir(env), "view-hub.json"), JSON.stringify({ pid: process.pid, port, token: broken.token, version: kit }));
    try {
      const now = await ensureHub({ port, env });
      assert.notEqual(now.pid, process.pid, `a hub that ${what} is replaced`);
      assert.equal(now.kit, join(here, "../../..") + sep, "the new one names this kit");
      assert.equal(JSON.parse(readFileSync(join(stateDir(env), "view-hub.json"), "utf8")).token, broken.token, "with the token before, so an open page can still send");
      assert.equal((await ensureHub({ port, env })).pid, now.pid, "and it is not started again");
    } finally {
      const hub = JSON.parse(readFileSync(join(stateDir(env), "view-hub.json"), "utf8"));
      await fetch(`http://127.0.0.1:${port}/__hub/stop`, { method: "POST", headers: { "X-WF-Token": hub.token }, signal: AbortSignal.timeout(2000) }).catch(() => null);
      await broken.close().catch(() => null);
      for (let i = 0; i < 20 && (await hubUp(port)); i++) await new Promise((done) => setTimeout(done, 100));
    }
  }
});

test("a page carries the kit's themes, and the server hands out the Claude Desktop theme", async () => {
  const raw = example("rank");
  const { root, view } = project(raw);
  const { page } = buildPage(root, view, raw, KIT_KINDS);
  const data = JSON.parse(readFileSync(page, "utf8").split('id="ask-data">')[1].split("</script>")[0]);
  assert.equal(data.themes.default, "clay");
  assert.deepEqual(Object.keys(data.themes.themes).sort(), ["clay", "contrast", "indigo", "moss", "slate", "teal"]);
  const key = projectKey(root);
  const theme = { name: "Night", id: "night", light: { "--bg-100": "1 2% 3%" }, dark: { "--bg-100": "4 5% 6%" } };
  const asked = [];
  const { port, close } = await serve({ resolve: () => null, list: () => [{ key, view, name: "x" }], port: 0, log: () => {}, theme: (id) => { asked.push(id); return theme; }, themes: () => ({ active: "night", list: [{ id: "night", name: "Night" }] }) });
  try {
    assert.deepEqual(await (await fetch(`http://127.0.0.1:${port}/__hub/theme`)).json(), { ok: true, ...theme });
    await fetch(`http://127.0.0.1:${port}/__hub/theme?id=nord`);
    assert.deepEqual(await (await fetch(`http://127.0.0.1:${port}/__hub/theme?id=../x`)).json(), { ok: false });
    assert.deepEqual(asked, ["", "nord"], "an id that is not a palette name is never asked for");
    assert.deepEqual(await (await fetch(`http://127.0.0.1:${port}/__hub/themes`)).json(), { ok: true, active: "night", list: [{ id: "night", name: "Night" }] });
    const inbox = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    assert.match(inbox, /<script type="application\/json" id="themes">/);
  } finally {
    await close();
  }
  const none = await serve({ resolve: () => null, list: () => [], port: 0, log: () => {} });
  try {
    assert.deepEqual(await (await fetch(`http://127.0.0.1:${none.port}/__hub/theme`)).json(), { ok: false });
  } finally {
    await none.close();
  }
});

test("the inbox script parses", async () => {
  const { inboxHtml } = await import("../lib/view/inbox.mjs");
  new Script(inboxHtml().split("<script>\n")[1].split("\n</script>")[0]);
});

test("a spec is read only for an id that is one, and only when it is a page's", () => {
  const raw = example("rank");
  const { root, view } = project(raw);
  buildPage(root, view, raw, KIT_KINDS);
  assert.equal(readSpec(view, "next-chunks").id, "next-chunks");
  assert.equal(readSpec(view, "../../../../etc/x"), null);
  assert.equal(readSpec(view, undefined), null);
  writeFileSync(join(view, "ask/next-chunks/spec.json"), JSON.stringify({ id: "other", questions: [] }));
  assert.equal(readSpec(view, "next-chunks"), null, "a spec whose id is not its folder's");
  writeFileSync(join(view, "ask/next-chunks/spec.json"), "null");
  assert.equal(readSpec(view, "next-chunks"), null);
});

test("doctor and view setup read the server entry the same way", async () => {
  const { viewEntry } = await import("../lib/view/view.mjs");
  const kind = (entry) => viewEntry({ configurations: [entry] }).kind;
  assert.equal(kind(SERVER), "kit");
  assert.equal(kind({ ...SERVER, runtimeArgs: ["wf", "view", "serve", "--port", "9000"] }), "kit");
  assert.equal(kind({ name: SERVER.name, runtimeExecutable: "node", runtimeArgs: ["node_modules/freeorbit-workflow/bin/wf.mjs", "view", "serve"] }), "kit");
  assert.equal(kind({ name: SERVER.name, runtimeExecutable: "python3", runtimeArgs: ["-m", "http.server", "8765"] }), "old");
  assert.equal(kind({ name: SERVER.name, runtimeExecutable: "node", runtimeArgs: ["mine.js"] }), "own");
  assert.equal(viewEntry({ configurations: [] }).kind, "none");
  // The kit's server under another name, or twice, is one entry to tidy, not none: setup once added a second on the same port.
  const renamed = { ...SERVER, name: "ask-page" };
  assert.equal(kind(renamed), "untidy");
  assert.equal(viewEntry({ configurations: [renamed, SERVER] }).kind, "untidy");
  const web = { name: "web", port: 5173 };
  const tidy = (configurations) => JSON.parse(withViewServer(JSON.stringify({ version: "0.0.1", configurations }))).configurations;
  assert.deepEqual(tidy([renamed, web]), [SERVER, web], "renamed in place");
  assert.deepEqual(tidy([renamed, web, SERVER]), [web, SERVER], "the named one stays, the other goes");
  assert.deepEqual(tidy([{ ...renamed, runtimeArgs: ["wf", "view", "serve", "--port", "9000"], port: 9000 }]), [{ ...SERVER, runtimeArgs: ["wf", "view", "serve", "--port", "9000"], port: 9000 }], "its options are kept");
  assert.equal(viewEntry({ configurations: tidy([renamed, SERVER]) }).kind, "kit");
  // The name before v0.86.0: doctor accepts it for now, and setup renames it.
  const before = { ...SERVER, name: "question-pictures" };
  assert.equal(SERVER.name, "ask-pages");
  assert.deepEqual([viewEntry({ configurations: [before] }).kind, viewEntry({ configurations: [before] }).legacy], ["kit", true]);
  assert.equal(viewEntry({ configurations: [SERVER] }).legacy, undefined);
  assert.deepEqual(tidy([web, before]), [web, SERVER], "the old name is renamed in place");
  assert.deepEqual(tidy([before, renamed]), [SERVER], "the old name is the one kept over another");
  assert.deepEqual(tidy([{ name: "question-pictures", runtimeExecutable: "python3", runtimeArgs: ["-m", "http.server", "8765"], port: 8765 }]), [SERVER], "the python server under the old name is replaced");
  const theirOld = { name: "question-pictures", runtimeExecutable: "node", runtimeArgs: ["mine.js"] };
  assert.deepEqual(tidy([theirOld]), [theirOld, SERVER], "a project's own entry under the old name no longer stands in the way");
  const own = { name: SERVER.name, runtimeExecutable: "node", runtimeArgs: ["mine.js"] };
  assert.deepEqual(tidy([own, renamed]), [own, renamed], "a project's own entry of that name is still left alone");
});

test("the ask-pages server is added to launch.json once, and a sheet under .cache/view gets its address", async () => {
  const { SERVER, viewAddress, withViewServer } = await import("../lib/view/view.mjs");
  const fresh = JSON.parse(withViewServer(null));
  assert.deepEqual(fresh.configurations, [SERVER]);
  const theirs = JSON.parse(withViewServer(JSON.stringify({ version: "0.0.1", configurations: [{ name: "web", port: 5173 }] })));
  assert.deepEqual(theirs.configurations.map((c) => c.name), ["web", "ask-pages"]);
  assert.equal(withViewServer(JSON.stringify(theirs)), `${JSON.stringify(theirs, null, 2)}\n`);
  const { projectKey } = await import("../lib/view/view.mjs");
  assert.match(projectKey("/p"), /^p-[0-9a-f]{6}$/);
  assert.equal(viewAddress("/p", ".cache/view/sign in/sheet.html"), `http://127.0.0.1:8765/${projectKey("/p")}/sign%20in/sheet.html`);
  assert.equal(viewAddress("/p", "/p/.cache/view/sheet.html"), `http://127.0.0.1:8765/${projectKey("/p")}/sheet.html`);
  assert.notEqual(projectKey("/a/p"), projectKey("/b/p"), "two checkouts of one repository differ");
  assert.equal(viewAddress("/p", "/tmp/sheet.html"), null);
  assert.throws(() => withViewServer("[]"), /launch.json is not an object/);
  assert.throws(() => withViewServer("null"), /launch.json is not an object/);
});

test("wf view setup moves an ask-pages entry through npx to node, its options kept", async () => {
  const { withViewServer } = await import("../lib/view/view.mjs");
  const old = JSON.stringify({ version: "0.0.1", configurations: [{ name: "ask-pages", runtimeExecutable: "npx", runtimeArgs: ["--no", "wf", "view", "serve", "--port", "9000"], port: 9000 }] });
  const entry = JSON.parse(withViewServer(old)).configurations[0];
  assert.deepEqual([entry.runtimeExecutable, ...entry.runtimeArgs], ["node", "node_modules/freeorbit-workflow/bin/wf.mjs", "view", "serve", "--port", "9000"]);
  assert.equal(withViewServer(withViewServer(old)), withViewServer(old));
});

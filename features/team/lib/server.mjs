// `wf team serve`: the ask-pages server for a team and its client, reached
// over HTTPS from anywhere. It is the local hub (features/ask/lib/view/serve.mjs) behind a
// sign-in, serving one folder per project laid out as .cache/view is, with
// the routes the kit uses to publish pages and wait on them. The design is
// docs/features/team-server.md; what it promises is in SECURITY.md.
//
//   GET  /__team/health                  up, for the host's probes: open to all, at any Host (features/ask/lib/view/serve.mjs)
//   GET  /__team/join                    the invite link's page: Join posts the link's code
//   POST /__team/join                    use a code with a chosen password: signs this browser in, and gives the kit's token once
//   GET  /__team/login                   the sign-in page, also shown in place of a page asked for while signed out
//   POST /__team/login                   a name and a password: signs this browser in, a session of its own
//   POST /__team/logout                  sign this browser out
//   POST /__team/token                   a new token for the kit, shown once, from a signed-in browser
//   GET  /__team/account                 who is signed in, a new kit token, and signing out
//   GET  /__team/me                      who is signed in
//   POST /__team/invite                  an admin's invite: { name, role, client, admin, projects, days }
//   POST /__team/revoke                  an admin's revoke: { name }
//   GET  /__team/members                 an admin's list of members
//   PUT  /__team/api/<project>           a project's name and its comment kinds
//   PUT  /__team/api/<project>/<id>      publish a page: its spec and its pictures; the server draws it
//   GET  /__team/api/<project>/<id>[?since=<n>&waiting=1]   the page's state for the agent's wait
//   DELETE /__team/api/<project>/<id>?hash=<hash>[&force=1]   remove a page, its answers, and its rounds: the kit of the
//                                        person who first asked it, or an admin's; only the page the kit judged, and one still asked only with force
//   POST /__team/api/<project>/<id>/<what>   waiting, told, more, reply, or live, from the agent; or archive, from the asker's kit
//   GET  /<project>/ask/<id>/            the page, drawn for the person signed in
//
// The kit's routes take a bearer token; a browser's, the cookie its invite
// link set, which `SameSite=Lax`, the page's own token, and the server's own
// Origin keep from being used by another site.
//
// The server is the only writer of its folder, so it keeps what every poll
// reads in memory: the members, the projects, each page's spec, and each
// page's inbox line, made again only when a route writes that page. A poll
// then reads no file, which matters on a network share.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { answersMarkdown, askState, checkAnswers } from "../../ask/lib/answers.mjs";
import { BLOCK_LIMITS } from "../../ask/lib/blocks.mjs";
import { addReply, keepRound, LIVE_LIMITS, LIVE_STATES, readLive, readReplies, rounds, writeLive } from "../../ask/lib/live.mjs";
import { addAsk, addMore, markTold, moreOf, untoldAsks, withMore } from "../../ask/lib/more.mjs";
import { pageHtml } from "../../ask/lib/page.mjs";
import { answersPath, archivePath, askDir, ID, isArchived, readSpec, removeAskAsync } from "../../ask/lib/store.mjs";
import { writeWhole } from "../../../shared/files.mjs";
import { ANSWERED_DAYS, PAGE_CSP, serve } from "../../ask/lib/view/serve.mjs";
import { readSettings, SETTINGS_MARK, settingsScript, writeSettings } from "../../ask/lib/view/settings.mjs";
import { SEEN_MS } from "../../ask/lib/view/waiting.mjs";
import { cleanKinds, drawableBlocks, specProblem } from "./check.mjs";
import { laterDigest } from "./digest.mjs";

/** The most questions left for later an inbox line names: a page's worth, so one page never weighs on every poll. */
const LATER_LINE = 60;
/** Where a page's questions left for later stand in the asker's log, beside the page: brought in, or resolved. */
const LATER_STATE = "later-state.json";
const LATER_STATES = ["pulled", "resolved"];
import { inProject, maySee, NAME, openTeam, PROJECT, TEAM_LIMITS, waitsOn } from "./store.mjs";
import { openCollab } from "./collab.mjs";
import { originProblem } from "./origin.mjs";
import { PICTURES, publishPage } from "./publish.mjs";

// Writes a person may make a minute, and invite codes a caller may try a minute; where they are on a page, more often.
const RATE = { presence: 300, saves: 240, streams: 30, writes: 120, joins: 10, nameAll: 60 };
// The sign-in tries' table: an address makes at most 22 keys a minute (its join and sign-in keys, and a name's two for
// each of its 10 tries), so it holds about 4,500 addresses' worth, about 40 MB at its fullest.
const TRIES_KEPT = 100_000;

/** The cookie a browser signs in with: `__Host-` on HTTPS, so no other site on a parent domain can set it. */
export const cookieName = (secure) => (secure ? "__Host-wf_team" : "wf_team");

/** The secret a request signs in with: a bearer token from the kit, or the browser's cookie. */
export function secretOf(req, cookie = cookieName(true)) {
  const auth = String(req.headers.authorization ?? "");
  if (auth.startsWith("Bearer ")) return { secret: auth.slice(7).trim(), bearer: true };
  const found = String(req.headers.cookie ?? "").split(/;\s*/).find((c) => c.startsWith(`${cookie}=`));
  return { secret: found ? decodeURIComponent(found.slice(cookie.length + 1)) : "", bearer: false };
}

/** A count of each key's requests in the last minute, kept in memory, its old keys dropped as it goes; at most `keep` live keys. */
export function limiter(now = () => Date.now(), keep = 5_000) {
  const seen = new Map();
  return (key, most) => {
    const at = now();
    const was = seen.get(key);
    const hit = was && at - was.start < 60_000 ? was : { start: at, n: 0 };
    hit.n = Math.min(hit.n + 1, most + 1);
    seen.delete(key);
    seen.set(key, hit);
    // The oldest keys come first; ones whose minute is over go. A key still in its minute is never dropped,
    // so no flood of other keys resets one; past `keep` live keys, a new one is refused.
    for (const [k, v] of seen) {
      if (at - v.start < 60_000) break;
      seen.delete(k);
    }
    if (!was && seen.size > keep) {
      seen.delete(key);
      return false;
    }
    return hit.n <= most;
  };
}

// The team server's own small pages: each its own inline script, posting to the server, under a CSP of its own.
export const PAGES_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'";
const STYLE = `<style>body{font:16px system-ui;max-width:34em;margin:12vh auto;padding:0 16px}label{display:block;margin:12px 0 4px}input{font:inherit;width:100%;box-sizing:border-box;padding:6px 8px}button{font:inherit;padding:6px 16px;margin-top:16px}label.show{display:flex;gap:6px;align-items:center;margin-top:8px}label.show input{width:auto}pre{white-space:pre-wrap;background:#eee;padding:12px}#say{min-height:1.4em}</style>`;
// A box that shows the page's passwords as text, so a person sees what they typed.
const SHOW = `<label class=show><input type=checkbox id=show> Show password</label>`;
const page = (title, body, script) => `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><title>${title}</title>${STYLE}<body>${body}<script>(() => {
  const say = (t) => { document.getElementById("say").textContent = t; };
  const post = async (path, body) => { const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return { ok: res.ok, body: await res.json().catch(() => ({})) }; };
  // Show password: every password field shows what it holds, such as a character a keyboard's dead key changed.
  const show = document.getElementById("show");
  if (show) show.onchange = () => document.querySelectorAll("input[data-pw]").forEach((i) => { i.type = show.checked ? "text" : "password"; });
${script}
})();</script>`;

/** The invite link's page: the person chooses a password, and joins when they press Join, so a mail scanner that opens the link does not use it up. */
const JOIN_PAGE = page("Join", `<h1>Join the asks</h1><p>Choose a password. You sign in with your name and it, from any browser.</p>
<form id=f><label for=pw>Password, at least 12 characters</label><input id=pw name=password type=password data-pw autocomplete=new-password minlength=12 required>
<label for=pw2>The same again</label><input id=pw2 type=password data-pw autocomplete=new-password required>${SHOW}<button>Join</button></form><p id=say></p><pre id=kit hidden></pre>`, `
  const code = location.hash.slice(1); history.replaceState(null, "", location.pathname);
  const f = document.getElementById("f");
  if (!code) { f.hidden = true; return say("This link has no code. Open the whole link you were sent."); }
  f.onsubmit = async (e) => {
    e.preventDefault();
    const pw = document.getElementById("pw").value;
    if (pw !== document.getElementById("pw2").value) return say("The two passwords differ.");
    const { ok, body } = await post("/__team/join", { code, password: pw });
    if (!ok) return say(body.error || "That did not work. Ask for a new link.");
    f.hidden = true;
    document.querySelector("h1").textContent = "You are in, " + body.name;
    if (body.client) { say("Sign in again from any browser with your name, " + body.name + ", and your password."); return setTimeout(() => location.assign("/"), 1500); }
    say("Sign in from any browser with your name, " + body.name + ", and your password. For your kit, keep this token in the variable your project's teamServer.tokenEnv names (WF_TEAM_TOKEN), such as in a gitignored .env. It is shown once; your account page makes a new one.");
    const kit = document.getElementById("kit"); kit.hidden = false; kit.textContent = body.token;
    const asks = document.createElement("a"); asks.href = "/"; asks.textContent = "Go to your asks"; document.body.append(asks);
  };`);

/** The sign-in page, shown in place of any page asked for while signed out; it goes on to that page once signed in. */
export const SIGN_IN_PAGE = page("Sign in", `<h1>Sign in</h1><form id=f><label for=n>Name</label><input id=n name=name autocomplete=username required>
<label for=pw>Password</label><input id=pw name=password type=password data-pw autocomplete=current-password required>${SHOW}<button>Sign in</button></form><p id=say></p>
<p style="color:#666">New here? Open the invite link you were sent. Forgot your password? Ask an admin for a new link.</p>`, `
  document.getElementById("f").onsubmit = async (e) => {
    e.preventDefault();
    const { ok, body } = await post("/__team/login", { name: document.getElementById("n").value.trim(), password: document.getElementById("pw").value });
    if (!ok) return say(body.error || "That did not work.");
    location.reload();
  };`);

/**
 * Each member's own settings, one file each in the team's folder, read once
 * and kept in memory, as the server keeps the rest: the look, what they
 * show, their inbox's filters, and what they are told of. Nothing for a
 * caller with no name.
 */
export function memberSettings(folder) {
  const cache = new Map();
  // Named for the person in lower case with a digest of their exact name, so two names that differ by case never share a
  // file on a disk that does not tell case apart, and a name such as CON is never a device's.
  const file = (name) => join(folder, `${name.toLowerCase()}-${createHash("sha256").update(name).digest("hex").slice(0, 8)}.json`);
  const known = (name) => typeof name === "string" && NAME.test(name);
  return {
    read(name) {
      if (!known(name)) return {};
      if (!cache.has(name)) cache.set(name, readSettings(file(name)));
      return cache.get(name);
    },
    write(name, changed) {
      if (!known(name)) return changed;
      const next = writeSettings(changed, file(name), this.read(name));
      cache.set(name, next);
      return next;
    },
  };
}

/** A person's account: who they are, a new kit token, and signing this browser out. */
const accountPage = (who) => page("Account", `<h1>${who.name.replace(/[^A-Za-z0-9._-]/g, "")}</h1><p>${who.client ? "client" : who.role.replace(/[^a-z-]/g, "")}</p>
${who.client ? "" : `<form id=tok><label for=pw>A new kit token: your password</label><input id=pw type=password data-pw autocomplete=current-password required>${SHOW}<button>Make a new kit token</button></form><pre id=kit hidden></pre>`}<p id=say></p>
<p>Your settings, the look, what you show, your inbox's filters, and what you are told of, are in the ⋯ menu of any page or your inbox, and follow you to any browser.</p>
<button id=out>Sign out of this browser</button> <button id=all>Sign out of every browser</button> <a href="/">Your asks</a>`, `
  const tok = document.getElementById("tok");
  if (tok) tok.onsubmit = async (e) => {
    e.preventDefault();
    const { ok, body } = await post("/__team/token", { password: document.getElementById("pw").value });
    if (!ok) return say(body.error || "That did not work.");
    tok.hidden = true;
    const kit = document.getElementById("kit"); kit.hidden = false; kit.textContent = body.token;
    say("Put it in your WF_TEAM_TOKEN. It is shown once. The token before stops, and every other browser of yours is signed out.");
  };
  document.getElementById("out").onclick = async () => { await post("/__team/logout", {}); location.assign("/"); };
  document.getElementById("all").onclick = async () => { await post("/__team/logout", { all: true }); location.assign("/"); };`);

/**
 * Start the team server on `dir`, its data folder. `origin` is its public
 * address (https://…), the only Host and Origin it answers. `adminToken`
 * signs in the first admin. Resolves as serve() does.
 */
export function teamServe({ dir, origin, port = 8080, host = "0.0.0.0", adminToken = "", secureCookie = true, log = console.log }) {
  if (!/^https?:\/\/[^/]+$/.test(String(origin ?? ""))) throw new Error("the team server needs its public address, such as https://asks.example.com, as its origin");
  const team = openTeam(dir, { adminToken });
  const mySettings = memberSettings(join(dir, "team", "settings"));
  const cookie = cookieName(secureCookie);
  const projectsDir = join(dir, "projects");
  mkdirSync(projectsDir, { recursive: true, mode: 0o700 });
  const viewOf = (key) => join(projectsDir, key);
  const keyOf = (key, id) => `${key}/${id}`;

  // --- what every request reads, kept in memory -------------------------------------------
  const projects = new Map();
  const pages = new Map(); // key/id → { spec, asked, line, version }
  const waits = new Map(); // key/id → { since, seen, by }
  let version = 0;
  function loadProject(key) {
    try {
      const meta = JSON.parse(readFileSync(join(viewOf(key), "project.json"), "utf8"));
      projects.set(key, { key, name: String(meta.name || key), view: viewOf(key), kinds: cleanKinds(meta.kinds) ?? {} });
    } catch {
      projects.delete(key);
    }
  }
  // Each page's spec as last read and checked, by when its file was written: only a publish writes it, while every
  // answer, status, and reply calls refresh, so those read and check it again only when it changed.
  const specs = new Map(); // key/id → { at, size, ino, spec, problem }
  const specOf = (p, key, id) => {
    const file = join(askDir(p.view, id), "spec.json");
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat) { specs.delete(keyOf(key, id)); return { spec: null, problem: "" }; }
    const kept = specs.get(keyOf(key, id));
    if (kept && kept.at === stat.mtimeMs && kept.size === stat.size && kept.ino === stat.ino) return kept;
    const spec = readSpec(p.view, id);
    const fresh = { at: stat.mtimeMs, size: stat.size, ino: stat.ino, spec, problem: spec ? specProblem(spec, id) : "" };
    specs.set(keyOf(key, id), fresh);
    return fresh;
  };
  /** Make a page's entry again from its files: after a publish, or a write to it. */
  function refresh(key, id, { published = false } = {}) {
    const p = projects.get(key);
    const { spec, problem } = p ? specOf(p, key, id) : { spec: null, problem: "" };
    if (!spec || problem) {
      // A kept page this server's check now refuses, such as one past a newer limit, is said in the log, not dropped unseen.
      if (spec && problem) log(`${key}/${id} is not served: ${problem}`);
      pages.delete(keyOf(key, id));
      return;
    }
    const asked = new Date(statSync(join(askDir(p.view, id), "spec.json")).mtimeMs).toISOString();
    const { state, open, answers } = askState(p.view, id, spec);
    const live = spec.live ? readLive(p.view, id) : null;
    const answeredAt = existsSync(answersPath(p.view, id)) ? statSync(answersPath(p.view, id)).mtimeMs : 0;
    // Who asked it, as the server stamped it at its publish, and its pull request as their kit last saw it.
    const origin = readJson(join(askDir(p.view, id), "origin.json")) ?? {};
    // The inbox has the state alone; when it was looked at goes on the page, so a look that finds the same state draws no inbox again.
    const work = origin.pr ? { pr: origin.pr, prState: origin.prState } : null;
    // A page of questions left for later says where they came from, and each one's Q-ID, so the inbox labels and groups it,
    // and a kit finds its own: the words as a digest, and no more than a page's worth, since every poll carries the line.
    // Where each stands, kept in memory for the page, which shows it; the line counts them.
    const stood = spec.later ? (readJson(join(askDir(p.view, id), LATER_STATE)) ?? {}) : {};
    const count = (state) => Object.values(stood).filter((each) => each?.state === state).length;
    const later = spec.later ? { source: { id: spec.later.source.id, title: spec.later.source.title, at: spec.later.source.at }, questions: Object.values(spec.later.questions).slice(0, LATER_LINE).map((q) => ({ qid: q.qid, needs: q.needs, chunk: q.chunk, digest: laterDigest(q.text) })), pulled: count("pulled"), resolved: count("resolved") } : null;
    const line = { id, title: spec.title, template: spec.template, questions: spec.questions.length, open, state, asked, sent: answers?.submitted ?? null, asker: spec.asker ?? null, ...(later ? { later } : {}), ...(origin.by ? { askedBy: origin.by } : {}), ...(work ? { origin: work } : {}), last: Math.max(Date.parse(asked), answeredAt), ...(isArchived(p.view, id, asked) ? { archived: true } : {}), ...(live ? { live: { state: live.state, step: live.step, progress: live.progress, at: live.at } } : {}) };
    // Its chunks change only when it is published, as they are each time; any other write to it reads them no more.
    const had = pages.get(keyOf(key, id));
    pages.set(keyOf(key, id), { spec, asked, line, origin, roles: readJson(join(askDir(p.view, id), "team.json")) ?? [], chunks: had && !published ? had.chunks : (readJson(join(askDir(p.view, id), "chunks.json")) ?? []), laterState: spec.later ? Object.fromEntries(Object.entries(stood).filter(([, each]) => each?.state).map(([q, each]) => [q, { state: each.state, at: each.at }])) : null, version: ++version });
  }
  for (const key of readdirSync(projectsDir).filter((k) => PROJECT.test(k))) {
    loadProject(key);
    if (!projects.has(key) || !existsSync(join(viewOf(key), "ask"))) continue;
    for (const id of readdirSync(join(viewOf(key), "ask")).filter((x) => ID.test(x))) refresh(key, id);
  }
  const waitingSince = (k) => {
    const w = waits.get(k);
    return w && Date.now() - w.seen < SEEN_MS ? w.since : null;
  };

  // Two tables: a signed-in person's changes, keyed by their name, so the team's own keys are few; and sign-in tries,
  // keyed by where they come from, which anyone can make. A flood of tries fills only its own table, never the team's,
  // and its table holds TRIES_KEPT keys; past them a new try waits for a minute to free room.
  const allowed = limiter();
  const tries = limiter(undefined, TRIES_KEPT);
  // The kit signs in with its token; a browser with its session, from a password or an invite link.
  const gate = (req) => {
    const { secret, bearer } = secretOf(req, cookie);
    return bearer ? team.who(secret) : team.session(secret);
  };
  const setSession = (res, secret) => res.setHeader("Set-Cookie", `${cookie}=${encodeURIComponent(secret)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${TEAM_LIMITS.sessionDays * 86_400}${secureCookie ? "; Secure" : ""}`);
  const callerOf = (req) => String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",").at(-1).trim();
  // A browser's own writes: from this server's own page, signed in with a session, not the kit's token.
  const browser = (handle) => async (req, res, c, ...rest) => {
    if (req.method !== "POST" || !c.ownOrigin || secretOf(req, cookie).bearer) return c.json(res, 403, { error: "from this server's own pages" });
    if (!allowed(`w:${c.who.name}`, RATE.writes)) return c.json(res, 429, { error: "too many changes this minute; wait a little" });
    return handle(req, res, c, ...rest);
  };
  const may = (who, key, spec) => (spec ? maySee(who, key, spec) : inProject(who, key));
  // The kit's own routes take its bearer token, never the browser's cookie.
  const kit = (handle) => async (req, res, c, ...rest) => {
    if (!secretOf(req, cookie).bearer) return c.json(res, 401, { error: "the kit signs in with its token, as Authorization: Bearer" });
    if (req.method !== "GET" && !allowed(`w:${c.who.name}`, RATE.writes)) return c.json(res, 429, { error: "too many changes this minute; wait a little" });
    // A DELETE carries no body; like every write here it needs the kit's token, and a browser never sends one cross-site without asking first.
    if (req.method !== "GET" && req.method !== "DELETE" && !String(req.headers["content-type"] ?? "").startsWith("application/json")) return c.json(res, 415, { error: "the kit sends application/json" });
    return handle(req, res, c, ...rest);
  };
  const adminOnly = (handle) => kit((req, res, c, ...rest) => (c.who.admin ? handle(req, res, c, ...rest) : c.json(res, 403, { error: "only an admin does that" })));
  const memberOf = (c, key) => !c.who.client && inProject(c.who, key);
  const collab = openCollab(viewOf);
  /** Who can see a page: the people it can be assigned to, or a line can name. */
  const peopleOf = (key, spec) => team.members().filter((m) => !m.revoked && !(m.expires && Date.parse(m.expires) <= Date.now()) && maySee(m, key, spec)).map((m) => ({ name: m.name, role: m.client ? "client" : m.role }));
  /** Who asked a page, with their role, and its pull request as their kit last saw it; or null before a publish said. */
  const originFor = (key, id, client = false) => {
    const o = pages.get(keyOf(key, id))?.origin;
    if (!o?.by) return null;
    if (client) return { by: o.by };
    const m = team.members().find((x) => x.name === o.by);
    return { by: o.by, ...(m ? { role: m.client ? "client" : m.role } : {}), ...(o.pr ? { pr: o.pr, prState: o.prState, checked: o.checked } : {}) };
  };
  /** The people a page names for a person: all of them for the team; for a client, only themself and whom a question is assigned to. */
  const peopleFor = (who, key, spec, together, askedBy = null) => {
    const all = peopleOf(key, spec);
    if (!who.client) return all;
    const named = new Set([who.name, askedBy, ...Object.values(together.assign).map((a) => a.name)]);
    return all.filter((p) => named.has(p.name));
  };
  /**
   * A browser's write to a page it sees: from this server's own page, with
   * the page's token, as JSON, with its session, not the kit's token.
   */
  const pageWrite = (handle, rate = RATE.writes, bucket = "w") => async (req, res, c, key, id) => {
    if (req.method !== "POST" || !c.ownOrigin || secretOf(req, cookie).bearer) return c.json(res, 403, { error: "from this server's own pages" });
    const found = c.pageOf(key, id, c);
    if (!found) return c.json(res, 404, { error: `no ask page ${id}` });
    if (req.headers["x-wf-token"] !== c.pageToken(key, id)) return c.json(res, 403, { error: "the page's token is not this server's for this page; reload the page" });
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return c.json(res, 415, { error: "application/json" });
    if (!allowed(`${bucket}:${c.who.name}`, rate)) return c.json(res, 429, { error: "too many changes this minute; wait a little" });
    const body = await c.jsonBody(req, res, 64 * 1024, "at most 64 KB", "not JSON");
    if (body === undefined) return;
    // A tab open from before the page was built again with other questions writes nothing into the new one.
    if (body?.hash !== found.spec.hash) return c.json(res, 409, { error: "this page was built again; reload it" });
    try {
      return await handle(req, res, c, found, body, String(req.headers["x-wf-conn"] ?? ""));
    } catch (err) {
      return c.json(res, 422, { error: err.message });
    }
  };
  let publishing = false;

  const extra = [
    [/^\/__team\/join$/, async (req, res, c) => {
      if (req.method === "GET") return c.send(res, 200, JOIN_PAGE, "text/html; charset=utf-8", PAGES_CSP);
      if (req.method !== "POST" || !c.ownOrigin) return c.json(res, 403, { error: "join from the invite link's page" });
      // The last address the host's proxy added is the caller's; the ones before it are whatever the caller sent.
      if (!tries(`j:${callerOf(req)}`, RATE.joins)) return c.json(res, 429, { error: "too many tries; wait a minute" });
      const body = await c.jsonBody(req, res, 1024, "a code and a password are short", "not JSON");
      if (body === undefined) return;
      try {
        const { member, session, token } = await team.redeem(String(body?.code ?? ""), body?.password);
        setSession(res, session);
        // The kit's token is shown once, to a member; a client has no kit.
        return c.json(res, 200, { ok: true, name: member.name, client: member.client, ...(token ? { token } : {}) });
      } catch (err) {
        return c.json(res, 403, { error: err.message });
      }
    }, { open: true }],
    [/^\/__team\/login$/, async (req, res, c) => {
      if (req.method === "GET") return c.send(res, 200, SIGN_IN_PAGE, "text/html; charset=utf-8", PAGES_CSP);
      if (req.method !== "POST" || !c.ownOrigin) return c.json(res, 403, { error: "sign in from this server's own page" });
      const body = await c.jsonBody(req, res, 1024, "a name and a password are short", "not JSON");
      if (body === undefined) return;
      // Tries are limited from each address, for each name from each address, and for each name in all at a higher
      // count, so a password is slow to guess, and one address cannot lock a person out.
      const caller = callerOf(req);
      const name = String(body?.name ?? "").toLowerCase().slice(0, 40);
      if (!tries(`l:${caller}`, RATE.joins) || !tries(`n:${name}:${caller}`, RATE.joins) || !tries(`n:${name}`, RATE.nameAll)) return c.json(res, 429, { error: "too many tries; wait a minute" });
      try {
        setSession(res, await team.login(String(body?.name ?? ""), body?.password, caller));
        return c.json(res, 200, { ok: true });
      } catch (err) {
        return c.json(res, 403, { error: err.message });
      }
    }, { open: true }],
    [/^\/__team\/logout$/, browser(async (req, res, c) => {
      const body = await c.jsonBody(req, res, 1024, "short", "not JSON");
      if (body === undefined) return;
      // { all: true } signs out every browser of theirs, this one with them.
      if (body?.all === true) team.logoutAll(c.who.name);
      else team.logout(secretOf(req, cookie).secret);
      res.setHeader("Set-Cookie", `${cookie}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureCookie ? "; Secure" : ""}`);
      return c.json(res, 200, { ok: true });
    })],
    // A new kit token outlasts any session, so it needs the password again, and signs every other browser out.
    [/^\/__team\/token$/, browser(async (req, res, c) => {
      const body = await c.jsonBody(req, res, 1024, "short", "not JSON");
      if (body === undefined) return;
      if (!tries(`n:${c.who.name.toLowerCase()}:${callerOf(req)}`, RATE.joins)) return c.json(res, 429, { error: "too many tries; wait a minute" });
      if (!(await team.check(c.who.name, body?.password))) return c.json(res, 403, { error: "the password is not right" });
      try {
        const token = team.newToken(c.who.name);
        team.logoutAll(c.who.name);
        // This browser signs in again, a session of its own; every other one is out.
        setSession(res, await team.login(c.who.name, body.password, callerOf(req)));
        return c.json(res, 200, { ok: true, token });
      } catch (err) {
        return c.json(res, 403, { error: err.message });
      }
    })],
    [/^\/__team\/account$/, (req, res, c) => (secretOf(req, cookie).bearer ? c.json(res, 403, { error: "a browser's page" }) : c.send(res, 200, accountPage(c.who), "text/html; charset=utf-8", PAGES_CSP))],
    [/^\/__team\/me$/, (req, res, c) => c.json(res, 200, { name: c.who.name, role: c.who.role, client: c.who.client, admin: c.who.admin, projects: c.who.projects })],
    [/^\/__team\/members$/, adminOnly((req, res, c) => c.json(res, 200, { members: team.members() }))],
    [/^\/__team\/invite$/, adminOnly(async (req, res, c) => {
      const body = await c.jsonBody(req, res, 4096, "an invite is short", "the invite is not JSON");
      if (body === undefined) return;
      try {
        const code = team.invite(body ?? {}, c.who.name);
        return c.json(res, 200, { ok: true, link: `${origin}/__team/join#${code}` });
      } catch (err) {
        return c.json(res, 422, { error: err.message });
      }
    })],
    [/^\/__team\/revoke$/, adminOnly(async (req, res, c) => {
      const body = await c.jsonBody(req, res, 1024, "a revoke is short", "the revoke is not JSON");
      if (body === undefined) return;
      try {
        team.revoke(String(body?.name ?? ""), c.who.name);
        return c.json(res, 200, { ok: true });
      } catch (err) {
        return c.json(res, 422, { error: err.message });
      }
    })],
    [/^\/__team\/api\/([^/]+)$/, kit(async (req, res, c, key) => {
      if (req.method !== "PUT") return c.json(res, 405, { error: "PUT a project's name and kinds" });
      if (!PROJECT.test(key) || !memberOf(c, key)) return c.json(res, 403, { error: `you are not on the project ${key}; ask an admin to invite you to it` });
      const body = await c.jsonBody(req, res, 64 * 1024, "a project is short", "the project is not JSON");
      if (body === undefined) return;
      const kinds = cleanKinds(body?.kinds ?? {});
      if (!kinds) return c.json(res, 422, { error: "a project's kinds are each a word, a colour, and what it is for, as the kit's" });
      mkdirSync(viewOf(key), { recursive: true, mode: 0o700 });
      writeWhole(join(viewOf(key), "project.json"), `${JSON.stringify({ name: String(body?.name ?? key).slice(0, 80), kinds }, null, 2)}\n`);
      loadProject(key);
      team.log("project", c.who.name, { project: key });
      return c.json(res, 200, { ok: true });
    })],
    [/^\/__team\/api\/([^/]+)\/([^/]+)$/, kit(async (req, res, c, key, id) => {
      const p = projects.get(key);
      if (!p || !memberOf(c, key) || !ID.test(id)) return c.json(res, 404, { error: `no project ${key} of yours on this server, or no page ${id}; run npx wf ask page, which publishes it` });
      if (req.method === "GET") return pageState(req, res, c, p, id);
      if (req.method === "DELETE") return removeOne(req, res, c, p, id);
      if (req.method !== "PUT") return c.json(res, 405, { error: "GET a page's state, PUT the page, or DELETE it" });
      // One publish at a time, so two large ones never hold their pictures in memory together.
      if (publishing) return c.json(res, 503, { error: "another page is being published; try again in a moment" });
      publishing = true;
      try {
        const body = await c.jsonBody(req, res, Math.ceil((PICTURES * 4) / 3) + 4 * 1024 * 1024, "a page and its pictures are at most 24 MB of pictures", "the page is not JSON");
        if (body === undefined) return;
        return publish(res, c, p, id, body);
      } finally {
        publishing = false;
      }
    })],
    [/^\/__team\/api\/([^/]+)\/([^/]+)\/(waiting|told|more|reply|live|origin|archive|later)$/, kit(async (req, res, c, key, id, what) => {
      const p = projects.get(key);
      const spec = p && memberOf(c, key) ? pages.get(keyOf(key, id))?.spec : null;
      if (!spec) return c.json(res, 404, { error: `no page ${id} in ${key} of yours on this server; run npx wf ask page, which publishes it` });
      if (req.method !== "POST") return c.json(res, 405, { error: `POST ${what}` });
      const body = await c.jsonBody(req, res, 2 * 1024 * 1024, "at most 2 MB", "not JSON");
      if (body === undefined) return;
      try {
        if (what === "waiting") {
          const k = keyOf(key, id);
          const was = waitingSince(k);
          if (body?.on) waits.set(k, { since: typeof body.since === "string" ? body.since : new Date().toISOString(), seen: Date.now(), by: c.who.name });
          else waits.delete(k);
          // Its start and its end are logged, not each renewal.
          if (Boolean(was) !== Boolean(body?.on)) team.log(body?.on ? "wait" : "wait end", c.who.name, { project: key, page: id });
          return c.json(res, 200, { ok: true });
        }
        if (what === "later") {
          // Questions left for later brought into the asker's log, or resolved there, as their kit says, all of a page's at
          // once: the page shows each.
          const asker = pages.get(keyOf(key, id))?.origin?.first ?? pages.get(keyOf(key, id))?.origin?.by;
          if (!c.who.admin && asker !== c.who.name) return c.json(res, 403, { error: `only ${asker ?? "the person who asked it"} or an admin says where ${id}'s questions stand` });
          const said = Array.isArray(body?.questions) ? body.questions : [];
          const own = (q) => Boolean(spec.later?.questions) && Object.hasOwn(spec.later.questions, q);
          if (!said.length || said.length > 300 || !said.every((each) => own(String(each?.question ?? "")) && LATER_STATES.includes(each?.state))) return c.json(res, 422, { error: `later lists ${id}'s questions left for later, each pulled or resolved` });
          const file = join(askDir(p.view, id), LATER_STATE);
          const at = new Date().toISOString();
          writeWhole(file, `${JSON.stringify({ ...(readJson(file) ?? {}), ...Object.fromEntries(said.map((each) => [String(each.question), { state: each.state, at, by: c.who.name }])) })}\n`);
        } else if (what === "archive") {
          // Out of everyone's inbox and kept, as the inbox's Archive does, from the kit of whoever asked it, or an admin's:
          // a question left for later, once resolved. Never one an agent waits on, which would hide what it waits for.
          const asker = pages.get(keyOf(key, id))?.origin?.first ?? pages.get(keyOf(key, id))?.origin?.by;
          if (!c.who.admin && asker !== c.who.name) return c.json(res, 403, { error: `only ${asker ?? "the person who asked it"} or an admin archives ${id} from their kit` });
          if (waitingSince(keyOf(key, id))) return c.json(res, 409, { error: `an agent waits on ${id}; stop its wf ask wait first` });
          const asked = new Date(statSync(join(askDir(p.view, id), "spec.json")).mtimeMs).toISOString();
          writeWhole(archivePath(p.view, id), `${JSON.stringify({ asked, at: new Date().toISOString(), by: c.who.name })}\n`);
        } else if (what === "origin") {
          // The pull request's state, as the kit sees it now: kept beside the page, with when.
          const problem = originProblem(body);
          if (problem) return c.json(res, 422, { error: problem });
          const file = join(askDir(p.view, id), "origin.json");
          const had = readJson(file) ?? {};
          // Only the kit of whoever asked it says its pull request's state.
          if (had.by !== c.who.name) return c.json(res, 403, { error: "only the kit of whoever asked a page says its pull request" });
          const now = { ...had, pr: String(body.pr), prState: body.prState, checked: new Date().toISOString() };
          writeWhole(file, `${JSON.stringify(now)}\n`);
          // The same state again is only when it was looked at: the page says it, and no open inbox draws again.
          if (had.pr === now.pr && had.prState === now.prState) {
            const entry = pages.get(keyOf(key, id));
            if (entry) entry.origin = now;
            return c.json(res, 200, { ok: true });
          }
        } else if (what === "told") markTold(p.view, spec, untoldAsks(p.view, spec).filter((a) => (body?.asks ?? []).some((t) => t.question === a.question && t.n === a.n)));
        else if (what === "more") {
          if (!drawableBlocks(body?.blocks)) return c.json(res, 422, { error: `more is at most ${BLOCK_LIMITS.live} blocks the kit checked, as wf ask more sends them` });
          addMore(p.view, spec, String(body?.question ?? ""), { blocks: body.blocks, options: body?.options ?? [] });
        } else if (what === "reply") addReply(p.view, spec, String(body?.question ?? ""), body?.text);
        else {
          if (!spec.live) return c.json(res, 422, { error: `the page ${id} is not live` });
          const live = liveOf(body?.live);
          if (!live) return c.json(res, 422, { error: "a live status is a state, a step, progress, log lines, and blocks, as wf ask live sends it" });
          writeLive(p.view, id, live);
        }
        refresh(key, id);
        team.log(what, c.who.name, { project: key, page: id });
        return c.json(res, 200, { ok: true });
      } catch (err) {
        return c.json(res, 422, { error: err.message });
      }
    })],
    // --- working together: the shared answers as they are made, and who is where -----------------------
    [/^\/__ask\/([^/]+)\/events\/([^/]+)$/, (req, res, c, key, id) => {
      if (req.method !== "GET" || secretOf(req, cookie).bearer) return c.json(res, 403, { error: "a browser's page" });
      if (!c.pageOf(key, id, c)) return c.json(res, 404, { error: `no ask page ${id}` });
      if (!allowed(`s:${c.who.name}`, RATE.streams)) return c.json(res, 429, { error: "too many opens this minute; wait a little" });
      // The session, and the person's right to the page, are checked again as the stream goes: a revoke, a sign-out, or a page republished for others ends it.
      const still = () => {
        const who = gate(req);
        return Boolean(who && who.name === c.who.name && c.pageOf(key, id, { ...c, who }));
      };
      return collab.open(req, res, key, id, c.who, new URLSearchParams((req.url ?? "").split("?")[1] ?? "").get("conn") ?? "", still);
    }],
    [/^\/__ask\/([^/]+)\/answer\/([^/]+)$/, pageWrite((req, res, c, { project, spec }, body, conn) => c.json(res, 200, { ok: true, ...collab.answer(project.key, spec.id, withMore(project.view, spec), project.kinds, c.who, String(body?.question ?? ""), body?.value ?? null, conn) }), RATE.saves, "a")],
    [/^\/__ask\/([^/]+)\/presence\/([^/]+)$/, pageWrite((req, res, c, { project, spec }, body, conn) => {
      collab.presence(project.key, spec.id, c.who, conn, body?.question ?? null, body?.typing);
      return c.json(res, 200, { ok: true });
    }, RATE.presence, "p")],
    [/^\/__ask\/([^/]+)\/thread\/([^/]+)$/, pageWrite((req, res, c, { project, spec }, body) => c.json(res, 200, { ok: true, entry: collab.thread(project.key, spec.id, spec, c.who, String(body?.question ?? ""), body?.text) }))],
    [/^\/__ask\/([^/]+)\/assign\/([^/]+)$/, pageWrite((req, res, c, { project, spec }, body) => {
      collab.assign(project.key, spec.id, spec, c.who, String(body?.question ?? ""), body?.name ?? null, peopleOf(project.key, spec));
      return c.json(res, 200, { ok: true });
    })],
    [/^\/__ask\/([^/]+)\/done\/([^/]+)$/, pageWrite((req, res, c, { project, spec }, body) => {
      collab.done(project.key, spec.id, c.who, body?.done === true);
      return c.json(res, 200, { ok: true });
    })],
    // A page is drawn for the person who opens it, with the shared answers and what goes with them.
    [/^\/([^/_][^/]*)\/ask\/([^/]+)\/(?:index\.html)?$/, (req, res, c, key, id) => {
      if (req.method !== "GET" && req.method !== "HEAD") return c.json(res, 405, { error: "only GET here" });
      const found = c.pageOf(key, id, c);
      if (!found) return c.send(res, 404, "Not found\n", "text/plain; charset=utf-8");
      const { working, collab: together } = collab.state(key, id, found.spec);
      const askedBy = pages.get(keyOf(key, id))?.origin?.by ?? null;
      // A client sees who asked a page, not the team's repository, branch, commit, or pull request.
      const shown = c.who.client && found.spec.asker ? { ...found.spec, asker: { project: found.spec.asker.project ?? "" } } : found.spec;
      // The team's roles and names are for the Later picker, which is the team's: a client's page gets none, as an exported page does.
      const roles = c.who.client ? [] : pages.get(keyOf(key, id))?.roles ?? [];
      const chunks = c.who.client ? [] : pages.get(keyOf(key, id))?.chunks ?? [];
      // Where its questions left for later stand in the asker's log, which each question says.
      const laterState = pages.get(keyOf(key, id))?.laterState ?? null;
      const html = pageHtml({ spec: shown, kinds: found.project.kinds, key, team: roles, chunks, offline: false, previous: null, ...(laterState ? { laterState } : {}), working, collab: { me: { name: c.who.name, role: c.who.client ? "client" : c.who.role, client: c.who.client }, people: peopleFor(c.who, key, found.spec, together, askedBy), ...together }, origin: originFor(key, id, c.who.client) }, c.pageToken(key, id)).replace(SETTINGS_MARK, () => settingsScript(mySettings.read(c.who.name), { person: true }));
      return c.send(res, 200, req.method === "HEAD" ? "" : html, "text/html; charset=utf-8", PAGE_CSP);
    }],
  ];

  /**
   * A page removed by the kit of the person who first asked it, or an
   * admin's: never one an agent waits on, which would leave that agent
   * blocked on nothing. Only the page the kit judged, by its hash, so a copy
   * on one machine never removes a page published again since; one still
   * asked here only with force, as the kit's own --force. Its open streams
   * are closed and the removal is logged, as an archive is. A page already
   * gone is fine, so a removal can run again.
   */
  async function removeOne(req, res, c, p, id) {
    const k = keyOf(p.key, id);
    const page = pages.get(k);
    if (!page && !existsSync(askDir(p.view, id))) return c.json(res, 200, { ok: true, removed: false });
    const asker = page?.origin?.first ?? page?.origin?.by;
    if (!c.who.admin && asker !== c.who.name) return c.json(res, 403, { error: `only ${asker ?? "the person who asked it"} or an admin removes ${id}` });
    if (waitingSince(k)) return c.json(res, 409, { error: `an agent waits on ${id}; stop its wf ask wait first` });
    const q = new URLSearchParams((req.url ?? "").split("?")[1] ?? "");
    if (page && q.get("hash") !== page.spec.hash) return c.json(res, 409, { error: `${id} on the team server is not the page judged here: it was published again since; build it here again, or remove it from the machine that did` });
    const finished = page && (page.line.archived || page.line.state === "answered" || (page.line.state === "status" && (!page.line.live || ["done", "failed"].includes(page.line.live.state))));
    if (page && !finished && q.get("force") !== "1") return c.json(res, 409, { error: `${id} is still asked on the team server; remove it with --force` });
    // Out of memory first, so no answer, thread, or unsaved change writes into the folder while it goes.
    collab.forget(p.key, id, { removed: true });
    waits.delete(k);
    pages.delete(k);
    specs.delete(k);
    version += 1;
    try {
      await removeAskAsync(p.view, id);
    } catch (err) {
      // Part of it may be gone: the page is read again from what is left.
      refresh(p.key, id);
      log(`${k} was not removed: ${err.code ?? err.message}`);
      return c.json(res, 500, { error: `${id} was not removed (${err.code ?? "a file the server could not remove"}); run the command again` });
    }
    team.log("remove", c.who.name, { project: p.key, page: id });
    return c.json(res, 200, { ok: true, removed: true });
  }

  /** A page published by a member's kit (publish.mjs), then read into memory and logged. */
  function publish(res, c, p, id, body) {
    const done = publishPage(p, id, body, { who: c.who, before: pages.get(keyOf(p.key, id))?.spec, collab });
    if (done.error) return c.json(res, done.status, { error: done.error });
    refresh(p.key, id, { published: true });
    team.log("publish", c.who.name, { project: p.key, page: id, hash: done.hash });
    return c.json(res, 200, { ok: true, address: `${origin}/${p.key}/ask/${id}/` });
  }

  /**
   * What the agent's wait reads: the state, the answers, the asks not yet
   * told, and the replies. With `since`, the version the wait last read, an
   * unchanged page answers in a word; with `waiting=1`, the poll renews the
   * mark that says an agent waits.
   */
  function pageState(req, res, c, p, id) {
    const k = keyOf(p.key, id);
    const page = pages.get(k);
    if (!page) return c.json(res, 404, { error: `no page ${id} in ${p.key} on this server; run npx wf ask page, which publishes it` });
    const q = new URLSearchParams((req.url ?? "").split("?")[1] ?? "");
    if (q.get("waiting") === "1" && waits.has(k)) waits.get(k).seen = Date.now();
    if (q.get("since") === String(page.version)) return c.json(res, 200, { unchanged: true, version: page.version });
    const { state, open, answers } = askState(p.view, id, page.spec);
    // With spec=1, a member's kit gets the page's questions too, as the page draws them for that member, so it can say an answer in words and send the page again; a client's never.
    const withSpec = q.get("spec") === "1" && c.who && !c.who.client ? { spec: page.spec } : {};
    return c.json(res, 200, { version: page.version, hash: page.spec.hash, state, open, answers, untold: untoldAsks(p.view, page.spec), more: moreOf(p.view, id), replies: readReplies(p.view, id), ...(page.line.archived ? { archived: true } : {}), ...withSpec });
  }

  /** The inbox, from memory: the pages the person sees, each saying whether it waits on them. */
  function inboxOf(c) {
    const items = [];
    const now = Date.now();
    for (const [k, page] of pages) {
      const key = k.split("/")[0];
      const p = projects.get(key);
      if (!p || !maySee(c.who, key, page.spec)) continue;
      const { last, ...line } = page.line;
      if (line.state === "answered" && now - last > ANSWERED_DAYS * 86_400_000) continue;
      const waiting = line.state === "waiting" || line.state === "partial" ? waitingSince(k) : null;
      const { assigned, sentBy, sentAt } = collab.brief(key, line.id);
      // A client's line says who asked it, not the team's branch, pull request, or whose agent waits.
      const { origin: work, asker: from, ...plain } = line;
      const told = c.who.client ? { ...plain, asker: from ? { project: from.project ?? "" } : null } : { ...line, ...(waiting && waits.get(k)?.by ? { waitingBy: waits.get(k).by } : {}) };
      items.push({ key, project: p.name, ...told, waitingSince: waiting, mine: line.askedBy === c.who.name, forYou: waitsOn(c.who, page.spec) || assigned.includes(c.who.name), ...(sentBy ? { sentBy, sentAt } : {}), href: `/${key}/ask/${line.id}/` });
    }
    const rank = { waiting: 0, partial: 1, status: 2, answered: 3 };
    return items.sort((a, b) => rank[a.state] - rank[b.state] || b.asked.localeCompare(a.asked));
  }

  return serve({
    resolve: (key) => projects.get(key) ?? null,
    list: () => [],
    check: checkAnswers,
    stateOf: askState,
    liveOf: readLive,
    repliesOf: readReplies,
    moreOf,
    askMore: (view, spec, ask) => addAsk(view, spec, ask),
    specOf: withMore,
    historyOf: (view, spec) => rounds(view, spec.id).map((r) => ({ at: r.at, hash: r.hash, same: r.hash === spec.hash, markdown: answersMarkdown(r.spec, r.answers) })),
    onAnswers: keepRound,
    // Send takes the page's shared answers, whoever sends it, with who gave each and who sent them.
    answersOf: (view, spec, sent, c, projectKinds) => {
      const key = [...projects.values()].find((p) => p.view === view)?.key;
      // What the Send carries that differs is saved as the sender's first, so an answer not saved yet is not lost.
      const working = collab.adopt(key, spec.id, spec, projectKinds, c.who, sent.answers);
      const again = checkAnswers(spec, { id: spec.id, hash: spec.hash, submitted: sent.submitted, answers: working.answers }, projectKinds).answers ?? sent;
      team.log("answers", c.who.name, { project: key, page: spec.id });
      return { ...again, by: Object.fromEntries(Object.keys(again.answers).map((q) => [q, working.by[q]]).filter(([, n]) => n)), sent: collab.sent(key, spec.id, c.who) };
    },
    readPage: (project, id) => pages.get(keyOf(project.key, id))?.spec ?? null,
    inboxOf,
    limit: (c) => !c.who || allowed(`w:${c.who.name}`, RATE.writes),
    onChange: (project, id) => refresh(project.key, id),
    // Each person's own settings, kept for them on this server, so they follow them to any browser.
    settings: { read: (c) => mySettings.read(c?.who?.name), write: (changed, c) => mySettings.write(c?.who?.name, changed), person: true },
    mayArchive: (c) => Boolean(c.who && !c.who.client),
    // Each archive and restore goes to the team's log, as SECURITY.md says.
    onArchive: (c, project, id, archived) => team.log(archived ? "archive" : "restore", c.who?.name ?? "", { project: project.key, page: id }),
    port,
    host,
    origin,
    gate,
    may,
    extra,
    forYou: waitsOn,
    // A cookie that names no session, such as a browser's from before v1.22, when it was the kit's token, is cleared.
    signIn: { html: SIGN_IN_PAGE, csp: PAGES_CSP, cookie: `${cookie}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureCookie ? "; Secure" : ""}` },
    log,
  }).then((served) => ({ ...served, close: () => { collab.flush(); return served.close(); } }));
}

/** A live status as wf ask live sends it, kept to its limits, or null. */
function liveOf(raw) {
  if (!raw || typeof raw !== "object" || !LIVE_STATES.includes(raw.state)) return null;
  const progress = Array.isArray(raw.progress) && raw.progress.length === 2 && raw.progress.every(Number.isInteger) ? raw.progress : null;
  const blocks = raw.blocks == null ? [] : raw.blocks;
  if (!drawableBlocks(blocks)) return null;
  const log = (Array.isArray(raw.log) ? raw.log : []).map((l) => String(l).slice(0, LIVE_LIMITS.line)).slice(-LIVE_LIMITS.log);
  return { state: raw.state, step: String(raw.step ?? "").slice(0, LIVE_LIMITS.step), progress, log, blocks, at: new Date().toISOString() };
}

const readJson = (file) => {
  try {
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
  } catch {
    return null;
  }
};

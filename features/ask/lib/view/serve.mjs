// `wf view serve`: the ask-pages server, one for the machine. It
// serves each registered project's .cache/view at /<key>/ and takes its ask
// pages' answers.
//
//   GET  /                               the inbox: every ask, from every project and session
//   GET  /__hub                          who is serving, so a second start reuses this one
//   GET  /__hub/inbox[?archived=all]     the inbox as JSON, without the asks a person archived; with all, those too, apart
//   POST /__hub/archive                  archive an ask, or take it back, or several answered ones at once, from the inbox with its token
//   GET  /__hub/theme[?id=<palette>]     the Claude Desktop theme on this machine (its active one, or a palette), or { ok: false }
//   GET  /__hub/themes                   the palettes Claude Desktop offers, and its active one
//   GET  /<key>/<path>                   a file under that project's .cache/view; a folder serves its index.html
//   GET  /__ask/<key>/version/<id>       the hash of the page now, so an old tab can say it is old
//   GET  /__ask/<key>/live/<id>          a live page's status and the agent's replies, which the page polls
//   GET  /__ask/<key>/history/<id>       every round of answers sent to the page, as Markdown
//   POST /__ask/<key>/answers/<id>       the answers, checked against the page's spec
//   POST /__ask/<key>/more/<id>          the person's ask for more on a question or the page, for the agent's wait
//   GET  /__hub/settings                 the ask pages' kept settings: the look, notifications, the inbox's filters
//   POST /__hub/settings                 keep them, from a page with its token
//   POST /__hub/notify                   a desktop notification, from a page with its token
//   POST /__hub/stop                     stop, with the token from the state folder
//
// Only this machine reaches it: it listens on 127.0.0.1, answers only a Host
// of 127.0.0.1 or localhost at its port, so a page on another name cannot
// reach it through DNS. Writes need a token: each ask page gets its own,
// derived from the server's secret and the page's key and id, so a page can
// answer only itself. Every other file is served sandboxed, so a script in a
// picture or a sheet runs in no origin and can read no page's token. Answers
// go only to <project>/.cache/view/answers/<id>.json, for a page whose spec is
// there, written for this user alone.
//
// Its parts, in serve/: files.mjs, the files a project's view serves;
// writes.mjs, a page's answers, asks, notifications, and settings;
// archive.mjs, the inbox's archive; inbox-list.mjs, the inbox's list.

import { randomBytes } from "node:crypto";
import { createServer } from "node:http";

import { inboxHtml } from "./inbox.mjs";
import { pageToken as signPage } from "./waiting.mjs";
import { ID, readSpec } from "../life/store.mjs";
import { settingsScript } from "./settings.mjs";
import { archiveRoute } from "./serve/archive.mjs";
import { KEY, PAGE_CSP, staticFiles } from "./serve/files.mjs";
import { inbox, inboxFor } from "./serve/inbox-list.mjs";
import { pageWrites } from "./serve/writes.mjs";

export { ANSWERS_MARK, answersTag, PAGE_CSP, servedFile, TOKEN_MARK } from "./serve/files.mjs";
export { ANSWERED_DAYS, inbox, inboxFor } from "./serve/inbox-list.mjs";

export const HUB_NAME = "freeorbit-workflow";
/** What a team server shows someone not signed in. */
const SIGN_IN = "<!doctype html><meta charset=utf-8><meta name=viewport content=\"width=device-width\"><title>Sign in</title><body style=\"font:16px system-ui;max-width:36em;margin:15vh auto;padding:0 16px\"><h1>Sign in first</h1><p>Open the invite link you were sent. Each link works once, on one browser; for another, ask for a new one.</p>";

/**
 * Start the server; resolves with `{ server, port, token, close }`, where
 * `token` stops it and is the secret each page's token comes from.
 * - `resolve(key)` gives a project's `{ view, kinds, error }` or null, and `list()` every project as `{ key, name, view }`; the hub reads them from the registry on each request.
 * - `check(spec, raw, kinds)` checks answers, `stateOf(view, id, spec)` says how far a page is answered.
 * - `refuses(project, spec, answers)` gives why the config would not take a settings page's answers, as `{ problems, stale }`, `stale` for a page the config moved on from.
 * - `theme(id)` and `themes()` read Claude Desktop's.
 * - `liveOf(view, id)` gives a live page's status, `repliesOf(view, id)` the agent's replies,
 *   `historyOf(view, spec)` the rounds sent, and `onAnswers(view, spec, answers)` keeps each send.
 * - `moreOf(view, id)` gives the asks for more and the agent's replies, `askMore(view, spec, ask)` keeps an ask
 *   (none: asking for more is refused), and `specOf(view, spec)` the spec with the options the agent added since.
 * - A team server (features/team/lib/server.mjs) adds: `host` to listen on, `origin`, its public address, as the
 *   one Host and Origin it answers; `gate(req)`, who signs in, or null, which every route but an `open`
 *   one of `extra` needs; `may(who, key, spec)`, whether they see a page; `extra` routes, tried first;
 *   `answersOf(view, spec, answers, c)`, the answers as kept, such as merged with others' by person; and
 *   `forYou(who, spec)`, whether a page in the inbox waits on the person signed in; `readPage(project, id)`,
 *   a page's spec, such as from memory; `inboxOf(c)`, the inbox's items, in place of a scan; `limit(c)`,
 *   whether a person may write once more this minute; `onChange(project, id)`, told after each write
 *   to a page; `mayArchive(c)`, whether the person may archive an ask for everyone; `onArchive(c, project, id, archived)`, after each archive or restore, for a log; and `signIn`, the
 *   `{ html, csp }` of the page shown in place of one asked for while signed out.
 * - `kit`, the folder of the kit the server runs from, which /__hub says, so a start can tell when it is gone.
 */
export function serve({ resolve: find, list, check, refuses = () => ({ problems: [] }), stateOf, liveOf = () => null, repliesOf = () => ({}), moreOf = () => ({ asks: {}, replies: {}, told: {} }), askMore = null, specOf = (view, spec) => spec, historyOf = () => [], onAnswers = () => {}, port, log = console.log, token = randomBytes(24).toString("hex"), version = "", onStop = () => {}, idleMs = 0, theme = () => null, themes = () => null, desktop = null, settings = { read: () => ({}), write: (changed) => changed }, host = "127.0.0.1", origin = "", gate = null, may = () => true, extra = [], answersOf = (view, spec, answers) => answers, forYou = null, readPage = (project, id) => readSpec(project.view, id), inboxOf = null, limit = () => true, onChange = () => {}, mayArchive = () => true, onArchive = () => {}, signIn = null, kit = "" }) {
  const pageToken = (key, id) => signPage(token, key, id);
  const team = origin ? new URL(origin) : null;
  const hosts = (at) => (team ? new Set([team.host]) : new Set([`127.0.0.1:${at}`, `localhost:${at}`]));
  let idle = null;
  const touch = () => {
    if (!idleMs) return;
    clearTimeout(idle);
    idle = setTimeout(() => { log("ask-pages: idle, stopping"); onStop(); }, idleMs);
    idle.unref?.();
  };
  touch();

  function send(res, status, body, type = "application/json; charset=utf-8", csp = "") {
    res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", ...(csp ? { "Content-Security-Policy": csp } : {}) });
    res.end(body);
  }
  const json = (res, status, value) => send(res, status, `${JSON.stringify(value)}\n`);

  /**
   * A registered project's ask page, as { project, spec }, or null: the one
   * lookup every route makes (TA-11). On a team server, a page the person
   * may not see is not there for them, so its name says nothing either.
   */
  const pageOf = (key, id, c = null) => {
    const project = KEY.test(key) ? find(key) : null;
    const spec = project && ID.test(String(id)) ? readPage(project, id) : null;
    return spec && (!gate || (c?.who && may(c.who, key, spec))) ? { project, spec } : null;
  };

  /**
   * A request's JSON body, at most `max` bytes. Resolves to it, or to
   * undefined when there is nothing for the caller to do: the body is too
   * long, answered `big`; does not parse, answered `notJson`; or the client
   * left before its end. One too long is read to its end, not kept, and then
   * answered: a connection closed while the client still sends loses the
   * reply, and one closed after it breaks the next request sent on it.
   */
  const jsonBody = (req, res, max, big, notJson) =>
    new Promise((resolve) => {
      let chunks = [];
      let size = 0;
      req.on("data", (chunk) => {
        size += chunk.length;
        if (size <= max) chunks.push(chunk);
        else {
          chunks = [];
          resolve(undefined);
        }
      });
      req.on("end", () => {
        if (size > max) return json(res, 413, { error: big });
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          json(res, 400, { error: notJson });
          resolve(undefined);
        }
      });
      // A client that leaves midway sends no end, and a caller may hold a lock while it waits, as a publish does.
      req.on("close", () => resolve(undefined));
    });
  const query = (req) => new URLSearchParams((req.url ?? "").split("?")[1] ?? "");

  // The routes' parts, each given what it uses of the options and the helpers above.
  const parts = { find, list, check, refuses, stateOf, specOf, askMore, answersOf, onAnswers, onChange, limit, desktop, settings, gate, may, mayArchive, onArchive, log, send, json, jsonBody, pageOf, pageToken };
  const { takeAnswers, takeAsk, takeNotify, takeSettings } = pageWrites(parts);
  const takeArchive = archiveRoute(parts);
  const serveStatic = staticFiles(parts);

  const routes = [
    ...extra,
    [/^\/__hub$/, (req, res, c) => json(res, 200, { hub: HUB_NAME, version, pid: process.pid, port: c.at, notify: Boolean(desktop), ...(kit ? { kit } : {}) }), { open: !gate }],
    [/^\/__hub\/notify$/, takeNotify],
    [/^\/__hub\/settings$/, takeSettings],
    [/^\/__hub\/inbox$/, (req, res, c) => {
      const limit = Number(new URL(req.url, "http://x").searchParams.get("limit")) || 0;
      // An archived ask an agent has since started waiting on is shown, so what blocks the agent is never hidden.
      // On a team server, only the pages the person sees, each saying whether it waits on them.
      const all = inboxOf ? inboxOf(c) : inbox(list(c), stateOf, liveOf).flatMap((i) => {
        if (!gate) return [i];
        const spec = readSpec(find(i.key)?.view ?? "", i.id);
        return spec && may(c.who, i.key, spec) ? [{ ...i, ...(forYou ? { forYou: forYou(c.who, spec) } : {}) }] : [];
      });
      const shelved = (i) => i.archived && !i.waitingSince;
      const items = inboxFor(all.filter((i) => !shelved(i)), Math.min(limit, 500));
      // One scan gives both lists, so the inbox showing the archived asks reads every page once.
      return json(res, 200, query(req).get("archived") === "all" ? { items, archived: all.filter(shelved) } : { items });
    }],
    [/^\/__hub\/archive$/, takeArchive],
    [/^\/__hub\/theme$/, (req, res) => {
      const id = query(req).get("id") ?? "";
      const desktop = /^[a-z0-9-]{0,61}$/.test(id) ? theme(id) : null;
      return json(res, 200, desktop ? { ok: true, ...desktop } : { ok: false });
    }],
    [/^\/__hub\/themes$/, (req, res) => {
      const all = themes();
      return json(res, 200, all ? { ok: true, ...all } : { ok: false });
    }],
    [/^\/__hub\/stop$/, (req, res, c) => {
      if (req.method !== "POST" || !c.ownOrigin || req.headers["x-wf-token"] !== token) return json(res, 403, { error: "stop needs the server's token" });
      json(res, 200, { ok: true });
      return setImmediate(onStop);
    }],
    [/^\/(index\.html)?$/, (req, res, c) => send(res, 200, inboxHtml(pageToken("__hub", "inbox"), settingsScript(settings.read(c), { person: settings.person === true })), "text/html; charset=utf-8", PAGE_CSP)],
    [/^\/__ask\/([^/]+)\/version\/([^/]+)$/, (req, res, c, key, id) => {
      const found = req.method === "GET" ? pageOf(key, id, c) : null;
      return found ? json(res, 200, { hash: found.spec.hash }) : json(res, 404, { error: "no such page" });
    }],
    [/^\/__ask\/([^/]+)\/live\/([^/]+)$/, (req, res, c, key, id) => {
      const found = req.method === "GET" ? pageOf(key, id, c) : null;
      if (!found) return json(res, 404, { error: "no such page" });
      const { project, spec } = found;
      return json(res, 200, { live: spec.live ? liveOf(project.view, id) : null, replies: spec.off?.includes("replies") ? {} : repliesOf(project.view, id), more: spec.off?.includes("more") ? { asks: {}, replies: {}, told: {} } : moreOf(project.view, id) });
    }],
    [/^\/__ask\/([^/]+)\/history\/([^/]+)$/, (req, res, c, key, id) => {
      const found = req.method === "GET" ? pageOf(key, id, c) : null;
      if (!found) return json(res, 404, { error: "no such page" });
      return json(res, 200, { rounds: found.spec.off?.includes("history") ? [] : historyOf(found.project.view, found.spec) });
    }],
    [/^\/__ask\/([^/]+)\/answers\/([^/]+)$/, takeAnswers],
    [/^\/__ask\/([^/]+)\/more\/([^/]+)$/, takeAsk],
    [/^\/([^/]+)(\/.*)?$/, serveStatic],
  ];

  const server = createServer((req, res) => {
    touch();
    const at = server.address().port;
    try {
      const url = (req.url ?? "/").split("?")[0];
      // A team server's host probes its replica by the replica's own address, so its health route answers any Host:
      // a GET or HEAD, which says only that it is up. Every other request keeps to the one address.
      if (team && url === "/__team/health" && (req.method === "GET" || req.method === "HEAD")) return json(res, 200, { ok: true });
      if (!hosts(at).has(req.headers.host ?? "")) return json(res, 403, { error: team ? `this server answers only ${team.host}` : "this server answers only 127.0.0.1 and localhost" });
      const from = req.headers.origin;
      // On a team server a browser's write names the server's own Origin, and a request with none is not from its pages; the kit's
      // own calls there carry its token on routes that read no Origin. On this machine, the kit's own calls, such as stop, send none.
      const c = { at, ownOrigin: team ? from === team.origin : !from || hosts(at).has(from.replace(/^http:\/\//, "")), who: gate ? gate(req) : null, send, json, jsonBody, pageOf, pageToken };
      for (const [pattern, handle, opts] of routes) {
        const m = url.match(pattern);
        if (!m) continue;
        // On a team server every route needs someone signed in, but the ones open to all: the invite link's.
        if (gate && !c.who && !opts?.open) {
          if (signIn?.cookie && req.headers.cookie) res.setHeader("Set-Cookie", signIn.cookie);
          return url.startsWith("/__") ? json(res, 401, { error: "sign in first: your name and password, or your invite link" }) : send(res, 401, signIn?.html ?? SIGN_IN, "text/html; charset=utf-8", signIn?.csp ?? PAGE_CSP);
        }
        // A route that fails after it awaited still answers, so no request hangs.
        void Promise.resolve(handle(req, res, c, ...m.slice(1))).catch((err) => {
          log(`ask-pages: ${req.method} ${req.url} failed: ${err.message}`);
          if (!res.headersSent) json(res, 500, { error: err.message });
          else res.end();
        });
        return;
      }
      return send(res, 404, "Not found\n", "text/plain; charset=utf-8");
    } catch (err) {
      // One project's broken file never stops the server for every other.
      log(`ask-pages: ${req.method} ${req.url} failed: ${err.message}`);
      if (!res.headersSent) json(res, 500, { error: err.message });
      else res.end();
    }
  });
  return new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(port, host, () => {
      const at = server.address().port;
      log(team ? `ask-pages: the team server, at ${team.origin}/, listening on ${host}:${at}` : `ask-pages: serving every registered project at http://127.0.0.1:${at}/`);
      done({ server, port: at, token, pageToken, close: () => new Promise((end) => { clearTimeout(idle); server.close(end); server.closeAllConnections(); }) });
    });
  });
}

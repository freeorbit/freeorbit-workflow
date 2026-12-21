// The team server's routes for working on a page together: the shared
// answers as they are made, who is where, threads, assignments, done, and
// the page itself, drawn for the person who opens it with all of that. Each
// write comes from the server's own page, with the page's token
// (auth.mjs's pageWrite).

import { pageHtml } from "../../../ask/lib/page.mjs";
import { withMore } from "../../../ask/lib/more.mjs";
import { PAGE_CSP } from "../../../ask/lib/view/serve.mjs";
import { SETTINGS_MARK, settingsScript } from "../../../ask/lib/view/settings.mjs";
import { maySee } from "../store.mjs";
import { RATE, secretOf } from "./auth.mjs";

/**
 * The routes, as serve()'s `extra` takes them, on the pages of `cache`
 * (cache.mjs), shared through `collab` (collab.mjs), each drawn with the
 * person's settings from `mySettings` (settings.mjs).
 */
export function togetherRoutes({ team, auth, cache, collab, mySettings }) {
  const { allowed, cookie, pageWrite } = auth;
  const { keyOf, pages } = cache;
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
  return [
    // --- working together: the shared answers as they are made, and who is where -----------------------
    [/^\/__ask\/([^/]+)\/events\/([^/]+)$/, (req, res, c, key, id) => {
      if (req.method !== "GET" || secretOf(req, cookie).bearer) return c.json(res, 403, { error: "a browser's page" });
      if (!c.pageOf(key, id, c)) return c.json(res, 404, { error: `no ask page ${id}` });
      if (!allowed(`s:${c.who.name}`, RATE.streams)) return c.json(res, 429, { error: "too many opens this minute; wait a little" });
      // The session, and the person's right to the page, are checked again as the stream goes: a revoke, a sign-out, or a page republished for others ends it.
      const still = () => {
        const who = auth.gate(req);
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
}


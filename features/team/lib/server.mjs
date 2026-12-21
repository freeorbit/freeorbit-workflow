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
// then reads no file, which matters on a network share; a page's live poll
// stats its status and replies, and reads one only when it changed.
//
// Its parts, in server/: cache.mjs, the projects and pages in memory;
// auth.mjs, who a request is and the wrappers each route checks its caller
// with; account.mjs, admin.mjs, api.mjs, and together.mjs, the routes;
// forms.mjs, its own small pages; settings.mjs, each member's settings.

import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { answersMarkdown, askState, checkAnswers } from "../../ask/lib/life/answers.mjs";
import { keepRound, liveNow, repliesNow, rounds } from "../../ask/lib/life/live.mjs";
import { addAsk, moreOf, withMore } from "../../ask/lib/life/more.mjs";
import { serve } from "../../ask/lib/view/serve.mjs";
import { inProject, maySee, openTeam, waitsOn } from "./store.mjs";
import { openCollab } from "./collab.mjs";
import { accountRoutes } from "./server/account.mjs";
import { adminRoutes } from "./server/admin.mjs";
import { apiRoutes } from "./server/api.mjs";
import { cookieName, RATE, teamAuth } from "./server/auth.mjs";
import { pageCache } from "./server/cache.mjs";
import { PAGES_CSP, SIGN_IN_PAGE } from "./server/forms.mjs";
import { memberSettings } from "./server/settings.mjs";
import { togetherRoutes } from "./server/together.mjs";

// What the team's tests read of the parts, by the name it had here.
export { cookieName, limiter } from "./server/auth.mjs";
export { memberSettings } from "./server/settings.mjs";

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
  const cache = pageCache(projectsDir, log);
  const { projects, pages, keyOf, refresh } = cache;
  const auth = teamAuth({ team, cookie, secureCookie });
  const { allowed, gate } = auth;
  const may = (who, key, spec) => (spec ? maySee(who, key, spec) : inProject(who, key));
  const collab = openCollab(cache.viewOf);
  const parts = { team, auth, cache, collab, origin, log, mySettings };
  // In this order: the account's routes, the admin's, the kit's, then working together and the page.
  const extra = [...accountRoutes(parts), ...adminRoutes(parts), ...apiRoutes(parts), ...togetherRoutes(parts)];

  return serve({
    resolve: (key) => projects.get(key) ?? null,
    list: () => [],
    check: checkAnswers,
    stateOf: askState,
    // A page's poll reads its status and replies only when they changed.
    liveOf: liveNow,
    repliesOf: repliesNow,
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
    inboxOf: (c) => cache.inboxOf(c.who, collab.brief),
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
    signIn: { html: SIGN_IN_PAGE, csp: PAGES_CSP, cookie: auth.clearCookie },
    log,
  }).then((served) => ({ ...served, close: () => { collab.flush(); return served.close(); } }));
}

// The team server's account routes: joining with an invite link, signing
// in and out, a new kit token, and who is signed in. Join and sign-in are
// open to all, and held to a count of tries from each address and for each
// name; the rest need a browser signed in, but /__team/me, the kit's too.

import { accountPage, JOIN_PAGE, PAGES_CSP, SIGN_IN_PAGE } from "./forms.mjs";
import { RATE, secretOf } from "./auth.mjs";

/** The account routes, as serve()'s `extra` takes them, of `team` (store.mjs) behind `auth` (auth.mjs). */
export function accountRoutes({ team, auth }) {
  const { browser, callerOf, clearCookie, cookie, setSession, tries } = auth;
  return [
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
      res.setHeader("Set-Cookie", clearCookie);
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
  ];
}

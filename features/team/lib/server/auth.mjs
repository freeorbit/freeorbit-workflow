// Who a team server's request is, and what each kind of caller may do: the
// kit with its bearer token, a browser with its session cookie, an admin.
// Each wrapper checks its caller before the route runs, and holds each
// person's writes, and everyone's sign-in tries, to a count a minute.

import { TEAM_LIMITS } from "../store.mjs";

// Writes a person may make a minute, and invite codes a caller may try a minute; where they are on a page, more often.
export const RATE = { presence: 300, saves: 240, streams: 30, writes: 120, joins: 10, nameAll: 60 };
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

/**
 * The sign-in checks and route wrappers of a team server whose records are
 * `team` (store.mjs), whose cookie is `cookie`, set `Secure` when
 * `secureCookie`.
 */
export function teamAuth({ team, cookie, secureCookie }) {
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
  // The kit's own routes take its bearer token, never the browser's cookie.
  const kit = (handle) => async (req, res, c, ...rest) => {
    if (!secretOf(req, cookie).bearer) return c.json(res, 401, { error: "the kit signs in with its token, as Authorization: Bearer" });
    if (req.method !== "GET" && !allowed(`w:${c.who.name}`, RATE.writes)) return c.json(res, 429, { error: "too many changes this minute; wait a little" });
    // A DELETE carries no body; like every write here it needs the kit's token, and a browser never sends one cross-site without asking first.
    if (req.method !== "GET" && req.method !== "DELETE" && !String(req.headers["content-type"] ?? "").startsWith("application/json")) return c.json(res, 415, { error: "the kit sends application/json" });
    return handle(req, res, c, ...rest);
  };
  const adminOnly = (handle) => kit((req, res, c, ...rest) => (c.who.admin ? handle(req, res, c, ...rest) : c.json(res, 403, { error: "only an admin does that" })));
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
  // The cookie that ends a browser's session: an empty one, out of date at once.
  const clearCookie = `${cookie}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureCookie ? "; Secure" : ""}`;
  return { cookie, clearCookie, allowed, tries, gate, setSession, callerOf, browser, kit, adminOnly, pageWrite };
}

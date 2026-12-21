// The team server's browser sessions, team/sessions.json: one for each
// browser signed in, kept as its secret's hash, with whose it is and when it
// ends. Made at a sign-in, looked up on every request a browser makes.

import { fresh, hash, same } from "./records.mjs";

const FILE = ["sessions.json", "sessions"];

/**
 * The sessions in `records` (records.mjs). `limits` holds sessionDays and
 * sessions, a person's most at once; `current(m)` says whether a member may
 * sign in now, and `shown(m)` gives a member without their secrets.
 */
export function teamSessions(records, { now, log, limits, current, shown }) {
  const live = () => records.read(...FILE).filter((x) => Date.parse(x.expires) > now());
  return {
    /** A new session for a member: a browser's cookie, for limits.sessionDays, or until the member's end. */
    create(m) {
      const secret = fresh();
      const end = Math.min(now() + limits.sessionDays * 86_400_000, m.expires ? Date.parse(m.expires) : Infinity);
      const mine = live();
      // A person's oldest sessions go past the limit, so a lost browser does not stay signed in for ever.
      const theirs = mine.filter((x) => x.name === m.name);
      const drop = new Set(theirs.slice(0, Math.max(0, theirs.length - limits.sessions + 1)));
      records.write(...FILE, [...mine.filter((x) => !drop.has(x)), { secret: hash(secret), name: m.name, created: new Date(now()).toISOString(), expires: new Date(end).toISOString() }]);
      return secret;
    },

    /** Who a browser's session signs in, or null: its secret hashed once, and found by that hash. */
    session(secret) {
      if (typeof secret !== "string" || secret.length < 32 || secret.length > 200) return null;
      const h = hash(secret);
      const s = records.find(...FILE, "secret", h);
      if (!s || !same(s.secret, h) || Date.parse(s.expires) <= now()) return null;
      const m = records.find("members.json", "members", "name", s.name);
      return current(m) ? shown(structuredClone(m)) : null;
    },

    /** Sign a browser out: its session ends, the others stay. */
    logout(secret) {
      const h = hash(String(secret));
      const all = records.read(...FILE);
      const s = all.find((x) => same(x.secret, h));
      records.write(...FILE, all.filter((x) => x !== s && Date.parse(x.expires) > now()));
      if (s) log("sign-out", s.name);
    },

    /** Sign every browser of a person's out. */
    logoutAll(name) {
      records.write(...FILE, records.read(...FILE).filter((x) => x.name !== name && Date.parse(x.expires) > now()));
      log("sign-out everywhere", name);
    },

    /** End a person's sessions, unlogged: a new password, or a revoke, which logs itself. */
    endAll(name) {
      records.write(...FILE, records.read(...FILE).filter((x) => x.name !== name));
    },
  };
}

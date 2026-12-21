// The team server's admin routes, each from an admin's kit with its token:
// the members, an invite link for a person, and a revoke.

/** The admin routes, as serve()'s `extra` takes them; an invite's link starts with `origin`. */
export function adminRoutes({ team, auth, origin }) {
  const { adminOnly } = auth;
  return [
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
  ];
}

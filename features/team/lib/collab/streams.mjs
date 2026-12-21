// The open event streams of a team server's pages (Server-Sent Events): one
// for each open page, and who is on it, where, and typing. A change is told
// to every stream of its page but the connection it came from; a stream
// whose person may no longer see the page, or that stopped reading, closes.
// The server runs as one process, so the streams are kept here.

const CONN = /^[A-Za-z0-9_-]{1,40}$/;

/**
 * The streams, held to `limits` (COLLAB_LIMITS, collab.mjs). `stateOf(key,
 * id)` gives a page's `{ working, collab }`, which a stream is told first.
 */
export function collabStreams(limits, stateOf) {
  const streams = new Map(); // key/id → Map(conn → { res, who, question, typing, seen, still, checked })
  const k = (key, id) => `${key}/${id}`;

  /** Close one stream. */
  function drop(key, id, conn) {
    const page = streams.get(k(key, id));
    const s = page?.get(conn);
    if (!s) return;
    page.delete(conn);
    if (!page.size) streams.delete(k(key, id));
    try {
      s.res.end();
    } catch {
      // Closed already.
    }
  }
  /**
   * Send an event to a page's open streams, but the connection it came from.
   * A stream whose session has ended, or whose person may no longer see the
   * page, is closed instead, as is one that has stopped reading.
   */
  function tell(key, id, type, data, except = "") {
    const page = streams.get(k(key, id));
    if (!page) return;
    const line = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
    const now = Date.now();
    let gone = false;
    for (const [conn, s] of [...page]) {
      if (conn === except) continue;
      if (now - s.checked > limits.recheckMs) {
        s.checked = now;
        if (!s.still()) { drop(key, id, conn); gone = true; continue; }
      }
      if (s.res.writableLength > limits.backlog) { drop(key, id, conn); gone = true; continue; }
      try {
        s.res.write(line);
      } catch {
        // A stream that cannot take it is closed by its own close event.
      }
    }
    if (gone) tellPeople(key, id);
  }
  /** Who is on a page: each person once, where they last were, and whether they type. */
  function people(key, id) {
    const seen = new Map();
    for (const s of (streams.get(k(key, id)) ?? new Map()).values()) {
      const was = seen.get(s.who.name);
      if (!was || s.seen > was.seen) seen.set(s.who.name, { name: s.who.name, role: s.who.client ? "client" : s.who.role, question: s.question, typing: s.typing, seen: s.seen });
    }
    return [...seen.values()].map(({ seen: _, ...p }) => p).sort((a, b) => a.name.localeCompare(b.name));
  }
  const tellPeople = (key, id) => tell(key, id, "presence", { people: people(key, id) });

  /**
   * Open a page's event stream for a person: tells them the page's state
   * at once, then each change; a comment every 20 s keeps proxies from
   * closing it. `still()` says whether their session and their right to the
   * page hold yet, checked again as events go. `extra` goes with the first
   * event. Closing it takes the person off the page.
   */
  function open(req, res, key, id, who, conn, still = () => true, extra = {}) {
    if (!CONN.test(String(conn))) conn = Math.random().toString(36).slice(2, 12);
    const page = streams.get(k(key, id)) ?? new Map();
    const mine = (p) => [...p.values()].filter((s) => s.who.name === who.name).length;
    const theirsAll = [...streams.values()].reduce((n, p) => n + mine(p), 0);
    if (!page.has(conn) && (page.size >= limits.conns || mine(page) >= limits.connsPerson || theirsAll >= limits.connsPersonAll)) {
      return res.writeHead(503, { "Content-Type": "text/plain" }).end("too many open pages; close one\n");
    }
    if (page.has(conn)) drop(key, id, conn);
    if (!streams.has(k(key, id))) streams.set(k(key, id), page);
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", Connection: "keep-alive", "X-Accel-Buffering": "no", "X-Content-Type-Options": "nosniff" });
    const entry = { res, who, question: null, typing: false, seen: Date.now(), still, checked: Date.now() };
    streams.get(k(key, id)).set(conn, entry);
    const { working, collab } = stateOf(key, id);
    res.write(`event: hello\ndata: ${JSON.stringify({ working, collab, people: people(key, id), conn, ...extra })}\n\n`);
    tellPeople(key, id);
    const beat = setInterval(() => { try { res.write(": ping\n\n"); } catch { /* closed */ } }, 20_000);
    beat.unref?.();
    req.on("close", () => {
      clearInterval(beat);
      const now = streams.get(k(key, id));
      // A stream opened again with the same connection is not this one.
      if (now?.get(conn) !== entry) return;
      now.delete(conn);
      if (!now.size) streams.delete(k(key, id));
      tellPeople(key, id);
    });
  }

  /** Where a person is on the page, and whether they type, from their open stream's connection. Told only when it changes. */
  function presence(key, id, who, conn, question, typing) {
    const s = streams.get(k(key, id))?.get(conn);
    if (!s || s.who.name !== who.name) throw new Error("open the page first");
    const where = question == null ? null : String(question).slice(0, 64);
    const changed = s.question !== where || s.typing !== Boolean(typing);
    s.question = where;
    s.typing = Boolean(typing);
    s.seen = Date.now();
    if (changed) tellPeople(key, id);
  }

  /** Close every stream of a page. */
  function closeAll(key, id) {
    for (const conn of [...(streams.get(k(key, id))?.keys() ?? [])]) drop(key, id, conn);
  }

  return { tell, people, open, presence, closeAll, isOpen: (at) => streams.has(at) };
}

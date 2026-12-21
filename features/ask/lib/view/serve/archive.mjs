// Archiving an ask in the inbox, or taking it back: one ask, or the
// answered ones at once, from the server's own inbox with its token. The
// mark holds the time the page was asked, so asking it again brings it back.

import { rmSync, statSync } from "node:fs";
import { join } from "node:path";

import { waitingSince } from "../waiting.mjs";
import { archivedAsked, archivePath, askDir } from "../../store.mjs";
import { writeWholeAsync } from "../../../../../shared/files.mjs";

/** A server's archive route, given its helpers and options as serve() holds them. */
export function archiveRoute({ stateOf, mayArchive, onArchive, onChange, limit, log, json, jsonBody, pageOf, pageToken }) {
  /**
   * An ask archived in the inbox, or taken back: from this server's own inbox
   * with its token, for a page that is there, as it was asked when the person
   * saw it (`asked`). The mark holds that time, so asking it again brings it
   * back. An ask an agent is blocked on is not archived: it would hide what
   * the agent waits for. One ask is `{ key, id, asked, archived }`; Archive
   * answered sends `{ items: [{ key, id, asked }], archived }`, at most 200,
   * each archived only when it is answered, and says which went and which
   * were skipped, and why; its Undo sends the same list back.
   */
  async function takeArchive(req, res, c) {
    if (req.method !== "POST") return json(res, 405, { error: "POST an archive" });
    if (!c.ownOrigin) return json(res, 403, { error: "an archive comes from this server's own inbox" });
    if (req.headers["x-wf-token"] !== pageToken("__hub", "inbox")) return json(res, 403, { error: "the inbox's token is not this server's; reload the inbox" });
    if (!mayArchive(c)) return json(res, 403, { error: "only the team archives an ask" });
    if (!limit(c)) return json(res, 429, { error: "too many changes this minute; wait a little" });
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return json(res, 415, { error: "an archive is application/json" });
    const body = await jsonBody(req, res, 64 * 1024, "an archive is at most 64 KB", "the archive is not JSON");
    if (body === undefined) return;
    if (typeof body?.archived !== "boolean") return json(res, 422, { error: "an archive names a page there, and archived true or false" });
    if (body.items !== undefined) {
      if (!Array.isArray(body.items) || !body.items.length || body.items.length > 200) return json(res, 422, { error: "an archive of several is a list of 1 to 200 pages" });
      const done = [];
      const skipped = [];
      const seen = new Set();
      // Each ask counts as one change toward the person's limit, as it would one at a time; the same ask twice is once.
      let limited = false;
      for (const item of body.items) {
        const named = { key: String(item?.key ?? ""), id: String(item?.id ?? ""), asked: item?.asked };
        if (seen.has(`${named.key}/${named.id}`)) continue;
        seen.add(`${named.key}/${named.id}`);
        if (limited || (seen.size > 1 && !limit(c))) { limited = true; skipped.push({ ...named, why: "too many changes this minute; wait a little" }); continue; }
        const said = await archiveOne(c, item, body.archived, true);
        if (said.error) skipped.push({ ...named, why: said.error });
        else done.push(named);
      }
      return json(res, 200, { ok: true, [body.archived ? "archived" : "restored"]: done, skipped });
    }
    const said = await archiveOne(c, body, body.archived, false);
    return said.error ? json(res, said.status, { error: said.error }) : json(res, 200, { ok: true, archived: body.archived });
  }
  /** Archive one ask, or take it back: `{}` when done, or `{ status, error }`. Only an answered one, when `answeredOnly`. */
  async function archiveOne(c, item, archived, answeredOnly) {
    const found = pageOf(String(item?.key ?? ""), String(item?.id ?? ""), c);
    if (!found) return { status: 422, error: "an archive names a page there, and archived true or false" };
    const { project, spec } = found;
    const file = archivePath(project.view, spec.id);
    try {
      if (!archived) {
        // A restore takes back the archive it names, not one made since of the page asked again; a batch's Undo is told which were not archived.
        const mark = archivedAsked(project.view, spec.id);
        if (mark && typeof item.asked === "string" && mark !== item.asked) return { status: 409, error: "it was archived again since" };
        if (!mark && answeredOnly) return { status: 409, error: "it is not archived" };
        rmSync(file, { force: true });
        onChange(project, spec.id);
        if (mark) {
          log(`restored ${item.key}/${spec.id}${c.who ? ` by ${c.who.name}` : ""}`);
          onArchive(c, project, spec.id, false);
        }
        return {};
      }
      const asked = new Date(statSync(join(askDir(project.view, spec.id), "spec.json")).mtimeMs).toISOString();
      if (item.asked !== asked) return { status: 409, error: "it was asked again since; look at it first" };
      if (waitingSince(project.view, spec.id)) return { status: 409, error: "an agent is waiting on it; answer it, or stop the agent, first" };
      if (answeredOnly && stateOf(project.view, spec.id, spec).state !== "answered") return { status: 409, error: "it is not answered" };
      await writeWholeAsync(file, `${JSON.stringify({ asked, at: new Date().toISOString(), ...(c.who ? { by: c.who.name } : {}) })}\n`);
      onChange(project, spec.id);
      log(`archived ${item.key}/${spec.id}${c.who ? ` by ${c.who.name}` : ""}`);
      onArchive(c, project, spec.id, true);
      return {};
    } catch (err) {
      log(`archive of ${item.key}/${spec.id} failed: ${err.message}`);
      return { status: 500, error: `it could not be ${archived ? "archived" : "restored"}: ${err.message}` };
    }
  }

  return takeArchive;
}

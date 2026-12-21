// The team server's routes for the kit, each with its bearer token: a
// project's name and kinds, publishing a page, its state for the agent's
// wait, removing it, and what the agent and the asker's kit say of it:
// waiting, told, more, a reply, a live status, its pull request, an
// archive, and where its questions left for later stand.

import { existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { askState } from "../../../ask/lib/answers.mjs";
import { BLOCK_LIMITS } from "../../../ask/lib/blocks.mjs";
import { addReply, LIVE_LIMITS, LIVE_STATES, repliesNow, writeLive } from "../../../ask/lib/live.mjs";
import { addMore, markTold, moreOf, untoldAsks } from "../../../ask/lib/more.mjs";
import { archivePath, askDir, ID, removeAskAsync } from "../../../ask/lib/store.mjs";
import { writeWhole } from "../../../../shared/files.mjs";
import { cleanKinds, drawableBlocks } from "../check.mjs";
import { originProblem } from "../origin.mjs";
import { PICTURES, publishPage } from "../publish.mjs";
import { inProject, PROJECT } from "../store.mjs";
import { LATER_STATE, LATER_STATES, readJson } from "./cache.mjs";

/**
 * The kit's routes, as serve()'s `extra` takes them, on the pages of
 * `cache` (cache.mjs), with `collab` (collab.mjs) for a publish and a
 * removal; a page's address starts with `origin`.
 */
export function apiRoutes({ team, auth, cache, collab, origin, log }) {
  const { kit } = auth;
  const { keyOf, loadProject, pages, projects, refresh, viewOf, waitingSince, waits } = cache;
  const memberOf = (c, key) => !c.who.client && inProject(c.who, key);
  let publishing = false;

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
    cache.forget(p.key, id);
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
    return c.json(res, 200, { version: page.version, hash: page.spec.hash, state, open, answers, untold: untoldAsks(p.view, page.spec), more: moreOf(p.view, id), replies: repliesNow(p.view, id), ...(page.line.archived ? { archived: true } : {}), ...withSpec });
  }

  return [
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
  ];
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

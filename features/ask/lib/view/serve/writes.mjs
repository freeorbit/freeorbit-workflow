// The writes an ask page makes to the ask-pages server: its answers, an ask
// for more, a desktop notification, and the person's settings. Each comes
// from the server's own page, with that page's token, as a small JSON body,
// checked in that order before anything is kept.

import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { answersPath } from "../../life/store.mjs";
import { writeWholeAsync } from "../../../../../shared/files.mjs";
import { cleanSettings, SETTINGS_MAX } from "../settings.mjs";

const BODY_MAX = 1024 * 1024;
const ASK_MAX = 16 * 1024;

/** A server's page-write routes, given its helpers and options as serve() holds them. */
export function pageWrites({ check, refuses, specOf, askMore, answersOf, onAnswers, onChange, limit, desktop, settings, log, json, jsonBody, pageOf, pageToken }) {
  /** A POST of answers: checked against the page's spec, with that page's token. */
  async function takeAnswers(req, res, c, key, id) {
    if (req.method !== "POST") return json(res, 405, { error: "POST the answers" });
    if (!c.ownOrigin) return json(res, 403, { error: "answers come from this server's own pages" });
    const found = pageOf(key, id, c);
    if (!found) return json(res, 404, { error: `no ask page ${id}` });
    const { project } = found;
    // The spec with the options the agent added, so one of them can be the answer, and the history names it.
    const spec = specOf(project.view, found.spec);
    if (req.headers["x-wf-token"] !== pageToken(key, id)) return json(res, 403, { error: "the page's token is not this server's for this page; reload the page" });
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return json(res, 415, { error: "answers are application/json" });
    if (!limit(c)) return json(res, 429, { error: "too many sends this minute; wait a little" });
    if (!project.kinds) return json(res, 500, { error: `the project's settings could not be read, so its answers cannot be checked: ${project.error}` });
    const raw = await jsonBody(req, res, BODY_MAX, "answers are at most 1 MB", "the answers are not JSON");
    if (raw === undefined) return;
    try {
      const { answers: sent, problems } = check(spec, raw, project.kinds);
      if (problems) return json(res, 422, { error: problems.join("; ") });
      // Settings the config would refuse are said while the page is open, since a refusal later loses every other change with them.
      const { problems: refused, stale = false } = spec.template === "settings" ? await refuses(project, spec, sent.answers) : { problems: [] };
      if (refused.length) return json(res, 422, { refused: true, stale, error: refused.join("; ") });
      const answers = answersOf(project.view, spec, sent, c, project.kinds);
      mkdirSync(join(project.view, "answers"), { recursive: true, mode: 0o700 });
      await writeWholeAsync(answersPath(project.view, id), `${JSON.stringify(answers, null, 2)}\n`);
      try {
        onAnswers(project.view, spec, answers);
      } catch (err) {
        log(`answers for ${key}/${id}: not kept in the history: ${err.message}`);
      }
      onChange(project, id);
      log(`answers for ${key}/${id}: ${answers.partial ? `${answers.open.length} of ${spec.questions.length} still open` : "every question answered"}`);
      return json(res, 200, { ok: true, partial: answers.partial, open: answers.open });
    } catch (err) {
      log(`answers for ${key}/${id} not saved: ${err.message}`);
      return json(res, 500, { error: `the answers could not be saved: ${err.message}` });
    }
  }

  /**
   * The person's ask for more on a question or the page, from the page with
   * its token, as a small JSON body: `{ question, kind, text }`. Kept for the
   * agent's `wf ask wait`, which wakes on it.
   */
  async function takeAsk(req, res, c, key, id) {
    if (req.method !== "POST") return json(res, 405, { error: "POST an ask" });
    if (!c.ownOrigin) return json(res, 403, { error: "asks come from this server's own pages" });
    const found = pageOf(key, id, c);
    if (!found) return json(res, 404, { error: `no ask page ${id}` });
    if (req.headers["x-wf-token"] !== pageToken(key, id)) return json(res, 403, { error: "the page's token is not this server's for this page; reload the page" });
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return json(res, 415, { error: "an ask is application/json" });
    const { project, spec } = found;
    if (spec.off?.includes("more") || !askMore) return json(res, 403, { error: "asking for more is turned off on this page" });
    if (!limit(c)) return json(res, 429, { error: "too many asks this minute; wait a little" });
    const raw = await jsonBody(req, res, ASK_MAX, "an ask is at most 16 KB", "the ask is not JSON");
    if (raw === undefined) return;
    try {
      const { n } = askMore(project.view, spec, { question: raw?.question, kind: raw?.kind ?? "more", text: raw?.text, by: c.who?.name });
      onChange(project, id);
      log(`ask for more on ${key}/${id}: ${raw.question}`);
      return json(res, 200, { ok: true, n });
    } catch (err) {
      return json(res, 422, { error: err.message });
    }
  }

  /**
   * A desktop notification a page asks for: from this server's own page,
   * with that page's token (the inbox's is the hub's), as a small JSON body.
   * The OS shows it, so a pane that refuses web notifications still tells.
   */
  async function takeNotify(req, res, c) {
    if (req.method !== "POST") return json(res, 405, { error: "POST a notification" });
    if (!c.ownOrigin) return json(res, 403, { error: "notifications come from this server's own pages" });
    if (!desktop) return json(res, 501, { error: "this machine has no desktop notifier" });
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return json(res, 415, { error: "a notification is application/json" });
    const body = await jsonBody(req, res, 4096, "a notification is at most 4 KB", "the notification is not JSON");
    if (body === undefined) return;
    const key = String(body?.key ?? "");
    const id = String(body?.id ?? "");
    const page = key === "__hub" ? id === "inbox" : Boolean(pageOf(key, id, c));
    if (!page || req.headers["x-wf-token"] !== pageToken(key, id)) return json(res, 403, { error: "the page's token is not this server's; reload the page" });
    return json(res, 200, { ok: desktop(body.title, body.body) });
  }

  /**
   * The kept settings: read by any page of this server, kept from a page with
   * its token (the inbox's is the hub's), as a small JSON body of known keys.
   */
  async function takeSettings(req, res, c) {
    if (req.method === "GET") return json(res, 200, { settings: settings.read(c) });
    if (req.method !== "POST") return json(res, 405, { error: "GET or POST the settings" });
    if (!c.ownOrigin) return json(res, 403, { error: "settings come from this server's own pages" });
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return json(res, 415, { error: "settings are application/json" });
    const body = await jsonBody(req, res, SETTINGS_MAX + 1024, `settings are at most ${SETTINGS_MAX / 1024} KB`, "the settings are not JSON");
    if (body === undefined) return;
    const key = String(body?.key ?? "");
    const id = String(body?.id ?? "");
    const page = key === "__hub" ? id === "inbox" : Boolean(pageOf(key, id, c));
    if (!page || req.headers["x-wf-token"] !== pageToken(key, id)) return json(res, 403, { error: "the page's token is not this server's; reload the page" });
    const { settings: changed, error } = cleanSettings(body.settings);
    if (error) return json(res, 422, { error });
    // A save is a write to disk, held to the person's limit as every other is.
    if (!limit(c)) return json(res, 429, { error: "too many changes this minute; wait a little" });
    try {
      return json(res, 200, { ok: true, settings: settings.write(changed, c) });
    } catch (err) {
      if (err.status === 422) return json(res, 422, { error: err.message });
      log(`settings not kept: ${err.message}`);
      return json(res, 500, { error: `the settings could not be kept: ${err.message}` });
    }
  }

  return { takeAnswers, takeAsk, takeNotify, takeSettings };
}

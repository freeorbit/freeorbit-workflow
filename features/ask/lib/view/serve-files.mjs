// What the ask-pages server serves from a project's .cache/view: a file the
// path names, inside the folder through no link; an ask page with its own
// token, the answers last sent to it, and the person's settings filled in;
// anything else sandboxed, so a script in a picture runs in no origin.

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { extname, join, relative, resolve, sep } from "node:path";

import { answersPath, ID } from "../store.mjs";
import { realWithinOf, within } from "../../../../shared/files.mjs";
import { jsonForScript } from "../../../../shared/html.mjs";
import { SETTINGS_MARK, settingsScript } from "./settings.mjs";

export const TOKEN_MARK = "__WF_ASK_TOKEN__";
/** Where a page's HTML takes the answers last sent to it, which the server fills each time it serves the page. */
export const ANSWERS_MARK = "__WF_ASK_ANSWERS__";
/**
 * The tag that holds them. The server swaps the whole tag, never a bare mark: every value put in a page has its < escaped,
 * so only the page's own tag can match, and a mark quoted in a question or an answer stays text.
 */
export const answersTag = (value) => `<script type="application/json" id="wf-answers">${value}</script>`;
/** A project's key on the server. */
export const KEY = /^[a-z0-9][a-z0-9-]{0,48}$/;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};
/** The kit's own pages run their inline script and talk only to this server. */
export const PAGE_CSP = "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";
/** Anything else runs in no origin at all, whatever it holds. */
const FILE_CSP = "sandbox allow-scripts; default-src 'self' 'unsafe-inline' data:; connect-src 'none'; object-src 'none'";

/** The file a GET names, inside the served folder through no link, or null. */
export function servedFile(dir, urlPath) {
  let path;
  try {
    path = decodeURIComponent(urlPath.split("?")[0]);
  } catch {
    return null;
  }
  if (path.includes("\0")) return null;
  // The native form, as the file's below: on Windows it gives a subst or mapped drive's real path and each part's long name.
  const root = realpathSync.native(dir);
  const file = resolve(root, `.${path}`);
  if (!within(root, file)) return null;
  const inRoot = realWithinOf(root);
  const real = inRoot(file);
  if (!real) return null;
  if (statSync(real).isDirectory()) return inRoot(join(real, "index.html"), { below: true });
  return real;
}

/**
 * The static routes of a server, given its helpers and options as serve()
 * holds them: `serveStatic`, the route, and `sentScript`, which it fills a
 * page with.
 */
export function staticFiles({ find, gate, may, settings, send, json, pageOf, pageToken }) {
  /**
   * The answers last sent to a page, for its HTML: what the person gave, so a page sent and opened again shows it
   * rather than the page as it was built (the build holds only the answers sent before it). Read from the answers
   * file itself, not through the waiting rule, so an agent's reply since does not hide them. Null for a page with
   * none, or with answers to another page of that id (another hash).
   */
  function sentScript(key, id, c) {
    const found = pageOf(key, id, c);
    let kept = null;
    try {
      kept = found ? JSON.parse(readFileSync(answersPath(found.project.view, id), "utf8")) : null;
    } catch {
      kept = null;
    }
    const fits = kept?.hash === found?.spec.hash && kept.answers && typeof kept.answers === "object";
    return jsonForScript(fits ? { hash: kept.hash, submitted: kept.submitted ?? null, answers: kept.answers } : null);
  }

  /** A file under a project's .cache/view; an ask page gets its token, anything else runs sandboxed. */
  function serveStatic(req, res, c, key, rest) {
    if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "only GET here" });
    const project = KEY.test(key) && (!gate || may(c.who, key, null)) ? find(key) : null;
    if (!project) return send(res, 404, "Not found. The inbox, at /, lists every page.\n", "text/plain; charset=utf-8");
    if (!rest) {
      res.writeHead(301, { Location: `/${key}/` });
      return res.end();
    }
    if (!existsSync(project.view)) return send(res, 404, "Not found\n", "text/plain; charset=utf-8");
    const file = servedFile(project.view, rest);
    if (!file) return send(res, 404, "Not found\n", "text/plain; charset=utf-8");
    if (relative(realpathSync.native(project.view), file).split(sep)[0].toLowerCase() === "answers") return send(res, 403, "Answers are read with npx wf ask answers\n", "text/plain; charset=utf-8");
    const type = TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";
    const page = rest.match(new RegExp(`^/ask/(${ID.source.slice(1, -1)})/(index\\.html)?$`));
    // On a team server, a file is served only as a picture of a page the person sees, ask/<id>/p/<file>: the page itself is
    // drawn for them by its own route, and the files beside it (the spec, the team, where it came from, what was said) are
    // the server's, since a client may not see what they hold.
    if (gate) {
      const inPage = relative(realpathSync.native(project.view), file).split(sep);
      if (inPage.length !== 4 || inPage[0] !== "ask" || inPage[2] !== "p" || !pageOf(key, inPage[1], c)) return send(res, 404, "Not found\n", "text/plain; charset=utf-8");
    }
    let body = readFileSync(file);
    if (page && type.startsWith("text/html")) {
      if (req.method === "HEAD") return send(res, 200, "", type, PAGE_CSP);
      // The answers' tag is swapped before the settings, so a mark inside the settings is text; the settings' tag comes
      // first in the page, so a mark inside the answers is text too.
      body = body.toString("utf8").replaceAll(TOKEN_MARK, pageToken(key, page[1])).replace(answersTag(ANSWERS_MARK), () => answersTag(sentScript(key, page[1], c))).replace(SETTINGS_MARK, () => settingsScript(settings.read(c), { person: settings.person === true }));
      return send(res, 200, body, type, PAGE_CSP);
    }
    return send(res, 200, req.method === "HEAD" ? "" : body, type, FILE_CSP);
  }

  return { serveStatic, sentScript };
}

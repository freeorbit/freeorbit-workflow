// The ask page: one HTML file per spec, under .cache/view/ask/<id>/, with
// its pictures copied beside it. The page is the spec and the kit's client
// script and style, inlined, so the same page can be exported whole.

import { createHash } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { below, realWithin, writeWhole } from "../../../shared/files.mjs";
import { ANSWERS_MARK, answersTag, TOKEN_MARK } from "./view/serve.mjs";
import { SETTINGS_MARK } from "./view/settings.mjs";
import { askDir, answersPath, DROPPED_ON_CHANGE, readSpec } from "./store.mjs";
import { changesSince, keptReplies, readLive, readReplies, repliesFile, writeReplies } from "./live.mjs";
import { pictureAdvice, pictures } from "./advice.mjs";
import { normalize, pageHash } from "./spec.mjs";
import { moreOf } from "./more.mjs";
import { projectReaders } from "./sources.mjs";
import { escapeAttribute, jsonForScript } from "../../../shared/html.mjs";
import { projectKey } from "./view/view.mjs";
import { laterRoles } from "../../config/lib/roles.mjs";
import { chunkRows } from "../../docs/lib/shape.mjs";
import { CHUNK_ID } from "../../docs/lib/lanes.mjs";
import { pageStyles } from "./styles.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const IMAGES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml" };

/** A picture's file, inside the project and reached through no link. Throws otherwise. */
export function pictureFile(root, image) {
  const file = resolve(root, image);
  if (!below(root, file)) throw new Error(`${image} is outside the project; a picture is a file in it`);
  if (!IMAGES[extname(file).toLowerCase()]) throw new Error(`${image} is not a picture: png, jpg, gif, webp, or svg`);
  if (!existsSync(file)) throw new Error(`${image} does not exist`);
  if (lstatSync(file).isSymbolicLink()) throw new Error(`${image} is a link; a picture is read through none`);
  const real = realWithin(root, file);
  if (!real) throw new Error(`${image} leads out of the project`);
  return real;
}

/** A picture's width and height from its header (PNG, JPEG, GIF, WebP), or null. */
export function imageSize(buf) {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (buf.length > 10 && buf.toString("ascii", 0, 3) === "GIF") return [buf.readUInt16LE(6), buf.readUInt16LE(8)];
  if (buf.length > 30 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    const kind = buf.toString("ascii", 12, 16);
    if (kind === "VP8X") return [1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3)];
    if (kind === "VP8 ") return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
    if (kind === "VP8L") { const bits = buf.readUInt32LE(21); return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]; }
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    for (let at = 2; at + 9 < buf.length; ) {
      if (buf[at] !== 0xff) return null;
      const marker = buf[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [buf.readUInt16BE(at + 7), buf.readUInt16BE(at + 5)];
      at += 2 + buf.readUInt16BE(at + 2);
    }
  }
  return null;
}

/**
 * The page's script: the shared helpers, the answer steps, the look, then the
 * page's own parts in file order, which run as one function. The parts, by
 * file name: 10 the frame (helpers, the look, the answers and undo, header,
 * popovers, outline, settings), 20 pictures, 30 a question, 35 the richer
 * answers, 40 bulk answers, 45 a launch page's command, 50 moving around,
 * 60 sending, 70 other asks with the command palette and keys, 75 a live
 * page, replies, history, changes, steps, and saying a page waits, 77
 * asking the agent for more, 78 working together on a team server, 79
 * where the ask came from, 80 blocks and code, 85 charts and diagrams, 86
 * the data model (erd),
 * and 90 building the page.
 */
export function pageScript() {
  const browser = join(HERE, "browser");
  const parts = readdirSync(join(browser, "page")).filter((f) => f.endsWith(".js")).sort();
  return [...["shared.js", "state.js", "markdown.js", "look.js", "motion.js"].map((f) => join(browser, f)), ...parts.map((f) => join(browser, "page", f))].map((f) => readFileSync(f, "utf8")).join("\n");
}

const script = jsonForScript;

const THEMES = JSON.parse(readFileSync(join(HERE, "browser", "themes.json"), "utf8"));

/** The page's HTML around its data. `token` is what the server swaps in; an export has none. */
export function pageHtml(data, token = TOKEN_MARK) {
  data = { ...data, themes: { default: THEMES.default, themes: THEMES.themes } };
  const css = pageStyles();
  const js = pageScript();
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="wf-token" content="${escapeAttribute(token)}">
<script type="application/json" id="wf-settings">${SETTINGS_MARK}</script>
${answersTag(data.offline || data.collab ? "null" : ANSWERS_MARK)}
<title>${escapeAttribute(data.spec.title)}</title>
<style>
${css}</style>
</head>
<body>
<noscript>This page needs JavaScript to show the questions. The spec is in spec.json beside it.</noscript>
<div id="app"></div>
<script type="application/json" id="ask-data">${script(data)}</script>
<script>
${js}</script>
</body>
</html>
`;
}

/**
 * Build the page for a spec: check it, copy its pictures, and write spec.json
 * and index.html under `<viewDir>/ask/<id>/`. Resolves with the page's path
 * and spec, and advice on how it groups its questions. Answers to the same
 * page, by hash, are shown on it again.
 */
export function buildPage(root, viewDir, raw, kinds, custom = {}, { asker = null, key = projectKey(root), ctx = {}, carried = null, later = null, sections = null } = {}) {
  // A code block reads the project's files, inside it only (sources.mjs).
  const { spec, problems, advice } = normalize(raw, custom, { ...projectReaders(root), ...ctx });
  if (problems.length) throw new Error(`the spec is not right:\n- ${problems.join("\n- ")}`);
  // Questions carried whole from a page they were checked on, such as a question left for later: each takes the place
  // of the spec's question of its id, which holds its place on the page. A checked question is not checked again,
  // as the check reads a spec's own words, not what it made of them.
  if (carried) spec.questions = spec.questions.map((q) => (carried[q.id] ? { ...structuredClone(carried[q.id]), id: q.id } : q));
  // A page sent again keeps the sections it was checked with, as its questions are carried.
  if (sections) spec.sections = structuredClone(sections);
  const dir = askDir(viewDir, spec.id);
  // The page asked before, if any, to say what changed since.
  const before = readSpec(viewDir, spec.id);
  const beforeAt = before ? statSync(join(dir, "spec.json")).mtime.toISOString() : null;
  rmSync(join(dir, "p"), { recursive: true, force: true });
  mkdirSync(join(dir, "p"), { recursive: true });
  const copied = new Map();
  const digests = [];
  for (const pic of pictures(spec)) {
    // A carried question's picture is the copy its source page made (`from`, set by the kit, never a spec), so it shows
    // what was asked, whatever the project holds now; any other is read from the project.
    const key = pic.from ?? pic.image;
    if (!copied.has(key)) {
      const file = pic.from && existsSync(pic.from) ? pic.from : pictureFile(root, pic.image);
      const name = `p/${copied.size + 1}${extname(file).toLowerCase()}`;
      const bytes = readFileSync(file);
      copyFileSync(file, join(dir, name));
      digests.push(createHash("sha256").update(bytes).digest("hex"));
      copied.set(key, { src: name, size: imageSize(bytes) });
    }
    const { src, size } = copied.get(key);
    pic.src = src;
    delete pic.from;
    if (size) [pic.w, pic.h] = size;
  }
  // The hash covers the pictures too, so a new shot of the same screen is a new page.
  const { hash, ...shape } = spec;
  spec.hash = pageHash(shape, digests);
  // Who asks is not part of the page, so the same page asked again keeps its answers.
  if (asker) spec.asker = asker;
  // Where the questions left for later came from, which the kit sets and a spec cannot; not part of the page either.
  if (later) spec.later = later;
  // Kept on this machine, though the config names a team server: not part of the page either, so the same page built either way keeps its answers.
  if (raw?.local === true) spec.local = true;
  // What changed since the page was last asked; asked again as it was, it keeps what it said before.
  if (!spec.off?.includes("changes")) {
    const changes = before?.hash === spec.hash ? before.changes : changesSince(before, spec, beforeAt);
    if (changes) spec.changes = changes;
  }
  // The asks for more and their answers were about the page before; a changed page starts without them, and keeps the agent's replies only under the questions it still asks.
  if (before && before.hash !== spec.hash) {
    const replies = keptReplies(readReplies(viewDir, spec.id), before, spec);
    for (const file of DROPPED_ON_CHANGE) rmSync(join(dir, file), { force: true });
    if (replies) writeReplies(repliesFile(viewDir, spec.id), replies);
  }
  // Read after the keep, so a page built twice before it is opened still says where the replies are.
  const replied = Object.keys(readReplies(viewDir, spec.id));
  const previous = readAnswers(viewDir, spec.id);
  writeWhole(join(dir, "spec.json"), `${JSON.stringify(spec, null, 2)}\n`);
  const page = join(dir, "index.html");
  // Who a question left for later may go to, from the project's roles and people; like who asks, not part of the page.
  const team = ctx.config ? laterRoles(ctx.config) : [];
  // The chunks a question left for later may be asked again at, from the build order; not part of the page either.
  const chunks = laterChunks(root, ctx.config);
  writeWhole(page, pageHtml({ spec, kinds, key, team, chunks, offline: false, previous: previous?.hash === spec.hash ? previous : null,
    // Sent to the page before this one: the page starts from what of them it still asks (carry in browser/state.js).
    earlier: previous?.answers && previous.hash !== spec.hash ? { submitted: previous.submitted, answers: previous.answers } : null,
    // The questions the agent's replies are under: only there is the person's reply to them carried from a page before.
    replied }));
  return { page, spec, kept: previous?.hash === spec.hash, advice: [...advice, ...pictureAdvice(spec).map((line) => `Pictures: ${line}`)] };
}

/**
 * Check a spec and build nothing: its problems thrown as `buildPage` throws
 * them, each picture found in the project, and the advice. For `wf ask page
 * --check`, so a spec can be tried without replacing the page that is open.
 */
export function checkPage(root, raw, custom = {}, ctx = {}) {
  const { spec, problems, advice } = normalize(raw, custom, { ...projectReaders(root), ...ctx });
  if (problems.length) throw new Error(`the spec is not right:\n- ${problems.join("\n- ")}`);
  for (const pic of pictures(spec)) {
    const size = imageSize(readFileSync(pictureFile(root, pic.image)));
    if (size) [pic.w, pic.h] = size;
  }
  return { spec, advice: [...advice, ...pictureAdvice(spec).map((line) => `Pictures: ${line}`)] };
}

/** The most chunks "Ask again" offers: the build order's next ones, enough to pick from. */
const LATER_CHUNKS = 40;

/**
 * The chunks a question left for later may be asked again at, for the
 * page's "Ask again": each { id, title } of the build order not yet done,
 * in its order, or none when there is no build order.
 */
export function laterChunks(root, config) {
  const file = config?.buildOrder?.file;
  if (!root || !file || !existsSync(join(root, file))) return [];
  return chunkRows(readFileSync(join(root, file), "utf8"))
    .filter((row) => CHUNK_ID.test(row.chunk) && !/^done\b/i.test(row.status))
    .slice(0, LATER_CHUNKS)
    .map((row) => ({ id: row.chunk, title: String(row.title).slice(0, 120) }));
}

/** The answers saved for a page, or null. */
export function readAnswers(viewDir, id) {
  const file = answersPath(viewDir, id);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}

/** The page as one file, its pictures inside it, to send to someone who answers it offline. */
export function exportHtml(viewDir, spec, kinds, answers) {
  const dir = askDir(viewDir, spec.id);
  const inline = (pic) => {
    const file = join(dir, pic.src);
    return { ...pic, src: `data:${IMAGES[extname(file).toLowerCase()]};base64,${readFileSync(file).toString("base64")}` };
  };
  const inBlocks = (blocks) => blocks.map((b) => (b.type === "pictures" ? { ...b, items: b.items.map(inline) } : b));
  const whole = {
    ...spec,
    // A page sent to someone outside the team names its project, not the team's repository, branch, commit, or session.
    ...(spec.asker ? { asker: { project: spec.asker.project ?? "" } } : {}),
    questions: spec.questions.map((q) => ({ ...q, pictures: q.pictures.map(inline), compare: q.compare ? q.compare.map(inline) : null })),
    ...(spec.sections ? { sections: spec.sections.map((s) => ({ ...s, blocks: inBlocks(s.blocks) })) } : {}),
    ...(spec.launch?.details ? { launch: { ...spec.launch, details: Object.fromEntries(Object.entries(spec.launch.details).map(([id, blocks]) => [id, inBlocks(blocks)])) } } : {}),
  };
  // Offline, the page has no server to poll, so its status and the agent's replies go inside it.
  return pageHtml({ spec: whole, kinds, offline: true, previous: answers?.hash === spec.hash ? answers : null, live: spec.live ? readLive(viewDir, spec.id) : null, replies: readReplies(viewDir, spec.id), more: moreOf(viewDir, spec.id) }, "");
}

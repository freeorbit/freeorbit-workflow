// What a team server takes from a member's kit, checked before it is kept:
// a published page's spec, as the kit's own check made it (features/ask/lib/spec.mjs),
// and a project's comment kinds. The page draws only text and fixed
// attributes, so this keeps a bad page from breaking the inbox or the page
// for others, and a hash or a picture name from naming any other file.

import { createHash } from "node:crypto";

import { BLOCK_KINDS, BLOCK_LIMITS } from "../../ask/lib/blocks.mjs";
import { ERD_LIMITS as E } from "../../ask/lib/erd.mjs";
import { HASH } from "../../ask/lib/live.mjs";
import { ID } from "../../ask/lib/store.mjs";
import { TYPES } from "../../ask/lib/questions.mjs";

const QID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const PICTURE_SRC = /^p\/\d{1,3}\.(png|jpe?g|gif|webp|svg)$/;
const COLOR = /^(#[0-9a-fA-F]{3,8}|hsl\([0-9., %]{1,40}\))$/;
const isMap = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const text = (v, most = 20_000) => v == null || (typeof v === "string" && v.length <= most);
const list = (v, most, each) => v == null || (Array.isArray(v) && v.length <= most && v.every(each));

// A block the kit made holds no list longer than a word diff's changes, no text longer than a page's intro, and is
// nested no deeper than a data model; a block past these is one no kit made, which would slow each page that draws it.
const READY = { list: 10_000, text: 20_000, depth: 10 };
function withinReady(value, depth = 0) {
  if (typeof value === "string") return value.length <= READY.text;
  if (value == null || typeof value !== "object") return true;
  if (depth > READY.depth) return false;
  const values = Array.isArray(value) ? value : Object.values(value);
  return values.length <= READY.list && values.every((v) => withinReady(v, depth + 1));
}

/** Blocks the kit checked and made ready: a list of kinds the page draws, small enough. An erd block is a model the page draws, or names the page's. */
export function drawableBlocks(blocks, { most = BLOCK_LIMITS.live, questions = false, pictures = questions } = {}) {
  const kinds = BLOCK_KINDS.filter((k) => k !== "part" && (questions || k !== "questions") && (pictures || k !== "pictures"));
  return Array.isArray(blocks) && blocks.length <= most && JSON.stringify(blocks).length <= 512 * 1024 && blocks.every((b) => isMap(b) && kinds.includes(b.type) && text(b.title, 200) && text(b.note, 400) && withinReady(b)
    && (b.type !== "pictures" || list(b.items, BLOCK_LIMITS.pictures, picture))
    && (b.type !== "erd" || (b.page === true ? text(b.focus, 64) : erdModel(b))));
}

const CHANGE = ["add", "change", "remove", ""];
const name64 = (v) => typeof v === "string" && v.length >= 1 && v.length <= E.name;
const column = (c) => isMap(c) && name64(c.name) && text(c.type, E.type) && text(c.default, E.default) && text(c.note, E.note) && text(c.was, E.was) && CHANGE.includes(c.change ?? "") && (c.fk == null || (isMap(c.fk) && name64(c.fk.table) && text(c.fk.column, E.name) && text(c.fk.onDelete, 20)));
const table = (t) => isMap(t) && name64(t.name) && text(t.note, E.note) && CHANGE.includes(t.change ?? "") && list(t.columns, E.columns, column) && list(t.indexes, E.indexes, (ix) => isMap(ix) && text(ix.name, E.indexName) && list(ix.columns, E.columns, (c) => typeof c === "string")) && list(t.rows, E.rows, (r) => isMap(r) && Object.values(r).every((v) => text(v, E.cell)));
const end = (e) => isMap(e) && name64(e.table) && text(e.column, E.name);
/** A data model as the kit makes one (features/ask/lib/erd.mjs): tables, links, and checks, each within its limits. */
export function erdModel(m) {
  return isMap(m) && Array.isArray(m.tables) && list(m.tables, E.tables, table) && Array.isArray(m.links) && list(m.links, E.links, (l) => isMap(l) && text(l.id, E.name * 2 + 1) && end(l.from) && end(l.to) && ["many-one", "one-one"].includes(l.kind) && text(l.onDelete, 20) && CHANGE.includes(l.change ?? "")) && Array.isArray(m.checks) && list(m.checks, E.checks, (c) => isMap(c) && ["warn", "info"].includes(c.level) && text(c.at, E.name * 2 + 1) && text(c.text, E.check)) && text(m.focus, E.name)
    && (m.queries == null || list(m.queries, E.queries, (q) => isMap(q) && name64(q.id) && text(q.story, E.story) && text(q.text, E.said) && text(q.sql, E.query) && (q.plan == null || list(q.plan, E.plan, (l) => text(l, E.planLine))) && list(q.scans, E.tables, name64) && list(q.tables, E.tables, name64)))
    && (m.lifecycle == null || list(m.lifecycle, E.tables, (x) => isMap(x) && name64(x.table) && text(x.kept, E.said) && ["deletes", "unlinks", "refuses", "personal"].every((k) => list(x[k], E.columns, name64))))
    && (m.source == null || (isMap(m.source) && list(m.source.migrations, 20, (d) => text(d, 400)) && list(m.source.proposed, 50, (d) => text(d, 400))));
}

const picture = (p) => isMap(p) && PICTURE_SRC.test(String(p.src ?? "")) && text(p.label, 200) && text(p.name, 200) && list(p.boxes, 100, (b) => isMap(b) && Array.isArray(b.rect) && b.rect.every(Number.isFinite));
const option = (o) => isMap(o) && QID.test(String(o.id)) && text(o.label, 400) && text(o.why, 2000) && text(o.preview, 4000) && text(o.kind, 40);

// The largest spec.json a real project's kit made was 172 KB (Atlas NX, 2026-12-07); a page past this is no kit's,
// and the server reads it on each change and draws it for each person.
export const SPEC_MAX = 4 * 1024 * 1024;

/** Why a published spec is not one the kit made, or "" when it is. */
export function specProblem(spec, id) {
  if (!isMap(spec) || spec.id !== id || !ID.test(String(spec.id))) return "a page is its spec, with this id";
  if (JSON.stringify(spec).length > SPEC_MAX) return `a page is at most ${SPEC_MAX / 1024 / 1024} MB`;
  if (!HASH.test(String(spec.hash))) return "a page's hash is the kit's: twelve hex digits";
  if (!text(spec.title, 400) || !text(spec.intro, 20_000) || !text(spec.template, 40) || !text(spec.layout, 40)) return "the title, intro, template, and layout are text";
  if (!Array.isArray(spec.questions) || spec.questions.length > 300) return "a page has at most 300 questions";
  for (const q of spec.questions) {
    if (!isMap(q) || !QID.test(String(q.id)) || !text(q.text, 2000) || !TYPES.includes(q.type)) return "each question has an id, its text, and a type the kit knows";
    if (!list(q.options, 100, option) || !list(q.pictures, 20, picture) || !(q.compare == null || (Array.isArray(q.compare) && q.compare.length === 2 && q.compare.every(picture)))) return `${q.id}: its options or pictures are not as the kit makes them`;
    if (!list(q.rows, 100, (r) => isMap(r) && QID.test(String(r.id))) || !list(q.edits, 100, (e) => isMap(e) && QID.test(String(e.id)) && Array.isArray(e.ops)) || !list(q.fields, 50, (f) => isMap(f) && QID.test(String(f.id)))) return `${q.id}: its rows, edits, or fields are not as the kit makes them`;
    if (q.more != null && !drawableBlocks(q.more)) return `${q.id}: its details are not blocks the page draws`;
  }
  if (spec.sections != null && !list(spec.sections, BLOCK_LIMITS.blocks, (s) => isMap(s) && text(s.title, 400) && text(s.note, 2000) && drawableBlocks(s.blocks, { most: BLOCK_LIMITS.blocks, questions: true }))) return "its sections hold blocks the page draws";
  // The kit counts the blocks a spec lists, then adds a questions block where none places them, so that one is not counted.
  if ((spec.sections ?? []).reduce((n, s) => n + s.blocks.filter((b) => b.type !== "questions").length, 0) > BLOCK_LIMITS.blocks) return `a page holds at most ${BLOCK_LIMITS.blocks} blocks`;
  if (spec.more != null && !drawableBlocks(spec.more)) return "its details are not blocks the page draws";
  if (spec.launch != null && !(isMap(spec.launch) && withinReady(spec.launch) && (spec.launch.details == null || (isMap(spec.launch.details) && Object.keys(spec.launch.details).length <= 300 && Object.values(spec.launch.details).every((blocks) => drawableBlocks(blocks, { most: BLOCK_LIMITS.live, pictures: true })))))) return "its launch details are not blocks the page draws";
  if (spec.model != null && !erdModel(spec.model)) return "its data model is not one the kit makes";
  if (spec.model == null && (spec.sections ?? []).some((s) => s.blocks.some((b) => b.type === "erd" && b.page === true))) return "an erd block names the page's data model, and the page has none";
  if (!list(spec.for, 20, (f) => typeof f === "string" && f.length <= 40)) return "for names roles, client, or people";
  if (spec.asker != null && askerProblem(spec.asker)) return askerProblem(spec.asker);
  if (spec.later != null && laterProblem(spec.later, spec.questions)) return laterProblem(spec.later, spec.questions);
  return "";
}

/** A short digest of a question's words in the log, which the inbox carries in their place, so a kit can tell its own question by them. */
export const laterDigest = (text) => createHash("sha256").update(String(text ?? "")).digest("hex").slice(0, 12);

/**
 * Why where a page's questions left for later came from is not as the kit
 * makes it, or "": the source page's id, title, and date, and for each of
 * the page's questions its Q-ID, who it needs, its chunk, and its words in
 * the log, each a few words.
 */
export function laterProblem(later, questions = []) {
  const ids = new Set(questions.map((q) => q?.id));
  const source = later?.source;
  if (!isMap(later) || !isMap(source) || !ID.test(String(source.id)) || !text(source.title, 400) || !text(source.at, 40)) return "where the questions left for later came from is the kit's: the source page's id, title, and date";
  if (!isMap(later.questions) || Object.keys(later.questions).length > 300) return "the questions left for later are the page's, by id";
  for (const [id, q] of Object.entries(later.questions)) {
    if (!ids.has(id) || !isMap(q) || !/^Q-\d{3,}$/.test(String(q.qid)) || !text(q.needs, 40) || !text(q.chunk, 64) || !text(q.text, 2000)) return `${id}: a question left for later names its Q-ID, who it needs, its chunk, and its words`;
  }
  return "";
}

const ASKER_KEYS = ["project", "branch", "worktree", "session", "commit", "repo"];
// A repository's web address, which the page links its branch, commit, and pull request to: https, a host, and a path of plain parts.
const REPO = /^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?(?:\/[A-Za-z0-9._~-]+){1,6}$/;
/** Why who asks is not as the kit's asker() makes it, or "": its own fields only, each a few words, the repository an https address and the commit hex. */
export function askerProblem(asker) {
  if (!isMap(asker) || !Object.keys(asker).every((k) => ASKER_KEYS.includes(k)) || !Object.values(asker).every((v) => text(v, 200))) return "who asks is the kit's few words: project, branch, worktree, session, commit, repo";
  if (asker.repo && !REPO.test(asker.repo)) return "who asks names its repository as an https address";
  if (asker.commit && !/^[0-9a-f]{7,40}$/.test(asker.commit)) return "who asks names its commit in hex";
  return "";
}

/** A project's comment kinds, each a word, a colour, and what it is for; or null when they are not. */
export function cleanKinds(kinds) {
  if (!isMap(kinds) || Object.keys(kinds).length > 30) return null;
  const out = {};
  for (const [id, k] of Object.entries(kinds)) {
    if (!/^[a-z][a-z0-9-]{0,29}$/.test(id) || !isMap(k) || !COLOR.test(String(k.color ?? "")) || !text(k.word, 60) || !text(k.use, 300)) return null;
    out[id] = { color: k.color, word: k.word ?? id, use: k.use ?? "" };
  }
  return out;
}

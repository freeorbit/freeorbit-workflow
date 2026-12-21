// The working-together state of each page on a team server, kept in memory
// while it is used: the shared answers (working.json), and the threads,
// assignments, done, sent, and what happened (collab.json). A page no one
// has open goes from memory once more than `limits.pages` are; its files are
// written a second after a change, all of a second's changes at once.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { answersPath, askDir } from "../../../ask/lib/life/store.mjs";
import { writeWhole } from "../../../../shared/files.mjs";

const FLUSH_MS = 1000;

const readJson = (file, fallback) => {
  try {
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : fallback;
  } catch {
    return fallback;
  }
};

/**
 * Each page's state, in the project folders `viewOf(key)` gives. `isOpen(at)`
 * says whether a page, as `key/id`, has a stream open, which keeps it in
 * memory; `limits` are COLLAB_LIMITS (collab.mjs).
 */
export function collabPages(viewOf, isOpen, limits) {
  const pages = new Map(); // key/id → { working, collab, fresh }, oldest used first
  const brief = new Map(); // key/id → { assigned: [names], sentBy }, for the inbox, without the page in memory
  const dirty = new Map(); // key/id → Set of file names to write
  let flushTimer = null;
  const k = (key, id) => `${key}/${id}`;
  const dir = (key, id) => askDir(viewOf(key), id);

  function load(key, id, spec = null) {
    const at = k(key, id);
    let page = pages.get(at);
    if (page) {
      pages.delete(at);
      pages.set(at, page);
    } else {
      const kept = readJson(join(dir(key, id), "working.json"), null);
      const collab = { threads: {}, assign: {}, done: {}, sent: null, activity: [], ...readJson(join(dir(key, id), "collab.json"), {}) };
      page = { working: kept ?? { answers: {}, by: {}, at: {} }, collab, fresh: !kept };
      pages.set(at, page);
      evict();
    }
    // A page answered before the shared answers (v1.22 and before) starts from its last sent answers, for the same questions.
    if (page.fresh && spec) {
      page.fresh = false;
      const sent = readJson(answersPath(viewOf(key), id), null);
      if (sent?.hash === spec.hash && sent.answers && typeof sent.answers === "object") page.working = { answers: sent.answers, by: sent.by && typeof sent.by === "object" ? sent.by : {}, at: {} };
    }
    return page;
  }
  /** Keep at most limits.pages pages that no one has open; their changes are written first. */
  function evict() {
    const idle = [...pages.keys()].filter((at) => !isOpen(at));
    while (idle.length > limits.pages) {
      const at = idle.shift();
      write(at);
      pages.delete(at);
    }
  }

  /** Write a page's changed files. */
  function write(at) {
    const names = dirty.get(at);
    const page = pages.get(at);
    dirty.delete(at);
    if (!names || !page) return;
    const [key, id] = at.split("/");
    for (const name of names) writeWhole(join(dir(key, id), `${name}.json`), `${JSON.stringify(page[name])}\n`);
  }
  function flush() {
    clearTimeout(flushTimer);
    flushTimer = null;
    for (const at of [...dirty.keys()]) write(at);
  }
  /** Mark a page's file to be written, with the second's other changes. */
  function save(key, id, name) {
    const at = k(key, id);
    dirty.set(at, (dirty.get(at) ?? new Set()).add(name));
    if (!flushTimer) {
      flushTimer = setTimeout(flush, FLUSH_MS);
      flushTimer.unref?.();
    }
  }
  /** Note what happened. */
  function happened(key, id, who, what, more = {}) {
    const { collab } = load(key, id);
    const at = new Date().toISOString();
    const last = collab.activity.at(-1);
    // One person's changes to one question within a minute, such as a note saved as it is typed, are one line.
    if (last && last.who === who && last.what === what && last.question === more.question && Date.parse(at) - Date.parse(last.at) < 60_000) { last.at = at; return; }
    collab.activity.push({ at, who, what, ...more });
    if (collab.activity.length > limits.activity) collab.activity.splice(0, collab.activity.length - limits.activity);
  }
  const summarize = (key, id, collab) => brief.set(k(key, id), { assigned: Object.values(collab.assign).map((a) => a.name), sentBy: collab.sent?.by ?? null, sentAt: collab.sent?.at ?? null });

  /** Whom a page's questions are assigned to, and who sent it, for the inbox: from memory, or its file once. */
  function briefOf(key, id) {
    if (!brief.has(k(key, id))) {
      const page = pages.get(k(key, id));
      summarize(key, id, page?.collab ?? { assign: {}, sent: null, ...readJson(join(dir(key, id), "collab.json"), {}) });
    }
    return brief.get(k(key, id));
  }

  /** Forget a page's state in memory, its changes not written yet too. */
  function forget(key, id) {
    dirty.delete(k(key, id));
    pages.delete(k(key, id));
    brief.delete(k(key, id));
  }

  return { load, flush, save, happened, summarize, brief: briefOf, forget };
}

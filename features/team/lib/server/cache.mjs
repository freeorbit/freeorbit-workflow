// The team server's memory of its projects and pages: each project's name
// and kinds, and each page's spec, inbox line, and what goes with it, made
// again only when a route writes that page, so a poll reads no file. Also
// the agents' waits, which live in memory alone, and the inbox drawn from
// it all.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { askState } from "../../../ask/lib/answers.mjs";
import { readLive } from "../../../ask/lib/live.mjs";
import { answersPath, askDir, ID, isArchived, readSpec } from "../../../ask/lib/store.mjs";
import { ANSWERED_DAYS } from "../../../ask/lib/view/serve.mjs";
import { SEEN_MS } from "../../../ask/lib/view/waiting.mjs";
import { cleanKinds, specProblem } from "../check.mjs";
import { laterDigest } from "../digest.mjs";
import { maySee, PROJECT, waitsOn } from "../store.mjs";

/** The most questions left for later an inbox line names: a page's worth, so one page never weighs on every poll. */
const LATER_LINE = 60;
/** Where a page's questions left for later stand in the asker's log, beside the page: brought in, or resolved. */
export const LATER_STATE = "later-state.json";
export const LATER_STATES = ["pulled", "resolved"];

/** A JSON file, or null when it is not there or does not parse. */
export const readJson = (file) => {
  try {
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
  } catch {
    return null;
  }
};

/**
 * The projects and pages under `projectsDir`, read once at the start, and
 * each page again as `refresh` is told it was written. `log` says a page
 * this server's check now refuses.
 */
export function pageCache(projectsDir, log) {
  const viewOf = (key) => join(projectsDir, key);
  const keyOf = (key, id) => `${key}/${id}`;

  // --- what every request reads, kept in memory -------------------------------------------
  const projects = new Map();
  const pages = new Map(); // key/id → { spec, asked, line, version }
  // The pages an inbox poll walks: every page but those answered more than ANSWERED_DAYS ago, which a poll moves out
  // as it comes to them. A write to one refreshes it, which brings it back (PERF-2).
  const listed = new Map(); // key/id → the same entry as pages'
  const waits = new Map(); // key/id → { since, seen, by }
  let version = 0;
  function loadProject(key) {
    try {
      const meta = JSON.parse(readFileSync(join(viewOf(key), "project.json"), "utf8"));
      projects.set(key, { key, name: String(meta.name || key), view: viewOf(key), kinds: cleanKinds(meta.kinds) ?? {} });
    } catch {
      projects.delete(key);
    }
  }
  // Each page's spec as last read and checked, by when its file was written: only a publish writes it, while every
  // answer, status, and reply calls refresh, so those read and check it again only when it changed.
  const specs = new Map(); // key/id → { at, size, ino, spec, problem }
  const specOf = (p, key, id) => {
    const file = join(askDir(p.view, id), "spec.json");
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat) { specs.delete(keyOf(key, id)); return { spec: null, problem: "" }; }
    const kept = specs.get(keyOf(key, id));
    if (kept && kept.at === stat.mtimeMs && kept.size === stat.size && kept.ino === stat.ino) return kept;
    const spec = readSpec(p.view, id);
    const fresh = { at: stat.mtimeMs, size: stat.size, ino: stat.ino, spec, problem: spec ? specProblem(spec, id) : "" };
    specs.set(keyOf(key, id), fresh);
    return fresh;
  };
  /** Make a page's entry again from its files: after a publish, or a write to it. */
  function refresh(key, id, { published = false } = {}) {
    const p = projects.get(key);
    const { spec, problem } = p ? specOf(p, key, id) : { spec: null, problem: "" };
    if (!spec || problem) {
      // A kept page this server's check now refuses, such as one past a newer limit, is said in the log, not dropped unseen.
      if (spec && problem) log(`${key}/${id} is not served: ${problem}`);
      pages.delete(keyOf(key, id));
      listed.delete(keyOf(key, id));
      return;
    }
    const asked = new Date(statSync(join(askDir(p.view, id), "spec.json")).mtimeMs).toISOString();
    const { state, open, answers } = askState(p.view, id, spec);
    const live = spec.live ? readLive(p.view, id) : null;
    const answeredAt = existsSync(answersPath(p.view, id)) ? statSync(answersPath(p.view, id)).mtimeMs : 0;
    // Who asked it, as the server stamped it at its publish, and its pull request as their kit last saw it.
    const origin = readJson(join(askDir(p.view, id), "origin.json")) ?? {};
    // The inbox has the state alone; when it was looked at goes on the page, so a look that finds the same state draws no inbox again.
    const work = origin.pr ? { pr: origin.pr, prState: origin.prState } : null;
    // A page of questions left for later says where they came from, and each one's Q-ID, so the inbox labels and groups it,
    // and a kit finds its own: the words as a digest, and no more than a page's worth, since every poll carries the line.
    // Where each stands, kept in memory for the page, which shows it; the line counts them.
    const stood = spec.later ? (readJson(join(askDir(p.view, id), LATER_STATE)) ?? {}) : {};
    const count = (state) => Object.values(stood).filter((each) => each?.state === state).length;
    const later = spec.later ? { source: { id: spec.later.source.id, title: spec.later.source.title, at: spec.later.source.at }, questions: Object.values(spec.later.questions).slice(0, LATER_LINE).map((q) => ({ qid: q.qid, needs: q.needs, chunk: q.chunk, digest: laterDigest(q.text) })), pulled: count("pulled"), resolved: count("resolved") } : null;
    const line = { id, title: spec.title, template: spec.template, questions: spec.questions.length, open, state, asked, sent: answers?.submitted ?? null, asker: spec.asker ?? null, ...(later ? { later } : {}), ...(origin.by ? { askedBy: origin.by } : {}), ...(work ? { origin: work } : {}), last: Math.max(Date.parse(asked), answeredAt), ...(isArchived(p.view, id, asked) ? { archived: true } : {}), ...(live ? { live: { state: live.state, step: live.step, progress: live.progress, at: live.at } } : {}) };
    // Its chunks change only when it is published, as they are each time; any other write to it reads them no more.
    const had = pages.get(keyOf(key, id));
    const entry = { spec, asked, line, origin, roles: readJson(join(askDir(p.view, id), "team.json")) ?? [], chunks: had && !published ? had.chunks : (readJson(join(askDir(p.view, id), "chunks.json")) ?? []), laterState: spec.later ? Object.fromEntries(Object.entries(stood).filter(([, each]) => each?.state).map(([q, each]) => [q, { state: each.state, at: each.at }])) : null, version: ++version };
    pages.set(keyOf(key, id), entry);
    listed.set(keyOf(key, id), entry);
  }
  for (const key of readdirSync(projectsDir).filter((k) => PROJECT.test(k))) {
    loadProject(key);
    if (!projects.has(key) || !existsSync(join(viewOf(key), "ask"))) continue;
    for (const id of readdirSync(join(viewOf(key), "ask")).filter((x) => ID.test(x))) refresh(key, id);
  }
  const waitingSince = (k) => {
    const w = waits.get(k);
    return w && Date.now() - w.seen < SEEN_MS ? w.since : null;
  };

  /** Take a page out of memory, before its folder goes, so no write lands in it meanwhile. */
  function forget(key, id) {
    const k = keyOf(key, id);
    waits.delete(k);
    pages.delete(k);
    listed.delete(k);
    specs.delete(k);
    version += 1;
  }

  /** The inbox, from memory: the pages the person sees, each saying whether it waits on them. */
  function inboxOf(who, brief) {
    const items = [];
    const now = Date.now();
    for (const [k, page] of listed) {
      // An answered page past its days leaves the walk before anything is copied; a write to it brings it back.
      if (page.line.state === "answered" && now - page.line.last > ANSWERED_DAYS * 86_400_000) {
        listed.delete(k);
        continue;
      }
      const key = k.split("/")[0];
      const p = projects.get(key);
      if (!p || !maySee(who, key, page.spec)) continue;
      const { last, ...line } = page.line;
      const waiting = line.state === "waiting" || line.state === "partial" ? waitingSince(k) : null;
      const { assigned, sentBy, sentAt } = brief(key, line.id);
      // A client's line says who asked it, not the team's branch, pull request, or whose agent waits.
      const { origin: work, asker: from, ...plain } = line;
      const told = who.client ? { ...plain, asker: from ? { project: from.project ?? "" } : null } : { ...line, ...(waiting && waits.get(k)?.by ? { waitingBy: waits.get(k).by } : {}) };
      items.push({ key, project: p.name, ...told, waitingSince: waiting, mine: line.askedBy === who.name, forYou: waitsOn(who, page.spec) || assigned.includes(who.name), ...(sentBy ? { sentBy, sentAt } : {}), href: `/${key}/ask/${line.id}/` });
    }
    const rank = { waiting: 0, partial: 1, status: 2, answered: 3 };
    return items.sort((a, b) => rank[a.state] - rank[b.state] || b.asked.localeCompare(a.asked));
  }

  return { viewOf, keyOf, projects, pages, waits, loadProject, refresh, waitingSince, forget, inboxOf };
}

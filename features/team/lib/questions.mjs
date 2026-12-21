// Open questions on a team server: the questions left for later on an ask
// page go there as one page for the roles they need (later.mjs), so they are
// answered while their asker's branch is still open, not after it merges.
//
//   wf ask record <id>       (with teamServer) publishes the questions it left for later, as one page
//   wf question inbox        the asks on the team server waiting on you, open questions first
//   wf question pull         answers to this branch's open questions there, noted under each in the log
//   wf question publish <Q-ID> ...   send open questions to the server, as when record could not, or for a new role
//   wf question resolve <Q-ID>   (in docs) archives its page there once none of its questions is open, through closeQuestion
//
// A page names the Q-IDs it answers, so any clone of the branch finds it on
// the server. .cache/view/team-questions.json keeps which page each answer
// was brought in from, so each comes in once; a page from before v2.4.0, one
// question each, is found through it alone, as is one the inbox no longer
// lists. Only a page this person published is theirs to bring answers from.

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { basename, join } from "node:path";

import { askDir, readSpec } from "../../ask/lib/life/store.mjs";
import { buildPage, readAnswers } from "../../ask/lib/page.mjs";
import { againWords } from "../../ask/lib/life/answers.mjs";
import { againStep } from "../../ask/lib/life/later.mjs";
import { answered } from "../../ask/lib/life/answers.mjs";
import { asker } from "../../ask/lib/view/hub.mjs";
import { loadConfig, projectRoot, readText } from "../../config/lib/config.mjs";
import { localToday } from "../../../shared/dates.mjs";
import { writeWhole } from "../../../shared/files.mjs";
import { askedOn, noteAnswer, questionNote, questionRows, UNTIED } from "../../docs/lib/logs/questions.mjs";
import { kindsFor } from "../../../shared/kinds.mjs";
import { printable } from "../../../shared/words.mjs";
import { VIEW_DIR } from "../../ask/lib/view/view.mjs";
import { archivePage, call, publishPage, sayLater, sayOrigin, teamFor } from "./client.mjs";
import { changedSince } from "./docchecks.mjs";
import { laterDigest } from "./digest.mjs";
import { answerWords, publishLater, stateOf } from "./later.mjs";
import { prFor, prsByBranch } from "./origin.mjs";
import { inPool } from "./pool.mjs";

const keptFile = (view) => join(view, "team-questions.json");

/** Write what the team server holds of this clone's questions, making .cache/view on a clone that has published none. */
const keep = (view, kept) => {
  mkdirSync(view, { recursive: true });
  writeWhole(keptFile(view), `${JSON.stringify(kept, null, 2)}\n`);
};
const readKept = (view) => {
  try {
    return existsSync(keptFile(view)) ? JSON.parse(readFileSync(keptFile(view), "utf8")) : {};
  } catch {
    return {};
  }
};
const clip = (text, most) => {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  return s.length > most ? `${s.slice(0, most - 1)}…` : s;
};
/** Whether the log already has this answer from the team server under the question, as another clone of the branch brought it in. */
function inLog(text, qid, said) {
  const lines = String(text).split("\n");
  const at = lines.findIndex((l) => l.startsWith(`- **${qid}.**`));
  if (at === -1) return false;
  // The detail bullet itself may be the answer, as noteAnswer writes it under a row with no detail.
  for (let i = at; i < lines.length && (i === at || /^\s+\S/.test(lines[i])); i++) if (lines[i].includes(", on the team server, ") && lines[i].endsWith(`): ${said}`)) return true;
  return false;
}
const openText = (root, config) => (existsSync(join(root, config.logs.openQuestions)) ? readText(join(root, config.logs.openQuestions)) : "");

/**
 * Where on the team server each open question of `rows` is asked: Q-ID to
 * { page, question, grouped, needs, asked }. Only a page this person
 * published, as the server stamps it, is theirs to bring answers from: any
 * member can publish a page naming any Q-ID. Of theirs, one from another
 * branch is another question of the same ID unless its words are the
 * row's. The newest page asking a Q-ID is its place. An archived page,
 * which a resolve leaves, is no question's place: one reopened since is sent
 * again. A page the inbox no longer lists, answered long ago or archived by
 * someone while its questions are open, and one from before v2.4.0, are found
 * from this clone's kept file.
 */
async function placesOf(team, view, rows, branch) {
  const places = new Map();
  const got = await call(team, "/__hub/inbox");
  const items = (got.items ?? []).filter((i) => i.key === team.project && i.later && i.mine);
  for (const i of items) {
    for (const q of i.later.questions ?? []) {
      const row = rows.get(q.qid);
      if (!row || (i.asker?.branch !== branch && laterDigest(row.question) !== q.digest)) continue;
      const had = places.get(q.qid);
      if (!had || String(had.asked) < String(i.asked)) places.set(q.qid, { page: i.id, question: q.qid.toLowerCase(), grouped: true, needs: q.needs, asked: i.asked });
    }
  }
  for (const [qid, e] of Object.entries(readKept(view))) {
    if (!rows.has(qid) || places.has(qid)) continue;
    // A page before v2.4.0 asked its one question as "answer".
    const old = !e.question || e.question === "answer";
    // Found here, a page is this question's only while it is as kept: anyone may publish over a page's id.
    places.set(qid, old ? { page: e.page, question: "answer", grouped: false, hash: e.hash ?? null } : { page: e.page, question: e.question, grouped: true, needs: e.needs ?? null, asked: "", hash: e.hash ?? null, kept: true });
  }
  return places;
}

/** Say where the questions brought in or resolved stand, one call for each page, a few at once; a server that cannot say it yet is no reason to stop. */
async function sayAll(team, said) {
  const byPage = new Map();
  for (const { page, question, state } of said) byPage.set(page, [...(byPage.get(page) ?? []), { question, state }]);
  await inPool([...byPage], ([page, questions]) => sayLater(team, page, questions).catch(() => {}));
}

/** Each page of `places` read once, a few at once: its state with its spec, or null when it is gone. */
async function readPlaces(team, places, states) {
  const pages = [...new Set([...places.values()].map((p) => p.page))].filter((id) => !states.has(id));
  const read = await inPool(pages, (id) => stateOf(team, id, { spec: true }));
  pages.forEach((id, i) => states.set(id, read[i]));
}

/**
 * Bring one question's answer into the log, once a page's version. `states`
 * keeps each page's state across the questions of one run. Gives { state,
 * value, brought }, with state null for a page no longer there, and
 * `foreign` for a page from before v2.4.0 published there again since.
 */
async function pullFrom(ctx, qid, place, states, log) {
  const { team, root, config, view } = ctx;
  if (!states.has(place.page)) states.set(place.page, await stateOf(team, place.page, { spec: true }));
  const s = states.get(place.page);
  const kept = readKept(view);
  if (!s) {
    if (kept[qid]?.page === place.page) {
      delete kept[qid];
      keep(view, kept);
    }
    log(`${qid}: its page is no longer on the team server.`);
    return { state: null, brought: false };
  }
  // A page found from the kept file, or from before v2.4.0, is this question's only while it is the one kept here.
  if ((!place.grouped || place.kept) && place.hash && s.hash !== place.hash) {
    log(`${qid}: ${place.page} on the team server was published again since, from elsewhere, so it is not this question's page now; its answer is left there.`);
    return { state: s, brought: false, foreign: true };
  }
  const had = kept[qid];
  if (had?.pulled && had.page === place.page && had.hash === s.hash) return { state: s, brought: false };
  const value = s.answers?.answers?.[place.question];
  const q = s.spec?.questions?.find((each) => each.id === place.question) ?? null;
  // An answer not finished, such as a grid half placed, waits for the rest; one left to the agent or for later is said as it is.
  if (!value || (q && !value.decide && !answered(value, q))) return { state: s, brought: false };
  const said = answerWords(value, q);
  if (!said) return { state: s, brought: false };
  const by = printable(s.answers?.by?.[place.question] ?? "someone");
  const pulled = { ...readKept(view), [qid]: { ...readKept(view)[qid], page: place.page, question: place.question, hash: s.hash, pulled: new Date().toISOString() } };
  // Brought in already, by another clone of the branch, is not noted twice.
  if (inLog(openText(root, config), qid, said)) {
    keep(view, pulled);
    return { state: s, brought: false };
  }
  noteAnswer(root, config, qid, `Answer (${by}, on the team server, ${localToday()}): ${said}`);
  keep(view, pulled);
  // The page says it was brought in, with the rest of its page's, once the run has brought in what it will.
  if (place.grouped && s.spec?.later?.questions && Object.hasOwn(s.spec.later.questions, place.question)) ctx.said?.push({ page: place.page, question: place.question, state: "pulled" });
  const role = value.decide === "later" && value.for ? printable(value.for) : "";
  const when = value.decide === "later" && value.again ? ` They asked for it again ${againWords(value.again)}: ${againStep(root, config, value.again)}.` : "";
  if (value.decide === "later" && role) log(`${qid}: ${by} left it for later again, for ${role}.${when} Change its Needs to ${role}, then npx wf question publish ${qid} sends it again.`);
  else if (value.decide === "later") log(`${qid}: ${by} left it for later again.${when} It stays open for ${place.needs ?? "its role"}; answer it in chat, or change its Needs and npx wf question publish ${qid} sends it to them.`);
  else log(`${qid}: ${by} answered: “${clip(said, 300)}”. Make it a decision, then npx wf question resolve ${qid} "<D-ID>".`);
  return { state: s, value, brought: true };
}

/**
 * Send a page of questions left for later again, with the log's words for
 * those reworded since: each says it was reworded, and what it asked before,
 * as a review marks a comment outdated. Its answers already given are
 * brought in first, by the caller. Its pictures are this clone's copies when
 * it published the page as it is there; else it goes without them, which is
 * said. Gives { address, reworded }, or null when none was reworded.
 */
async function resendReworded(ctx, page, s, rows, log) {
  const { root, view, config, team } = ctx;
  const local = readSpec(view, page);
  const base = local?.hash === s.hash ? local : s.spec;
  const later = structuredClone(base.later);
  const reworded = [];
  for (const q of base.questions) {
    const l = later.questions[q.id];
    const row = l && rows.get(l.qid);
    if (row && row.question !== l.text) reworded.push({ q, l, row });
  }
  if (!reworded.length) return null;
  // Building the page again clears its own pictures first, so this clone's copies are read from beside it.
  const own = base === local && existsSync(join(askDir(view, page), "p"));
  const aside = join(view, "ask", `${page}.before`);
  if (own) {
    rmSync(aside, { recursive: true, force: true });
    cpSync(join(askDir(view, page), "p"), aside, { recursive: true });
  }
  try {
    const date = localToday();
    const copy = (pic) => ({ ...pic, from: join(aside, basename(pic.src)) });
    const carried = Object.fromEntries(base.questions.map((q) => [q.id, { ...q, pictures: own ? (q.pictures ?? []).map(copy) : [], compare: own && q.compare ? q.compare.map(copy) : null }]));
    for (const { q, l, row } of reworded) {
      carried[q.id].text = clip(row.question, 2000);
      carried[q.id].detail = clip(`Reworded ${date}; it asked: “${l.text}”.${q.detail ? ` ${q.detail}` : ""}`, 1000);
      l.text = row.question;
    }
    if (!own && base.questions.some((q) => q.pictures?.length || q.compare)) log(`${page}: sent again without its pictures, as this clone did not publish the page as it is there.`);
    const raw = { id: base.id, title: base.title, template: base.template, intro: base.intro, ...(base.for ? { for: base.for } : {}), ...(base.from ? { from: base.from } : {}), ...(base.chunk ? { chunk: base.chunk } : {}), questions: base.questions.map((q) => ({ id: q.id, text: "A question carried whole.", type: "text" })) };
    const who = asker(root);
    const kinds = kindsFor(config);
    // Read back from the server, its sections bring no picture: their paths are another machine's word.
    const sections = own ? base.sections : (base.sections ?? []).map((section) => ({ ...section, blocks: section.blocks.filter((b) => b.type !== "pictures") }));
    const { spec } = buildPage(root, view, raw, kinds, {}, { asker: who, ctx: { config }, carried, later, sections });
    const address = await publishPage(team, view, spec, { kinds, config, name: config.project?.name || team.project, root, origin: await prFor(root, who.branch) });
    // Kept for the page's questions still open here, and not sent on a page of their own since.
    const kept = readKept(view);
    for (const l of Object.values(later.questions)) {
      if (!rows.has(l.qid) || (kept[l.qid] && kept[l.qid].page !== page)) continue;
      kept[l.qid] = { ...kept[l.qid], page, question: l.qid.toLowerCase(), hash: spec.hash, needs: l.needs, digest: laterDigest(l.text), published: true, pulled: null };
    }
    keep(view, kept);
    return { address, reworded: reworded.map(({ l }) => l.qid) };
  } finally {
    rmSync(aside, { recursive: true, force: true });
  }
}

/** Keep each question of a page sent, as published from here: its page, its hash, and who it needs. */
function keepSent(view, page) {
  const kept = readKept(view);
  for (const it of page.items) kept[it.qid] = { page: page.id, question: it.qid.toLowerCase(), hash: page.hash, needs: it.needs, digest: laterDigest(it.text), published: true, pulled: null };
  keep(view, kept);
}

/**
 * Publish open questions of the log to the team server, those left for
 * later on one ask page together, each as it was asked there when that
 * page is on this machine, else as the server has it, else in the log's
 * words. Gives the pages, each sent or with its error.
 */
async function sendQuestions(ctx, pending, states, log) {
  const { root, config, view, team } = ctx;
  const text = openText(root, config);
  const asked = askedOn(text);
  const sourceOf = new Map([...asked.entries()].map(([where, qid]) => [qid, where.split("#")]));
  const bySource = new Map();
  for (const p of pending) {
    const [page = "", question = ""] = sourceOf.get(p.qid) ?? [];
    if (!bySource.has(page)) bySource.set(page, []);
    bySource.get(page).push({ ...p, sourceQuestion: question });
  }
  const memo = { states };
  const sent = [];
  for (const [page, group] of bySource) {
    const spec = page ? readSpec(view, page) : null;
    if (page && !spec) log(`${group.map((p) => p.qid).join(", ")}: the ask page ${page} is not on this machine, so ${group.length === 1 ? "it goes" : "they go"} as the team server has ${group.length === 1 ? "it" : "them"}, or in the log's words.`);
    const items = group.map((p) => {
      const mine = spec?.questions.find((q) => q.id === p.sourceQuestion) ?? null;
      const there = mine ? null : (p.state?.spec?.questions?.find((q) => q.id === p.place?.question && q.options?.length) ?? null);
      return { qid: p.qid, needs: p.row.needs, chunk: p.row.heading && p.row.heading !== UNTIED ? p.row.heading.split(":")[0].trim() : "none", text: p.row.question, note: questionNote(text, p.qid), question: mine ?? there, fromServer: Boolean(there) };
    });
    // The answers beside them only as given to the page as it is now.
    const answers = spec ? readAnswers(view, page) : null;
    const source = spec ? { spec, answers: answers?.hash === spec.hash ? answers : null, onServer: !spec.local, dir: askDir(view, page) } : null;
    const delivered = new Set();
    for (const done of await publishLater({ root, view, config, kinds: kindsFor(config), team }, { source, items, date: localToday() }, memo)) {
      if (!done.error) {
        keepSent(view, done);
        for (const it of done.items) delivered.add(it.qid);
      }
      sent.push(done);
    }
    // A page from before v2.4.0 that a page sent now replaces is archived, when it is the one published from here: out of the inbox, and kept.
    for (const p of group.filter((each) => delivered.has(each.qid) && each.place && !each.place.grouped && each.place.hash && states.get(each.place.page)?.hash === each.place.hash)) await archivePage(team, p.place.page).catch(() => {});
  }
  return sent;
}

/**
 * Send the questions `record` left for later on one page: the source page
 * and its answers are here. Gives the pages, each { id, address, unchanged,
 * items }, or { items, error } for one that could not be sent.
 */
export async function publishRecorded({ root, view, config, kinds, team }, { spec, answers, later }) {
  const text = openText(root, config);
  const rows = new Map(questionRows(text).map((r) => [r.id, r]));
  const items = later.map(({ qid, question, needs, note, chunk }) => ({ qid, needs, chunk, note, question, text: rows.get(qid)?.question ?? clip(question.text, 160) }));
  const pages = await publishLater({ root, view, config, kinds, team }, { source: { spec, answers, onServer: !spec.local, dir: askDir(view, spec.id) }, items, date: localToday() });
  for (const done of pages) if (!done.error) keepSent(view, done);
  return pages;
}

/**
 * A resolved question's page is archived on the team server once none of
 * its questions is open: out of everyone's inbox, and kept, with its
 * answers and threads. Only a page this branch published, and only by the
 * kit of whoever first asked it, or an admin's. A question sent again on a
 * page of its own since is that page's, not this one's. An answer there not
 * yet brought in is said first.
 * Nothing here fails the resolve; what did not happen is said.
 */
export async function closeQuestion(root, config, qid, log = console.log) {
  const view = join(root, VIEW_DIR);
  const kept = readKept(view);
  const entry = kept[qid];
  const forget = (ids) => {
    const now = readKept(view);
    for (const id of ids) delete now[id];
    keep(view, now);
  };
  try {
    const team = teamFor(config, process.env, root);
    if (!team) return;
    const rows = new Map(questionRows(openText(root, config)).map((r) => [r.id, r]));
    const branch = asker(root).branch;
    // Its page: the one brought in from or published from here, else one this person published from this branch naming it.
    let page = entry?.page ?? null;
    if (!page) {
      const got = await call(team, "/__hub/inbox");
      const items = (got.items ?? []).filter((i) => i.key === team.project && i.later && i.mine && i.asker?.branch === branch && i.later.questions.some((q) => q.qid === qid));
      page = items[0]?.id ?? null;
    }
    if (!page) return;
    const old = entry && (!entry.question || entry.question === "answer");
    if (old && !entry.hash) {
      log(`${qid}: its page ${page} was published by an older kit, which kept no hash of it, so it stays on the team server; an admin can archive it in the team's inbox.`);
      return;
    }
    const s = await stateOf(team, page, { spec: true });
    if (!s) {
      forget([qid]);
      log(`${qid}: its page was already gone from the team server.`);
      return;
    }
    const later = s.spec?.later;
    // A page from before v2.4.0 is this question's only while it is the one published from here; a later page, only while it is this branch's.
    if ((!later && entry?.hash && s.hash !== entry.hash) || (later && s.spec?.asker?.branch !== branch)) {
      forget([qid]);
      log(`${qid}: ${page} on the team server ${later ? "is another branch's" : "was published again since, from elsewhere"}, so it is not this question's page now; it stays there.`);
      return;
    }
    const question = later ? qid.toLowerCase() : "answer";
    const q = s.spec?.questions?.find((each) => each.id === question) ?? null;
    const value = s.answers?.answers?.[question];
    const said = entry?.pulled || !value ? "" : answerWords(value, q);
    if (said) log(`${qid}: its page had an answer not yet brought in, from ${printable(s.answers?.by?.[question] ?? "someone")}: “${clip(said, 300)}”.`);
    if (later?.questions && Object.hasOwn(later.questions, question)) await sayLater(team, page, [{ question, state: "resolved" }]).catch(() => {});
    // Its other questions still open, apart from those sent again on a page of their own since.
    const now = readKept(view);
    const still = later ? Object.values(later.questions).map((each) => each.qid).filter((id) => id !== qid && rows.has(id) && (!now[id] || now[id].page === page)) : [];
    if (still.length) {
      forget([qid]);
      log(`${qid}: its page stays on the team server for ${still.join(", ")}, still open.`);
      return;
    }
    await archivePage(team, page);
    forget(later ? Object.values(later.questions).map((each) => each.qid).filter((id) => !now[id] || now[id].page === page) : [qid]);
    log(`${qid}: its page is archived on the team server, as ${later && Object.keys(later.questions).length > 1 ? "its questions are" : "the question is"} resolved; it is out of the inbox, and kept.`);
  } catch (err) {
    log(`${qid}: its page stays on the team server: ${err.message}.`);
  }
}

/** `wf question inbox`: the asks there waiting on you, open questions first, once your own asks' pull requests are said. */
async function questionInbox(ctx, log) {
  const { team, root, view } = ctx;
  const all = (await call(team, "/__hub/inbox")).items ?? [];
  // Your own asks' pull requests, as gh has them now, so the team sees which work has merged: one gh call for all of them.
  const mine = all.filter((x) => x.mine && x.key === team.project && x.state !== "answered" && x.state !== "status").map((i) => readSpec(view, i.id)).filter((s) => s?.asker?.branch);
  if (mine.length) {
    const prs = await prsByBranch(root);
    await inPool(mine.filter((s) => prs.has(s.asker.branch)), (s) => sayOrigin(team, root, s, prs.get(s.asker.branch)));
  }
  const items = all.filter((i) => i.forYou && i.state !== "answered" && i.state !== "status" && i.key === team.project);
  if (!items.length) log("Nothing on the team server waits on you.");
  // Open questions first, each with the Q-IDs it answers, then the other asks for you.
  const named = (i) => (i.later ? `${i.later.questions.map((q) => q.qid).join(", ")}: ${i.title}` : i.title);
  for (const i of [...items.filter((x) => x.id.startsWith("oq-")), ...items.filter((x) => !x.id.startsWith("oq-"))]) log(`${printable(named(i))}  ${team.server}${i.href}`);
  return 0;
}

/** `wf question pull`: the answers there to this branch's open questions, noted under each in the log. */
async function questionPull(ctx, rows, log) {
  const { team, root, config, view } = ctx;
  const places = await placesOf(team, view, rows, asker(root).branch);
  const states = new Map();
  await readPlaces(team, places, states);
  ctx.said = [];
  let brought = 0;
  for (const [qid, place] of places) {
    const got = await pullFrom(ctx, qid, place, states, log);
    if (got.brought) brought++;
    if (got.state === null) log(`${qid}: npx wf question publish ${qid} sends it again.`);
  }
  await sayAll(team, ctx.said);
  if (!brought) log("No new answers to this branch's open questions on the team server.");
  // Reworded in the log since they were sent: the page still asks the old words until it goes again.
  for (const each of changedSince(root, openText(root, config))) log(`${each.id}: its ${each.words ? "words" : "Needs"} changed since its page went to the team server; npx wf question publish ${each.id} sends it again.`);
  return 0;
}

/** `wf question publish <Q-ID> ...`: send open questions there, each answer already given there brought in first. */
async function questionPublish(ctx, rows, args, log) {
  const { team, root, config, view } = ctx;
  for (const qid of args) if (!rows.has(qid)) throw new Error(`${qid} is not in ${config.logs.openQuestions}`);
  const places = await placesOf(team, view, rows, asker(root).branch);
  const states = new Map();
  await readPlaces(team, new Map([...places].filter(([qid]) => args.includes(qid))), states);
  const pending = [];
  const resend = new Map();
  ctx.said = [];
  let code = 0;
  for (const qid of args) {
    const row = rows.get(qid);
    const place = places.get(qid);
    if (!place) {
      pending.push({ qid, row });
      continue;
    }
    // An answer already given there comes in first: a page sent again starts without it.
    const got = await pullFrom(ctx, qid, place, states, log);
    // A page another branch's question of the same ID took is never published over.
    if (got.foreign) {
      log(`${qid}: not sent, so that page stays as it is.`);
      code = 1;
      continue;
    }
    // Passed on to another role: sent once the row says so, not again to the role that passed it on.
    if (got.brought && got.value?.decide === "later" && got.value.for && got.value.for !== row.needs) continue;
    if (got.state && !got.state.archived && place.grouped && (place.needs ?? row.needs) === row.needs) {
      // Reworded in the log since: its page goes again with the new words, once for all of its questions.
      const sentWords = got.state.spec?.later?.questions?.[place.question]?.text;
      if (sentWords != null && sentWords !== row.question) {
        if (!resend.has(place.page)) resend.set(place.page, got.state);
        continue;
      }
      log(`${qid}: already on the team server for ${row.needs}, at ${team.server}/${team.project}/ask/${place.page}/`);
      continue;
    }
    pending.push({ qid, row, place, state: got.state });
  }
  for (const [page, s] of resend) {
    // Every open question of the page is brought in first, not only those named: a page sent again starts without its answers.
    for (const l of Object.values(s.spec?.later?.questions ?? {})) {
      if (args.includes(l.qid) || !rows.has(l.qid)) continue;
      const place = places.get(l.qid);
      if (place?.page === page) await pullFrom(ctx, l.qid, place, states, log);
    }
    // Where its questions stand is said before it goes again, so a reworded question's goes with its old words.
    await sayAll(team, ctx.said.filter((each) => each.page === page));
    ctx.said = ctx.said.filter((each) => each.page !== page);
    try {
      const done = await resendReworded(ctx, page, s, rows, log);
      if (done) for (const qid of done.reworded) log(`${qid}: on the team server with its new words, marked reworded, at ${done.address}`);
    } catch (err) {
      code = 1;
      log(`${page}: not sent again: ${err.message}.`);
    }
  }
  await sayAll(team, ctx.said);
  for (const done of await sendQuestions(ctx, pending, states, log)) {
    const ids = done.items.map((it) => it.qid).join(", ");
    if (done.error) {
      code = 1;
      log(`${ids}: not on the team server yet: ${done.error}.`);
    } else for (const it of done.items) log(`${it.qid}: ${done.unchanged ? "already on the team server as it is" : "on the team server"} for ${it.needs}, at ${done.address}`);
  }
  return code;
}

/** `wf question inbox | pull | publish`, on the project's team server; resolves to the exit code. */
export async function runTeamQuestion([sub, ...args], log = console.log) {
  const root = projectRoot();
  const config = loadConfig(root);
  const team = teamFor(config, process.env, root);
  if (!team) {
    log("This project names no team server; set teamServer.url in .workflow/config.json.");
    return 2;
  }
  const view = join(root, VIEW_DIR);
  const ctx = { team, root, config, view };
  if (sub === "inbox") return questionInbox(ctx, log);
  const rows = new Map(questionRows(openText(root, config)).map((r) => [r.id, r]));
  if (sub === "pull") return questionPull(ctx, rows, log);
  if (sub === "publish" && args.length && args.every((a) => /^Q-\d+$/.test(a))) return questionPublish(ctx, rows, args, log);
  log("Usage: wf question inbox | pull | publish <Q-ID> ...   (with a team server)");
  return 2;
}

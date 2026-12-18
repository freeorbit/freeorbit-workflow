// The page of the questions left for later on one ask page in one record: each question as it was asked, with its
// options, their reasons, the recommendation, its details and pictures, and the note left with it, under a section
// that says where they came from: the source page's intro, the questions answered beside them, and a link to it.
//
//   oq-<source page>-<6 hex>      one page per source page, branch, and set of Q-IDs, so two branches never share one
//
// The page's `later` names, for each of its questions, the Q-ID it answers, who it needs, its chunk, and its words in
// the open questions log, so the inbox labels and groups it, and any clone of the branch finds it (questions.mjs).

import { createHash } from "node:crypto";
import { join } from "node:path";

import { answerLine, answered } from "../../ask/lib/answers.mjs";
import { buildPage } from "../../ask/lib/page.mjs";
import { asker } from "../../ask/lib/view/hub.mjs";
import { pageAddress, pageState, publishPage } from "./client.mjs";
import { prFor } from "./origin.mjs";

/** The most questions answered beside them that a page shows: enough to see the decision they were part of. */
const SIBLINGS = 30;
const clip = (text, most) => {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  return s.length > most ? `${s.slice(0, most - 1)}…` : s;
};
/** An answer as a line of plain words, as answerLine says it, without its Markdown. */
export const plainAnswer = (q, value) => answerLine(q, value).replace(/\*\*/g, "");

/** A page's state there, or null when it is not there; a server that does not answer still throws. */
export const stateOf = (team, id, opts = {}) => pageState(team, id, opts).catch((err) => {
  if (err.status === 404) return null;
  throw err;
});

/** The page's id: the source page's, then six hex of the branch, the source, and the Q-IDs, within an id's 64 characters. */
export function laterPageId(sourceId, qids, branch) {
  const hex = createHash("sha256").update(`${branch}\n${sourceId}\n${[...qids].sort().join(",")}`).digest("hex").slice(0, 6);
  return `${`oq-${sourceId}`.slice(0, 57).replace(/-+$/, "")}-${hex}`;
}

/**
 * A question as it goes on the page: its own id, the role it needs, and the
 * note and the question it followed in its detail. Its pictures are the
 * copies its source page made when it was asked (`from`, which buildPage
 * reads and drops), so the page shows what was asked whatever the project
 * holds now; a question read back from the server brings none, since its
 * paths are another machine's word. A data model its details named is the
 * source page's, which this page has not, so those details go.
 */
function carriedQuestion(q, { id, needs, note, after, forTeam, pictureDir, fromServer }) {
  // The server's copy's detail may say what the team answered before it; a client's page takes none of it.
  const own = forTeam || !fromServer ? String(q.detail ?? "") : "";
  const detail = [own, note && !own.includes(`Left for later: ${note}`) && `Left for later: ${note}`, forTeam && after].filter(Boolean).join(" ");
  const copy = (pic) => ({ ...pic, from: join(pictureDir, pic.src) });
  return {
    ...q,
    id,
    role: needs,
    showIf: null,
    record: "",
    owners: [],
    defer: true,
    detail: clip(detail, 1000),
    pictures: pictureDir ? (q.pictures ?? []).map(copy) : [],
    compare: pictureDir && q.compare ? q.compare.map(copy) : null,
    more: (q.more ?? []).filter((b) => !(b.type === "erd" && b.page)),
  };
}

/**
 * The page for one group of questions left for later: the raw spec, the
 * questions carried whole, and its `later`. `source` is { spec, answers,
 * onServer, dir } for the page they came from, its answers only when they
 * are to it as it is, and `dir` where its pictures were copied; or null when
 * only the log's rows are known. Each item is { qid, needs, chunk, text,
 * note, question, fromServer }: its question the source's, checked there,
 * the server's copy, or null to ask the log's words. A page for anyone not
 * of the team's roles, such as the client, names neither the team's page
 * nor what was said on it.
 */
export function laterPage({ source, items, branch, team, date, isTeam = (needs) => needs !== "client" }) {
  const spec = source?.spec ?? null;
  const answers = source?.answers?.answers ?? {};
  const needs = [...new Set(items.map((it) => it.needs))];
  // A client sees the page only to answer it: never the team's page, its intro, or the team's answers. A page for a
  // client by name, or anyone not of the team's roles, is a client's page.
  const forTeam = needs.every(isTeam);
  const sourceId = forTeam ? (spec?.id ?? "open-questions") : "client";
  const title = forTeam ? (spec?.title ?? "the open questions log") : "questions for the client";
  const id = laterPageId(sourceId, items.map((it) => it.qid), branch);
  const carried = {};
  const questions = items.map((it) => {
    const qid = it.qid.toLowerCase();
    if (!it.question) return { id: qid, text: clip(it.text, 160), type: "text", role: it.needs, ...(it.note ? { detail: clip(`Left for later: ${it.note}`, 300) } : {}) };
    const parent = it.question.showIf && spec ? spec.questions.find((q) => q.id === it.question.showIf.question) : null;
    const after = parent ? `Asked after “${clip(parent.text, 160)}”, answered ${answers[parent.id] ? plainAnswer(parent, answers[parent.id]) : "nothing yet"}.` : "";
    carried[qid] = carriedQuestion(it.question, { id: qid, needs: it.needs, note: it.note, after, forTeam, pictureDir: it.fromServer ? null : (source?.dir ?? null), fromServer: Boolean(it.fromServer) });
    // Its place on the page, which the question carried whole takes.
    return { id: qid, text: "A question carried whole.", type: "text", role: it.needs };
  });
  const left = new Set(items.map((it) => it.question?.id).filter(Boolean));
  const beside = forTeam && spec ? spec.questions.filter((q) => !left.has(q.id) && answers[q.id] && answers[q.id].decide !== "later" && answered(answers[q.id], q)).slice(0, SIBLINGS) : [];
  const blocks = forTeam
    ? [
        ...(spec?.intro ? [{ type: "text", text: clip(spec.intro, 3000) }] : []),
        ...(beside.length ? [{ type: "table", title: "Answered beside them", columns: ["Question", "Answer"], rows: beside.map((q) => [clip(q.text, 300), clip(plainAnswer(q, answers[q.id]), 300)]) }] : []),
        ...(source?.onServer && team && spec ? [{ type: "text", text: `[Open the page they came from](${pageAddress(team, spec.id)})` }] : []),
      ]
    : [];
  const n = items.length;
  const raw = {
    id,
    title: clip(forTeam ? `Left for later: ${title}` : "Questions left for later, for you", 100),
    template: "decision",
    intro: forTeam
      ? `${n === 1 ? "A question" : `${n} questions`} left for later on the ask page “${clip(title, 120)}”, for ${needs.join(", ")}. Answer each on its own; each answer reaches whoever asked, before their work merges.`
      : `${n === 1 ? "A question" : `${n} questions`} left for later, for you. Answer each on its own.`,
    for: needs,
    ...(spec?.from ? { from: spec.from } : {}),
    ...(spec?.chunk ? { chunk: spec.chunk } : {}),
    sections: [...(blocks.length ? [{ title: "Where these came from", blocks }] : []), { title: n === 1 ? "The question" : "The questions", blocks: [{ type: "questions" }] }],
    questions,
  };
  const later = {
    source: { id: sourceId, title: clip(title, 400), at: date },
    questions: Object.fromEntries(items.map((it) => [it.qid.toLowerCase(), { qid: it.qid, needs: it.needs, chunk: it.chunk || "none", text: it.text }])),
  };
  return { raw, carried, later };
}

/**
 * Publish the questions left for later on one source page as their pages:
 * the team's on one, a client's on another, so a client sees no team
 * answer. A page already there as it is now is left alone. `memo` keeps who
 * asks, the pull request, and the pages' states read already across one
 * run. Gives, for each page, { id, address, unchanged, hash, items }, or
 * { items, error } for one that could not be sent.
 */
export async function publishLater({ root, view, config, kinds, team }, { source, items, date }, memo = {}) {
  memo.asker ??= asker(root);
  memo.states ??= new Map();
  // The team's questions on one page; any other's, the client's or a name's, on another.
  const roles = new Set((config.roles ?? []).filter((role) => role !== "client"));
  // A role with a specialty, such as developer:frontend, is its role's.
  const isTeam = (needs) => roles.has(needs) || roles.has(String(needs).split(":")[0]);
  const groups = [items.filter((it) => isTeam(it.needs)), items.filter((it) => !isTeam(it.needs))].filter((g) => g.length);
  const out = [];
  for (const group of groups) {
    try {
      const { raw, carried, later } = laterPage({ source, items: group, branch: memo.asker.branch, team, date, isTeam });
      const { spec } = buildPage(root, view, raw, kinds, {}, { asker: memo.asker, ctx: { config }, carried, later });
      const there = memo.states.has(spec.id) ? memo.states.get(spec.id) : await stateOf(team, spec.id);
      // An archived page, out of everyone's inbox, is sent again, which brings it back, though it is as it was.
      const unchanged = there?.hash === spec.hash && !there.archived;
      if (!unchanged && memo.origin === undefined) memo.origin = await prFor(root, memo.asker.branch);
      const address = unchanged ? pageAddress(team, spec.id) : await publishPage(team, view, spec, { kinds, config, name: config.project?.name || team.project, root, origin: memo.origin });
      out.push({ id: spec.id, address, unchanged, hash: spec.hash, items: group });
    } catch (err) {
      out.push({ items: group, error: err.message });
    }
  }
  return out;
}

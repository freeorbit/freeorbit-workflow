// The page of the questions left for later on one ask page in one record: each question as it was asked, with its
// options, their reasons, the recommendation, its details and pictures, and the note left with it, under a section
// that says where they came from: the source page's intro, the questions answered beside them, and a link to it.
//
//   oq-<source page>-<6 hex>      one page per source page, branch, and set of Q-IDs, so two branches never share one
//
// The page's `later` names, for each of its questions, the Q-ID it answers, who it needs, its chunk, and its words in
// the open questions log, so the inbox labels and groups it, and any clone of the branch finds it (questions.mjs).

import { createHash } from "node:crypto";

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

/** A question as it goes on the page: its own id, the role it needs, and the note and the question it followed in its detail. */
function carriedQuestion(q, id, needs, note, after) {
  // A question carried from a page of questions left for later says its note already.
  const detail = [q.detail, note && !String(q.detail).includes(`Left for later: ${note}`) && `Left for later: ${note}`, after].filter(Boolean).join(" ");
  return { ...q, id, role: needs, showIf: null, record: "", owners: [], defer: true, detail: clip(detail, 1000) };
}

/**
 * The page for one group of questions left for later: the raw spec, the
 * questions carried whole, and its `later`. `source` is { spec, answers,
 * onServer } for the page they came from, or null when only the log's rows
 * are known; each item is { qid, needs, chunk, text, note, question }, its
 * question the source's, checked there, or null to ask the log's words.
 */
export function laterPage({ source, items, branch, team, date }) {
  const spec = source?.spec ?? null;
  const answers = source?.answers?.answers ?? {};
  const sourceId = spec?.id ?? "open-questions";
  const title = spec?.title ?? "the open questions log";
  const id = laterPageId(sourceId, items.map((it) => it.qid), branch);
  const needs = [...new Set(items.map((it) => it.needs))];
  // A client sees the page only to answer it: never the team's answers beside it, or the team's page.
  const forTeam = !needs.includes("client");
  const carried = {};
  const questions = items.map((it) => {
    const qid = it.qid.toLowerCase();
    if (!it.question) return { id: qid, text: clip(it.text, 160), type: "text", role: it.needs, ...(it.note ? { detail: clip(`Left for later: ${it.note}`, 300) } : {}) };
    const parent = it.question.showIf ? spec?.questions.find((q) => q.id === it.question.showIf.question) : null;
    const after = parent ? `Asked after “${clip(parent.text, 160)}”, answered ${answers[parent.id] ? plainAnswer(parent, answers[parent.id]) : "nothing yet"}.` : "";
    carried[qid] = carriedQuestion(it.question, qid, it.needs, it.note, after);
    // Its place on the page, which the question carried whole takes.
    return { id: qid, text: "A question carried whole.", type: "text", role: it.needs };
  });
  const left = new Set(items.map((it) => it.question?.id).filter(Boolean));
  const beside = forTeam && spec ? spec.questions.filter((q) => !left.has(q.id) && answers[q.id] && answers[q.id].decide !== "later" && answered(answers[q.id], q)).slice(0, SIBLINGS) : [];
  const blocks = [
    ...(spec?.intro ? [{ type: "text", text: clip(spec.intro, 3000) }] : []),
    ...(beside.length ? [{ type: "table", title: "Answered beside them", columns: ["Question", "Answer"], rows: beside.map((q) => [clip(q.text, 300), clip(plainAnswer(q, answers[q.id]), 300)]) }] : []),
    ...(forTeam && source?.onServer && team ? [{ type: "text", text: `[Open the page they came from](${pageAddress(team, spec.id)})` }] : []),
  ];
  const n = items.length;
  const raw = {
    id,
    title: clip(`Left for later: ${title}`, 100),
    template: "decision",
    intro: `${n === 1 ? "A question" : `${n} questions`} left for later on the ask page “${clip(title, 120)}”, for ${needs.join(", ")}. Answer each on its own; each answer reaches whoever asked, before their work merges.`,
    for: needs,
    ...(spec?.from ? { from: spec.from } : {}),
    ...(spec?.chunk ? { chunk: spec.chunk } : {}),
    sections: [...(blocks.length ? [{ title: "Where these came from", blocks }] : []), { title: n === 1 ? "The question" : "The questions", blocks: [{ type: "questions" }] }],
    questions,
  };
  const later = {
    source: { id: sourceId, title: clip(title, 400), at: date, branch },
    questions: Object.fromEntries(items.map((it) => [it.qid.toLowerCase(), { qid: it.qid, needs: it.needs, chunk: it.chunk || "none", text: it.text }])),
  };
  return { raw, carried, later };
}

/**
 * Publish the questions left for later on one source page as their pages:
 * the team's on one, a client's on another, so a client sees no team
 * answer. A page already there as it is now is left alone. `memo` keeps who
 * asks and the pull request across one run. Gives, for each page, { id,
 * address, unchanged, hash, items }.
 */
export async function publishLater({ root, view, config, kinds, team }, { source, items, date }, memo = {}) {
  memo.asker ??= asker(root);
  const groups = [items.filter((it) => it.needs !== "client"), items.filter((it) => it.needs === "client")].filter((g) => g.length);
  const out = [];
  for (const group of groups) {
    const { raw, carried, later } = laterPage({ source, items: group, branch: memo.asker.branch, team, date });
    const { spec } = buildPage(root, view, raw, kinds, {}, { asker: memo.asker, ctx: { config }, carried, later });
    const there = await stateOf(team, spec.id);
    const unchanged = there?.hash === spec.hash;
    if (!unchanged && memo.origin === undefined) memo.origin = await prFor(root, memo.asker.branch);
    const address = unchanged ? pageAddress(team, spec.id) : await publishPage(team, view, spec, { kinds, config, name: config.project?.name || team.project, root, origin: memo.origin });
    out.push({ id: spec.id, address, unchanged, hash: spec.hash, items: group });
  }
  return out;
}

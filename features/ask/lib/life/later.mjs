// The page of questions left for later: each question as it was asked, with its options, their reasons, the
// recommendation, its details and pictures, and the note left with it, under a section that says where they came
// from: the source page's intro, the questions answered beside them, and a link to it. A team server gets it from
// wf ask record and wf question publish (features/team/lib/later.mjs); this machine from wf question ask, and wf ask
// record on it notes each answer under its row in the open questions log.
//
//   oq-<source page>-<6 hex>      one page per source page, branch, and set of Q-IDs, so two branches never share one
//
// The page's `later` names, for each of its questions, the Q-ID it answers, who it needs, its chunk, and its words in
// the open questions log, so the inbox labels it, and each answer goes to its row.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { againWords, answerLine, answered } from "./answers.mjs";
import { buildPage, readAnswers } from "../page.mjs";
import { stillToDo } from "../buildorder.mjs";
import { askDir, readSpec } from "./store.mjs";
import { askedOn, noteAnswer, questionNote, questionRows, UNTIED } from "../../../docs/lib/logs/questions.mjs";
import { printable } from "../../../../shared/words.mjs";

/** The most questions answered beside them that a page shows: enough to see the decision they were part of. */
const SIBLINGS = 30;
const clip = (text, most) => {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  return s.length > most ? `${s.slice(0, most - 1)}…` : s;
};
/** An answer as a line of plain words, as answerLine says it, without its Markdown. */
export const plainAnswer = (q, value) => answerLine(q, value).replace(/\*\*/g, "");

/**
 * What a person said to a question left for later, in words for the log:
 * the answer, with its note, or what they left it to. Someone else may have
 * written it, so it is one printable line.
 */
export function answerWords(value, q = null) {
  const note = String(value?.note ?? "").trim();
  const picked = value && (value.choice != null || value.order || value.number != null || value.rows || value.edits || value.fields);
  const label = (list, id) => list?.find((each) => each.id === id)?.label ?? id;
  // A grid, a sort into buckets, or a form says each part, not "below", since the log has no below.
  const parts =
    q && value?.fields ? Object.entries(value.fields).map(([id, v]) => `${label(q.fields, id)}: ${Array.isArray(v) ? v.join(", ") : v}`).join("; ")
    : q && value?.rows ? Object.entries(value.rows).map(([row, opt]) => `${label(q.rows, row)}: ${label(q.options, opt)}`).join("; ")
    : "";
  const main =
    value?.decide === "agent" ? "left it to the agent"
    : value?.decide === "later" ? `left it for later again${value.for ? `, for ${value.for}` : ""}${value.again ? `, asked again ${againWords(value.again)}` : ""}`
    : parts || (q && picked ? plainAnswer(q, value) : String(value?.text ?? value?.other ?? "").trim());
  return printable(main ? (note ? `${main} (note: ${note})` : main) : note).trim();
}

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
 * dir } for the page they came from, its answers only when they are to it
 * as it is, and `dir` where its pictures were copied; or null when only the
 * log's rows are known. `link` is the source page's address, for the team. Each item is { qid, needs, chunk, text,
 * note, question, fromServer }: its question the source's, checked there,
 * the server's copy, or null to ask the log's words. A page for anyone not
 * of the team's roles, such as the client, names neither the team's page
 * nor what was said on it.
 */
export function laterPage({ source, items, branch, link = null, date, isTeam = (needs) => needs !== "client" }) {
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
        ...(link && spec ? [{ type: "text", text: `[Open the page they came from](${link})` }] : []),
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
 * The pages of open questions asked again on this machine, `wf question
 * ask`: those left for later on one ask page together, each as it was asked
 * there when that page is here, else in the log's words. Built here only,
 * whatever team server the config names. Gives each { page, spec, items }.
 */
export function askAgainPages({ root, view, config, kinds }, qids, { date, who, key }) {
  const text = existsSync(join(root, config.logs.openQuestions)) ? readFileSync(join(root, config.logs.openQuestions), "utf8") : "";
  const rows = new Map(questionRows(text).map((row) => [row.id, row]));
  for (const qid of qids) if (!rows.has(qid)) throw new Error(`${qid} is not in ${config.logs.openQuestions}`);
  const sourceOf = new Map([...askedOn(text).entries()].map(([where, qid]) => [qid, where.split("#")]));
  const groups = new Map();
  for (const qid of qids) {
    const [page = "", question = ""] = sourceOf.get(qid) ?? [];
    if (!groups.has(page)) groups.set(page, []);
    groups.get(page).push({ qid, question });
  }
  const out = [];
  for (const [page, group] of groups) {
    const spec = page ? readSpec(view, page) : null;
    const answers = spec ? readAnswers(view, page) : null;
    const items = group.map(({ qid, question }) => {
      const row = rows.get(qid);
      return { qid, needs: row.needs, chunk: row.heading && row.heading !== UNTIED ? row.heading.split(":")[0].trim() : "none", text: row.question, note: questionNote(text, qid), question: spec?.questions.find((q) => q.id === question) ?? null };
    });
    // On this machine every question is the asker's own, so the page shows all of where they came from.
    const source = spec ? { spec, answers: answers?.hash === spec.hash ? answers : null, dir: askDir(view, page) } : null;
    // Its id is its own, never the team server's page of the same questions, whose copy here it would replace.
    const { raw, carried, later } = laterPage({ source, items, branch: `${who.branch}#here`, date, isTeam: () => true });
    // A question reworded in the log since it was asked is asked in the log's words, saying what it asked before, as the
    // team server's page sent again does.
    for (const [id, q] of Object.entries(carried)) {
      const words = later.questions[id]?.text;
      if (words == null || words === String(q.text).replace(/\s+/g, " ").trim()) continue;
      const before = q.text;
      q.text = clip(words, 2000);
      q.detail = clip(`Reworded since it was asked; it asked: “${before}”.${q.detail ? ` ${q.detail}` : ""}`, 1000);
    }
    const built = buildPage(root, view, { ...raw, local: true }, kinds, {}, { asker: who, key, ctx: { config }, carried, later });
    out.push({ page: built.page, spec: built.spec, items, missing: page && !spec ? page : "" });
  }
  return out;
}

/**
 * What to do with a row whose answer asked for it again: move it under a
 * chunk the build order still has to do, or give an untied one its day. A
 * chunk not there, or done, moves nothing: an answer from anyone else takes
 * no question off its own chunk.
 */
export function againStep(root, config, again) {
  const value = String(again);
  if (value.startsWith("date:")) return `give it Revisit when: on ${value.slice(5)}, if no chunk holds it`;
  const chunk = value.slice(6);
  return stillToDo(root, config, chunk) ? `move its row under ${chunk}` : `${chunk} is not a chunk the build order has still to do, so it stays where it is`;
}

/** The answer line `wf ask record` notes under a question asked again here: who is the person at this machine. */
export const askedAgainLine = (page, date, said) => `Answer (on the ask page ${page}, ${date}): ${said}`;

/**
 * `wf ask record` on a page of questions asked again here: each answer goes
 * under its own row in the open questions log, once, for the agent to make
 * a decision and resolve the row. `done` names the questions of the page as
 * it is that were noted before. Gives the lines to print, and the questions
 * noted now.
 */
export function recordLater(root, config, spec, record, date, done = new Map()) {
  const text = existsSync(join(root, config.logs.openQuestions)) ? readFileSync(join(root, config.logs.openQuestions), "utf8") : "";
  const rows = new Map(questionRows(text).map((row) => [row.id, row]));
  const lines = [];
  const noted = [];
  for (const q of spec.questions) {
    const l = spec.later?.questions?.[q.id];
    const value = record?.answers?.[q.id];
    if (!l || !value) continue;
    if (done.has(q.id)) {
      lines.push(`${q.id}: ${l.qid} has this answer already`);
      continue;
    }
    const row = rows.get(l.qid);
    if (!row) {
      lines.push(`${q.id}: ${l.qid} is no longer open; its answer was not noted`);
      continue;
    }
    if (!value.decide && !answered(value, q)) continue;
    const said = answerWords(value, q);
    if (!said) continue;
    noteAnswer(root, config, l.qid, askedAgainLine(spec.id, date, said));
    noted.push(q.id);
    if (value.decide === "later" && value.for && value.for !== row.needs) lines.push(`${q.id}: ${l.qid} left for later again, for ${value.for}; change its Needs to ${value.for}`);
    else if (value.decide === "later") lines.push(`${q.id}: ${l.qid} left for later again${value.again ? `, asked again ${againWords(value.again)}: ${againStep(root, config, value.again)}` : ""}`);
    else lines.push(`${q.id}: ${l.qid} answered: “${clip(said, 300)}”. Make it a decision, then npx wf question resolve ${l.qid} "<D-ID>"`);
  }
  return { lines, noted };
}

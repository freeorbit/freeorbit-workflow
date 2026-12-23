// An ask page's answers: checked against the spec they answer, written as
// Markdown for the agent and the record, and turned into rows of the
// decisions and open-questions logs.

import { idBatch, want } from "../../../docs/lib/ids/reserve.mjs";
import { addDecision, decisionFiles } from "../../../docs/lib/logs/decisions.mjs";
import { addQuestion, askedOn } from "../../../docs/lib/logs/questions.mjs";
import { CHUNK_ID } from "../../../docs/lib/lanes.mjs";
import { stillToDo } from "../buildorder.mjs";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { proofPath, withWalks } from "../../../docs/lib/logs/proof.mjs";
import { git } from "../../../../shared/process.mjs";
import { ACCEPTANCE_ID } from "../../../docs/lib/ids/ids.mjs";
import { lf } from "../../../config/lib/config.mjs";

import { answersPath, askDir } from "./store.mjs";
import { moreAt } from "./more.mjs";
import { RULES } from "../rules.mjs";
import { DECIDE } from "../questions.mjs";

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const NOTE = 5000;
const PINS = 50;

const S = RULES;
const byIdOf = (spec) => new Map(spec.questions.map((each) => [each.id, each]));
/** The questions a page asks with these answers: every one, less follow-ups whose earlier answer does not fit. */
export const asked = (spec, answers) => {
  const byId = byIdOf(spec);
  return spec.questions.filter((q) => S.shown(q, answers ?? {}, byId));
};
const isMap = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));

/** A value an answer gives: neither absent nor empty. */
const given = (value) => value != null && value !== "";

/** A choice: one of the options, several for a many, or other where the question offers it. */
function choiceStep(value, q, out, { ids, problem }) {
  if (!given(value.choice)) return;
  const picks = q.type === "many" ? (Array.isArray(value.choice) ? value.choice : [value.choice]) : [value.choice];
  const known = picks.every((each) => ids.includes(each) || (q.other && each === "other"));
  if (!known || (q.type !== "one" && q.type !== "many")) problem(`${JSON.stringify(value.choice)} is not one of its options`);
  else out.choice = q.type === "many" ? [...new Set(picks)] : picks[0];
}

/** A rank's order: every item once. */
function orderStep(value, q, out, { ids, problem }) {
  if (value.order == null) return;
  const order = Array.isArray(value.order) ? value.order : [];
  if (q.type !== "rank" || order.length !== ids.length || [...order].sort().join() !== [...ids].sort().join()) problem("the order is every item once");
  else out.order = order;
}

/** The words: an answer's text, its other, its note, and a reply to the agent's reply, which does not answer the question. */
function textStep(value, q, out, { problem }) {
  for (const field of ["text", "other", "note", "reply"]) {
    if (!given(value[field])) continue;
    if (typeof value[field] !== "string" || value[field].length > NOTE) problem(`${field} is text of at most ${NOTE} characters`);
    else out[field] = value[field];
  }
}

/** Decided now or left for later, where the question offers it. */
function decideStep(value, q, out, { problem }) {
  if (!given(value.decide)) return;
  if (!DECIDE.includes(value.decide) || !q.defer) problem(`decide is ${q.defer ? DECIDE.join(" or ") : "not offered here"}`);
  else out.decide = value.decide;
}

/** Who a question left for later goes to: a role or the client, which recording checks against the project's roles. */
function forStep(value, q, out, { problem }) {
  if (!given(value.for)) return;
  if (out.decide !== "later") problem('for is only with decide "later"');
  else if (typeof value.for !== "string" || !/^(?:[a-z][a-z-]*(?::[a-z][a-z-]*)?)$/.test(value.for)) problem("for is a role, such as designer, or client");
  else out.for = value.for;
}

/**
 * When a question left for later is asked again: when a chunk starts, or on a
 * date; with none, when its own chunk starts, or with the next ask about its page.
 */
function againStep(value, q, out, { problem }) {
  if (!given(value.again)) return;
  if (out.decide !== "later") problem('again is only with decide "later"');
  else if (!againProblem(value.again)) out.again = value.again;
  else problem(againProblem(value.again));
}

/** A number on the question's scale. */
function numberStep(value, q, out, { problem }) {
  if (value.number == null) return;
  const sc = q.scale;
  if (!S.onScale(sc, value.number)) problem(sc ? `the number is from ${sc.min} to ${sc.max}, by ${sc.step}` : "takes no number");
  else out.number = value.number;
}

/** A grid's or buckets' rows, each placed on one of its options. */
function rowsStep(value, q, out, { ids, problem }) {
  if (value.rows == null) return;
  const rows = q.rows.map((each) => each.id);
  if (!isMap(value.rows) || (q.type !== "grid" && q.type !== "buckets") || !Object.entries(value.rows).every(([k, v]) => rows.includes(k) && ids.includes(v))) problem("rows place each of its rows on one of its options");
  else if (Object.keys(value.rows).length) out.rows = { ...value.rows };
}

/** An edits question's edits, each accepted or rejected. */
function editsStep(value, q, out, { problem }) {
  if (value.edits == null) return;
  const edits = q.edits.map((each) => each.id);
  if (!isMap(value.edits) || q.type !== "edits" || !Object.entries(value.edits).every(([k, v]) => edits.includes(k) && (v === "accept" || v === "reject"))) problem("edits accept or reject each of its edits");
  else if (Object.keys(value.edits).length) out.edits = { ...value.edits };
}

/** A settings row's picks: its switch on or off, and each setting a value it can hold; empty clears one. */
function settingsStep(value, q, out, { problem }) {
  if (!isMap(value.fields)) {
    problem("fields are its settings' values");
    return;
  }
  const kept = {};
  for (const [k, v] of Object.entries(value.fields)) {
    const f = q.fields.find((each) => each.id === k);
    if (q.switch?.id === k && (v === "on" || v === "off")) kept[k] = v;
    else if (!f || S.settingProblem(f, v)) problem(`${k}${f ? `: ${S.settingProblem(f, v)}` : " is not one of its settings"}`);
    else kept[k] = v;
  }
  if (Object.keys(kept).length) out.fields = kept;
}

/** A form's fields: a required one still empty is only open; a value it cannot hold is wrong. */
function fieldsStep(value, q, out, { problem }) {
  if (value.fields == null) return;
  if (q.type === "settings") {
    settingsStep(value, q, out, { problem });
    return;
  }
  if (!isMap(value.fields) || q.type !== "form") {
    problem(q.type === "form" ? "fields are its fields' values" : "takes no fields");
    return;
  }
  const fields = new Map(q.fields.map((f) => [f.id, f]));
  const kept = {};
  for (const [k, v] of Object.entries(value.fields)) {
    const f = fields.get(k);
    const wrong = f && v != null && v !== "" && v !== false ? S.fieldProblem(f, v) : "";
    if (!f || wrong || (typeof v === "string" && v.length > NOTE)) problem(`field ${k}${f ? `: ${wrong || "too long"}` : " is not one of its fields"}`);
    else if (v != null && v !== "" && v !== false) kept[k] = v;
  }
  if (Object.keys(kept).length) out.fields = kept;
}

/** Who owns the question, one of the owners it offers. */
function ownerStep(value, q, out, { problem }) {
  if (!given(value.owner)) return;
  if (!q.owners.includes(value.owner)) problem(`owner is ${q.owners.length ? `one of ${q.owners.join(", ")}` : "not offered here"}`);
  else out.owner = value.owner;
}

/** The pins on its pictures; a pin with a width and a height is a box drawn on the picture, unless boxes are off. */
function pinsStep(value, q, out, { spec, kinds, problem }) {
  if (value.pins == null) return;
  const pins = Array.isArray(value.pins) ? value.pins : [];
  if (!q.pins || pins.length > PINS) {
    problem(q.pins ? `at most ${PINS} pins` : "takes no pins");
    return;
  }
  const count = q.pictures.length + (q.compare ? 2 : 0);
  const boxesOff = spec.off?.includes("regions");
  out.pins = [];
  for (const pin of pins) {
    const ok = pin && Number.isInteger(pin.picture) && pin.picture >= 0 && pin.picture < count && Number.isFinite(pin.x) && Number.isFinite(pin.y) && Object.hasOwn(kinds, String(pin.kind)) && typeof (pin.text ?? "") === "string" && (pin.text ?? "").length <= NOTE;
    const region = pin?.w != null || pin?.h != null;
    const regionOk = !region || (Number.isFinite(pin.w) && Number.isFinite(pin.h) && pin.w > 0 && pin.h > 0 && !boxesOff);
    if (!ok || !regionOk) problem(`a pin has a picture, x, y, one of the kinds, and text${region ? (boxesOff ? "; boxes are turned off here" : ", and a box a width and a height above 0") : ""}`);
    else out.pins.push({ picture: pin.picture, x: Math.round(pin.x), y: Math.round(pin.y), ...(region ? { w: Math.round(pin.w), h: Math.round(pin.h) } : {}), kind: pin.kind, text: pin.text ?? "", ...(Number.isInteger(pin.box) ? { box: pin.box } : {}) });
  }
}

/** One answer's steps, in order: for and again read the decide that comes before them. */
const ANSWER_STEPS = [choiceStep, orderStep, textStep, decideStep, forStep, againStep, numberStep, rowsStep, editsStep, fieldsStep, ownerStep, pinsStep];

/** One question's answer, each field checked by its step: what holds is kept, and each that does not is a problem. */
function checkAnswer(spec, q, value, kinds, problems) {
  const out = {};
  const ctx = { ids: q.options.map((each) => each.id), spec, kinds, problem: (text) => problems.push(`${q.id}: ${text}`) };
  for (const step of ANSWER_STEPS) step(value, q, out, ctx);
  return out;
}

/** The time the answers were sent, as the browser said it when that is a time, else now. */
const sentAt = (submitted) => (typeof submitted === "string" && ISO.test(submitted) && !Number.isNaN(Date.parse(submitted)) ? submitted : new Date().toISOString());

/**
 * The answers kept to what the spec asks, or `{ problems }`. A field the spec
 * does not ask for is dropped; a value it could not hold is a problem. Give
 * the spec with the options the agent added since it was built (withMore in
 * features/ask/lib/life/more.mjs), so one of those can be the answer.
 */
export function checkAnswers(spec, raw, kinds) {
  if (!isMap(raw)) return { problems: ["answers are a JSON object"] };
  const problems = [];
  if (raw.id !== spec.id) problems.push(`these answers are for ${raw.id}, not ${spec.id}`);
  if (raw.hash !== spec.hash) problems.push(`these answers are for an older page of ${spec.id} (${raw.hash}); the page now is ${spec.hash}`);
  const sent = raw.answers && typeof raw.answers === "object" ? raw.answers : {};
  const answers = {};
  const byId = byIdOf(spec);
  for (const [id, value] of Object.entries(sent)) {
    const q = byId.get(id);
    if (!q) problems.push(`${id} is not a question on this page`);
    else if (value && typeof value === "object") {
      const out = checkAnswer(spec, q, value, kinds, problems);
      if (Object.keys(out).length) answers[id] = out;
    }
  }
  if (problems.length) return { problems };
  // A follow-up the answers do not ask is not answered: what it held goes.
  const live = asked(spec, answers);
  for (const id of Object.keys(answers)) if (!live.some((q) => q.id === id)) delete answers[id];
  const open = live.filter((each) => !answered(answers[each.id], each)).map((each) => each.id);
  // The questions answered in a note alone, so the agent reads the note as the answer.
  const inNote = live.filter((each) => S.inNote(answers[each.id])).map((each) => each.id);
  return { answers: { id: spec.id, hash: spec.hash, submitted: sentAt(raw.submitted), partial: open.length > 0, open, ...(inNote.length ? { inNote } : {}), answers } };
}

/** Where the agent's replies under a page's questions are kept. */
export const repliesPath = (view, id) => join(askDir(view, id), "replies.json");

/** When the agent last asked the page: its build, or its latest reply or more, each of which asks again. */
export function askedAt(view, id) {
  const built = statSync(join(askDir(view, id), "spec.json")).mtimeMs;
  const replies = repliesPath(view, id);
  return Math.max(existsSync(replies) ? Math.max(built, statSync(replies).mtimeMs) : built, moreAt(view, id));
}

/**
 * How far a page is answered: `waiting` (nothing sent since it was built, or since the agent's last reply),
 * `partial`, or `answered`, with the count still open and the answers. The
 * one rule for it: answers count only when sent after the page was built,
 * since building it, or replying, is asking again, and only for the page as
 * it is now. A page with no questions is `status`.
 */
export function askState(view, id, spec) {
  const file = answersPath(view, id);
  // A page with no questions is a status page: nothing to answer.
  if (!spec.questions.length) return { state: "status", open: 0, answers: null };
  const built = askedAt(view, id);
  if (!existsSync(file) || statSync(file).mtimeMs <= built) return { state: "waiting", open: asked(spec, {}).length, answers: null };
  let answers;
  try {
    answers = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return { state: "waiting", open: asked(spec, {}).length, answers: null };
  }
  if (answers?.hash !== spec.hash) return { state: "waiting", open: asked(spec, {}).length, answers: null };
  const open = asked(spec, answers.answers).filter((q) => !answered(answers.answers?.[q.id], q)).length;
  return { state: open ? "partial" : "answered", open, answers };
}

/** Whether a question has an answer, by the page's own rule (features/ask/lib/browser/state.js). */
export function answered(value, q) {
  return S.answered(value, q);
}

/** Why an "Ask again" is not one: `chunk:<id>`, such as chunk:CH-40, or `date:<YYYY-MM-DD>`, a real day; "" when it is. */
export function againProblem(again) {
  const m = /^(chunk|date):(.+)$/.exec(String(again));
  if (m?.[1] === "chunk" && CHUNK_ID.test(m[2])) return "";
  // A day that is no day, such as month 13, parses to nothing; one past its month's end rolls on to the next.
  const day = m?.[1] === "date" && /^\d{4}-\d{2}-\d{2}$/.test(m[2]) ? Date.parse(`${m[2]}T00:00:00Z`) : NaN;
  if (!Number.isNaN(day) && new Date(day).toISOString().slice(0, 10) === m[2]) return "";
  return "again is chunk:<id>, such as chunk:CH-40, or date:<YYYY-MM-DD>";
}

/** "Ask again" in words: "when CH-40 starts", or "on 2027-01-15". */
export const againWords = (again) => (String(again).startsWith("chunk:") ? `when ${again.slice(6)} starts` : `on ${String(again).slice(5)}`);

/** What a question answered in its note alone did not get, by its type. */
const NOTHING = { one: "no option was picked", many: "no option was picked", rank: "no order was given", text: "no text was given", scale: "no number was given", grid: "no row was placed", buckets: "no item was placed", edits: "no edit was accepted or rejected", form: "the form was left empty" };
const labelOf = (q, id) => (id === "other" ? "other" : q.options.find((each) => each.id === id)?.label ?? id);
const clip = (value) => String(value).replace(/\s+/g, " ").trim();
/** A question's text after its ID, without the ID again when the text starts with it, as a triage item's does. */
const textOf = (q) => clip(q.text).replace(new RegExp(`^${q.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*`, "i"), "");

/** One question's answer in a line, such as `**b** Tabs (recommended)`, or `you decide`. */
export function answerLine(q, value) {
  if (q.type === "settings") return value?.fields ? "changed, below" : "no change";
  if (!answered(value, q)) {
    const p = S.progressOf(q, value);
    return p?.done ? `${p.done} of ${p.total} done, so still open` : value?.fields ? "the form is not finished" : "no answer";
  }
  if (S.inNote(value)) return `the note is the answer; ${NOTHING[q.type] ?? "nothing else was given"}`;
  if (value.decide === "agent") return "you decide";
  if (value.decide === "later") return `later${value.for ? `, for ${value.for}` : ""}${value.again ? `, asked again ${againWords(value.again)}` : ""}`;
  const rec = Array.isArray(q.recommended) ? q.recommended : q.recommended ? [q.recommended] : [];
  if (value.order) return `order: ${value.order.map((id) => labelOf(q, id)).join(" → ")}`;
  if (value.number != null) return `**${value.number}**${q.scale?.unit ? ` ${q.scale.unit}` : ""}${q.recommended === value.number ? " (recommended)" : ""}`;
  if (value.rows) return q.type === "buckets" ? q.options.map((o) => `${o.label}: ${q.rows.filter((r) => value.rows[r.id] === o.id).map((r) => r.label).join(", ") || "none"}`).join("; ") : "every row answered, below";
  if (value.edits) {
    const n = (what) => Object.values(value.edits).filter((each) => each === what).length;
    return `${n("accept")} accepted, ${n("reject")} rejected`;
  }
  if (value.fields) return "the form, below";
  if (value.choice != null) {
    const picks = Array.isArray(value.choice) ? value.choice : [value.choice];
    const said = picks.map((id) => `**${id}** ${labelOf(q, id)}${rec.includes(id) ? " (recommended)" : ""}`).join(", ");
    return value.other ? `${said}: “${clip(value.other)}”` : said;
  }
  if (value.other) return `other: “${clip(value.other)}”`;
  return `“${clip(value.text)}”`;
}

/** A sent time as the person's clock read it, `2026-11-15 10:02`: the page shows local time, so the agent's copy does too. */
export function localTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return clip(String(iso)).slice(0, 16);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

// A page with more plain agreements than this lists them as a count, in brief.
export const BRIEF = 8;

/** Whether an answer is the recommendation and nothing more, by the page's own rule, with no reply of the agent's under it. */
const asRecommended = (q, value, said) => S.asRecommended(q, value) && !(Array.isArray(said) && said.length);

/**
 * The answers as Markdown: a heading, then a bullet per question with its
 * note and pins. `replies` are the agent's own under each question, shown
 * before the person's reply to them.
 */
export function answersMarkdown(spec, record, replies = {}, { brief = false } = {}) {
  const answers = record?.answers ?? {};
  // In brief, past BRIEF plain agreements, only the answers that say more are listed, under a count of them all.
  const agreed = record ? spec.questions.filter((q) => asRecommended(q, answers[q.id], replies[q.id])) : [];
  const skip = new Set(brief && agreed.length > BRIEF ? agreed.map((q) => q.id) : []);
  const open = asked(spec, answers).filter((each) => !answered(answers[each.id], each));
  const when = record?.submitted ? `, answered ${localTime(record.submitted)}` : ", not answered yet";
  const sentBy = record?.sent?.by ? `, sent by ${clip(record.sent.by)}` : "";
  const lines = [`# ${spec.title} (${spec.id})${when}${sentBy}${open.length && record ? `, ${open.length} of ${asked(spec, answers).length} open` : ""}`, ""];
  // A launch page's answer is a command: the run picked, with its options' flags.
  const command = record && spec.launch ? S.launchCommand(spec.launch, spec.questions, answers) : null;
  if (command) lines.push(`Command: \`${command}\``, "");
  let group = null;
  const live = new Set(asked(spec, answers).map((q) => q.id));
  if (brief && record) {
    const all = asked(spec, answers).length;
    const noted = asked(spec, answers).filter((q) => S.inNote(answers[q.id])).length;
    lines.push(`${all - open.length} of ${all} answered: ${agreed.length} as recommended with nothing added, ${noted ? `${noted} in a note alone, ` : ""}${all - open.length - agreed.length - noted} other, ${open.length} open.`, "");
    if (skip.size) lines.push(`Only the ${all - skip.size} that are not as recommended are listed; npx wf ask answers ${spec.id} --all lists every one.`, "");
  }
  for (const q of spec.questions) {
    if (skip.has(q.id)) continue;
    const heading = q.table || q.group;
    if (heading && heading !== group) {
      if (lines.at(-1) !== "") lines.push("");
      lines.push(`## ${heading}`, "");
      group = heading;
    }
    const value = answers[q.id];
    if (!live.has(q.id)) {
      lines.push(`- **${q.id}** ${textOf(q)}: not asked, as it follows ${q.showIf.question}.`);
      continue;
    }
    // On a team server, each answer says who gave it.
    lines.push(`- **${q.id}** ${textOf(q)}: ${answerLine(q, value)}.${record?.by?.[q.id] && value ? ` — ${clip(record.by[q.id])}` : ""}`);
    if (value?.owner) lines.push(`  - Owner: ${clip(value.owner)}`);
    if (value?.rows && q.type === "grid") for (const r of q.rows) lines.push(`  - ${clip(r.label)}: ${value.rows[r.id] ? labelOf(q, value.rows[r.id]) : "no answer"}`);
    if (value?.edits) for (const e of q.edits) lines.push(`  - Edit **${e.id}**${e.label ? ` ${clip(e.label)}` : ""}: ${value.edits[e.id] === "accept" ? "accepted" : value.edits[e.id] === "reject" ? "rejected" : "no answer"}`);
    if (q.type === "settings") for (const [k, v] of Object.entries(value?.fields ?? {})) {
      const f = q.fields.find((each) => each.id === k) ?? { options: [] };
      lines.push(`  - ${k}: ${f.kind === "whole" ? `${S.pickedWords(f, v)}, ${clip(JSON.stringify(v)).slice(0, 300)}` : clip(S.pickedWords(f, v))}`);
    }
    else if (value?.fields) for (const f of q.fields) lines.push(`  - ${clip(f.label)}: ${value.fields[f.id] == null ? "empty" : f.kind === "check" ? (value.fields[f.id] ? "yes" : "no") : f.kind === "select" ? labelOf({ options: f.options }, value.fields[f.id]) : clip(value.fields[f.id])}`);
    if (value?.text && value.choice != null) lines.push(`  - Text: ${clip(value.text)}`);
    if (value?.note) lines.push(`  - Note: ${clip(value.note)}`);
    const said = replies[q.id];
    if (Array.isArray(said) && said.length) lines.push(`  - You replied: ${clip(said.at(-1).text)}`);
    if (value?.reply) lines.push(`  - Their reply: ${clip(value.reply)}`);
    const pictures = [...q.pictures, ...(q.compare ?? [])];
    for (const [i, pin] of (value?.pins ?? []).entries()) {
      const pic = pictures[pin.picture];
      const where = pic?.label || pic?.name || `picture ${pin.picture + 1}`;
      const at = pin.w ? `a box at ${pin.x}, ${pin.y}, ${pin.w}×${pin.h}` : `${pin.x}, ${pin.y}`;
      lines.push(`  - ${pin.w ? "Box" : "Pin"} ${i + 1} on ${where} at ${at} (${pin.kind})${pin.box != null ? `, in box ${pin.box}` : ""}: ${clip(pin.text) || "no text"}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Write the answers into the logs: each "later" as an open question, each
 * answered question with `record` as a decision in that file, and on a chunk's
 * sign-off page each walk of an acceptance line, by its ID, into the chunk's proof
 * file. Resolves with one line per row written or refused, so one bad row does
 * not stop the rest.
 */
export function recordAnswers(root, config, spec, record, date, later = [], done = new Map()) {
  const lines = [];
  const walks = new Map();
  // A team page names who gave each answer; a local one is git's user here's, asked once.
  let local;
  const who = (question) => {
    if (record?.by && typeof record.by === "object") return walker(config, record.by[question]);
    local ??= git(root, ["config", "user.name"], { quiet: true }).trim();
    return walker(config, local);
  };
  const answers = record?.answers ?? {};
  // A question already left for later from this page and recorded is not recorded again: its open row says where it was
  // asked, and `done` names those recorded from this page as it is, resolved since or not.
  // Read once, and only when a question was left for later.
  let recorded = null;
  const recordedAs = (question) => {
    if (!recorded) {
      const openPath = join(root, config.logs.openQuestions);
      recorded = askedOn(existsSync(openPath) ? readFileSync(openPath, "utf8") : "");
      for (const [id, qid] of done) if (!recorded.has(`${spec.id}#${id}`)) recorded.set(`${spec.id}#${id}`, qid);
    }
    return recorded.get(`${spec.id}#${question}`);
  };
  // Every ID the page needs, reserved in one go at the first, since each reservation is a few seconds on the network.
  const take = idBatch(root, config, () => {
    const count = new Map();
    const files = decisionFiles(config);
    for (const q of spec.questions) {
      const value = answers[q.id];
      const file = files.find((each) => each.id === q.record);
      if (value?.decide === "later") {
        if (!recordedAs(q.id)) count.set("Q", (count.get("Q") ?? 0) + 1);
      } else if (value && file && value.choice != null && !S.inNote(value)) count.set(`D-${file.prefix}`, (count.get(`D-${file.prefix}`) ?? 0) + 1);
    }
    return [...count].map(([series, n]) => want(series === "Q" ? "question" : "decision", series, { count: n, next: 1 }));
  });
  for (const q of spec.questions) {
    const value = answers[q.id];
    if (!value) continue;
    try {
      if (value.decide === "later") {
        const needs = value.for || q.role || "owner";
        const known = recordedAs(q.id);
        if (known) {
          lines.push(`${q.id}: already open question ${known}, from this page`);
          continue;
        }
        // Asked again when a chunk starts: it goes under that chunk, whose merge it then holds. On a date: an untied
        // question's trigger; a chunk's question stays under its chunk, and the date goes with its note.
        const own = q.chunk || spec.chunk || "none";
        let again = String(value.again ?? "");
        // Only a chunk the build order lists and has not done: an answer from anyone else moves no question off its own.
        if (again.startsWith("chunk:") && !stillToDo(root, config, again.slice(6))) {
          lines.push(`${q.id}: ${again.slice(6)} is not a chunk the build order has still to do, so it stays ${own === "none" ? "untied" : `under ${own}`}`);
          again = "";
        }
        const chunk = again.startsWith("chunk:") ? again.slice(6) : own;
        const onDate = again.startsWith("date:") ? again.slice(5) : "";
        const revisit = chunk !== "none" ? "" : onDate ? `on ${onDate}` : `the next ask about ${spec.id}`;
        const note = [value.note ? clip(value.note) : "", chunk !== "none" && onDate ? `Ask again on ${onDate}.` : ""].filter(Boolean).join(" ");
        const id = addQuestion(root, config, { chunk, question: clip(q.text), needs, from: spec.from || "developer", date, revisit, note, asked: { page: spec.id, question: q.id } }, take);
        lines.push(`${q.id}: open question ${id}, for ${needs}`);
        // The questions left for later, for a caller that sends them on, such as to a team server.
        later.push({ qid: id, question: q, needs, note: value.note ?? "", chunk });
        if (again) lines.push(`${q.id}: asked again ${againWords(again)}`);
      } else if (q.record && S.inNote(value)) {
        lines.push(`${q.id}: answered in its note alone, so no decision was written; record it by hand if it is one`);
      } else if (q.record && value.choice != null) {
        const picks = Array.isArray(value.choice) ? value.choice : [value.choice];
        const decision = `${clip(q.text)} ${picks.map((id) => labelOf(q, id)).join(", ")}${value.other ? `: ${clip(value.other)}` : ""}`;
        const why = clip(value.note || picks.map((id) => q.options.find((each) => each.id === id)?.why).filter(Boolean).join("; ") || `chosen on the ask page ${spec.id}`);
        lines.push(`${q.id}: ${addDecision(root, config, q.record, decision, why, date, take)}`);
      } else if (spec.template === "signoff" && spec.chunk && ACCEPTANCE_ID.test(q.id) && WALKED.has(value.choice)) {
        // The day it was recorded: the answer's own time is the browser's to say.
        walks.set(q.id, { chunk: spec.chunk, verdict: value.choice, who: who(q.id), date, note: clip(value.note ?? "") });
      }
    } catch (err) {
      lines.push(`${q.id}: not recorded: ${err.message}`);
    }
  }
  if (walks.size) {
    try {
      // proofPath refuses a chunk that is no chunk's id, so a page's chunk can name no path outside the folder.
      const path = proofPath(config, spec.chunk);
      const file = join(root, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, withWalks(existsSync(file) ? lf(readFileSync(file, "utf8")) : "", spec.chunk, walks));
      lines.push(`${[...walks.keys()].join(", ")}: the walk${walks.size === 1 ? "" : "s"} kept in ${path}`);
    } catch (err) {
      lines.push(`the walks: not recorded: ${err.message}`);
    }
  }
  return lines;
}

// A sign-off check named by an acceptance line's ID, such as GM-07.3, is a walk of that line.
const WALKED = new Set(["done", "object"]);

/**
 * Who walked a line, as "Sam, owner": the person in `people` by `name`, the team server's
 * answerer or git's user, by their name or handle; the name alone when `people` has no such
 * person, and "unknown" with none.
 */
function walker(config, name) {
  name = String(name ?? "").trim();
  if (!name) return "unknown";
  const person = (config.people ?? []).find((each) => each.name === name || (each.handle && each.handle === name));
  if (!person) return name;
  const role = String(person.roles?.[0] ?? "").split(":")[0];
  return role ? `${person.name}, ${role}` : person.name;
}

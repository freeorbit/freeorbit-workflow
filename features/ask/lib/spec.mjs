// An ask page's spec: what `wf ask page` reads. The templates are in
// templates.mjs, a question's checks in questions.mjs, the field names in
// fieldnames.mjs, and the advice in advice.mjs. A spec names a template and
// its items, and each template expands into plain questions, so the page,
// the answers, and the record read one shape.
//
//   { "id": "chunk-38c2-start", "title": "Chunk 38c2", "template": "decision",
//     "questions": [{ "id": "layout", "text": "Which layout?", "type": "one",
//                     "options": [{ "id": "a", "label": "Tabs", "why": "…" }, …],
//                     "recommended": "a", "why": "…" }] }
//
// A question's type is one (pick one), many (pick any), text, or rank; or
// one of the richer ones: scale (stars, a slider, or a number), grid (a
// choice for each row), buckets (sort items into the options), edits
// (accept or reject each suggested change), or form (a few fields). Any
// question may carry pictures, a compare pair, pins, a role, a group, a
// "look" line saying where to look, "record", the decisions file its
// answer goes to, `owners` to assign it to, and `showIf`, which makes it a
// follow-up that shows when an earlier answer fits. The examples are in features/ask/skills/ask-page/examples.
//
// A question that asks for a choice recommends one and says why, as the
// asking rules say: in the decision, batch, naming, and triage templates,
// `recommended` and `why`, with a `why` on every option saying what it
// means, and in rank, `why` for the suggested order (the
// order the items are listed in). When there is honestly nothing to
// recommend, `noPick` says why instead, and the page shows it. The review
// templates' verdicts are the person's own, so they recommend nothing; the
// one exception is a testdata page from `wf testdata review`, whose rows the
// designer already wrote, so each is recommended Fine and accepted in bulk.

import { createHash } from "node:crypto";

import { adviceProblems, groupingAdvice, lengthProblems, templateAdvice } from "./advice.mjs";
import { BLOCK_LIMITS, FEATURES, liveBlocks, list, offFor, placeQuestions, sectionsOf, str } from "./blocks.mjs";
import { modelData } from "./erd/erd.mjs";
import { unknownFields } from "./fieldnames.mjs";
import { followUpProblems, question, settingsProblems } from "./questions.mjs";
import { layoutOf } from "./topics.mjs";
import { ID } from "./life/store.mjs";
import { expandProject, launchData, TEMPLATES } from "./templates.mjs";

const MAX_QUESTIONS = 300;

/** A page's hash: its shape, and the bytes of its pictures when it has any. Answers name it. */
export function pageHash(shape, digests = []) {
  return createHash("sha256").update(JSON.stringify(shape)).update(digests.join()).digest("hex").slice(0, 12);
}

function expand(spec, problems, custom) {
  if (custom[spec.template]) return expandProject(custom[spec.template], spec);
  const def = TEMPLATES[spec.template];
  return def.expand(list(spec[def.items]), spec.verdicts ?? def.verdicts ?? [], spec, problems);
}

/**
 * The spec checked and expanded: `{ spec, problems }`. The spec carries `hash`,
 * which answers name. `custom` is the project's templates by name; `ctx` gives
 * blocks what they need: the project's `config` (for ask.off), its `parts`,
 * and `source(name, block)` for named sources.
 */
export function normalize(raw, custom = {}, ctx = {}) {
  const problems = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { spec: null, problems: ["a spec is a JSON object"] };
  const template = raw.template ?? "decision";
  if (!ID.test(str(raw.id))) problems.push(`id "${str(raw.id)}" is lowercase letters, digits, and dashes, at most 64`);
  if (!raw.title) problems.push("a spec has a title");
  const def = TEMPLATES[template] ?? custom[template];
  if (!def) return { spec: null, problems: [...problems, `template is one of ${[...Object.keys(TEMPLATES), ...Object.keys(custom)].join(", ")}, not ${template}`] };
  const field = def.items;
  unknownFields(raw, template, def, problems);
  if (raw[field] != null && !Array.isArray(raw[field])) problems.push(`a ${template} spec's ${field} is a list`);
  else if (!def.optional && !raw[field]?.length) problems.push(`a ${template} spec lists its ${field}`);
  // A datamodel page's model, read first: its questions come from it. Migrations read once a page, however many blocks read them.
  const modelCache = new Map();
  let model = null;
  if (def.model) {
    if (raw.model == null || typeof raw.model !== "object" || Array.isArray(raw.model)) problems.push("a datamodel spec gives its model: tables, or migrations to read");
    else model = modelData(raw.model, "model", problems, { file: ctx.file, sqlFolder: ctx.sqlFolder, cache: modelCache });
  } else if (raw.model != null) problems.push(`model is for a datamodel spec, not a ${template} one`);
  const questions = expand({ ...raw, template, _model: model }, problems, custom)
    .map((each, i) => question(each, `${field} ${i + 1}`, problems))
    .filter(Boolean);
  if (questions.length > MAX_QUESTIONS) problems.push(`${questions.length} questions; a page holds at most ${MAX_QUESTIONS}, so split it`);
  const ids = questions.map((each) => each.id);
  const twice = ids.filter((each, i) => ids.indexOf(each) !== i);
  if (twice.length) problems.push(`question ids repeat: ${[...new Set(twice)].join(", ")}`);
  for (const each of questions) if (each.record && each.type !== "one" && each.type !== "many") problems.push(`${each.id}: only a one or many question records a decision`);
  const off = offFor(raw, ctx.config, problems);
  for (const each of questions) if (off.has(each.type)) problems.push(`${each.id}: ${each.type} questions are turned off here (by off, or ask.off in .workflow/config.json); ask another way, or turn it on`);
  // With follow-ups off every question shows; with owners off none is assigned.
  if (off.has("followups")) for (const each of questions) each.showIf = null;
  if (off.has("owners")) for (const each of questions) each.owners = [];
  problems.push(...followUpProblems(questions), ...settingsProblems(raw, template, questions));
  if (def.advised) problems.push(...adviceProblems(questions));
  problems.push(...lengthProblems(questions));
  const blockCtx = { off, parts: ctx.parts ?? {}, source: ctx.source ?? (() => null), file: ctx.file, sqlFolder: ctx.sqlFolder, prepared: new WeakMap(), pageModel: model, cache: modelCache };
  // A datamodel page with no blocks of its own shows its model, then the migration, then the questions.
  if (model && raw.blocks == null && raw.sections == null) {
    const erd = { type: "erd", title: "The data model" };
    blockCtx.prepared.set(erd, { page: true, focus: model.focus });
    const lines = model.sql ? model.sql.split("\n").length : 0;
    raw = { ...raw, blocks: [erd, ...(lines && lines <= BLOCK_LIMITS.code ? [{ type: "code", title: "The migration", code: model.sql, lang: "sql" }] : []), { type: "questions" }] };
  }
  // Details written when the page is built, on a question or the page: blocks the person opens.
  const details = (value, where) => {
    if (value == null) return [];
    if (!Array.isArray(value)) { problems.push(`${where}: more is a list of blocks, such as [{ "type": "text", "text": "…" }]`); return []; }
    if (value.some((b) => b?.type === "pictures")) { problems.push(`${where}: more holds no pictures block; give the question its pictures`); return []; }
    return liveBlocks(value, problems, blockCtx, { where: `${where} more block`, what: "more" });
  };
  for (const each of questions) each.more = details(each.more, each.id);
  const sections = sectionsOf(raw, problems, blockCtx);
  if (sections) placeQuestions(sections, questions, problems);
  if (model && sections && !sections.some((s) => s.blocks.some((b) => b.type === "erd"))) problems.push("a datamodel page with blocks of its own places its model with an erd block, such as { \"type\": \"erd\" }");
  // A step-by-step page shows one section at a time, each a step.
  const steps = raw.steps === true;
  if (steps && !sections && template !== "settings") problems.push("a step-by-step page gives its steps as sections");
  if (steps && def.layout !== "list" && template !== "settings") problems.push(`a ${template} page shows ${def.layout === "pages" ? "one frame" : "its rows"} at a time already; steps need a list layout`);
  // A live page shows what the agent says while a step runs (npx wf ask live); a status page always is one.
  const live = (template === "status" || raw.live === true) && !off.has("live");
  const spec = {
    id: str(raw.id),
    title: str(raw.title),
    template,
    layout: def.layout,
    intro: str(raw.intro),
    from: str(raw.from),
    chunk: str(raw.chunk),
    questions,
  };
  if (sections) spec.sections = sections;
  // A datamodel page's model, kept once; its erd blocks name it. The migration is shown in a code block, not kept twice.
  if (model) { const { sql: _, ...kept } = model; spec.model = kept; }
  if (steps) spec.steps = true;
  // A settings page is another page each time it is asked for, so answers given before the config changed are never taken for picks over it; and it opens on the row asked for.
  if (template === "settings") Object.assign(spec, { asked: str(raw.asked), open: str(raw.open), ...layoutOf(raw, questions, problems) });
  if (live) spec.live = true;
  // A page kept on this machine, though the config names a team server. Where a page lives is not part of the page,
  // so buildPage marks it after the hash, as it does who asks.
  if (raw.local != null && raw.local !== true) problems.push("local is true, for a page kept on this machine, or left out");
  // Who the page is for on a team server: roles, "client", or people by name. A client sees only a page for them.
  const audience = raw.for == null ? [] : list(Array.isArray(raw.for) ? raw.for : [raw.for]).map(str);
  if (audience.some((a) => !/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(a)) || audience.length > 20) problems.push("for names roles, client, or people, such as [\"client\"] or [\"designer\"]");
  if (audience.length) spec.for = [...new Set(audience)];
  const pageMore = details(raw.more, "the page");
  if (pageMore.length) spec.more = pageMore;
  if (template === "launch") spec.launch = launchData(raw, problems, blockCtx);
  else if (raw.modifiers != null) problems.push("modifiers belong to a launch page");
  const features = [...off].filter((name) => FEATURES.includes(name));
  if (features.length) spec.off = features;
  spec.hash = pageHash(spec);
  // What the kit's checks find in each data model, for the agent to fix before the person reads it.
  const erdChecks = [...(spec.model ? [spec.model.checks] : []), ...(spec.sections ?? []).flatMap((s) => s.blocks).filter((b) => b.type === "erd" && !b.page).map((b) => b.checks)];
  const modelAdvice = erdChecks.flat().map((c) => `Data model: ${c.level} ${c.at}: ${c.text}`);
  if (model?.sql && model.sql.split("\n").length > BLOCK_LIMITS.code && raw.blocks?.some((b) => b?.type === "erd" && blockCtx.prepared.has(b))) modelAdvice.push(`Data model: the proposed migration is over ${BLOCK_LIMITS.code} lines, so the page does not show it; add a code block of its key part`);
  return { spec, problems, advice: [...groupingAdvice(spec).map((line) => `Grouping: ${line}`), ...templateAdvice(spec).map((line) => `Template: ${line}`), ...modelAdvice] };
}

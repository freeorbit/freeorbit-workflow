// `wf ask model-check <id> | --chunk <chunk>`: at chunk end, whether the
// project's migrations build the data model the person approved on a
// datamodel page, with the deletes and links they chose there. Reads the
// page's spec and answers, runs the migrations as they are now (features/ask/lib/erd/erd.mjs),
// and says each difference: a table or a column, its shape, and every
// foreign key, its target and its ON DELETE. `wf done chunk` runs it for the
// chunk's pages.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { askedLinks, columnShape, fitColumn, oneToOne, schemaOf } from "./erd.mjs";
import { readAnswers } from "../page.mjs";
import { sqlFolder } from "../sources.mjs";
import { ID, readSpec } from "../life/store.mjs";

/** The ON DELETE each answer of the deletes question asks for. */
const DELETES = { cascade: ["cascade"], "set-null": ["set null"], "set-default": ["set default"], restrict: ["restrict", "no action"] };
/** ON DELETE as compared: no action and restrict both refuse the delete. */
const same = (a, b) => a === b || (["restrict", "no action"].includes(a) && ["restrict", "no action"].includes(b));

/** One page: `{ ok, lines }`, a FAIL line for each difference, else one OK line. `schemas` keeps each folder list's schema for the run. */
function checkPage(root, view, id, spec, schemas) {
  if (!spec) return { ok: false, lines: [`FAIL ${id}: no ask page ${id}, or its spec cannot be read`] };
  if (spec.template !== "datamodel" || !spec.model) return { ok: false, lines: [`FAIL ${id}: not a datamodel page`] };
  if (!spec.model.source) return { ok: true, lines: [`SKIP ${id}: its model lists its tables, so there are no migrations to check; compare them by hand`] };
  const answers = readAnswers(view, id);
  if (!answers || answers.hash !== spec.hash) return { ok: false, lines: [`FAIL ${id}: not answered${answers ? " for the page as it is now" : ""}; ask it, and wait for the answers`] };
  const model = answers.answers?.model;
  if (model?.choice !== "go") {
    const label = spec.questions.find((q) => q.id === "model")?.options.find((o) => o.id === model?.choice)?.label ?? "no answer";
    return { ok: false, lines: [`FAIL ${id}: the model was not approved (${label})${model?.note ? `: ${model.note.trim().replace(/\s+/g, " ")}` : ""}`] };
  }
  let now;
  try {
    // The pages of a chunk usually read the same folders: they are run once a check.
    const key = JSON.stringify(spec.model.source.migrations);
    now = schemas.get(key) ?? schemaOf(spec.model.source.migrations.flatMap((dir) => sqlFolder(root, dir)));
    schemas.set(key, now);
  } catch (err) {
    return { ok: false, lines: [`FAIL ${id}: ${err.message}`] };
  }
  const has = (t) => Object.hasOwn(now, t);
  const lines = [];
  const fail = (text) => lines.push(`FAIL ${text}`);
  // The person's answers, where they chose a link's one or many, or a delete, other than the model's.
  const grid = (q) => answers.answers?.[q]?.rows ?? {};
  const option = (q, o) => spec.questions.find((x) => x.id === q)?.options.find((x) => x.id === o)?.label ?? o;
  const asked = new Map(askedLinks(spec.model).links.map((l) => [l.id, { kind: grid("links")[l.row], del: grid("deletes")[l.row] }]));
  const approvedNames = new Set(spec.model.tables.map((t) => t.name));
  for (const t of spec.model.tables) {
    if (t.change === "remove") {
      if (has(t.name)) fail(`${t.name}: approved as dropped, but the migrations keep it`);
      continue;
    }
    if (!has(t.name)) { fail(`${t.name}: approved, but the migrations do not make it`); continue; }
    const made = now[t.name].columns.map((c) => fitColumn({ ...c }));
    for (const c of t.columns) {
      const at = `${t.name}.${c.name}`;
      const m = made.find((x) => x.name === c.name);
      if (c.change === "remove") { if (m) fail(`${at}: approved as dropped, but the migrations keep it`); continue; }
      if (!m) { fail(`${at}: approved, but the migrations do not make it`); continue; }
      // A link the person answered one or many for is judged by the answer, not by the model's unique.
      const answer = asked.get(at);
      const byAnswer = Boolean(answer?.kind);
      if (columnShape(c, { link: false, unique: !byAnswer }) !== columnShape(m, { link: false, unique: !byAnswer })) fail(`${at}: approved as ${columnShape(c, { link: false, unique: !byAnswer })}, but the migrations make ${columnShape(m, { link: false, unique: !byAnswer })}`);
      // Every foreign key: there or not, where it points, and what a delete does.
      if (!c.fk && m.fk) { fail(`${at}: the migrations point it at ${m.fk.table}.${m.fk.column}, on delete ${m.fk.onDelete}, which the model did not approve`); continue; }
      if (c.fk && !m.fk) { fail(`${at}: approved pointing at ${c.fk.table}.${c.fk.column}, but the migrations make no foreign key`); continue; }
      if (!c.fk) continue;
      if (m.fk.table !== c.fk.table || m.fk.column !== c.fk.column) fail(`${at}: approved pointing at ${c.fk.table}.${c.fk.column}, but the migrations point it at ${m.fk.table}.${m.fk.column}`);
      if (answer?.del && DELETES[answer.del]) {
        if (!DELETES[answer.del].includes(m.fk.onDelete)) fail(`${at}: on delete ${m.fk.onDelete}, but the answer was ${option("deletes", answer.del)} (${DELETES[answer.del][0]})`);
      } else if (!same(m.fk.onDelete, c.fk.onDelete)) fail(`${at}: on delete ${m.fk.onDelete}, but the model approved ${c.fk.onDelete}`);
      const one = oneToOne(m, now[t.name].columns);
      if (answer?.kind === "one-one" && !one) fail(`${at}: the answer was one to one, but nothing makes ${c.name} unique`);
      if (answer?.kind === "many-one" && one) fail(`${at}: the answer was many to one, but ${c.name} is unique, which makes it one to one`);
      if (answer?.kind === "many-many") fail(`${at}: the answer was many to many, which needs a join table, but ${t.name}.${c.name} still points at ${c.fk.table}`);
    }
    for (const m of made) if (!t.columns.some((c) => c.name === m.name)) fail(`${t.name}.${m.name}: made by the migrations, but not in the approved model`);
  }
  for (const name of Object.keys(now)) if (!approvedNames.has(name)) fail(`${name}: made by the migrations, but not in the approved model`);
  return lines.length ? { ok: false, lines } : { ok: true, lines: [`OK ${id}: the migrations build the model as approved`] };
}

/** One page by id, or every datamodel page of a chunk: `{ ok, lines }`. A page whose spec cannot be read fails, so it never passes as no page. */
export function modelCheck(root, view, id, chunk = null) {
  // Each spec read once: the chunk's pages are found and checked from the same read.
  const folders = id ? [id] : existsSync(join(view, "ask")) ? readdirSync(join(view, "ask")).filter((x) => ID.test(x)).sort() : [];
  const read = folders.map((x) => [x, readSpec(view, x), existsSync(join(view, "ask", x, "spec.json"))]);
  const unreadable = id ? [] : read.filter(([, s, there]) => there && !s).map(([x]) => x);
  const pages = id ? read : read.filter(([, s]) => s?.template === "datamodel" && s.chunk === chunk);
  if (!pages.length && !unreadable.length) return { ok: true, lines: [`No data model page for ${chunk}.`] };
  const schemas = new Map();
  const each = pages.map(([x, spec]) => checkPage(root, view, x, spec, schemas));
  const lines = [...unreadable.map((x) => `FAIL ${x}: its spec cannot be read, so whether it is a data model of ${chunk} is not known`), ...each.flatMap((r) => r.lines)];
  return { ok: !unreadable.length && each.every((r) => r.ok), lines };
}

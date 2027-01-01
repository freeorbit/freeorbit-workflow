// `wf testdata trace [area] [--all]`: how an area's test-data spec and the
// project's code point at each other, both ways. A spec row no code names
// (a rule, a check, a fixture, an input, a journey state, a dataset) is data nobody
// builds or checks yet; a test that names no row and no story checks
// something the spec does not say. Both are facts to judge, not failures:
// a row can wait for its chunk, and a test of plain code needs no row.
//
// `wf testdata trace --chunk <id>` is the one part that fails: the acceptance
// lines and accepted rules of a chunk's stories, each proven by a test that
// cites it (`// GM-07.3`), walked by hand, left to a later open chunk, or
// disputed. `wf done chunk` waits on it. A checks table, from before
// v0.69.0, is counted and never gated.
// The sorting is features/proof/lib/trace.mjs, given what each area's spec says
// (chunkSpec); while no area has a spec, it goes by the plain rules there.

import { ACCEPTANCE_IN_TEXT, CHECK_OR_RULE_IN_TEXT } from "../../docs/lib/ids/ids.mjs";
import { codeFiles, namedInCode, testsIn, tokens } from "../../proof/lib/cites.mjs";
import { hasSpec } from "../../proof/lib/rule.mjs";
import { chunkTrace as chunkTraceBy } from "../../proof/lib/trace.mjs";
import { forOwner, proofRows, specIds } from "./index.mjs";

/**
 * The trace for one area, or every area with a docs folder: spec ids no code
 * file names, and tests that name no spec id and no story. `tracked` is every
 * tracked path, `files(path)` its text.
 */
export function trace({ config, tracked, files }, areaId = null) {
  const areas = config.areas.filter((a) => a.docs && (!areaId || a.id === areaId));
  if (areaId && !areas.length) throw new Error(`no area ${areaId} with a docs folder in .workflow/config.json`);
  const code = codeFiles({ tracked });
  const named = namedInCode({ tracked, files });
  const all = [];
  const result = [];
  for (const area of areas) {
    const dir = `${area.docs}/test-data/`;
    // A check only the walk by hand proves is no code's to name.
    const ids = specIds(tracked.filter((p) => p.startsWith(dir) && p.endsWith(".md")), files, { walk: false }).filter((each) => each.kind !== "dropped");
    all.push(...ids.map((each) => each.id));
    if (ids.length) result.push({ area: area.id, ids: ids.length, unnamed: ids.filter((each) => !named.has(each.id)) });
  }
  const specSet = new Set(all);
  const story = new RegExp(`\\b(?:${config.areas.map((a) => a.prefix).filter(Boolean).join("|") || "[A-Z]{1,6}"})-\\d+\\b`);
  const tests = [];
  for (const path of code) tests.push(...testsIn(path, files(path)).map((t) => ({ ...t, path })));
  const loose = tests.filter((t) => !story.test(t.text) && ![...tokens(t.text)].some((tok) => specSet.has(tok)));
  return { areas: result, tests: tests.length, loose };
}

/** The trace as lines to print: each area's unnamed rows by kind, then the tests that name nothing, by file. */
export function traceLines(found, { all = false } = {}) {
  const lines = [];
  const cap = (list) => (all ? list : list.slice(0, 12));
  for (const area of found.areas) {
    lines.push(`${area.area}: ${area.unnamed.length} of ${area.ids} spec ids are named in no code file${area.unnamed.length ? ":" : "."}`);
    const byKind = Map.groupBy ? Map.groupBy(area.unnamed, (each) => each.kind) : new Map();
    for (const [kind, list] of byKind) {
      lines.push(`  ${kind}s (${list.length}): ${cap(list).map((each) => each.id).join(", ")}${list.length > cap(list).length ? ", …" : ""}`);
    }
  }
  const byFile = new Map();
  for (const t of found.loose) byFile.set(t.path, [...(byFile.get(t.path) ?? []), t]);
  lines.push(`tests: ${found.loose.length} of ${found.tests} name no spec row and no story${found.loose.length ? ", most in:" : "."}`);
  for (const [path, list] of cap([...byFile].sort((a, b) => b[1].length - a[1].length))) lines.push(`  ${path}: ${list.length}`);
  if (!all) lines.push("--all lists every one. A row can wait for its chunk, and a test of plain code needs no row: judge each, nothing here fails.");
  return lines;
}

/** What an area's spec says of a chunk's lines, for the chunk trace (features/proof/lib/trace.mjs): its open disputes, its proof table, its accepted rules, `gated` those the chunk end holds, and its check rows. */
export function chunkSpec({ tracked, files }, area) {
  const dir = `${area.docs}/test-data/`;
  const paths = tracked.filter((p) => p.startsWith(dir) && p.endsWith(".md"));
  const ids = specIds(paths, files);
  // An open dispute is a gap row of kind `dispute` that names the line or rule: the next refresh answers it.
  const disputes = new Map();
  for (const gap of ids.filter((each) => each.kind === "gap" && each.gapKind === "dispute")) for (const id of [...(gap.text.match(CHECK_OR_RULE_IN_TEXT) ?? []), ...(gap.text.match(ACCEPTANCE_IN_TEXT) ?? [])]) disputes.set(id, gap.id);
  return {
    disputes,
    proof: new Map(proofRows(paths, files).map((row) => [row.id, row.by])),
    // A proposed rule is the reviewer's to accept first.
    rules: ids.filter((each) => each.kind === "rule" && !/^new$/i.test(each.accepted ?? "")).map((row) => ({ ...row, gated: forOwner(row) })),
    checks: ids.filter((each) => each.kind === "check"),
  };
}

/** The spec to judge a project's chunks by, as the chunk trace and the proof take it: { spec }, or {} for the plain rules while no area has one. */
export const specOf = (config, read) => (hasSpec(config, read) ? { spec: chunkSpec } : {});

/** chunkTrace (features/proof/lib/trace.mjs), by the areas' specs, or plainly when no area has one, which alone reads `followUp`. */
export const chunkTrace = (ctx, chunk, read, { followUp = false } = {}) => chunkTraceBy(ctx, chunk, read, { ...specOf(ctx.config, read), followUp });

/** How the chunk trace starts its count of low-risk lines with no test; `wf done chunk` reads the count after it. */
export const LOW_NOTE = "low-risk lines no test cites, not gated: ";
/** How it starts its count of what holds the chunk end, proven by nothing, and of the lines whose sentence for the client is wanting (sentences.mjs). */
export const UNPROVEN_NOTE = "held by the chunk end and proven by nothing: ";
export const SENTENCE_NOTE = "held by the chunk end for its sentence for the client: ";

/** A chunk's acceptance lines and rules as lines to print; what nothing proves is what its end waits on. */
export function chunkLines(found, { all = false } = {}) {
  const ids = (list) => list.map((each) => each.id).join(", ");
  const every = [...found.proven, ...found.walk, ...found.later, ...found.disputed, ...found.unproven, ...found.ungated, ...found.low];
  const count = (kind) => every.filter((each) => each.kind === kind).length;
  const lines = [`${found.chunk}: ${count("line")} acceptance lines and ${count("rule")} rules for its stories (${found.stories.join(", ") || "none"}).`];
  lines.push(`  proven by a test or a scenario, or walked in a done chunk: ${found.proven.length}`);
  if (found.walk.length) lines.push(`  for the sign-off page, a walk by hand each: ${ids(found.walk)}`);
  if (found.later.length) lines.push(`  left to a later chunk: ${found.later.map((each) => `${each.id} (${each.by})`).join(", ")}`);
  if (found.disputed.length) lines.push(`  disputed, for the next refresh: ${found.disputed.map((each) => `${each.id} (${each.gap})`).join(", ")}`);
  if (found.ungated.length) lines.push(`  craft rules no test cites yet, the team's, not gated: ${found.ungated.length}`);
  if (found.low.length) {
    lines.push(`  ${LOW_NOTE}${found.low.length}${all ? "" : " (--all lists them)"}`);
    if (all) for (const each of found.low) lines.push(`    ${each.id}  ${each.text.slice(0, 70)}`);
  }
  if (found.legacy.checks) lines.push(`  check rows from before acceptance lines were the checks, not gated: ${found.legacy.checks}, ${found.legacy.cited} cited by a test; npx wf testdata prune <area> takes out those nothing cites`);
  if (found.unproven.length) {
    lines.push(`  ${UNPROVEN_NOTE}${found.unproven.length}`);
    for (const each of found.unproven) lines.push(`    ${each.id}  ${each.kind === "line" ? each.text.slice(0, 70) : `${each.path}:${each.line}`}${each.bad ? `  (${each.bad})` : ""}`);
    lines.push("  For each: cite it in the test that already shows it, such as // GM-07.3; a new test only where none does, never one just to cite (CS-TEST).");
    lines.push("  Else a row in the area's proof table, | Line | By |, with walk or a later open chunk; a rule's own By cell; or a dispute row in a gaps table.");
  }
  return lines;
}

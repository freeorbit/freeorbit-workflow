// A chunk's part of its proof file: how each acceptance line of its stories was proven, from the chunk trace (trace.mjs),
// each test by its name, and each walk as the owner signed it off; and the writing of it. Testdata's proof.mjs and
// plain.mjs both make it here, the one by its spec and the other by the plain rules; the file's shape is
// docs/lib/logs/proof.mjs.

import { changeInside } from "../../../shared/files.mjs";
import { lf } from "../../config/lib/config.mjs";
import { RULE_ID } from "../../docs/lib/ids/ids.mjs";
import { cell, conflicted, partOf, proofPath, readProof, readWalks, withPart } from "../../docs/lib/logs/proof.mjs";
import { provingTests, testsCiting } from "./cites.mjs";
import { chunkTrace } from "./trace.mjs";

const SHOWN = 3;

/** What to do with a proof file that a merge left in conflict. */
export const conflictSaid = (path) => `${path} has a merge conflict still in it. Settle it, then run this again; nothing was written.`;

/** Why a chunk has no proof to write, or to ask for. */
export const NO_LINES = "its stories have no acceptance line";

/** What a line's By says when there is no more to say of why nothing shows it. */
export const NOTHING_CITES = "nothing cites it";

/** A test's name as words: a Rust or Python test's snake_case read as such, without Python's `test_`. */
function nameWords({ path, name }) {
  if (path.endsWith(".py")) return name.replace(/^test_*(?=.)/, "").replace(/_/g, " ");
  return path.endsWith(".rs") ? name.replace(/_/g, " ") : name;
}
/** A test as the proof names it: its name, then its file and line; a whole file by its path. */
const testWords = (test) => `${test.name ? `"${nameWords(test)}" in ` : "the test file "}${test.path}${test.line ? `:${test.line}` : ""}`;
/** The tests that prove a line, by name: the first `shown`, and how many more. */
export const testsWords = (list, shown = SHOWN) => `${list.slice(0, shown).map(testWords).join("; ")}${list.length > shown ? `; and ${list.length - shown} more` : ""}`;
/** A sign-off as the proof names it: who, when, `where` when the caller says it, and their note. */
const walkWords = (walk, where = "") => [walk.who, walk.date, where].filter(Boolean).join(", ") + (walk.note ? `: "${walk.note}"` : "");

/** How one sorted line or rule was proven, as [how, by], from the trace's sort, the tests that cite it, and the walks. By the plain rules the trace gives the sign-off it went by, as `at.walk`, with the chunk it was signed in. */
function howProven(kind, at, cites, walks) {
  const walk = walks.get(at.id);
  if (kind === "proven") {
    const { tests, rule } = provingTests(cites, at.id, at.by);
    if (tests.length) return [rule ? `test of ${rule}` : "test", testsWords(tests)];
    if (at.walk) return ["walked", walkWords(at.walk, `in ${at.walk.chunk}`)];
    if (at.kept) return [at.kept.how, at.kept.by];
    // Walked only as its By says, and as the sign-off page kept it: an objection is said, never shown as a pass.
    if (/^walked\s/i.test(at.by)) return walk?.verdict === "object" ? ["objected", walkWords(walk)] : ["walked", walk ? walkWords(walk) : at.by];
    return ["test", "a test cites it"];
  }
  if (kind === "walk") {
    if (walk?.verdict === "done") return ["walked", walkWords(walk)];
    if (walk?.verdict === "object") return ["objected", walkWords(walk)];
    return ["walk", "on the sign-off page"];
  }
  if (kind === "later") return ["later", at.by];
  if (kind === "disputed") return ["disputed", at.gap];
  if (kind === "low") return ["not checked", "low risk, below testdata.chunkScope"];
  if (kind === "ungated") return ["not checked", "a craft rule, not gated"];
  if (at.walk && !at.walk.bad) return ["objected", walkWords(at.walk, `in ${at.walk.chunk}`)];
  return ["not proven", at.bad ?? NOTHING_CITES];
}

const KINDS = ["proven", "walk", "later", "disputed", "unproven", "low", "ungated"];

/**
 * The chunk's part as { markdown, rows, found }: a table per story, then the rules; `rows` how each acceptance line was
 * proven, as readProof reads them back from the file, and `found` the chunk trace. Or { noRow } when no row names the
 * chunk. `spec` is as the chunk trace takes it (trace.mjs); by the plain rules, with none, `none` says that its stories
 * have no acceptance line, so there is nothing to write. With `followUp` the rows its file was closed with count too, and
 * the rules proven then, which only a spec lists, stay as they are.
 */
export function proofPart(ctx, chunk, read, { spec = null, followUp = false } = {}) {
  const { found, noRow } = chunkTrace(ctx, chunk, read, { spec, followUp });
  if (noRow) return { noRow: true };
  const every = KINDS.flatMap((kind) => found[kind].map((at) => ({ kind, at })));
  const cites = testsCiting(ctx, [...new Set(every.flatMap(({ at }) => [at.id, ...(RULE_ID.test(at.by ?? "") ? [at.by] : [])]))], { any: !spec });
  const walks = readWalks(read(proofPath(ctx.config, chunk)));
  const row = ({ kind, at }) => {
    const [how, by] = howProven(kind, at, cites, walks);
    return `| ${cell(at.id, 40)} | ${cell(how, 40)} | ${cell(by, 400)} |`;
  };
  const byId = (a, b) => a.at.id.localeCompare(b.at.id, "en", { numeric: true });
  const sections = [];
  const lines = every.filter(({ at }) => at.kind === "line").sort(byId);
  for (const story of [...new Set(lines.map(({ at }) => at.id.replace(/\.\d+$/, "")))])
    sections.push(`### Story ${story}\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n${lines.filter(({ at }) => at.id.replace(/\.\d+$/, "") === story).map(row).join("\n")}`);
  const rules = every.filter(({ at }) => at.kind === "rule").sort(byId);
  if (rules.length) sections.push(`### Rules\n\n| Rule | How it was proven | By |\n| --- | --- | --- |\n${rules.map(row).join("\n")}`);
  const before = followUp && !spec ? partOf(read(proofPath(ctx.config, chunk)), chunk).match(/^### Rules\n[^]*?(?=\n### |$(?![^]))/m)?.[0].trim() : "";
  if (before) sections.push(before);
  const left = lines.filter(({ at }) => at.left).map(({ at }) => at.id);
  const head = `Stories: ${found.stories.join(", ") || "none"}.${left.length ? ` Left to it by another chunk: ${left.join(", ")}.` : ""}`;
  const markdown = [head, ...sections].join("\n\n");
  return { markdown, rows: readProof(withPart("", chunk, markdown), chunk), found, ...(found.plain && !every.length ? { none: true } : {}) };
}

/** Keep `markdown` as the chunk's part of its proof file, its other parts left as they are, `later` as withPart takes it: { path, wrote, note }, `note` what to say of it. It throws for a file with a merge conflict still in it. */
export function writePart(root, config, chunk, markdown, { later } = {}) {
  const path = proofPath(config, chunk);
  const wrote = changeInside(root, path, (text) => {
    const before = lf(text);
    if (conflicted(before)) throw new Error(conflictSaid(path));
    const after = withPart(before, chunk, markdown, { later });
    return after === before ? null : after;
  });
  return { path, wrote, note: wrote ? `${path}: wrote ${chunk}'s proof; commit it with the chunk.` : `${path}: ${chunk}'s proof is as written.` };
}

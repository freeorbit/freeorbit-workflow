// `wf testdata proof --chunk <id>`: the chunk's part of its proof file, how each acceptance line and accepted rule of
// its stories was proven, from the chunk trace (trace.mjs), each test by its name, and each walk as the owner signed it
// off. `wf done chunk` runs it once every gate passed, through the feature's gates.mjs; the file's shape is
// docs/lib/logs/proof.mjs, which also keeps the walks `wf ask record` adds.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { cell, proofPath, readWalks, withPart } from "../../docs/lib/logs/proof.mjs";
import { chunkTrace, testsCiting } from "./trace.mjs";

const SHOWN = 3;

/** A test as the proof names it: its name in words, Rust's snake_case read as spaces, then its file and line. */
const testWords = (test) => `${test.name ? `"${test.name.replace(/_/g, " ")}" in ` : ""}${test.path}${test.line ? `:${test.line}` : ""}`;
const tests = (list) => `${list.slice(0, SHOWN).map(testWords).join("; ")}${list.length > SHOWN ? `; and ${list.length - SHOWN} more` : ""}`;
const walkWords = (walk) => [walk.who, walk.date].filter(Boolean).join(", ") + (walk.note ? `: "${walk.note}"` : "");

/** How one sorted line or rule was proven, as [how, by], from the trace's sort, the tests that cite it, and the walks. */
function howProven(kind, at, cites, walks) {
  const walk = walks.get(at.id);
  if (kind === "proven") {
    if (cites.get(at.id)?.length) return ["test", tests(cites.get(at.id))];
    if (/^R-[A-Z]+-\d+$/.test(at.by) && cites.get(at.by)?.length) return [`test of ${at.by}`, tests(cites.get(at.by))];
    return ["walked", walk ? walkWords(walk) : at.by];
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
  return ["not proven", at.bad ?? "nothing cites it"];
}

const KINDS = ["proven", "walk", "later", "disputed", "unproven", "low", "ungated"];

/** The chunk's part as Markdown: a table per story, then the rules; or { noRow } when no row names the chunk. */
export function proofPart(ctx, chunk, read) {
  const { found, noRow } = chunkTrace(ctx, chunk, read, { closing: true });
  if (noRow) return { noRow: true };
  const every = KINDS.flatMap((kind) => found[kind].map((at) => ({ kind, at })));
  const cites = testsCiting(ctx, [...new Set(every.flatMap(({ at }) => [at.id, ...(/^R-[A-Z]+-\d+$/.test(at.by ?? "") ? [at.by] : [])]))]);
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
  const head = `Stories: ${found.stories.join(", ") || "none"}. Every gate of \`wf done chunk ${chunk}\` passed.`;
  return { markdown: [head, ...sections].join("\n\n") };
}

/** `wf testdata proof --chunk <id>`: write the chunk's part of its proof file; 2 when no row names the chunk. */
export function runProof(root, ctx, args, log = console.log) {
  const at = args.indexOf("--chunk");
  const chunk = at === -1 ? null : args[at + 1];
  if (!chunk || args.length !== 2) {
    log("Usage: wf testdata proof --chunk <id>");
    return 2;
  }
  const read = (path) => (path && existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : "");
  const { markdown, noRow } = proofPart(ctx, chunk, read);
  if (noRow) {
    log(`No row for ${chunk} in the build order or the done list; name it as the row does, such as CH-12 or 37d.`);
    return 2;
  }
  const path = proofPath(ctx.config, chunk);
  const before = read(path);
  const after = withPart(before, chunk, markdown);
  if (after === before) {
    log(`${path}: ${chunk}'s proof is as written.`);
    return 0;
  }
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), after);
  log(`${path}: wrote ${chunk}'s proof; commit it with the chunk.`);
  return 0;
}

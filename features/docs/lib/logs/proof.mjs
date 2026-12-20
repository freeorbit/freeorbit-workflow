// A chunk's proof file, `<logs.proof>/<chunk>.md`: how each acceptance line of its stories was proven, which `wf done
// chunk` writes once every gate passed, and the walks the owner signed off on the sign-off page, which `wf ask record`
// keeps in their own part so a rewrite of the rest never loses them. A lane has a file of its own, so lanes built in
// parallel never write the same file. This file owns the shape; testdata writes the proof and the ask pages the walks.

import { ACCEPTANCE_ID } from "../ids/ids.mjs";
import { CHUNK_ID } from "../lanes.mjs";

const WALKS = "Walks";
const WALK_HEAD = "| Line | Chunk | Verdict | Who | Date | Note |";

/** The proof file of a chunk or a lane, under logs.proof; a name that is no chunk's id is refused, so no path can leave the folder. */
export function proofPath(config, chunk) {
  if (!CHUNK_ID.test(String(chunk ?? ""))) throw new Error(`${JSON.stringify(String(chunk ?? "").slice(0, 40))} is not a chunk's id, such as CH-12 or CH-12-fe`);
  return `${config.logs.proof}/${chunk}.md`;
}

/**
 * A cell's text: one line, cut to `max` characters, its pipes escaped, and the Markdown that would render
 * as something else made plain, so a note shows as written wherever the file is read: < and > as entities,
 * brackets as parentheses, backticks as quotes. Plain the same way twice, so a rewrite changes nothing.
 */
export const cell = (text, max = 200) => {
  const flat = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\[/g, "(")
    .replace(/\]/g, ")")
    .replace(/`/g, "'");
  return (flat.length > max ? `${flat.slice(0, max - 1)}…` : flat).replace(/(?<!\\)\|/g, "\\|");
};

const unescape = (text) => text.replace(/\\\|/g, "|");

/** The file's parts, by their `## ` heading, in order: [heading, body] each, the text before the first as heading "". */
function parts(text) {
  const out = [["", ""]];
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const heading = line.match(/^## (.+)$/)?.[1];
    if (heading) out.push([heading.trim(), ""]);
    else out[out.length - 1][1] += `${line}\n`;
  }
  return out;
}

const intro = (chunk) => `# Proof of ${chunk}

How each acceptance line of the chunk's stories was proven. \`wf done chunk\` writes it once every gate passed; the squash that adds it is its commit. The walks are the owner's, from the sign-off page, kept by \`wf ask record\`.
`;

/** The file put back together: its title, the proof, then the walks. */
function joined(chunk, list) {
  const proof = list.find(([heading]) => heading === chunk);
  const walks = list.find(([heading]) => heading === WALKS);
  const body = [proof, walks].filter(Boolean).map(([heading, text]) => `## ${heading}\n\n${text.trim()}\n`);
  return [intro(chunk), ...body].join("\n");
}

/** The text with `chunk`'s proof as `markdown`, its walks kept. */
export const withPart = (text, chunk, markdown) => joined(chunk, [...parts(text).filter(([heading]) => heading !== chunk), [chunk, markdown]]);

/** A table row's cells, its escaped pipes put back. */
const cellsOf = (line) => line.slice(1, line.endsWith("|") ? -1 : undefined).split(/(?<!\\)\|/).map((each) => unescape(each.trim()));

/** The rows of the part `chunk` heads, from parts(): Map of line ID to { how, by }. */
function proofRows(list, chunk) {
  const proof = new Map();
  for (const line of (list.find(([heading]) => heading === chunk)?.[1] ?? "").split("\n").filter((each) => /^\|/.test(each))) {
    const [id, how = "", by = ""] = cellsOf(line);
    if (ACCEPTANCE_ID.test(id)) proof.set(id, { how, by });
  }
  return proof;
}

/** The walks part's rows, from parts(): Map of line ID to { chunk, verdict, who, date, note }. */
function walkRows(list) {
  const walks = new Map();
  for (const line of (list.find(([heading]) => heading === WALKS)?.[1] ?? "").split("\n").filter((each) => /^\|/.test(each) && !/^\|\s*(Line|-+)\s*\|/.test(each))) {
    const cells = cellsOf(line);
    if (cells[0]) walks.set(cells[0], { chunk: cells[1] ?? "", verdict: cells[2] ?? "", who: cells[3] ?? "", date: cells[4] ?? "", note: cells[5] ?? "" });
  }
  return walks;
}

/** How `chunk`'s part says each acceptance line was proven: Map of line ID to { how, by }, as `wf testdata proof` wrote them. */
export const readProof = (text, chunk) => proofRows(parts(text), chunk);

/** The walks the file holds: Map of line ID to { chunk, verdict, who, date, note }. */
export const readWalks = (text) => walkRows(parts(text));

/** Both at once, the file split once: { rows, walks }. */
export function readProofFile(text, chunk) {
  const list = parts(text);
  return { rows: proofRows(list, chunk), walks: walkRows(list) };
}

/** The text with `walks` added to its walks, each line's latest kept, in order of its ID. */
export function withWalks(text, chunk, walks) {
  const all = readWalks(text);
  for (const [id, walk] of walks) all.set(id, walk);
  const rows = [...all].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })).map(([id, w]) => `| ${cell(id, 40)} | ${cell(w.chunk, 40)} | ${cell(w.verdict, 20)} | ${cell(w.who, 80)} | ${cell(w.date, 10)} | ${cell(w.note)} |`);
  return joined(chunk, [...parts(text).filter(([heading]) => heading !== WALKS), [WALKS, `${WALK_HEAD}\n| --- | --- | --- | --- | --- | --- |\n${rows.join("\n")}`]]);
}

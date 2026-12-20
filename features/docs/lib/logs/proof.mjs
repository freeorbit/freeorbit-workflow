// A chunk's proof file, `<logs.proof>/<chunk>.md`: how each acceptance line of its stories was proven, one part per
// chunk or lane, which `wf done chunk` writes once every gate passed, and the walks the owner signed off on the
// sign-off page, which `wf ask record` keeps in their own part so a rewrite of the rest never loses them. A lane's part
// goes in its chunk's file. This file owns the shape; testdata writes the parts and the ask pages the walks.

import { laneOf } from "../lanes.mjs";

const WALKS = "Walks";
const WALK_HEAD = "| Line | Chunk | Verdict | Who | Date | Note |";

/** The proof file of a chunk or a lane: its base chunk's, under logs.proof. */
export const proofPath = (config, chunk) => `${config.logs.proof}/${laneOf(chunk)?.base ?? chunk}.md`;

/** A cell's text: one line, its pipes escaped, cut to `max` characters. */
export const cell = (text, max = 200) => {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  return (flat.length > max ? `${flat.slice(0, max - 1)}…` : flat).replace(/\|/g, "\\|");
};

const unescape = (text) => text.replace(/\\\|/g, "|");

/** The file's parts, by their `## ` heading, in order: [heading, body] each, the text before the first as heading "". */
function parts(text) {
  const out = [["", ""]];
  for (const line of String(text ?? "").split("\n")) {
    const heading = line.match(/^## (.+)$/)?.[1];
    if (heading) out.push([heading.trim(), ""]);
    else out[out.length - 1][1] += `${line}\n`;
  }
  return out;
}

const intro = (base) => `# Proof of ${base}

How each acceptance line of the chunk's stories was proven. \`wf done chunk\` writes a chunk's part once every gate passed; the squash that adds it is its commit. The walks are the owner's, from the sign-off page, kept by \`wf ask record\`.
`;

/** The file put back together: its title, each chunk's part in order of its id, then the walks. */
function joined(base, list) {
  const chunks = list.filter(([heading]) => heading && heading !== WALKS).sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));
  const walks = list.find(([heading]) => heading === WALKS);
  const body = [...chunks, ...(walks ? [walks] : [])].map(([heading, text]) => `## ${heading}\n\n${text.trim()}\n`);
  return `${[intro(base), ...body].join("\n")}`;
}

/** The text with `chunk`'s part as `markdown`, the other parts and the walks kept. */
export function withPart(text, chunk, markdown) {
  const base = laneOf(chunk)?.base ?? chunk;
  const list = parts(text).filter(([heading]) => heading !== chunk);
  return joined(base, [...list, [chunk, markdown]]);
}

/** The walks the file holds: Map of line ID to { chunk, verdict, who, date, note }. */
export function readWalks(text) {
  const walks = new Map();
  const part = parts(text).find(([heading]) => heading === WALKS)?.[1] ?? "";
  for (const line of part.split("\n").filter((each) => /^\|/.test(each) && !/^\|\s*(Line|-+)\s*\|/.test(each))) {
    const cells = line.slice(1, line.endsWith("|") ? -1 : undefined).split(/(?<!\\)\|/).map((each) => unescape(each.trim()));
    if (cells[0]) walks.set(cells[0], { chunk: cells[1] ?? "", verdict: cells[2] ?? "", who: cells[3] ?? "", date: cells[4] ?? "", note: cells[5] ?? "" });
  }
  return walks;
}

/** The text with `walks` added to its walks, each line's latest kept, in order of its ID; `base` names a new file. */
export function withWalks(text, base, walks) {
  const all = readWalks(text);
  for (const [id, walk] of walks) all.set(id, walk);
  const rows = [...all].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })).map(([id, w]) => `| ${cell(id, 40)} | ${cell(w.chunk, 40)} | ${cell(w.verdict, 20)} | ${cell(w.who, 80)} | ${cell(w.date, 10)} | ${cell(w.note)} |`);
  const list = parts(text).filter(([heading]) => heading !== WALKS);
  return joined(base, [...list, [WALKS, `${WALK_HEAD}\n| --- | --- | --- | --- | --- | --- |\n${rows.join("\n")}`]]);
}

// `wf id renumber [--write]`: give each ID of this branch that clashes (clash.mjs) a new, reserved one, wherever this
// branch wrote it. Only lines the branch added are changed: the ID is new here, so on those lines it means this
// branch's own, while on any other it is an example or another thing. That holds until the other branch's work is merged
// in, so it is run before that. Without --write nothing is written and no number is taken.
//
// A chunk that is no letters and a number, such as 37n or 38, and a plan's phase, whose number is its heading's, are left
// for a person. So is an ID that came with an open branch this one is built on: it is that branch's to renumber.

import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { clashLines, idClashes, idsBelow, must } from "./clash.mjs";
import { escapeRe, kindIn, idKinds } from "./ids.mjs";
import { takeIds, want } from "./reserve.mjs";
import { decisionFiles, inOrder } from "../logs/decisions.mjs";

/** The line numbers a -U0 diff adds, by path. Lines are counted, not guessed, since an added line can look like a header. */
export function addedAt(diff) {
  const out = new Map();
  let at = null;
  let left = 0;
  let skip = 0;
  let next = 0;
  for (const line of diff.split("\n")) {
    if (skip && line.startsWith("-")) skip -= 1;
    else if (left && line.startsWith("+")) {
      at?.add(next);
      next += 1;
      left -= 1;
    } else if (line.startsWith("+++ ")) {
      const path = line.slice(4).replace(/\t$/, "");
      at = path === "/dev/null" ? null : new Set();
      if (at) out.set(path.replace(/^b\//, ""), at);
    } else {
      const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (hunk) [skip, next, left] = [Number(hunk[1] ?? 1), Number(hunk[2]), Number(hunk[3] ?? 1)];
    }
  }
  return out;
}

/** The files this branch changed, each with the lines it added: a Set of line numbers, or null for all of a new file. */
function writtenHere(root, config) {
  const base = must(root, ["merge-base", `origin/${config.design.base}`, "HEAD"]).trim();
  const diff = must(root, ["-c", "core.quotePath=false", "diff", "-U0", "--no-color", "--no-ext-diff", "--no-textconv", "--relative", "--src-prefix=a/", "--dst-prefix=b/", base]);
  const files = new Map(addedAt(diff));
  for (const path of must(root, ["ls-files", "-z", "--others", "--exclude-standard"]).split("\0").filter(Boolean)) files.set(path, null);
  const plain = (path) => {
    try {
      return lstatSync(join(root, path)).isFile();
    } catch {
      return false;
    }
  };
  // The kit's own docs are sync's to write, and their IDs are examples.
  return [...files].filter(([path]) => !path.startsWith(`${config.docs.workflow}/`) && plain(path));
}

/** A line with each old ID made its new one, whole IDs only, and in a link's #anchor its lowercase; one in `chunks` in a lane's too, CH-12-fe. */
export function relabel(line, renames, chunks = new Set()) {
  if (!renames.size) return line;
  const any = [...renames.keys()].map(escapeRe).join("|");
  const small = new Map([...renames].map(([from, to]) => [from.toLowerCase(), to.toLowerCase()]));
  return line
    .replace(new RegExp(`(?<![A-Za-z0-9_-])(${any})(?![A-Za-z0-9_]|-(?![a-z]))`, "g"), (whole, id, at) => (line[at + id.length] === "-" && !chunks.has(id) ? whole : renames.get(id)))
    .replace(new RegExp(`(?<=#)(${[...small.keys()].map(escapeRe).join("|")})(?![a-z0-9_])`, "g"), (id) => small.get(id));
}

/** A file's text, or null for one that is not UTF-8, which writing back would damage. */
function textOf(bytes) {
  try {
    return bytes.includes(0) ? null : new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** A clash's ID taken apart for a new number, { kind, series }, or null for one a person numbers. */
function partsOf(id, kindOf) {
  const name = /^[a-z]+-\d/.test(id) ? id.toUpperCase() : id;
  const match = /^([A-Z][A-Z0-9-]*)-\d+$/.exec(name);
  return match ? { id: name, series: match[1], kind: kindOf(name) } : null;
}

/** Renumber this branch's clashing IDs: { lines, left }, what to print, and how many a person still has to. */
export function renumber(root, config, { write = false, fetch = true } = {}) {
  const found = idClashes(root, config, { fetch });
  if (!found.clashes.length) return { lines: clashLines(found), left: 0 };
  const kindOf = kindIn(idKinds(config));
  const own = [];
  const byHand = [];
  const below = idsBelow(root, config);
  for (const { id } of found.clashes) {
    const parts = partsOf(id, kindOf);
    if (below.has(id)) byHand.push(`${id} came with ${below.get(id)}: renumber it on that branch, then update this one.`);
    else if (parts) own.push(parts);
    else byHand.push(`${id}: renumber it by hand; its number is part of its name or heading.`);
  }
  // One want a series, its IDs in order, so a run of old ones stays a run.
  const series = Map.groupBy(own, (each) => each.series);
  const ids = write && own.length ? takeIds(root, config, [...series].map(([name, each]) => want(each[0].kind, name, { count: each.length }))) : [];
  const renames = new Map([...series.values()].flatMap((each, i) => each.map(({ id }, n) => [id, ids[i]?.[n] ?? id])));
  const chunks = new Set(own.filter((each) => each.kind === "chunk").map((each) => each.id));
  const places = new Map([...renames.keys()].map((id) => [id, []]));
  const named = [];
  const decisions = new Set(decisionFiles(config).flatMap((file) => [file.path, file.closed]));
  for (const [path, added] of own.length ? writtenHere(root, config) : []) {
    const bytes = readFileSync(join(root, path));
    const text = textOf(bytes);
    if (text === null) {
      for (const id of renames.keys()) if (bytes.includes(id)) named.push(`${path} is not UTF-8 text and holds ${id}: change it by hand.`);
      continue;
    }
    const lines = text.split("\n");
    let changed = false;
    lines.forEach((line, i) => {
      if (added && !added.has(i + 1)) return;
      for (const id of renames.keys()) if (relabel(line, new Map([[id, "\0"]]), chunks) !== line) places.get(id).push(`${path}:${i + 1}`);
      const next = relabel(line, renames, chunks);
      if (next !== line) [lines[i], changed] = [next, true];
    });
    // A decisions file is newest on top, so a row with a later number moves above its day's others.
    if (changed && write) writeFileSync(join(root, path), decisions.has(path) ? inOrder(lines.join("\n")) : lines.join("\n"));
    const file = path.split("/").at(-1).toUpperCase();
    for (const id of renames.keys()) if (new RegExp(`(?<![A-Z0-9])${escapeRe(id)}(?![0-9])`).test(file)) named.push(`${path} is named for ${id}: rename the file by hand, and its links.`);
  }
  const out = [...found.notes];
  for (const [id, to] of renames) {
    const at = places.get(id);
    out.push(`${id} -> ${write ? to : "the next one free"}: ${at.length} ${at.length === 1 ? "line" : "lines"} this branch added${write || !at.length ? "" : `, ${at.slice(0, 5).join(", ")}${at.length > 5 ? ", ..." : ""}`}`);
  }
  out.push(...named, ...byHand);
  if (!write) out.push("Nothing written. Run npx wf id renumber --write to do it.");
  else if (own.length) out.push("Written. A commit message, a pull request, the board, or an ask page that names an old ID still does. Look over the change, commit it, and run npx wf id --clashes.");
  return { lines: out, left: write ? byHand.length + named.length : found.clashes.length };
}

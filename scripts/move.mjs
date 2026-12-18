#!/usr/bin/env node
// `node scripts/move.mjs <from> <to> [<from> <to> ...] [--write]`: moves kit files
// or folders with git mv, and rewrites every relative import, dynamic import,
// and `new URL("…", import.meta.url)` that points at one, in every tracked
// JavaScript file. A path built another way, such as join(KIT_ROOT, "lib", …),
// is not rewritten: it lists each other mention of a moved path for a person to
// fix. Without --write it says what it would do. For the kit's own restructure
// (docs/design/restructure-plan.md); it never runs in a project.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KIT = fileURLToPath(new URL("../", import.meta.url));
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+|new URL\(\s*)(["'])(\.{1,2}(?:\/[^"']*)?)\2/gm;

/** Where a kit path goes: the move that names it, or the folder move that holds it, else nowhere new. */
export function moved(file, moves) {
  for (const [from, to] of moves) {
    if (file === from) return to;
    if (file.startsWith(`${from}/`)) return `${to}${file.slice(from.length)}`;
  }
  return file;
}

/** A specifier from one kit path to another, as an import writes it: always ./ or ../, with / on every system. */
function relativeSpecifier(fromFile, toPath, trailing) {
  let rel = path.posix.relative(path.posix.dirname(fromFile), toPath) || ".";
  if (!rel.startsWith(".")) rel = `./${rel}`;
  return trailing && !rel.endsWith("/") ? `${rel}/` : rel;
}

/** A JavaScript file's text with each relative specifier pointed at where its target moves, seen from where the file moves. */
export function rewrite(text, file, moves) {
  const next = moved(file, moves);
  return text.replace(SPECIFIER, (whole, lead, quote, spec) => {
    const trailing = spec.endsWith("/");
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec)).replace(/\/$/, "");
    const to = moved(target, moves);
    if (to === target && next === file) return whole;
    return `${lead}${quote}${relativeSpecifier(next, to === "" ? "." : to, trailing)}${quote}`;
  });
}

/** A kit path as git names it: forward slashes, no ./ in front, no / at the end. */
export const kitPath = (arg) => path.posix.normalize(arg.split("\\").join("/")).replace(/^\.\//, "").replace(/\/$/, "");

/**
 * What a mention of a moved path may look like, for git grep -F: the path itself, a file's quoted name, and the
 * path's last two parts as a join writes them, such as `"plugins", "review"` for join(KIT_ROOT, "plugins", "review").
 */
export function leftoverPatterns(from) {
  const parts = from.split("/");
  const joined = parts.length > 1 ? [parts.slice(-2).map((part) => `"${part}"`).join(", ")] : [];
  return [from, ...(path.posix.extname(from) ? [`"${path.posix.basename(from)}"`] : []), ...joined];
}

/** Whether a line a search found is an import the rewrite already handled, so it needs no person. */
export const isImportLine = (line) => /(^|:\s*)\s*(import\b|export\b.*\bfrom\b)|\bimport\s*\(|new URL\(/.test(line.replace(/^[^:]+:\d+:/, ""));

/** Why the moves cannot be made, as lines: a source git does not track, a target already there, or one named twice. */
export function moveProblems(moves, tracked) {
  const problems = [];
  const targets = new Set();
  for (const [from, to] of moves) {
    if (!tracked.some((file) => file === from || file.startsWith(`${from}/`))) problems.push(`${from} is not a file or folder git tracks`);
    if (existsSync(path.join(KIT, to)) || tracked.some((file) => file === to || file.startsWith(`${to}/`))) problems.push(`${to} is there already; git mv would put ${from} inside it`);
    if (targets.has(to)) problems.push(`${to} is named twice`);
    targets.add(to);
  }
  return problems;
}

const tracked = () => execFileSync("git", ["ls-files"], { cwd: KIT, encoding: "utf8" }).split("\n").filter(Boolean);

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const paths = args.filter((arg) => arg !== "--write").map(kitPath);
  if (!paths.length || paths.length % 2) {
    console.log("Usage: node scripts/move.mjs <from> <to> [<from> <to> ...] [--write]");
    process.exit(2);
  }
  const moves = [];
  for (let i = 0; i < paths.length; i += 2) moves.push([paths[i], paths[i + 1]]);
  const files = tracked();
  // Every move is checked before anything is written, so a bad one leaves the kit as it was.
  const problems = moveProblems(moves, files);
  if (problems.length) {
    for (const line of problems) console.log(line);
    process.exit(1);
  }
  const edits = new Map();
  for (const file of files.filter((each) => /\.m?js$/.test(each))) {
    const text = readFileSync(path.join(KIT, file), "utf8");
    const after = rewrite(text, file, moves);
    if (after !== text) edits.set(file, after);
  }
  for (const [from, to] of moves) console.log(`${write ? "moved" : "would move"} ${from} to ${to}`);
  for (const file of edits.keys()) console.log(`${write ? "rewrote" : "would rewrite"} ${moved(file, moves)}`);
  // What no import names: a path joined from parts, a doc, a comment. Each is listed for a person to fix.
  for (const [from] of moves) {
    let found = [];
    try {
      const patterns = leftoverPatterns(from).flatMap((each) => ["-e", each]);
      found = execFileSync("git", ["grep", "-n", "-F", ...patterns, "--", ".", ":!CHANGELOG.md", ":!MAP.md"], { cwd: KIT, encoding: "utf8" }).split("\n").filter(Boolean);
    } catch {
      // git grep exits 1 when nothing mentions it.
    }
    for (const line of found.filter((each) => !isImportLine(each))) console.log(`check: ${line.slice(0, 200)}`);
  }
  if (!write) process.exit(0);
  for (const [file, text] of edits) writeFileSync(path.join(KIT, file), text);
  for (const [from, to] of moves) {
    mkdirSync(path.join(KIT, path.posix.dirname(to)), { recursive: true });
    execFileSync("git", ["mv", from, to], { cwd: KIT });
  }
}

#!/usr/bin/env node
// `npm run map`: writes MAP.md, every tracked file of the kit by folder, each
// with what it is for, so a person or an agent finds the right file without
// opening many. A code file's line is the first sentence of the comment at its
// top, a doc's the first sentence under its title, a skill's or an agent's its
// description, or a line of its own below for a file that has none; a test
// folder lists its files by name. A kit test fails a stale MAP.md.

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KIT = fileURLToPath(new URL("../", import.meta.url));
export const MAP_FILE = "MAP.md";
const CODE = /\.(mjs|js|py)$/;
const LIMIT = 200;

/** Whether a kit path is a test or a test's fixture, which the map lists by name, not by line. */
export const isTest = (file) => /(^|\/)test\//.test(file) || /_test\.py$/.test(file);

/** Whether a kit path is code that ships and so starts with a line on what it is for. */
export const needsHeader = (file) => CODE.test(file) && !isTest(file);

/** The first sentence of some text, at most LIMIT characters, with inline code kept. */
function sentence(text) {
  const flat = text.replace(/\s+/g, " ").trim();
  const end = flat.search(/[.!?](\s|$)/);
  const first = end < 0 ? flat : flat.slice(0, end + 1);
  return first.length <= LIMIT ? first : `${first.slice(0, LIMIT - 1).trimEnd()}…`;
}

/** A code file's purpose: the first sentence of its leading comment, or of a Python docstring; "" when it has none. */
export function codePurpose(text) {
  const lines = text.split("\n");
  let i = lines[0]?.startsWith("#!") ? 1 : 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const first = lines[i]?.trim() ?? "";
  if (first.startsWith('"""')) {
    const body = text.split("\n").slice(i).join("\n").slice(3);
    return sentence(body.slice(0, body.indexOf('"""') < 0 ? undefined : body.indexOf('"""')));
  }
  const comment = [];
  for (; i < lines.length; i++) {
    const line = lines[i].trim();
    const bare = line.match(/^(?:\/\/+|#+(?!!)|\/\*+|\*+\/?)\s?(.*)$/);
    if (!bare) break;
    if (!bare[1].trim()) {
      if (comment.length) break;
      continue;
    }
    comment.push(bare[1].replace(/\*\/\s*$/, ""));
  }
  return comment.length ? sentence(comment.join(" ")) : "";
}

/** A Markdown file's purpose: a skill's or an agent's description, else the first paragraph under its title. */
export function docPurpose(text) {
  const front = text.match(/^---\n([\s\S]*?)\n---\n/);
  const description = front ? frontmatterValue(front[1], "description") : "";
  if (description) return sentence(description);
  const body = (front ? text.slice(front[0].length) : text).split("\n");
  const start = body.findIndex((line) => line.trim() && !line.startsWith("#") && !line.startsWith("<!--"));
  if (start < 0) return "";
  const end = body.findIndex((line, i) => i > start && !line.trim());
  return sentence(body.slice(start, end < 0 ? undefined : end).join(" "));
}

/** A frontmatter key's value, folded onto one line: inline, quoted, or a block (`>-`, `|`) of the indented lines after it. */
function frontmatterValue(front, key) {
  const lines = front.split("\n");
  const at = lines.findIndex((line) => line.startsWith(`${key}:`));
  if (at < 0) return "";
  const inline = lines[at].slice(key.length + 1).trim();
  const rest = [];
  for (let i = at + 1; i < lines.length && /^\s+\S/.test(lines[i]); i++) rest.push(lines[i].trim());
  const value = /^[>|][-+]?$/.test(inline) ? rest.join(" ") : [inline, ...rest].join(" ");
  return value.replace(/^["']|["']$/g, "").trim();
}

/** What a file is for when its own text cannot say: data files, files with no lead, and a lead that is not a purpose. */
const PURPOSES = {
  "AGENTS.md": "How to work on the kit: where a file goes, what it may import, and what to run before a pull request.",
  "CLAUDE.md": "Points Claude Code at AGENTS.md.",
  "CONTRIBUTING.md": "How to report a bug, propose a change, build and test, and sign commits.",
  "package.json": "The package: its wf command, the files it ships, and the kit's npm scripts.",
  "package-lock.json": "The lockfile, at the package's version; the package has no dependencies.",
  "dev/lint/package.json": "The lint's tools, for CI and dev/lint.mjs only: tsc, ESLint with typescript-eslint, and pyright, at pinned versions.",
  "dev/lint/package-lock.json": "The lint's tools' lockfile, which pins every package they need, with its hash.",
  "dev/lint/requirements.txt": "ruff for the lint, pinned with the hash of each of its wheels.",
  "dev/lint/ruff.toml": "ruff's config for the lint of the Python scripts: the rules it selects, and why each it leaves out is off.",
  "dev/lint/tsconfig.json": "tsc's config for the type check of the JavaScript, and the program ESLint's promise rules read types from.",
  "dev/lint/pyrightconfig.json": "pyright's config for the type check of the Python scripts.",
  ".gitattributes": "Every text file checks out with \\n line endings, on Windows too.",
  ".gitignore": "The kit's working folders git leaves out.",
  ".gitleaks.toml": "The secret scanner's rules for the kit's own repository.",
  ".claude-plugin/marketplace.json": "The marketplace: its one plugin, wf, at the repository's root.",
  ".claude-plugin/plugin.json": "The wf plugin's manifest: each skill folder, each agent, and the guard's hooks.",
  ".github/pull_request_template.md": "The pull request body's template, under the kit's fixed labels.",
  "sync/root/AGENTS.md": "The AGENTS.md a project gets, which wf docs sync writes into its root.",
  "sync/root/CLAUDE.md": "The CLAUDE.md a project gets, pointing Claude Code at its AGENTS.md.",
  "features/guard/hooks.json": "The guard's PreToolUse hook, for Claude Code.",
  "features/guard/rg-types.json": "The file names each ripgrep type reads, from ripgrep 16's type list, for a blind agent's Grep with a type.",
  "shared/annotate-kinds.json": "The kinds of box an annotated picture draws, each with its colour and word.",
  "features/ask/lib/browser/themes.json": "The ask pages' colour themes.",
};

/** A folder's heading: the root first, by name, and each folder's own files before its subfolders'. */
const folderOrder = (a, b) => (a === "." ? -1 : b === "." ? 1 : a < b ? -1 : a > b ? 1 : 0);

/** MAP.md's text from the kit's tracked files and a reader of their text. */
export function buildMap(files, read) {
  const folders = new Map();
  for (const file of files.filter((each) => each !== MAP_FILE).sort()) {
    const folder = path.posix.dirname(file);
    if (!folders.has(folder)) folders.set(folder, []);
    folders.get(folder).push(file);
  }
  const out = [
    "# Map of the kit",
    "",
    "Every file in the kit, by folder, with what it is for: a code file's first comment, a doc's lead, a skill's or an agent's description. `npm run map` writes it, and a kit test fails it when out of step. Where a new file goes is in [AGENTS.md](AGENTS.md).",
  ];
  for (const folder of [...folders.keys()].sort(folderOrder)) {
    const list = folders.get(folder);
    out.push("", `## ${folder === "." ? "The root" : `${folder}/`}`, "");
    const tests = list.filter(isTest);
    for (const file of list.filter((each) => !isTest(each))) {
      const name = path.posix.basename(file);
      const purpose = PURPOSES[file] ?? (CODE.test(file) ? codePurpose(read(file)) : file.endsWith(".md") ? docPurpose(read(file)) : "");
      out.push(purpose ? `- \`${name}\`: ${purpose}` : `- \`${name}\``);
    }
    const label = /(^|\/)fixtures(\/|$)/.test(folder) ? "Fixtures" : "Tests";
    if (tests.length) out.push(`- ${label}: ${tests.map((file) => `\`${path.posix.basename(file)}\``).join(", ")}`);
  }
  return `${out.join("\n")}\n`;
}

/** The kit's tracked files, as kit paths, each once: mid-merge, git ls-files lists a conflicted file once for each stage. */
export const trackedFiles = (root = KIT) => [...new Set(execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean))];

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(path.join(KIT, MAP_FILE), buildMap(trackedFiles(), (file) => readFileSync(path.join(KIT, file), "utf8")));
  console.log(`${MAP_FILE}: written`);
}

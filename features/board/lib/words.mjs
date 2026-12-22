// Words a person or an agent writes for the bot to post on the board, as a
// reply or a new comment: read from a file, checked, laid out, and shown
// before they are posted (docs/features/board-sync.md#written-words).
//
// A file holds plain paragraphs with a blank line between, `- ` bullets, and
// **bold**. Everyone on the board reads what is posted, so the check refuses
// what is the team's own, and what sync would take for a mark of its own.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

import { realWithin } from "../../../shared/files.mjs";
import { escapeHtml } from "../../../shared/html.mjs";
import { storyPattern } from "../../docs/lib/ids/ids.mjs";
import { flat, plainOfHtml } from "./items.mjs";
import { askedQuestion, coversLine, deliveredChunks, HEADING, ids, MARK, PHASE_HEADING } from "./voice.mjs";

/** The folder the words are read from, in the gitignored cache and apart from the comments kept beside it, so no other file can be shown or posted by a slip. */
export const WORDS_DIR = ".cache/board/words";
/** The most characters one reply or post takes: about what a client reads at a glance, far under what monday keeps. */
export const WORDS_MAX = 1500;

// Characters that show as nothing or reorder what is read, but the line break, and the mark that draws an emoji in colour.
const HIDDEN = /[^\P{C}\n]|[\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;
// An address with a scheme, a bare one, which monday or a mail program may turn into a link, or a file name, which has the same shape.
export const LINK = /[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\bmailto:|\blocalhost\b|\b\d{1,3}(?:\.\d{1,3}){3}\b|\b[\w-]+(?:\.[\w-]+)+(?:\/\w|:\d)/i;
const DOTTED = /\b[\w-]{2,}\.(?:[a-z][a-z0-9]+|[A-Z][A-Z0-9]+)\b/;
const COLOURED = /(?<=\p{Extended_Pictographic})\uFE0F/gu;
// Two folders and more, or a path from the root or here. A list such as yes/no/maybe has the same shape, so the refusal names what it found.
const PATH = /(?<=^|\s)(?:\.{0,2}\/?[\w.-]+\/[\w.-]+\/[\w./-]*|\.{0,2}\/[\w.-]+)/m;
// A date, a time, or a ratio, which is no path or address: 22/12/2026, 4.5/5, 4.5:1.
const NUMBERS = /(?<![\w./])\d{1,4}(?:\.\d{1,2})?(?:[/:]\d{1,4}(?:\.\d{1,2})?){1,2}(?![\w/])/g;

/** Text with each date, time, and ratio as one digit, before it is looked through for links and paths. */
export const withoutNumbers = (text) => text.replace(NUMBERS, "0");
// Any ID's look, one joined to a word by a hyphen too, since the kit reads an ID there; and the plain words of that look.
const ID = /(?<![A-Za-z0-9])[A-Z][A-Z0-9]*(?:-[A-Z][A-Z0-9]*)*-\d+/;
const NO_ID = /(?<![\w-])(?:COVID-19|UTF-(?:8|16)|ISO-\d+|[QH]\d-\d{4})(?![\w-])/g;

/** The text with each story's ID taken out, or the first one that is more than a story's, such as the acceptance line APP-01.3. */
function withoutStories(config, text) {
  let more = null;
  const rest = text.replace(storyPattern(config.areas.map((area) => area.prefix).filter(Boolean)), (id, _prefix, _number, at) => {
    const next = text.slice(at + id.length).match(/^(?:\.\d+|-[\w-]+)/)?.[0];
    if (next) more ??= id + next;
    return "it";
  });
  return { rest, more };
}

/**
 * Every reason these words cannot go on the board, as a list, empty when
 * they can. They are checked as written and again as the board shows them, a
 * line a block, since a line joined or a ** taken out can make an ID or a
 * heading of what was none.
 */
export function wordsProblems(config, text) {
  const words = String(text ?? "").trim();
  if (!words) return ["is empty"];
  // Before any pattern runs, since a long unbroken run would hold one up.
  if (words.length > WORDS_MAX) return [`has ${words.length} characters, more than ${WORDS_MAX}`];
  const problems = [];
  const laid = blocks(words).flatMap(({ kind, html }) => shownLines(kind === "list" ? html : `<p>${html}</p>`).map((line) => (kind === "list" ? line.slice("- ".length) : line)));
  // Compared in one form, so a wide letter or another hyphen does not hide an ID.
  const plain = withoutNumbers(`${words}\n${laid.join("\n")}`.normalize("NFKC").replace(/[\u2010-\u2012\u2212]/g, "-").replace(/[^\S\n]+/g, " "));
  const holds = (match, what) => match && problems.push(`holds ${match[0].trim().slice(0, 40)}, which ${what}`);
  if (HIDDEN.test(words.replace(COLOURED, ""))) problems.push("holds a character that does not show, such as a tab or a joined emoji");
  holds(plain.match(LINK) ?? plain.match(DOTTED), "looks like a link, a web address, or a file name");
  if (/\[[^\]]*\]\([^)]*\)/.test(plain)) problems.push("holds a [link](of this kind)");
  if (plain.includes("`")) problems.push("holds a backtick; code names stay off the board");
  if (plain.includes("@")) problems.push("holds an @, as an email address or a mention does");
  if (plain.includes("\\")) problems.push("holds a backslash");
  if (words.includes(MARK)) problems.push(`holds ${MARK}, which the kit adds itself`);
  // A story's ID is on the board, as its item's name; every other ID is the team's.
  const { rest, more } = withoutStories(config, plain);
  holds(more ? [more] : rest.replace(NO_ID, "it").match(ID), "looks like an ID; any but a story's is the team's, so say it in words");
  holds(rest.match(PATH), "looks like a file path; for a list, write it with commas or \"or\"");
  if (/^\s*(?:#|\d+[.)]\s)/m.test(words)) problems.push("starts a line with # or a number; it takes paragraphs, - bullets, and **bold**");
  if (words.replace(/\*\*[^*\n]+\*\*/g, "").includes("**")) problems.push("has a ** with no partner on its line");
  if (/This answers \d+ comments here/i.test(plain) || deliveredChunks(plain).length || askedQuestion(plain) || plain.split("\n").some((line) => [HEADING, PHASE_HEADING].includes(line.replace(/\s+/g, " ").trim()))) problems.push("has a line the kit finds its own comments by");
  return problems;
}

/** A words file's path from the project's root, in the one form a printed command can be run with; throws for one outside WORDS_DIR, or with a name a shell would split. */
export function wordsPath(root, path) {
  const inside = relative(join(root, WORDS_DIR), resolve(root, path)).replaceAll("\\", "/");
  if (!inside || inside.startsWith("..") || isAbsolute(inside)) throw new Error(`${path} is not under ${WORDS_DIR}/, where the words for the board are kept`);
  if (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(inside)) throw new Error(`${path} has a name with a space or a mark in it; name it with letters, digits, dots, and hyphens`);
  return `${WORDS_DIR}/${inside}`;
}

/** Whether a words file, its folder, or a folder above it in the project is a link, which could bring in a file from elsewhere. */
function throughLink(root, path) {
  try {
    const folder = join(realpathSync.native(root), WORDS_DIR);
    return realWithin(folder, join(root, path)) === null || realpathSync.native(folder) !== folder;
  } catch {
    return true;
  }
}

/** The words in one file, by its wordsPath, checked, with Windows line endings as Linux's; throws every problem. `readText` stands in for the disk in a test. */
export function readWords({ root, config }, path, readText) {
  let text;
  try {
    if (!readText && existsSync(join(root, path)) && throughLink(root, path)) throw new Error("it, or a folder it is in, is a link that leads elsewhere");
    text = (readText ?? ((file) => readFileSync(file, "utf8")))(join(root, path)).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  } catch (error) {
    throw new Error(`cannot read ${path}: ${error.message}`, { cause: error });
  }
  const problems = wordsProblems(config, text);
  if (problems.length) throw new Error(`${path} cannot go on the board: it ${problems.join("; it ")}`);
  return text;
}

const inline = (text) => escapeHtml(text).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

/** The words as HTML blocks: each paragraph, its wrapped lines joined, and each run of bullets as a list. */
function blocks(text) {
  const out = [];
  let open = null;
  for (const line of text.split("\n").map((each) => each.replace(/\s+/g, " ").trim())) {
    const bullet = line.match(/^[-*] +(.*)$/)?.[1];
    if (!line) open = null;
    else if (bullet !== undefined) {
      if (open?.kind !== "list") out.push((open = { kind: "list", lines: [] }));
      open.lines.push(bullet);
    } else if (open) open.lines[open.kind === "list" ? open.lines.length - 1 : 0] += ` ${line}`;
    else out.push((open = { kind: "text", lines: [line] }));
  }
  return out.map(({ kind, lines }) => ({ kind, html: kind === "list" ? `<ul>${lines.map((each) => `<li>${inline(each)}</li>`).join("")}</ul>` : inline(lines[0]) }));
}

/**
 * Checked words as the bot posts them: its mark and name first, in full on
 * its `first` word on an item, then the words, plain, not in the quiet quote
 * its set replies sit in, since they are there to be read. Last, the Q-IDs
 * the comment was logged as and how many comments the reply answers, which is
 * how both are found again.
 */
export function writtenHtml(name, text, { first = false, qids = [], covers = 1 } = {}) {
  const lead = first ? `${MARK} Hi, I'm ${name}, writing for the team.` : `${MARK} ${name}:`;
  const [head, ...rest] = blocks(text);
  const parts = head.kind === "text" ? [`<p>${lead} ${head.html}</p>`] : [`<p>${lead}</p>`, head.html];
  parts.push(...rest.map((block) => (block.kind === "text" ? `<p>${block.html}</p>` : block.html)));
  if (qids.length) parts.push(`<p>Reference: ${ids(qids)}.</p>`);
  if (covers > 1) parts.push(`<p>${coversLine(covers)}</p>`);
  return parts.join("");
}

/** Whether a bot comment says these words and no more, with either opening. */
export const saysWords = (kept, name, text) => [true, false].some((first) => flat(kept) === flat(plainOfHtml(writtenHtml(name, text, { first }))));

/** A comment's HTML as the lines a person reads, for the preview. */
export const shownLines = (html) => plainOfHtml(html.replace(/<li>/g, "- ").replace(/<\/(?:p|li)>/g, "\n")).trim().split("\n");

/**
 * The code that ties a post to the preview a person said yes to: from each
 * target and its words. The Q-IDs are left out, since a question is logged,
 * and gets its ID, only after the yes.
 */
export const wordsCode = (written) => createHash("sha256").update(JSON.stringify(written)).digest("hex").slice(0, 8);

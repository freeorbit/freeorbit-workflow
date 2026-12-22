// `wf board mail`: a client's email, saved to a file by a person, drafted by
// the blind reader as a comment is, for `wf board log add`. The person says
// whose it is, since a From line proves nothing. No mailbox is opened and
// nothing is sent: `--answer` checks an answer's words and prints them for the
// person to send, and an email is never answered on the board, which other
// people read (docs/features/board-sync.md#email).

import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";

import { questionRows } from "../../docs/lib/logs/questions.mjs";
import { projectStories } from "../../docs/lib/stories.mjs";
import { authorIn, clientLabels, clientProblems } from "./clients.mjs";
import { briefOf } from "./feedback.mjs";
import { logRows, MAIL_ID, stamp } from "./log.mjs";
import { loadLog, logPath, textOr } from "./logcommand.mjs";
import { MAIL_BYTES, readMail, within } from "./mail.mjs";
import { draftLines } from "./points.mjs";
import { claudeReads, drafted } from "./read.mjs";
import { scopeOf, takeFlags } from "./scope.mjs";
import { readWords, wordsPath } from "./words.mjs";

/** The most of one email the reader is given, its thread too, and the most points it makes of it. */
export const MAIL_MAX = 30_000;
const MAIL_POINTS = 20;

/** `wf board mail`'s arguments: { file, client, story, again }, or { answer, text }, or null when they do not fit. */
export function mailArgs(args) {
  if (args[0] === "--answer") return args.length === 4 && MAIL_ID.test(args[1]) && args[2] === "--text" ? { answer: args[1], text: args[3] } : null;
  const [file, ...rest] = args;
  const flags = file && !file.startsWith("--") ? takeFlags(rest, { "--from": "from", "--story": "stories" }, { "--again": "again" }) : null;
  return flags && flags.from.length === 1 && flags.stories.length < 2 ? { file, client: flags.from[0].toLowerCase(), story: flags.stories[0], again: flags.again } : null;
}

/** The email in a file, as readMail gives it; a .txt is its text alone, said now. */
function openMail(path, readBytes) {
  const kind = extname(path).toLowerCase();
  if (kind === ".msg") throw new Error("a .msg file is Outlook's own; save the email as .eml, or its text as .txt");
  if (![".eml", ".txt"].includes(kind)) throw new Error("wf board mail reads an email saved as .eml, or its text as .txt");
  let bytes;
  try {
    bytes = readBytes(path);
  } catch (error) {
    throw new Error(`cannot read ${path}: ${error.message}`, { cause: error });
  }
  if (kind === ".eml") return readMail(bytes);
  if (bytes.length > MAIL_BYTES) throw new Error("the file is too large to be an email's text");
  return { id: "", from: { name: "", address: "", several: false }, date: "", subject: "", ...within(bytes.toString("utf8").replace(/^\uFEFF/, "")), attachments: 0 };
}

const fromDisk = (path) => {
  if (statSync(path).size > MAIL_BYTES) throw new Error(`it is over ${MAIL_BYTES / 1024 / 1024} MB`);
  return readFileSync(path);
};

/** What the From line says beside what the person said, naming clients by label alone. */
function senderLine(config, mail, client) {
  if (mail.from.several) return "Its From line names more than one address, so whose it is rests on you.";
  if (!mail.from.address) return "It has no From address, so whose it is rests on you.";
  const { client: listed } = authorIn(config)({ creator: { email: mail.from.address } });
  if (listed === client) return `Its From address is one of ${client}'s in board.clients. Anyone can write a From line, so that is no proof.`;
  return listed ? `Its From address is one of ${listed}'s in board.clients, not ${client}'s: check whose it is before it is logged.` : `Its From address is not in board.clients, so whose it is rests on you.`;
}

/** When an email says it was sent, as the log writes it, or now for one that gives no day it could have been. */
function sentAt(date, now) {
  const said = stamp(date);
  return said > "2000-01-01" && Date.parse(said) < Date.parse(now) + 2 * 24 * 60 * 60 * 1000 && said.length === stamp(now).length ? said : stamp(now);
}

/** `wf board mail --answer <id> --text <file>`: an answer's words checked as a post's are, and printed to send. */
function printAnswer(context, { answer, text }, { log, readText, readFile }) {
  const known = logRows(textOr(readFile, logPath(context)) ?? "").some((row) => row.comment === answer);
  if (!known) throw new Error(`${answer} is no email in the feedback log; log it first`);
  const words = readWords(context, wordsPath(context.root, text), readText);
  for (const line of [`An answer to ${answer}, to send by email:`, "", ...words.replace(/\*\*([^*]+)\*\*/g, "$1").split("\n"), "", "Nothing is sent. Copy it into your reply once you have read it whole."]) log(line);
  return 0;
}

/** `wf board mail <file> --from <client> [--story <ID>]`: the email drafted, checked, and kept for `wf board log add`; resolves to the exit code. */
export function runMail(context, asked, { log, readText, readFile, readBytes = fromDisk, keep, now, reader }) {
  const { root, config } = context;
  if (asked.answer) return printAnswer(context, asked, { log, readText, readFile });
  const wrong = clientProblems(config.board.clients);
  if (wrong.length) throw new Error(wrong.join("; "));
  if (!clientLabels(config).includes(asked.client)) throw new Error(`${JSON.stringify(asked.client)} is no client in board.clients; name who sent it there first, as one of ${clientLabels(config).join(", ") || "none yet"}`);
  const titles = Object.fromEntries(projectStories(context).filter((each) => !each.removed).map((each) => [each.id, each.title]));
  const live = Object.keys(titles);
  const [story] = asked.story ? scopeOf(config, { stories: [asked.story], areas: [], again: false }).stories : ["none"];
  if (story !== "none" && /^W-/.test(story) === false && !live.includes(story)) throw new Error(`${story} is no story of this project`);
  const mail = openMail(resolve(root, asked.file), readBytes);
  const text = mail.text.trim();
  if (!text) throw new Error("the email has no text to read; when it is all in a picture or an attachment, save its text as .txt");
  // The same email saved twice is the same one: by its own ID, sender, and day, else by its words and its story. The client is
  // in it too, so no email takes the place of another client's.
  const same = mail.id ? [mail.id, mail.from.address, mail.date] : [mail.text, story];
  const id = `m${createHash("sha256").update(JSON.stringify([asked.client, ...same])).digest("hex").slice(0, 12)}`;
  const kept = loadLog(context, readFile);
  const rows = kept?.of(id) ?? [];
  if (rows.length && !asked.again) {
    log(`This email is ${id}, logged already as ${rows.map((row) => `${row.key} ${row.type} ${row.outcome}`).join(", ")}; --again reads it afresh.`);
    return 0;
  }
  const whole = `${mail.subject ? `Subject: ${mail.subject}\n\n` : ""}${text}`;
  const said = sentAt(mail.date, now);
  const entry = {
    id, story, where: "email", from: "client", client: asked.client, channel: "email", answers: null, author: mail.from.name, date: said, version: said,
    text: whole.slice(0, MAIL_MAX), truncated: mail.cut || whole.length > MAIL_MAX, most: MAIL_POINTS, ...(rows.length ? { rows, handledAt: rows[0].said, qids: rows.filter((row) => row.type === "question").map((row) => row.ledTo), later: [] } : {}),
  };
  const shown = { pending: rows.length ? [] : [entry], edited: [], handled: rows.length ? [entry] : [] };
  const open = questionRows(textOr(readFile, join(root, config.logs.openQuestions)) ?? "");
  log("Reading the email, which takes a minute or two.");
  const byHand = `read the email yourself, then log what it asks with npx --no wf board log write ${id} <type> "<what they ask>"`;
  const brief = briefOf(config, [...live, ...(live.includes(story) ? [] : [story]), ...(story === "none" ? [] : ["none"])], shown, { questions: open, log: kept, all: story === "none", titles });
  let read;
  try {
    read = drafted(brief, reader ?? claudeReads(config.board.tokenEnv));
  } catch (error) {
    // Kept without its points, so a person can log it by hand where claude cannot be run.
    keep([], [entry]);
    throw new Error(`${error.message}. Or ${byHand}`, { cause: error });
  }
  const { drafts, failed, problems } = read;
  keep(drafts, failed);
  for (const line of draftLines(drafts)) log(line);
  log(senderLine(config, mail, asked.client));
  if (mail.attachments) log(`${mail.attachments} attachment${mail.attachments === 1 ? "" : "s"} not read.`);
  if (!failed.length) return 0;
  for (const { why } of problems) log(`problem: ${why}`);
  log(`No draft of ${id} passed its checks; ${byHand}.`);
  return 1;
}

// `wf board reply` and `wf board post`: what the bot says to the client's
// comments, in its set words (voice.mjs) or in words a person approved
// (words.mjs), a reply it gave before put in other words, and a new comment
// on a story (docs/features/board-sync.md#written-words).
//
// Every reply is checked before the first is posted. One reply handles every
// comment before it in its thread, so a batch that leaves out a waiting one
// is refused. Written words are only shown the first time; they are posted
// when the same command is run again with the code the showing gave.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { questionRows } from "../../docs/lib/logs/questions.mjs";
import { beforeWords, botSaid, feedback, hasBotReply, itemOf, namedIn, READ_FILE, standing } from "./feedback.mjs";
import { commentDiff, KEPT_WAITS } from "./items.mjs";
import { MAIL_ID } from "./log.mjs";
import { loadLog } from "./logcommand.mjs";
import { createUpdate, editUpdate, readItems, replyTo } from "./monday.mjs";
import { answeredReply, changedReply, covering, coversOf, loggedReply, MARK, notedReply } from "./voice.mjs";
import { readWords, saysWords, shownLines, wordsCode, wordsPath, writtenHtml } from "./words.mjs";

const QID = /^Q-\d{3,}$/;

/**
 * One group's arguments, `<id>[,<id>...] [Q-ID ... | --noted | --answered
 * <Q-ID>] [--text <file>]`, as { ids, answer, text }: the comments one reply
 * answers, what it was logged as, and the file of its words or null.
 */
function groupOf([first, ...rest]) {
  const ids = first.split(",").filter(Boolean);
  if (!ids.length) throw new Error("name the comment to reply to");
  const at = rest.indexOf("--text");
  const text = at < 0 ? null : rest[at + 1];
  if (at >= 0 && (!text || rest.length !== at + 2)) throw new Error(`${first}: --text takes one file, and comes last`);
  const said = at < 0 ? rest : rest.slice(0, at);
  if (!said.length && !text) throw new Error(`${first}: name the Q-IDs it was logged as, or --noted, or give its words with --text <file>`);
  if (said[0] === "--answered") {
    if (said.length !== 2) throw new Error(`${first}: --answered takes the one Q-ID the comment answers`);
    return { ids, answer: { answered: said[1] }, text };
  }
  return { ids, answer: said.length === 1 && said[0] === "--noted" ? "--noted" : said, text };
}

/** `wf board reply`'s arguments after its options, as groups, one a reply, split on `--`: `<id> Q-012 Q-013 -- <id2>,<id3> --noted`. */
export function replyGroups(args) {
  const groups = [[]];
  for (const arg of args) arg === "--" ? groups.push([]) : groups.at(-1).push(arg);
  return groups.filter((group) => group.length).map(groupOf);
}

/** `wf board reply`'s arguments as { again, edit, write, groups }: its options first, in any order. */
export function replyArgs(args) {
  const out = { again: false, edit: false, write: null };
  let i = 0;
  for (; ["--again", "--edit", "--write"].includes(args[i]); i += 1) {
    if (args[i] !== "--write") out[args[i].slice(2)] = true;
    else if (!/^[0-9a-f]{8}$/.test(args[(i += 1)] ?? "")) throw new Error("--write takes the code the words were shown with; run the command without it first");
    else out.write = args[i];
  }
  return { ...out, groups: replyGroups(args.slice(i)) };
}

/** Groups as the arguments `replyGroups` reads, to post what a stopped batch left. */
export const groupArgs = (groups) =>
  groups.map(({ ids, answer, text }) => [ids.join(","), ...(answer.answered ? ["--answered", answer.answered] : [answer].flat()), ...(text ? ["--text", text] : [])].join(" ")).join(" -- ");

/** The command that shows a story's comments to the blind reader, those already handled too when `again`. */
export const readCommand = (story, again) => `npx --no wf board feedback --brief${again ? " --again" : ""} --story ${story}`;

/**
 * The comments a batch leaves out that its replies would hide: one still
 * waiting in a thread it replies in, which would read as handled, and one
 * marked `missed` where an edited comment gets its second reply, which would
 * make up the count and take the mark off. For a handled comment the mark's
 * going may be right, since the reply may be its first, so that is said, not
 * refused (markLost).
 *
 * With a feedback `log`, one left out may go on waiting by itself, so it is
 * judged as it would stand once the batch is posted (feedback.mjs standing).
 */
const threadLeft = (found, replies, log) => {
  const named = new Set(replies.flatMap((reply) => reply.entries));
  const threads = Map.groupBy(replies, (reply) => reply.threadId);
  const waiting = [...found.pending, ...found.edited].filter((entry) => threads.has(entry.threadId) && !named.has(entry));
  if (log)
    return waiting.filter((entry) => {
      const { comments, bots } = found.threads.get(entry.threadId);
      const then = [...bots, ...threads.get(entry.threadId).map((reply, n) => ({ id: "", created_at: `9999-12-31T00:00:${String(n).padStart(2, "0")}Z`, text_body: reply.body }))];
      return standing(comments.find((comment) => comment.id === entry.id), { comments, bots: then }, entry.rows ?? [], log).state === "handled";
    });
  const twice = new Set(replies.filter((reply) => reply.entries.some((entry) => found.edited.includes(entry))).map((reply) => reply.threadId));
  return [...waiting, ...found.handled.filter((entry) => entry.missed && twice.has(entry.threadId) && !named.has(entry))];
};

/** The refusal of a batch that leaves comments out, saying how to read and name each. */
const leftWords = (left, log) => {
  const them = left.length === 1 ? "it" : "them";
  const reads = new Set(left.map((entry) => (log ? `npx --no wf board read --story ${entry.story}` : readCommand(entry.story, left.some((each) => each.missed && each.story === entry.story)))));
  return `a reply handles every comment before it in its thread, and this batch leaves out ${left.map((entry) => `${entry.id} on ${entry.story}`).join(", ")}; read ${them} with ${[...reads].join(" and ")}, ${log ? `log ${them}, ` : ""}and name ${them} in the batch too${left.some((entry) => entry.missed) ? ", with --again first" : ""}, or leave the thread for later`;
};

/** The `missed` comments whose mark a batch's replies to handled ones in their thread may take off, though they were not what it replied to. */
export function markLost(found, replies) {
  const named = new Set(replies.flatMap((reply) => reply.entries));
  const threads = new Set(replies.filter((reply) => reply.entries.some((entry) => found.handled.includes(entry))).map((reply) => reply.threadId));
  return found.handled.filter((entry) => entry.missed && threads.has(entry.threadId) && !named.has(entry));
}

/** The comments that came, or changed, in the threads replied in while a batch was posted: `now` read after it, `found` before. */
export function cameMeanwhile(found, now, threads) {
  const before = new Map([found.pending, found.edited, found.handled].flat().map((entry) => [entry.id, entry.version]));
  return [now.pending, now.edited, now.handled].flat().filter((entry) => threads.has(entry.threadId) && before.get(entry.id) !== entry.version);
}

/** The feedback entry an ID names: one that waits, new or edited, or with `again` one already handled. */
function entryOf(found, id, again) {
  if (MAIL_ID.test(id)) throw new Error(`${id} came by email, so it is answered by email, never on the board: npx --no wf board mail --answer ${id} --text <file>`);
  const named = (list) => list.find((each) => each.id === String(id));
  const handled = named(found.handled);
  // One logged and not answered since is handled, and its first reply is still to come.
  const entry = named(found.pending) ?? named(found.edited) ?? (again || (handled?.rows && handled.unanswered) ? handled : undefined);
  if (entry) return entry;
  throw new Error(handled ? `${id} is ${beforeWords(handled)}; to reply to it once more, put --again first` : `${id} is not a new comment from the client or the team; run wf board feedback`);
}

/** Refuses a Q-ID of another shape, or one the open questions log lacks. */
function checkOpen(qids, openIds) {
  for (const id of qids) {
    if (!QID.test(id)) throw new Error(`${id} is not a Q-ID such as Q-012`);
    if (!openIds.has(id)) throw new Error(`${id} is not in the open questions log; add it with wf question add first, or leave it out when it is resolved`);
  }
}

/**
 * The reply to post to one comment, or to several of one thread: { itemId,
 * threadId, body, entry, entries }, `entry` the first. `answer` is a list of
 * Q-IDs, each open in the questions log, "--noted", or { answered }, and
 * `words` the checked text of a written reply, or null for the bot's set words.
 */
export function replyFor(config, found, ids, answer, openIds, { repliedItems = new Set(), writtenItems = new Set(), again = false, words = null } = {}) {
  const entries = [ids].flat().map((id) => entryOf(found, id, again));
  const [entry] = entries;
  const other = entries.find((each) => each.threadId !== entry.threadId);
  if (other) throw new Error(`${other.id} is not in ${entry.id}'s thread, so one reply cannot answer both`);
  const name = config.board.bot.name;
  // Short once the item holds a bot reply, or got one earlier in this batch, which monday's reads may not show yet. Set
  // words are short beside a written reply too, wherever it comes, so a written one opens as it did when shown alone.
  const short = entry.botReplied || repliedItems.has(entry.itemId) || (words === null && writtenItems.has(entry.itemId));
  // A teammate gets the bot's team wording, with no thanks for raising it.
  const team = entries.every((each) => each.from === "team");
  const changed = entries.every((each) => each.reworded);
  const said = (body) => ({ itemId: entry.itemId, threadId: entry.threadId, body, entry, entries });
  const qids = answer === "--noted" ? [] : answer.answered ? [answer.answered] : answer;
  if (answer.answered) {
    const wrong = entries.find((each) => each.answers !== answer.answered);
    if (wrong) throw new Error(`${wrong.id} answers ${wrong.answers ?? "no question of the team's"}, not ${answer.answered}`);
  } else checkOpen(qids, openIds);
  if (words !== null) return said(writtenHtml(name, words, { first: !short, qids, covers: entries.length }));
  if (answer.answered) return said(covering(answeredReply(name, answer.answered, { team }), entries.length));
  if (!qids.length && answer !== "--noted") throw new Error("name the Q-IDs it was logged as, or --noted");
  if (changed) return said(covering(changedReply(name, qids, { team }), entries.length));
  return said(covering(qids.length ? loggedReply(name, qids, { short, team }) : notedReply(name, { short, team }), entries.length));
}

/**
 * Every reply in one batch, checked before any is posted. The second and later
 * replies on an item are short, from what the batch itself posts, so the read
 * lag never gives one item two full replies. `again` lets it reply to a
 * comment already handled. `read` holds the version of each comment a
 * `wf board feedback` here has shown, by its ID, so one not shown, or changed
 * since, is refused, not answered unread; null checks none. `words` gives a
 * group's checked text by its file, and `left` takes the comments the batch
 * leaves out, in place of the refusal, for a showing that posts nothing.
 * With a feedback `log`, a comment is replied to only once it is logged, at
 * its last words: its row is what says it was read, so `read` is not asked.
 */
export function replyBatch(config, found, groups, openIds, { again = false, read = null, words = new Map(), left: leftOut = null, log = null } = {}) {
  const seen = new Set();
  const repliedItems = new Set();
  const waiting = new Map([found.pending, found.edited, found.handled].flat().map((entry) => [entry.id, entry.itemId]));
  const writtenItems = new Set(groups.filter((group) => group.text).map((group) => waiting.get(group.ids[0])));
  const written = new Set();
  const replies = groups.map(({ ids, answer, text }) => {
    for (const id of ids) {
      if (seen.has(id)) throw new Error(`${id} is named twice`);
      seen.add(id);
    }
    const reply = replyFor(config, found, ids, answer, openIds, { repliedItems: text ? written : repliedItems, writtenItems, again, words: text ? words.get(text) : null });
    for (const entry of reply.entries)
      if (log) {
        if (!entry.rows || found.edited.includes(entry)) throw new Error(`${entry.id} on ${entry.story} ${entry.rows ? "was changed on the board after it was logged" : "is not in the feedback log"}; read it with npx --no wf board read --story ${entry.story}${found.handled.includes(entry) ? " --again" : ""}, then log it: npx --no wf board log add ${entry.id}`);
      } else if (read && read.get(entry.id) !== entry.version) throw new Error(`${entry.id} on ${entry.story} was ${read.has(entry.id) ? "changed on the board after it was read" : "never read here"}; read it first, with ${readCommand(entry.story, found.handled.includes(entry))}`);
    (text ? written : repliedItems).add(reply.itemId);
    return reply;
  });
  const left = threadLeft(found, replies, log);
  if (left.length && !leftOut) throw new Error(leftWords(left, log));
  leftOut?.push(...left);
  return replies;
}

/** The comments `wf board feedback` has shown here, as a Map of ID to version, or none when it has not run. */
export function readBefore(root, readText) {
  try {
    return new Map(Object.entries(JSON.parse(readText(join(root, READ_FILE)))));
  } catch {
    return new Map();
  }
}

/** The IDs in the open questions log. */
const openQuestions = ({ config, tracked, files }) => new Set(tracked.includes(config.logs.openQuestions) ? questionRows(files(config.logs.openQuestions)).map((row) => row.id) : []);

/** What a code is made from: each written reply's comments and words. */
const writtenOf = (groups, words) => groups.filter((group) => group.text).map((group) => [group.ids, words.get(group.text)]);

const toWhom = ({ entries }) => {
  const from = new Set(entries.map((entry) => entry.from));
  return `${from.size > 1 ? "the client's and the team's comments" : `${from.has("team") ? "the team's" : "the client's"} comment${entries.length > 1 ? "s" : ""}`} ${entries.map((entry) => entry.id).join(", ")}`;
};

/** A body as indented lines, for a showing. */
const drawn = (html) => shownLines(html).map((line) => `  | ${line}`);

/** Throws unless `write` is the code of these words, so nothing is posted that was not shown. */
function checkCode(write, code) {
  if (write !== code) throw new Error("the words, or who they answer, are not what this code was shown with; run it without --write, and show the person again");
}

/**
 * What was posted, read back once monday's reads have it: the items as they
 * stand, and a line for each written comment not kept as sent. `checks` are
 * { id, story, html }; only words a person approved are checked, since the
 * bot's set words have one layout the kit knows monday keeps. `unseen` marks
 * one whose old words may be a stranger's, so what monday holds is not printed.
 */
async function readBack(client, checks, read) {
  let left;
  let items;
  for (let attempt = 0; ; attempt += 1) {
    items = await read();
    const kept = new Map(items.flatMap((item) => item.updates.flatMap((top) => [top, ...(top.replies ?? [])])).map((update) => [String(update.id), update]));
    left = checks.map((check) => ({ ...check, kept: kept.get(String(check.id)) })).filter((check) => !check.kept || commentDiff({ text_body: check.kept.text_body }, check.html));
    if (!left.length || attempt >= KEPT_WAITS.length) break;
    await client.sleep(KEPT_WAITS[attempt]);
  }
  return { items, lines: left.map((check) => `board   ${check.id} on ${check.story} ${!check.kept ? "could not be read back yet" : `is not on the board as sent${check.unseen ? "" : `: ${commentDiff({ text_body: check.kept.text_body }, check.html)}`}`}; look at it on the board`) };
}

/** Where monday stopped a batch: how far it got, and the command for what is left, whether or not the failed reply reached the board. */
function stoppedWords(groups, words, replies, at) {
  const { entries, entry } = replies[at];
  // A comment left in a thread that got a reply now reads as handled, so only --again takes it. The words left were approved with the rest.
  const command = (rest) => `npx --no wf board reply --again ${rest.some((group) => group.text) ? `--write ${wordsCode(writtenOf(rest, words))} ` : ""}${groupArgs(rest)}`;
  const rest = groups.slice(at + 1);
  return `${at} of ${replies.length} replies posted. Look on the board whether ${entries.map((each) => each.id).join(", ")} on ${entry.story} got ${entries.length > 1 ? "their" : "its"} reply. If ${entries.length > 1 ? "they" : "it"} did, ${rest.length ? `post the rest: ${command(rest)}` : "nothing is left"}. If not: ${command(groups.slice(at))}`;
}

/** `wf board reply`: the replies in one batch, all checked before the first is posted, and written ones shown first. */
export async function postReplies(client, context, board, args, { log, readText, columnIds, authorEmails, meId }) {
  const { config } = context;
  const { again, edit, write, groups: named } = replyArgs(args);
  const groups = named.map((group) => (group.text ? { ...group, text: wordsPath(context.root, group.text) } : group));
  if (edit) return editReply(client, context, board, { again, write, groups }, { log, readText, columnIds, meId });
  if (!groups.length) throw new Error("name the comment to reply to");
  const words = new Map(groups.filter((group) => group.text).map(({ text }) => [text, readWords(context, text, readText)]));
  if (write && !words.size) throw new Error("--write goes with --text; the bot's set words are posted without it");
  const showing = words.size > 0 && !write;
  const kept = loadLog(context, readText ?? undefined);
  const found = feedback(config, board, meId, kept);
  const left = showing ? [] : null;
  const replies = replyBatch(config, found, groups, openQuestions(context), { again, read: readBefore(context.root, readText ?? ((path) => readFileSync(path, "utf8"))), words, left, log: kept });
  const code = wordsCode(writtenOf(groups, words));
  if (showing) {
    for (const reply of replies) for (const line of [`${reply.entry.story}, to ${toWhom(reply)}:`, ...drawn(reply.body), ""]) log(line);
    if (left.length) log(`Before it is posted: ${leftWords(left, kept)}.`);
    log("Nothing is posted yet. Everyone on the board can read these. A line with the Q-IDs is added when they are named, as in <id> Q-012 --text <file>, and the opening is short once the bot has spoken on the item.");
    log(`After a yes to these words, run it again with --write ${code} after reply.`);
    return 0;
  }
  if (write) checkCode(write, code);
  for (const entry of markLost(found, replies)) log(`note    ${entry.id} on ${entry.story} is marked as maybe never read, and this batch may take the mark off: read it with ${readCommand(entry.story, true)}`);
  const checks = [];
  // A comment that came while replies were posted reads as handled too, so their threads are read once more, with the written ones checked.
  const after = async (sent) => {
    try {
      const { items, lines } = await readBack(client, checks, () => readItems(client, [...new Set(sent.map((reply) => reply.itemId))], columnIds, { authorEmails }));
      for (const line of lines) log(line);
      for (const entry of cameMeanwhile(found, feedback(config, { items }, meId, kept), new Set(sent.map((reply) => reply.threadId))))
        log(`note    ${entry.id} on ${entry.story} came or changed while the replies were posted, so it may read as handled: read it with ${readCommand(entry.story, true)}`);
      return lines.length ? 1 : 0;
    } catch (error) {
      log(`note    whether a comment came while the replies were posted was not checked: ${error.message}`);
      for (const check of checks) log(`board   ${check.id} on ${check.story} was posted, and could not be read back; look at it on the board`);
      return checks.length ? 1 : 0;
    }
  };
  for (const [i, reply] of replies.entries()) {
    try {
      const id = await replyTo(client, reply.itemId, reply.threadId, reply.body);
      if (groups[i].text) checks.push({ id, story: reply.entry.story, html: reply.body });
    } catch (error) {
      // The failed reply may be on the board too, so its thread is read again with those before it.
      await after(replies.slice(0, i + 1));
      throw new Error(`${error.message}. ${stoppedWords(groups, words, replies, i)}`, { cause: error });
    }
    log(`replied on ${reply.entry.story} to ${toWhom(reply)}: ${shownLines(reply.body).join(" ")}`);
  }
  return after(replies);
}

/** The bot's own comment an ID names for an edit: by its ID, or by a comment it alone answered. Throws for one sync keeps. */
function editTarget(said, found, id) {
  const own = said.find((each) => each.id === id);
  if (own?.sync) throw new Error(`${id} is a comment wf board sync keeps, so an edit here would not last; change what it shows in the repo`);
  if (own) return own;
  if (found.pending.some((entry) => entry.id === id)) throw new Error(`${id} has no reply from the bot yet, so there is none to edit`);
  const entry = [...found.edited, ...found.handled].find((each) => each.id === id);
  if (!entry) throw new Error(`${id} is neither a comment the bot replied to nor a reply of its own; find it with ${readCommand("<its story>", true)}`);
  if (entry.replies.length > 1) throw new Error(`${entry.replies.length} of the bot's replies follow ${id}, so name the one to edit: ${entry.replies.join(", ")}`);
  return said.find((each) => each.id === entry.replies[0]);
}

/** `wf board reply --edit <id> [Q-ID ...] --text <file>`: a reply or post of the bot's in other words, in place, its Q-IDs and its count kept. */
async function editReply(client, context, board, { again, write, groups }, { log, readText, columnIds, meId }) {
  const { config } = context;
  const [group] = groups;
  if (again || groups.length !== 1 || group.ids.length !== 1 || !group.text || !Array.isArray(group.answer)) throw new Error("--edit takes one comment, or one of the bot's replies, and its new words: wf board reply --edit <id> [Q-ID ...] --text <file>");
  const words = readWords(context, group.text, readText);
  const target = editTarget(botSaid(config, board, meId), feedback(config, board, meId), group.ids[0]);
  const before = namedIn([{ text_body: target.text }]);
  checkOpen(group.answer.filter((id) => !before.includes(id)), openQuestions(context));
  const body = writtenHtml(config.board.bot.name, words, { first: target.text.replace(/\s+/g, " ").trim().startsWith(`${MARK} Hi, I'm`), qids: group.answer.length ? group.answer : before, covers: coversOf(target.text) });
  const code = wordsCode([["edit", target.id], words]);
  if (!write) {
    log(`${target.story}, the bot's ${target.inThread ? "reply" : "post"} ${target.id} now says:`);
    // Mail to an item's address becomes a top-level comment under the name of whoever copied the address, so its words may be a stranger's.
    for (const line of target.inThread ? target.text.trim().split("\n").map((each) => `  | ${each}`) : ["  | (read it on the board)"]) log(line);
    for (const line of ["and would say:", ...drawn(body), ""]) log(line);
    log("Nothing is changed yet. The client may have read the first words, and may not be told of an edit; to change an answer, reply again with --again.");
    log(`After a yes to these words, run it again with --write ${code} after reply.`);
    return 0;
  }
  checkCode(write, code);
  await editUpdate(client, target.id, body);
  log(`edited ${target.id} on ${target.story}: ${shownLines(body).join(" ")}`);
  const { lines } = await readBack(client, [{ id: target.id, story: target.story, html: body, unseen: !target.inThread }], () => readItems(client, [target.itemId], columnIds));
  for (const line of lines) log(line);
  return lines.length ? 1 : 0;
}

/** `wf board post <ID> [--write <code>] --text <file>`'s arguments as { key, write, text }, or null when they do not fit. */
export function postArgs(args) {
  const [key, ...rest] = args;
  const write = rest[0] === "--write" ? rest[1] : null;
  const [flag, text, ...more] = rest[0] === "--write" ? rest.slice(2) : rest;
  return key && !key.startsWith("--") && flag === "--text" && text && !more.length && write !== undefined ? { key: key.toUpperCase(), write, text } : null;
}

/** `wf board post`: a new comment of the bot's on a story's or a work item's item, shown first. It handles no comment. */
export async function postNew(client, context, board, { key, write, text }, { log, readText, columnIds, meId }) {
  const { config } = context;
  const words = readWords(context, wordsPath(context.root, text), readText);
  const item = itemOf(config, board, key);
  if (botSaid(config, board, meId).some((each) => each.itemId === item.id && !each.inThread && saysWords(each.text, config.board.bot.name, words))) throw new Error(`${key} already has a comment of the bot's with these words`);
  const body = writtenHtml(config.board.bot.name, words, { first: !hasBotReply(item, meId) });
  const code = wordsCode([["post", key, item.id], words]);
  if (!write) {
    for (const line of [`${key}, a new comment:`, ...drawn(body), ""]) log(line);
    log("Nothing is posted yet. Everyone on the board can read it.");
    log(`After a yes to these words, run it again with --write ${code} after ${key}.`);
    return 0;
  }
  checkCode(write, code);
  let id;
  try {
    id = await createUpdate(client, item.id, body);
  } catch (error) {
    throw new Error(`${error.message}. Look on the board whether ${key} got the comment before you run it again`, { cause: error });
  }
  log(`posted ${id} on ${key}: ${shownLines(body).join(" ")}`);
  const { lines } = await readBack(client, [{ id, story: key, html: body }], () => readItems(client, [item.id], columnIds));
  for (const line of lines) log(line);
  return lines.length ? 1 : 0;
}

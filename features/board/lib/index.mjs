// `wf board setup | plan | sync`: the project's stories, and the work items of
// any listed plan doc (work.mjs), shown on a monday.com board, one way (docs/features/board-sync.md). The repo is the source of truth:
//
//   setup [--create]  the board's columns, status labels, and grouped table views against the config
//   plan              each item sync would create, change, comment on, or retire
//   sync              the same, written: only what differs, never a delete
//   feedback [--json] the client's comments with no bot reply yet (feedback.mjs);
//                     --story, --area, --from, and --since narrow it, and --again adds those handled (scope.mjs)
//   read              the same comments, drafted by the blind reader and checked (read.mjs)
//   log [add | set]   the feedback log: its rows, points added from the drafts, an outcome set (logcommand.mjs);
//                     log due lists those finished and not closed (due.mjs)
//   mail <file>       a client's email, from a file, drafted the same way (mailcommand.mjs)
//   feedback --brief  the same, written to .cache/board/feedback.json for the
//                     blind feedback reader; prints only what is not their words
//   drafts <file>     the reader's drafts, checked against their shapes
//   reply [--again] <id> <Q-ID ...|--noted|--answered <Q-ID>> [-- <id> ...]   the bot's replies, in voice.mjs's words;
//                     --text <file> gives a reply its own, and --edit puts one it gave in other words (reply.mjs)
//   post <ID> --text <file>   a new comment of the bot's on a story
//
// A story's item is found by its Story ID column, and a work item's by its
// Work ID column, so neither sync reaches the other's items. Its name is `<ID> · <title>`, its
// group `<Area> · <## heading>`, and its Story column the "As a…" sentence.
// The acceptance lines go in a pinned comment by the token's own user, whose
// text holds the "Acceptance criteria" heading; sync edits it when it differs.
// A story marked Removed, or an item whose Story ID no story file defines,
// moves to the retired group. The PR column links the pull request of the
// story's lane finished last, read from git history (prs.mjs). The Owner
// column is the team's on a story, assigned by hand: setup makes it, and sync
// never touches it there. On a work item it is sync's while
// board.workItems.people names anyone. Sync checks everything first and writes nothing while a problem
// stands. A sync that monday cuts short partway is finished by the next one:
// each change is found again by its Story ID, comment marker, or picture name.

import { escapeHtml } from "../../../shared/html.mjs";
import { arrayIn } from "../../../shared/reader.mjs";
import { featuresOn } from "../../config/lib/switches.mjs";
import { unprovenLine } from "./proof.mjs";
import { pullsOf } from "./prs.mjs";
import { runGit } from "../../git/lib/prs.mjs";
import { spawnProgram } from "../../../shared/shell.mjs";
import { createGroup, createItem, createUpdate, editUpdate, mondayClient, readBoard, readSubitems, retryNotFound, whoAmI, uploadFile, clearFiles } from "./monday.mjs";
import { askedQuestion, deliveredChunks, deliveredMarker, deliveredNote, isBot, isPhaseLead, isPinned, isQuiet, questionNote, quieted } from "./voice.mjs";
import { boardKeys, briefSummary, FEEDBACK_FILE, feedback, feedbackBrief, feedbackLines, hasBotReply, READ_FILE, readNow, UNTRUSTED } from "./feedback.mjs";
import { needsEmails } from "./clients.mjs";
import { dueIn, loadLog, runLog, textOr } from "./logcommand.mjs";
import { aboutEntry, checkDrafts, draftLines, POINTS_FILE } from "./points.mjs";
import { readComments } from "./read.mjs";
import { feedbackArgs, inScope, readArgs, scopeOf } from "./scope.mjs";
import { questionRows } from "../../docs/lib/logs/questions.mjs";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileNames, wantedFrames, wantedScreenshots } from "./frames.mjs";
import { mailArgs, runMail } from "./mailcommand.mjs";
import { postArgs, postNew, postReplies, readBefore } from "./reply.mjs";
import { boardProblems, ownerSynced, workItemsOn } from "./settings.mjs";
import { phaseOf } from "../../docs/lib/ids/ids.mjs";
import { tokenFrom } from "../../../shared/envfile.mjs";
import { loadConfig } from "../../config/lib/config.mjs";
import { PICTURE_SETS, UNSYNCED, SYNCED, WORK_COLUMNS, setupBoard, setupProblems } from "./setup.mjs";
import { applyWork, planWork, wantedWork, workLines } from "./work.mjs";
import { checkKept, columnText, difference, pinnedChange, postPinned, resendDropped, writeChange } from "./items.mjs";

export { difference };
import { clientQuestions, wanted } from "./wanted.mjs";

/** monday's long-text column keeps 2,000 characters and cuts the rest with no error (the 2026-11-10 trial). */
export const LONG_TEXT_LIMIT = 2000;


/** A column value as monday's column_values JSON wants it. */
function written(key, value) {
  if (key === "status") return { label: value };
  if (key === "story") return { text: value };
  return value;
}

/** The pinned acceptance comment on a story's item: the newest of the bot's top-level comments with its heading line, in the old shape or the new. */
const pinnedOf = (item, meId) => item.updates.find((update) => isPinned(update, meId) && !isPhaseLead(update));

/** The bot's own top-level comments on an item, the pinned one aside: what it has announced and asked. */
const saidOn = (item, meId) => (item?.updates ?? []).filter((update) => isBot(update, meId) && !isPinned(update, meId));

/** Each live story's item: created when missing, its fields and group updated, and its pinned acceptance comment added, edited, or pinned. */
function planItems(config, live, byId, meId, changes) {
  const col = config.board.columns;
  for (const story of live) {
    const item = byId.get(story.id);
    if (!item) {
      changes.push({ kind: "create", id: story.id, name: story.name, group: story.group, values: story.values, pr: story.pr, comment: story.comment });
      continue;
    }
    const text = (key) => item.column_values.find((value) => value.id === col[key])?.text ?? "";
    const diffs = [];
    const values = {};
    if (item.name !== story.name) diffs.push(["Name", item.name, story.name]);
    for (const key of SYNCED) {
      // A column monday does not return on items, such as a portfolio's own status, is a setup problem that stops sync; it is never compared.
      if (!item.column_values.some((value) => value.id === col[key])) continue;
      if (text(key) !== story.values[key]) {
        diffs.push([config.board.titles[key], text(key), story.values[key]]);
        values[col[key]] = written(key, story.values[key]);
      }
    }
    if (story.pr && text("pr") !== `${story.pr.text} - ${story.pr.url}`) {
      diffs.push(["PR", text("pr").split(" - ")[0], story.pr.text]);
      values[col.pr] = story.pr;
    }
    if (item.group?.title !== story.group) diffs.push(["Group", item.group?.title ?? "", story.group]);
    if (diffs.length) changes.push({ kind: "update", id: story.id, itemId: item.id, name: item.name !== story.name ? story.name : null, values, group: item.group?.title !== story.group ? story.group : null, diffs });
    const pinned = pinnedOf(item, meId);
    // A comment held while gh could not read the older pull requests is compared with itself: only a lost pin is put back.
    const comment = pinnedChange(item, pinned, story.holdComment && pinned?.body ? pinned.body : story.comment, { kind: "comment", id: story.id, what: "acceptance" });
    if (comment) changes.push(comment);
  }
}

/** Each story's frames and built screens: the names on the board, in order, against the wanted ones; any difference, and the set goes again. */
function planPictures(config, live, byId, sets, changes, notes) {
  const col = config.board.columns;
  for (const [set, wantedSet] of [["frames", sets.frames], ["screenshots", sets.screenshots]]) {
    if (!config.board.show[set] || !wantedSet) continue;
    notes.push(...wantedSet.notes);
    for (const story of live) {
      const item = byId.get(story.id);
      const current = fileNames(item?.column_values.find((value) => value.id === col[set])?.value);
      const uploads = wantedSet.byStory.get(story.id) ?? [];
      if (current.join("\n") !== uploads.map((each) => each.upload).join("\n")) changes.push({ kind: set, id: story.id, itemId: item?.id ?? null, clear: current.length > 0, uploads });
    }
  }
}

/** The delivery notes each story's done chunks have not announced yet, and old plain notes restyled in place. */
function planNotes(live, byId, meId, changes) {
  for (const story of live) {
    const item = byId.get(story.id);
    const announced = new Set(saidOn(item, meId).flatMap((update) => deliveredChunks(update.text_body)));
    // A note posted plain, before v0.36.1, is edited into the quiet layout in place, its words kept; never posted again.
    for (const update of saidOn(item, meId).filter((each) => deliveredChunks(each.text_body).length && each.body && !isQuiet(each.body)))
      changes.push({ kind: "restyle", id: story.id, itemId: item.id, updateId: update.id, chunks: deliveredChunks(update.text_body), body: update.body });
    const fresh = (story.delivery ?? []).filter((entry) => !announced.has(entry.chunk));
    const lines = [...new Set(fresh.flatMap((entry) => entry.lines))];
    // A chunk with no For the client sentence, such as one done before v0.36.0, announces nothing.
    if (lines.length) changes.push({ kind: "note", id: story.id, itemId: item?.id ?? null, chunks: fresh.filter((entry) => entry.lines.length).map((entry) => entry.chunk), lines, proven: Boolean(story.proven) });
  }
}

/** Each open client question, asked once on each live story it names. */
function planQuestions(questions, liveIds, byId, meId, changes, notes) {
  for (const question of questions) {
    if (question.mailed) {
      notes.push(`${question.id} was raised by a client's email, which others on the board must not read, so it is not posted`);
      continue;
    }
    if (!question.stories.length) {
      notes.push(`${question.id} asks the client but names no story, so it is not posted`);
      continue;
    }
    for (const storyId of question.stories) {
      if (!liveIds.has(storyId)) {
        notes.push(`${question.id} names ${storyId}, which no live story is, so it is not posted there`);
        continue;
      }
      const item = byId.get(storyId);
      if (!saidOn(item, meId).some((update) => askedQuestion(update.text_body) === question.id)) changes.push({ kind: "ask", id: storyId, itemId: item?.id ?? null, qid: question.id, question: question.question });
    }
  }
}

/**
 * What sync would do, without doing it: { changes, problems, notes,
 * unchanged, work }. A change is { kind: create | update | comment | retire |
 * frames | screenshots | restyle | note | ask, id, ... }, or a work item's
 * (work.mjs), and a problem stops sync from writing anything. `work` is the
 * listed plans' wanted work items, or null while none is listed.
 */
export function plan(config, want, board, meId, { questions = [], frames = null, screenshots = null, work = null } = {}) {
  const changes = [];
  // Owner is sync's on a work item while board.workItems.people names anyone, so then it must be there.
  const unsynced = UNSYNCED.filter((key) => !(key === "owner" && work && ownerSynced(config))).map((key) => `column ${config.board.columns[key]} `);
  const problems = setupProblems(config, board).lines.filter((line) => !line.startsWith("view ") && !unsynced.some((start) => line.startsWith(start)));
  const col = config.board.columns;
  const byId = new Map();
  for (const item of board.items) {
    const id = columnText(item, col.storyId);
    if (!id) continue;
    if (byId.has(id)) problems.push(`two items hold Story ID ${id}: ${byId.get(id).id} and ${item.id}; remove one on the board`);
    else byId.set(id, item);
  }
  const live = want.filter((story) => !story.removed);
  for (const story of live) {
    if (story.values.story.length > LONG_TEXT_LIMIT) problems.push(`${story.id}: the "As a…" sentence has ${story.values.story.length} characters, over monday's ${LONG_TEXT_LIMIT}`);
    if (!story.values.story) problems.push(`${story.id}: no "As a…" sentence under its heading`);
  }
  planItems(config, live, byId, meId, changes);
  const liveIds = new Set(live.map((story) => story.id));
  for (const [id, item] of byId) {
    if (!liveIds.has(id) && item.group?.title !== config.board.retiredGroup) changes.push({ kind: "retire", id, itemId: item.id, group: config.board.retiredGroup });
  }
  const notes = [];
  planPictures(config, live, byId, { frames, screenshots }, changes, notes);
  if (config.board.show.deliveryNotes) planNotes(live, byId, meId, changes);
  if (config.board.show.clientQuestions) planQuestions(questions, liveIds, byId, meId, changes, notes);
  const unchanged = live.length - new Set(changes.filter((change) => change.kind !== "retire").map((change) => change.id)).size;
  if (!work) return { changes, problems, notes, unchanged };
  const planned = planWork(config, work, board, meId);
  problems.push(...work.problems, ...planned.problems);
  notes.push(...work.notes);
  return { changes: [...changes, ...planned.changes], problems, notes, unchanged, work: { unchanged: planned.unchanged, phases: work.phases } };
}

/** The plan as lines, then a one-line count. */
export function planLines({ changes, problems, notes = [], unchanged, work = null }) {
  const out = [];
  for (const change of changes) {
    if (change.kind === "create") out.push(`create  ${change.name}  [${change.group}]`);
    if (change.kind === "update") out.push(`update  ${change.id}  ${change.diffs.map(([field, from, to]) => `${field}: ${difference(from, to)}`).join("; ")}`);
    if (change.kind === "comment") out.push(`comment ${change.id}  ${change.what}`);
    if (change.kind === "retire") out.push(`retire  ${change.id}  → ${change.group}`);
    if (change.kind === "note") out.push(`note    ${change.id} delivered ${deliveredMarker(change.chunks)}`);
    if (PICTURE_SETS.includes(change.kind)) out.push(`${change.kind.padEnd(7)} ${change.id} ${change.uploads.length ? `${change.uploads.length} to upload (${change.uploads.map((each) => each.frame).join(", ")})` : "clear"}`);
    if (change.kind === "restyle") out.push(`note    ${change.id} restyle delivered ${deliveredMarker(change.chunks)}`);
    if (change.kind === "ask") out.push(`ask     ${change.id} ${change.qid}`);
  }
  const workPlan = work ? workLines(changes.filter((change) => change.kind.startsWith("work-")), work.unchanged, work.phases) : null;
  out.push(...(workPlan?.lines ?? []));
  for (const note of notes) out.push(`skip    ${note}`);
  for (const problem of problems) out.push(`board   ${problem}`);
  const count = (kind) => changes.filter((change) => change.kind === kind).length;
  const said = [count("note") && `${count("note")} delivery note${count("note") === 1 ? "" : "s"}`, count("ask") && `${count("ask")} question${count("ask") === 1 ? "" : "s"}`, count("restyle") && `${count("restyle")} to restyle`, count("frames") && `${count("frames")} frame set${count("frames") === 1 ? "" : "s"}`, count("screenshots") && `${count("screenshots")} screenshot set${count("screenshots") === 1 ? "" : "s"}`].filter(Boolean);
  out.push(`${count("create")} to create, ${count("update")} to update, ${count("comment")} comment${count("comment") === 1 ? "" : "s"}, ${count("retire")} to retire, ${said.length ? `${said.join(", ")}, ` : ""}${unchanged} unchanged.${problems.length ? ` ${problems.length} problem${problems.length === 1 ? "" : "s"}: sync writes nothing until each is fixed.` : ""}`);
  if (workPlan) out.push(workPlan.count);
  return out;
}

/** Write a plan to the board: groups first, then each change in order. Resolves to the problems left: each pinned comment monday did not keep as sent. */
export async function apply(client, config, board, { changes }, log, meId) {
  const groups = new Map(board.groups.map((group) => [group.title, group.id]));
  const groupId = async (title) => {
    if (!groups.has(title)) {
      groups.set(title, await createGroup(client, config.board.boardId, title));
      log(`group   ${title} created`);
    }
    return groups.get(title);
  };
  const madeIds = new Map();
  // Each pinned comment posted or edited, checked against what monday kept once every change is written.
  const checks = [];
  for (const change of changes) {
    if (change.kind === "create") {
      const values = Object.fromEntries(SYNCED.map((key) => [config.board.columns[key], written(key, change.values[key])]));
      if (change.pr) values[config.board.columns.pr] = change.pr;
      const group = await groupId(change.group);
      // Each call on a group, item, or comment made a moment ago retries while monday's reads catch up.
      const item = await retryNotFound(client, () => createItem(client, config.board.boardId, group, change.name, values));
      await resendDropped(client, config, item, values, change.id, log);
      checks.push({ id: change.id, updateId: await postPinned(client, item.id, change.comment), html: change.comment, label: "acceptance comment" });
      madeIds.set(change.id, item.id);
      log(`created ${change.name}`);
    } else if (["update", "comment", "retire"].includes(change.kind)) {
      const check = await writeChange(client, config, change, groupId, log);
      if (check) checks.push(check);
    }
  }
  checks.push(...(await applyWork(client, config, changes.filter((change) => change.kind.startsWith("work-")), log, groupId)));
  // The bot's notes and questions, top-level comments, each full on its first word on an item and short after.
  const spoke = new Set();
  const name = config.board.bot.name;
  // Frames and built screens, after each item's own changes: the column cleared, then the wanted set uploaded in order.
  for (const change of changes.filter((each) => PICTURE_SETS.includes(each.kind))) {
    const itemId = change.itemId ?? madeIds.get(change.id);
    const columnId = config.board.columns[change.kind];
    if (change.clear) await retryNotFound(client, () => clearFiles(client, config.board.boardId, itemId, columnId));
    for (const each of change.uploads) await retryNotFound(client, () => uploadFile(client, itemId, columnId, { name: each.upload, bytes: each.bytes }));
    log(`${change.kind.padEnd(7)} ${change.id} ${change.uploads.length ? `${change.uploads.length} uploaded` : "cleared"}`);
  }
  for (const change of changes.filter((each) => each.kind === "restyle")) {
    await editUpdate(client, change.updateId, quieted(change.body));
    log(`restyled ${change.id} delivered ${deliveredMarker(change.chunks)}`);
  }
  for (const change of changes.filter((each) => each.kind === "note" || each.kind === "ask")) {
    const itemId = change.itemId ?? madeIds.get(change.id);
    const short = spoke.has(itemId) || hasBotReply(board.items.find((item) => item.id === itemId) ?? { updates: [] }, meId);
    const body = change.kind === "note" ? deliveredNote(name, change.lines.map(escapeHtml), change.chunks, { short, proven: change.proven }) : questionNote(name, change.qid, escapeHtml(change.question), { short });
    await retryNotFound(client, () => createUpdate(client, itemId, body));
    spoke.add(itemId);
    log(change.kind === "note" ? `noted   ${change.id} delivered ${deliveredMarker(change.chunks)}` : `asked   ${change.id} ${change.qid}`);
  }
  return checkKept(client, checks);
}

const writeText = (file, text) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};

const draftsKept = (root, readText) => JSON.parse(textOr(readText, join(root, POINTS_FILE)) ?? "[]");

/**
 * The checked drafts kept for `wf board log add`, with when they were read:
 * these over those before of the same comments, and the newest 500 in all.
 * One whose draft `failed` is kept without its points, for `wf board log write`.
 */
function keepDrafts(root, drafts, failed, { readText, writeFile, now }) {
  const fresh = [...drafts, ...failed.map((entry) => ({ ...aboutEntry(entry), points: [], failed: true }))].map((draft) => ({ ...draft, readAt: now }));
  const ids = new Set(fresh.map((draft) => draft.id));
  writeFile(join(root, POINTS_FILE), `${JSON.stringify([...draftsKept(root, readText).filter((draft) => !ids.has(draft.id)), ...fresh].slice(-500), null, 2)}\n`);
}

/**
 * `wf board drafts <file>`: the feedback reader's drafts, checked against the
 * brief `feedback --brief` wrote (SB-3). Prints each checked draft as lines
 * for the person, and keeps it for `wf board log add`; those that fail are
 * named with why, and are not kept. Resolves to the exit code.
 */
export function checkDraftFile(context, file, { log = console.log, readText = (path) => readFileSync(path, "utf8"), writeFile = writeText, now = new Date().toISOString() } = {}) {
  const read = (path, what, parse) => {
    try {
      return parse(readText(resolve(context.root, path)));
    } catch (error) {
      // A parser's own message quotes the text, which nobody has checked yet.
      log(`wf board drafts: cannot read ${what} ${path}: ${error instanceof SyntaxError ? "it is not JSON" : error.message}`);
      return undefined;
    }
  };
  const brief = read(FEEDBACK_FILE, "the brief", JSON.parse);
  if (brief === undefined) return 1;
  // As the reader wrote it, in a code fence or not; no array at all is a problem checkDrafts names.
  const drafts = read(file, "the drafts", arrayIn);
  if (drafts === undefined) return 1;
  const checked = checkDrafts(brief, drafts);
  const whole = checked.problems.some((problem) => problem.id === null);
  const good = whole ? [] : checked.drafts;
  const known = new Set(good.map((draft) => draft.id));
  const failing = [...brief.pending, ...brief.edited, ...brief.handled].filter((entry) => !known.has(entry.id));
  keepDrafts(context.root, good, failing, { readText, writeFile, now });
  for (const line of draftLines(good)) log(line);
  if (!checked.problems.length) return 0;
  for (const { id, why } of checked.problems) log(`problem: ${id ?? "the drafts"}: ${why}`);
  log(`${whole ? "None of these drafts is kept" : `No draft of ${failing.map((entry) => entry.id).join(", ")} is kept`}. Ask the reader again for them, or read them on the board and log what they ask with npx --no wf board log write.`);
  return 1;
}

/** `wf board feedback`: the comments in the scope its arguments name, as lines, JSON, or the blind reader's brief. */
async function showFeedback(client, context, board, { asked, scope, reading }, { log, writeFile, readText, reader, now }) {
  const { config } = context;
  const me = await whoAmI(client);
  const kept = loadLog(context, readText);
  const found = feedback(config, board, me.id, kept);
  const shown = inScope(config, found, boardKeys(config, board), scope);
  const questions = questionRows(context.tracked.includes(config.logs.openQuestions) ? context.files(config.logs.openQuestions) : "");
  const record = (what) => writeFile(join(context.root, READ_FILE), `${JSON.stringify(readNow(readBefore(context.root, readText), found, what))}\n`);
  if (reading) {
    const keep = (drafts, failed) => {
      keepDrafts(context.root, drafts, failed, { readText, writeFile, now });
      const passed = new Set(drafts.map((draft) => draft.id));
      const read = (list) => list.filter((entry) => passed.has(entry.id));
      record({ pending: read(shown.pending), edited: read(shown.edited), handled: read(shown.handled) });
    };
    const due = kept ? dueIn(context, kept.rows, readText).due.length : 0;
    const closing = due ? [`${due} request${due === 1 ? " is" : "s are"} finished or answered and not closed: npx --no wf board log due lists ${due === 1 ? "it" : "them"}.`] : [];
    const readAt = new Map(draftsKept(context.root, readText).map((draft) => [draft.id, draft.readAt]));
    return readComments(config, board, shown, { log, keep, questions, feedbackLog: kept, readAt, closing, ...(reader ? { reader } : {}) });
  }
  if (asked.brief) {
    // The comments go to the blind reader's one file, and only what is not their words is printed (SB-3).
    writeFile(join(context.root, FEEDBACK_FILE), `${JSON.stringify(feedbackBrief(config, board, shown, { questions, log: kept }), null, 2)}\n`);
    log(JSON.stringify(briefSummary(shown, FEEDBACK_FILE), null, 2));
  } else if (asked.json) log(JSON.stringify({ note: UNTRUSTED, ...shown }, null, 2));
  else for (const line of feedbackLines(shown)) log(line);
  record(shown);
  return 0;
}

/** `wf board <setup [--create] | plan | sync | feedback ... | drafts <file> | reply ... | post ...>`; resolves to the exit code. */
export async function runBoard(context, [sub, ...args], { env = process.env, fetch = globalThis.fetch, log = console.log, git = runGit(context.root), gh = (ghArgs) => spawnProgram("gh", ghArgs, { cwd: context.root, encoding: "utf8", timeout: 30000, maxBuffer: 16 * 1024 * 1024 }), sleep, readBytes, readEnvFile, writeFile = writeText, readText, reader, now = new Date().toISOString() } = {}) {
  const { config } = context;
  // The drafts are checked on this machine, against the brief, with no call to monday.
  if (sub === "drafts" && args.length === 1) return checkDraftFile(context, args[0], { log, writeFile, now, ...(readText ? { readText } : {}) });
  const readFile = readText ?? ((path) => readFileSync(path, "utf8"));
  // The log is this checkout's own, so it is listed and written with no call to monday.
  const logged = sub === "log" ? runLog(context, args, { log, readText: readFile, writeFile, now }) : null;
  if (logged !== null) return logged;
  // An email is read from its file, with no call to monday.
  const mail = sub === "mail" ? mailArgs(args) : null;
  if (mail) return runMail(context, mail, { log, readText, readFile, ...(readBytes ? { readBytes } : {}), now, reader, keep: (drafts, failed) => keepDrafts(context.root, drafts, failed, { readText: readFile, writeFile, now }) });
  const fresh = sub === "post" ? postArgs(args) : null;
  const asked = sub === "feedback" ? feedbackArgs(args) : sub === "read" ? readArgs(args) : null;
  const fits = {
    setup: args.every((arg) => arg === "--create"),
    plan: !args.length,
    sync: !args.length,
    feedback: Boolean(asked),
    read: Boolean(asked),
    reply: args.length >= 2,
    post: Boolean(fresh),
  };
  if (!fits[sub]) {
    log('Usage: wf board <setup [--create] | plan | sync | read [--story <ID>] [--area <id>] [--from <client>] [--since <day>] [--again] | feedback [--json | --brief] [the same] | drafts <file> | log [--story <ID>] [--area <id>] [--from <client>] [--since <day>] [--type <type>] [--outcome <outcome>] | log add <comment id | <id>.<n>[:<type>][=<outcome>[:<IDs>]]> ... | log write <comment id> <type> "<what they ask>" | log due [the same as log] | mail <file.eml | file.txt> --from <client> [--story <ID>] [--again] | mail --answer <email id> --text <file> | log set <id>.<n>[,<id>.<n>] <outcome> [IDs | "none: <why>"] | reply [--again] [--write <code>] <comment id>[,<id> ...] <Q-ID ...|--noted|--answered <Q-ID>> [--text <file>] [-- <comment id> ... ...] | reply --edit [--write <code>] <id> [Q-ID ...] --text <file> | post <ID> [--write <code>] --text <file>>');
    return 2;
  }
  if (!config.board.boardId) {
    log("wf board: board.boardId is not set in .workflow/config.json; see docs/features/board-sync.md in the kit");
    return 1;
  }
  const wrong = boardProblems(config);
  if (wrong.length) {
    for (const problem of wrong) log(`wf board: .workflow/config.json: ${problem}`);
    return 1;
  }
  const scope = asked ? scopeOf(config, asked) : null;
  // monday is the only host; the main checkout's token is used only under the same variable's name.
  const mainAgrees = (main) => {
    try {
      return loadConfig(main).board?.tokenEnv === config.board.tokenEnv;
    } catch {
      return false;
    }
  };
  const { token, problem } = tokenFrom(context.root, config.board.tokenEnv, { env, git, mainAgrees, ...(readEnvFile ? { readEnvFile } : {}) });
  if (problem) {
    log(`wf board: ${problem}`);
    return 1;
  }
  if (!token) {
    log(`wf board: set ${config.board.tokenEnv} to a monday API token, in the environment or in the repo's gitignored .env (a worktree also reads the main checkout's)`);
    return 1;
  }
  const client = mondayClient({ token, apiVersion: config.board.apiVersion, fetch, ...(sleep ? { sleep } : {}) });
  // The Owner and Client review columns are the team's and the client's, so their values are never even read,
  // but for Owner while it is sync's on work items. A work item's columns are read only while a plan is listed.
  const work = workItemsOn(config);
  const columnIds = Object.entries(config.board.columns)
    .filter(([key]) => (!UNSYNCED.includes(key) || (key === "owner" && ownerSynced(config))) && (!PICTURE_SETS.includes(key) || config.board.show[key]) && (!WORK_COLUMNS.includes(key) || work))
    .map(([, id]) => id);
  // An author's email is read only for feedback, and only while board.readFrom or a client in board.clients names one.
  const authorEmails = ["feedback", "read", "reply"].includes(sub) && needsEmails(config);
  const board = await readBoard(client, config.board.boardId, columnIds, { authorEmails });
  // A multi-level board's steps are subitems, which items_page leaves out. Only an item with no Story ID, and no Work ID or a phase's, can be a phase:
  // a retired step is top-level, and never read for subitems.
  if (work && board.multiLevel && sub !== "setup") {
    const col = config.board.columns;
    const parents = board.items.filter((item) => !columnText(item, col.storyId) && (!columnText(item, col.workId) || phaseOf(columnText(item, col.workId))));
    board.subitems = parents.length ? await readSubitems(client, parents.map((item) => item.id), columnIds, { authorEmails }) : [];
  }
  if (asked) return showFeedback(client, context, board, { asked, scope, reading: sub === "read" }, { log, writeFile, readText: readFile, reader, now });
  if (sub === "reply" || sub === "post") {
    const on = { log, readText, columnIds, authorEmails, meId: (await whoAmI(client)).id };
    return sub === "post" ? postNew(client, context, board, fresh, on) : postReplies(client, context, board, args, on);
  }
  if (sub === "setup") return setupBoard(client, config, board, columnIds, args.includes("--create"), log);
  const me = await whoAmI(client);
  // Every pull request of a chunk, while the switch is on; the older ones through gh, which says why it could not.
  const pulls = config.board.show.pullRequests ? pullsOf(context, { git, gh, env }) : null;
  if (pulls?.problem) log(`note    pull requests from before the Track: line are listed only by the one that closed each chunk: ${pulls.problem}${pulls.lasting ? "" : "; a story's comment already on the board keeps its list until they can be read"}`);
  const on = featuresOn(config, context.root);
  const want = wanted(context, { git, env, pulls, on });
  const unproven = unprovenLine(want, { writes: on.has("testdata") });
  if (unproven) log(unproven);
  // A story's built screens wait for Built, so a story still being built shows none.
  const built = new Set(want.filter((story) => !story.removed && story.values.status === config.board.statuses.done).map((story) => story.id));
  const result = plan(config, want, board, me.id, {
    questions: clientQuestions(context),
    frames: config.board.show.frames ? wantedFrames(context, { readBytes }) : null,
    screenshots: config.board.show.screenshots ? wantedScreenshots(context, { built, readBytes }) : null,
    work: work ? wantedWork(context, { multiLevel: board.multiLevel }) : null,
  });
  for (const line of planLines(result)) log(line);
  if (result.problems.length) return 1;
  if (sub === "sync") {
    let left;
    try {
      left = await apply(client, config, board, result, log, me.id);
    } catch (error) {
      throw new Error(`${error.message}. The changes before it are written; run npx --no wf board sync again to finish (TB-12)`, { cause: error });
    }
    // An edit monday ignored, or kept another way, is a problem: the next sync would only plan it again.
    if (left?.length) {
      for (const problem of left) log(`board   ${problem}`);
      log(`${left.length} comment${left.length === 1 ? "" : "s"} monday did not keep as sent; the rest is synced.`);
      return 1;
    }
    log(result.changes.length ? `Synced ${result.changes.length} change${result.changes.length === 1 ? "" : "s"} to ${board.name}.` : `${board.name} is in step.`);
  }
  return 0;
}

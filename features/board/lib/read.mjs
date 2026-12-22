// `wf board read`: the comments in a scope drafted by the blind reader, run
// here with no tools, and checked. The session that starts it sees only
// drafts that pass: never a comment, nor the reader's reply before the check
// (SB-3, SEC-MODEL). `wf board feedback --brief`, the feedback-reader agent,
// and `wf board drafts` do the same where claude cannot be run.

import { readFileSync } from "node:fs";

import { arrayIn, runReader } from "../../../shared/reader.mjs";
import { feedbackBrief } from "./feedback.mjs";
import { checkDrafts, draftLines } from "./points.mjs";
import { leftOutLines, scopeWords } from "./scope.mjs";

/** The most comments one run reads: about what a person goes through in one sitting. */
export const READ_MAX = 30;
const PROMPT = new URL("../agents/feedback-reader.md", import.meta.url);

/** The reader's prompt: its agent file without the settings above it. */
export const readerPrompt = () => readFileSync(PROMPT, "utf8").replace(/\r\n/g, "\n").replace(/^---\n[\s\S]*?\n---\n/, "").trim();

/**
 * The first READ_MAX of what is shown: the edited, since a row waits on
 * each, then the new, then the handled, those read longest ago or never
 * first, so a run after this one takes others. `readAt` gives when a comment
 * was last drafted here. With it, how many are left: { batch, waiting, handled }.
 */
export function firstOf(shown, readAt = new Map(), most = READ_MAX) {
  let room = most;
  const take = (list) => {
    const taken = list.slice(0, room);
    room -= taken.length;
    return taken;
  };
  const edited = take(shown.edited);
  const pending = take(shown.pending);
  const handled = take(shown.handled.toSorted((a, b) => Number(Boolean(a.rows)) - Number(Boolean(b.rows)) || (readAt.get(a.id) ?? "").localeCompare(readAt.get(b.id) ?? "")));
  return { batch: { ...shown, edited, pending, handled }, waiting: shown.edited.length + shown.pending.length - edited.length - pending.length, handled: shown.handled.length - handled.length };
}

/** The most problems one second reading is told of. */
const TOLD_MAX = 60;

/**
 * The brief drafted and checked, the comments whose drafts failed once more:
 * { drafts, failed, problems }, `failed` the entries a person must read on
 * the board, with why. `ask` runs the reader on a brief, which holds what the
 * last drafts broke as `problems`. A reader that stops the second time takes
 * nothing from the drafts that passed the first.
 */
export function drafted(brief, ask) {
  let left = brief;
  let problems = [];
  const good = new Map();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let reply;
    try {
      reply = ask(problems.length ? { ...left, problems: problems.slice(0, TOLD_MAX).map(({ id, why }) => `${id ?? "the reply"}: ${why}`) } : left);
    } catch (error) {
      if (!attempt) throw error;
      problems.push({ id: null, why: error.message });
      break;
    }
    const checked = checkDrafts(left, arrayIn(reply));
    problems = checked.problems;
    // A fault of the whole reply, such as a draft for no comment, leaves nothing in it to trust.
    if (!problems.some((problem) => problem.id === null)) for (const draft of checked.drafts) good.set(draft.id, draft);
    const failed = (entry) => !good.has(entry.id);
    // A point that is the same as one read already names it by its place, so those drafts go along as rows.
    const done = checked.drafts.filter((draft) => good.has(draft.id)).flatMap((draft) => draft.points.map(({ key, story, type, text, outcome }) => ({ key, story, type, text, outcome })));
    left = { ...left, rows: [...left.rows, ...done], pending: left.pending.filter(failed), edited: left.edited.filter(failed), handled: left.handled.filter(failed) };
    if (!left.pending.length && !left.edited.length && !left.handled.length) break;
  }
  const all = [...brief.edited, ...brief.pending, ...brief.handled];
  return { drafts: all.flatMap((entry) => good.get(entry.id) ?? []), failed: all.filter((entry) => !good.has(entry.id)), problems };
}

/** Claude run as the reader on a brief, without the monday token. */
export const claudeReads = (tokenEnv, run = runReader) => (brief) =>
  run({ system: readerPrompt(), ask: `Draft the comments in the JSON on stdin.${brief.problems ? " Your last drafts of these broke the rules its problems list; draft them again with those fixed." : ""}`, input: brief, without: [tokenEnv] });

/** `wf board read`: drafts what waits in the scope, prints the checked drafts, then what it left out and `closing`, and hands the drafts to `keep`; resolves to the exit code. */
export function readComments(config, board, shown, { log, keep, questions, feedbackLog, readAt, closing = [], reader = claudeReads(config.board.tokenEnv) }) {
  const { batch, waiting, handled } = firstOf(shown, readAt);
  const total = batch.pending.length + batch.edited.length + batch.handled.length;
  if (!total) {
    const where = scopeWords(shown.scope);
    log(`Nothing new from the client or the team${where ? ` on ${where}` : ""}.`);
    for (const line of [...leftOutLines(shown), ...closing]) log(line);
    return 0;
  }
  log(`Reading ${total} comment${total === 1 ? "" : "s"}, which takes a few minutes.`);
  const { drafts, failed, problems } = drafted(feedbackBrief(config, board, batch, { questions, log: feedbackLog }), reader);
  keep(drafts, failed);
  for (const line of draftLines(drafts)) log(line);
  if (waiting) log(`${waiting} more wait for the next run, once these are logged.`);
  if (handled) log(`${handled} more were handled before; the next run with --again reads them.`);
  for (const line of [...leftOutLines(shown), ...closing]) log(line);
  if (!failed.length) return 0;
  for (const { id, why } of problems) log(`problem: ${id ?? "the reply"}: ${why}`);
  log(`No draft of ${failed.map((entry) => `${entry.id} on ${entry.story}`).join(", ")} passed its checks; read ${failed.length === 1 ? "it" : "them"} on the board, then log what it asks with npx --no wf board log write.`);
  return 1;
}

// Everything the board's bot says, in one place. It posts with the owner's
// token, so it introduces itself by a name of its own, `board.bot.name`
// (Orbit by default), and stays friendly, in the background, and polite.
//
// Nothing finds the bot's words by their wording: a bot reply is one by the
// token's user that starts with the 🤖 MARK, and the pinned comment is the
// bot's top-level comment with a HEADING line. So this wording can change
// without breaking either.

import { CHUNK_CORE } from "../../docs/lib/lanes.mjs";

export const MARK = "🤖";
/** The pinned comment's bold heading; sync finds the comment by it, so it never changes. */
export const HEADING = "Acceptance criteria";

/** The heading of the pinned comment's part listing a story's pull requests, by chunk, while board.show.pullRequests is on. */
export const PULLS_HEADING = "Pull requests";

/** What follows the pull request that closed a chunk, in that list. */
export const CLOSED_IT = "(closed it)";

/** The line under the list when the pull requests from before the Track: line could not be read. */
export const PULLS_PARTIAL = "Older pull requests are listed only by the one that closed each chunk.";

/** The line above how each acceptance line was checked, saying how many of them were; each says where it stands under it. */
export const proofHeading = (checked, total) => `How it was checked: ${checked} of ${total}`;

/**
 * The mark before each acceptance line, while board.proof is on, by board.proofMarks: checked, coming later, disputed,
 * left without a check by choice, or not checked. "color" has PROOF_COLORS too.
 */
export const PROOF_MARKS = {
  color: { checked: "✓", coming: "…", disputed: "↻", chosen: "–", unchecked: "○" },
  plain: { checked: "✓", coming: "…", disputed: "↻", chosen: "–", unchecked: "○" },
  none: { checked: "", coming: "", disputed: "", chosen: "", unchecked: "" },
};
/** The colour of a mark that has one, green, amber, and red; the others stay as the text is. monday keeps a span's colour (a test board, 2026-12-31). */
export const PROOF_COLORS = { checked: "#00854d", coming: "#b35c00", disputed: "#c0314b" };

/** "Sam, the owner", "Sam", "the owner", or "", from a walk's person, each part already checked. */
const walker = ({ name, role }) => (name && role ? `${name}, the ${role}` : name || (role ? `the ${role}` : ""));
/** A sentence's end: the note in quotes, with one end mark inside them, its own or a full stop, or a full stop alone. */
const withNote = (note) => {
  const words = note ? note.replace(/[.,;:\s]+$/, "") : "";
  const ended = /[?!…]["'”’)]*$|\.["'”’)]+$/.test(words);
  return words ? `: "${words}${ended ? "" : "."}"` : ".";
};
const capitalised = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * What each line's mark says, in plain words: `sentence` what a test tried and what happened, `walk` { name, role, date,
 * note }, each checked by the caller, and empty when it failed the check or is not shown. "Automated test:" leads the
 * sentence, since a walk's note, a person's own words, may say "We" too. No test's name is ever sent: it is the team's.
 */
export const PROOF_SAID = {
  test: (sentence) => (sentence ? `Automated test: ${sentence}` : "Checked by an automated test."),
  // A test proves the line, in a chunk whose full check was bypassed: the words do not say it passed, as a sentence would.
  covered: () => "Covered by an automated test.",
  // A walk on the sign-off page: "walk" is the team's word, so the client reads that someone checked it by hand; "tried" is for a live check, which settles nothing.
  walked: (walk) => {
    const by = walker(walk);
    return `${by ? `${capitalised(by)}${by.includes(",") ? "," : ""} checked this` : "Checked"} by hand${walk.date ? ` on ${walk.date}` : ""}${withNote(walk.note)}`;
  },
  objected: (walk) => {
    const by = walker(walk);
    return `${by ? `${capitalised(by)}${by.includes(",") ? "," : ""} objected` : "A check by hand found a problem"}${walk.date ? ` on ${walk.date}` : ""}, so it is being looked at again${withNote(walk.note)}`;
  },
  toWalk: () => "Waiting for someone to check it by hand.",
  // Its proof was left to a later chunk, whether or not the line is built, so it never says "not built".
  later: () => "Not checked yet: planned for a later part of the work.",
  disputed: () => "Being looked at again: a check and the line disagree.",
  // It never says "low risk": all the kit knows is that nobody marked the line high.
  chosen: () => "No separate check for this one. We focus our checks on the points with the most risk.",
  // No proof file names the line, so nobody is known to have chosen anything.
  unchecked: () => "Not checked on its own.",
  notYet: () => "Not checked yet.",
};

/** What the words that say a line was not checked become above a live check, which tried some of it and settles nothing. */
export const PROOF_SAID_TRIED = new Map([
  [PROOF_SAID.later(), "Not fully checked yet: the rest is planned for a later part of the work."],
  [PROOF_SAID.toWalk(), "Not fully checked yet: someone still has to check it by hand and sign it off."],
  [PROOF_SAID.chosen(), "No separate check for this one, but we have tried it."],
  [PROOF_SAID.unchecked(), "Not fully checked."],
  [PROOF_SAID.notYet(), "Not fully checked yet."],
]);

const TRIED = { live: "on the live system", test: "on a test system", drill: "in a practice run" };
/**
 * A live check, under how its line was checked: where it ran, and its day with the year, since nothing asks for it again
 * once the work moves on. It says where it ran, never "checked" or "by hand", as a walk on the sign-off page reads: it is no sign-off, and it changes no mark.
 */
export const triedLine = ({ where, date, said }) => `Tried ${TRIED[where]} on ${date}: ${said}`;

/** The delivery note's line while board.proof is on and the pinned comment says how the story's lines were checked. It holds when nothing was checked too. */
export const CHECKED_LINE = "The pinned comment says whether each point was checked, and how.";

/** The heading before v0.34.0, when it led the comment; a comment with it is still found, and edited to the new shape. */
const OLD_HEADING = `${MARK} ${HEADING}`;

/** A phase's pinned comment's bold heading, above its lead; sync finds the comment by it, so it never changes. */
export const PHASE_HEADING = "About this phase";

/** Whether a top-level update is a pinned comment, a story's acceptance or a phase's lead: the bot's, with a line that is its heading. */
export const isPinned = (update, meId) => isBot(update, meId) && String(update.text_body ?? "").split("\n").some((line) => [HEADING, OLD_HEADING, PHASE_HEADING].includes(line.trim()));

/** Whether a pinned comment is a phase's lead, not a story's acceptance. */
export const isPhaseLead = (update) => String(update.text_body ?? "").split("\n").some((line) => line.trim() === PHASE_HEADING);

/** "Q-012", "Q-012 and Q-013", or "Q-012, Q-013 and Q-014". */
export const ids = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);

// The bot speaks quietly: its replies and delivery notes sit in a quote block,
// which monday shows grey and italic, like the pinned comment's line. Only a
// question to the client stays plain, so it stands out and gets answered.
const quote = (html) => `<blockquote>${html}</blockquote>`;
const quoted = (text) => quote(`<p>${text}</p>`);

// The bot's first reply on an item introduces it in full; once the item holds
// one, later replies there are short, so a busy thread is not flooded. Which
// form to use is worked out from the board each run, with no state in the repo.

/** The reply to a comment logged as one or more open questions; `short` once the item has a bot reply, `team` for a teammate's. */
export const loggedReply = (name, qids, { short = false, team = false } = {}) =>
  quoted(
    team
      ? `${MARK} ${name}: logged as ${ids(qids)}.`
      : short
      ? `${MARK} ${name}: thanks! Logged as ${ids(qids)}, the team will reply here.`
      : `${MARK} Hi, I'm ${name}. Thanks for raising this! I've added it to the project's list as ${ids(qids)}, and someone from the team will reply here soon.`,
  );

/** The reply to a comment that needs no question, so it stops showing as new; `short` once the item has a bot reply, `team` for a teammate's. */
export const notedReply = (name, { short = false, team = false } = {}) =>
  quoted(team ? `${MARK} ${name}: noted.` : short ? `${MARK} ${name}: thanks, the team has seen this.` : `${MARK} ${name} here. Thanks, the team has seen this. Nothing to add to the list for this one, but every comment gets read.`);

/**
 * The reply to a comment changed after the bot replied to it, once the change
 * is dealt with, so it stops showing as edited: the questions that hold it,
 * or none when it needs no question. Always short, since the bot has replied there.
 */
export const changedReply = (name, qids, { team = false } = {}) => {
  const where = qids.length ? ` ${qids.length === 1 ? "It is" : "It is all"} under ${ids(qids)}${team ? "" : ", and the team will reply here"}.` : "";
  return quoted(team ? `${MARK} ${name}: the change is noted.${where}` : `${MARK} ${name}: thanks, the team has seen your change.${where}`);
};

/** The line a reply to several comments ends with. A reply handles one comment unless it holds it, so its words never change. */
export const coversLine = (count) => `This answers ${count} comments here.`;

/** How many comments a bot reply answers, from that line, or 1. */
export const coversOf = (text) => Number(String(text ?? "").match(/This answers (\d{1,3}) comments here\./)?.[1] ?? 1);

/** A set reply to several comments of one thread at once: its words, then that line, in the same quote. */
export const covering = (body, count) => (count > 1 ? body.replace(/<\/blockquote>$/, `<p>${coversLine(count)}</p></blockquote>`) : body);

/** The line under the pinned comment's heading. */
export const pinnedNote = (name) =>
  `I'm ${name}, and I keep this list matched to the project's records. Edits here get replaced, so for a question or a change, just reply below and the team will pick it up.`;

/** The line under a phase's pinned heading. */
export const phaseNote = (name) =>
  `I'm ${name}, and I keep this matched to the project's plan. Edits here get replaced, so for a question or an answer, just reply below and the team will pick it up.`;

/** The thanks to a client who answered one of the team's questions; `team` when a teammate answered it. */
export const answeredReply = (name, qid, { team = false } = {}) =>
  quoted(team ? `${MARK} ${name}: noted as the team's answer to ${qid}.` : `${MARK} ${name}: thanks! Your answer to ${qid} is with the team.`);

/** The marker line a delivery note ends with: the chunks it announces, so each is announced once. */
export const deliveredMarker = (chunks) => `(${chunks.join(", ")})`;

const DELIVERED = new RegExp(`^\\((${CHUNK_CORE}(?:, ${CHUNK_CORE})*)\\)$`);

/** The chunks a bot comment has announced, from its marker line. */
export const deliveredChunks = (text) =>
  String(text ?? "")
    .split("\n")
    .map((line) => line.trim().match(DELIVERED))
    .filter(Boolean)
    .flatMap((match) => match[1].split(", "));

const paragraphs = (parts) => parts.map((part) => `<p>${part}</p>`).join("");

/**
 * The note on a story's item when it is built: its chunks' For the client
 * sentences, already escaped, where to read how it was checked when `proven`,
 * then the marker. Full on the bot's first comment on the item, short after.
 */
export const deliveredNote = (name, lines, chunks, { short = false, proven = false } = {}) => {
  const checked = proven ? [CHECKED_LINE] : [];
  return quote(
    short
      ? paragraphs([`${MARK} ${name}: built!`, ...lines, ...checked, "Set Client review when you're ready.", deliveredMarker(chunks)])
      : paragraphs([`${MARK} Hi, I'm ${name}. Good news: this story is built.`, ...lines, ...checked, "Have a look, and set Client review when you're ready.", deliveredMarker(chunks)]),
  );
};

/** Whether a comment's HTML is in the bot's quiet layout, a quote block; a note posted before v0.36.1 is not. */
export const isQuiet = (body) => /^\s*<blockquote>/i.test(String(body ?? ""));

/** A note posted plain, in the quiet layout, its words as they are. */
export const quieted = (body) => quote(String(body ?? ""));

/** The team's question to the client, already escaped; its Q-ID in brackets is how it is found again. */
export const questionNote = (name, qid, question, { short = false } = {}) =>
  short
    ? `${MARK} ${name}: a question from the team (${qid}): ${question} Just reply here.`
    : `${MARK} Hi, I'm ${name}. The team has a question for you (${qid}): ${question} Just reply here.`;

/** The question a bot comment asks the client, by the Q-ID in brackets, or null. */
export const askedQuestion = (text) => String(text ?? "").match(/\((Q-\d{3,})\)/)?.[1] ?? null;

/** Whether an update or reply is the bot's: by the token's user, starting with the marker, in a quote block or plain. */
export const isBot = (update, meId) =>
  String(update.creator_id) === String(meId) &&
  String(update.text_body ?? "")
    .replace(/<[^>]+>/g, "")
    .trim()
    .startsWith(MARK);

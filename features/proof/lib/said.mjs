// The plain words for how an acceptance line was checked, for a reader who is no developer: under each line of a story on
// the client's board while board.proof is on (features/board/lib/proof.mjs), and beside each on a chunk's evidence page
// (features/tracks/lib/evidence.mjs), so both say the same of one line. The sentence written for a line's tests
// (sentences.mjs), a walk's note, and a walker's name are said only when they pass the check the caller gives; else the
// plain words stand. A test's name never is: it is the team's.

import { REREAD, asWritten, wordsStamp } from "../../docs/lib/logs/proof.mjs";
import { liveChecker, liveState } from "../../docs/lib/logs/live.mjs";
import { clientChecker, leakChecker } from "../../docs/lib/plan.mjs";
import { byTest, standsAs } from "./files.mjs";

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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "20 Dec" from 2026-12-20, or "" for anything else. */
const shortDate = (date) => {
  const match = String(date ?? "").match(/^\d{4}-(\d{2})-(\d{2})$/);
  const month = match ? MONTHS[Number(match[1]) - 1] : null;
  return month && Number(match[2]) >= 1 && Number(match[2]) <= 31 ? `${Number(match[2])} ${month}` : "";
};

/**
 * Who walked a line, as { name, role }: the walk keeps "Sam, owner"; the name only when `people` lists
 * that person and it passes the check, the role only when it is a plain word or two.
 */
function walkerOf(config, who, clean) {
  const [name, role = ""] = String(who ?? "").split(/,\s*/);
  const listed = (config.people ?? []).some((person) => person.name === name);
  return { name: listed && clean(name) ? name : "", role: /^[a-z][a-z -]{0,30}$/i.test(role) && clean(role) ? role.toLowerCase() : "" };
}

/** The sentence for the client as it goes to the board, or "" while it is unwritten, waits to be read again, was written for other `words` of its line, or fails the check. */
function clientSentence(row, words, clean) {
  const text = asWritten(row?.sentence).trim();
  // Written for the line as it was: once the line is reworded, the two could contradict each other under one tick.
  return text && !text.startsWith(REREAD) && row.stamp.startsWith(`${wordsStamp(words)}-`) && clean(text) ? text : "";
}

/** What sayLine and liveSaid go by, for one project: its `config`, `clean`, whether a text may go to the client, `cleanName`, whether a name may, `live`, liveChecker's, `isOpen`, whether a chunk is, and `plain`, whether no test-data spec decides. */
export function sayer(config, { isOpen, plain }) {
  const prefixes = config.areas.map((area) => area.prefix).filter(Boolean);
  const refused = clientChecker(prefixes);
  const leak = leakChecker(prefixes);
  // A name is one `people` lists, so only what cannot be a name is refused: DeShawn is no component.
  const cleanName = (text) => leak(text) === null && !/[<>{}@_\d]/.test(text);
  return { config, plain, isOpen, live: liveChecker(config), clean: (text) => refused(text) === null, cleanName };
}

/**
 * A line's mark and words, from the row the latest lane's file gives it and the line's latest walk, each with `at`,
 * its lane's place in reading order, and the row with whether its chunk's full check was bypassed. A walk counts for a row only when it is as late: a walk kept in an earlier
 * lane's file never marks a later lane's row, save for a row that says the line was walked, which names it. `high` is
 * whether the story marks the line high-risk as it reads now, and `building` whether a chunk of the story is still open.
 * By the plain rules the row and the walk are weighed as on the evidence page (standsAs), the line's latest walk always. A
 * line nothing shows is then no fault of a finished story, unless it is high-risk.
 */
export function sayLine({ config, clean, cleanName, isOpen, plain }, { words, high, building }, found, kept, steps) {
  const row = found?.row;
  const walk = kept && (plain || (found && (kept.at >= found.at || /^(walked|objected)$/i.test(row.how)))) ? kept.walk : null;
  const person = () => ({ ...walkerOf(config, walk?.who, cleanName), date: shortDate(walk?.date), note: steps && walk?.note && clean(asWritten(walk.note)) ? asWritten(walk.note) : "" });
  const how = String(row?.how ?? "").toLowerCase();
  const objected = () => ({ mark: "disputed", said: PROOF_SAID.objected(person()) });
  const tested = () => ({ mark: "checked", said: found.bypassed ? PROOF_SAID.covered() : PROOF_SAID.test(steps ? clientSentence(found.sentence, words, clean) : "") });
  const walked = () => ({ mark: "checked", said: PROOF_SAID.walked(walk ? person() : {}) });
  const toWalk = () => ({ mark: "coming", said: PROOF_SAID.toWalk() });
  const later = () => ({ mark: "coming", said: PROOF_SAID.later() });
  const disputed = () => ({ mark: "disputed", said: PROOF_SAID.disputed() });
  // Not marked high-risk, so the team chose not to check it alone. Nobody has chosen while a chunk of the story, which may
  // test it, is open, nor for one marked high since: like anything else, nothing proved those yet.
  const chosen = () => ({ mark: "chosen", said: PROOF_SAID.chosen() });
  if (plain) {
    const stands = { objected, test: tested, person: walked, walk: toWalk, disputed, later: isOpen(row?.by) ? later : null, low: !high && !building ? chosen : null }[standsAs(row, walk)];
    return stands?.() ?? { mark: "unchecked", said: !high && !building ? PROOF_SAID.unchecked() : PROOF_SAID.notYet() };
  }
  if (!row) return { mark: "unchecked", said: PROOF_SAID.unchecked() };
  // An objection on the sign-off page as late as the row stands over a test, as over a walk.
  if (walk?.verdict === "object") return objected();
  if (byTest(row)) return tested();
  if (how === "objected") return objected();
  if (how === "walked") return walked();
  if (how === "walk") return walk?.verdict === "done" ? walked() : toWalk();
  // Once that chunk is done, or dropped, nothing is planned any more; doc:check asks for this row to be written again.
  if (how === "later" && isOpen(row.by)) return later();
  if (how === "disputed") return disputed();
  // Walked with no `walk` row in the proof table, so the trace did not count it; someone checked it all the same.
  if (how === "not checked" && walk?.verdict === "done") return walked();
  if (how === "not checked" && !high && !building) return chosen();
  return { mark: "unchecked", said: PROOF_SAID.notYet() };
}

/** The newest of a line's live checks the client may read, as triedLine says it, or "": one stamped, for the line as it reads now, in words that pass. `rows` are its lanes', the latest lane's last. */
export function liveSaid(reader, words, rows) {
  const shown = rows.filter((row) => !liveState(words, row) && !reader.live(row));
  const newest = shown.reduce((best, row) => (best && best.date > row.date ? best : row), null);
  return newest ? triedLine({ where: newest.where, date: `${shortDate(newest.date)} ${newest.date.slice(0, 4)}`, said: asWritten(newest.said) }) : "";
}

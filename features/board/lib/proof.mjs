// How each acceptance line of a story was checked, for its pinned comment while board.proof is on: read from the
// proof file `wf done chunk` commits for each of its chunks (docs/lib/logs/proof.mjs), each line's latest word kept,
// and said in the client's words (voice.mjs). The sentence written for a line's tests (testdata's sentences.mjs), a walk's
// note, and a walker's name go only when they pass clientChecker, and a name only when `people` lists the person; else
// the plain words stand. A test's name never goes. A live check goes under its line, beside that, and marks nothing.
// Where no test-data spec decides (features/proof/lib/rule.mjs), which file, row, and sign-off counts is worked out as for
// the evidence page (features/proof/lib/files.mjs), and each line nothing shows has a row, whatever its risk; so what
// counts, and the words, differ there.

import { CHOICES } from "../../config/lib/config.mjs";
import { CHUNK_ID } from "../../docs/lib/lanes.mjs";
import { REREAD, asWritten, proofPath, readProofFile, wordsStamp } from "../../docs/lib/logs/proof.mjs";
import { clientChecker, leakChecker } from "../../docs/lib/plan.mjs";
import { lineWords, liveChecker, liveState } from "../../docs/lib/logs/live.mjs";
import { openChunks } from "../../docs/lib/shape.mjs";
import { riskLines } from "../../docs/lib/stories.mjs";
import { byTest, latestWalks, lineRows, proofFiles, speaking, standing, standsAs } from "../../proof/lib/files.mjs";
import { PROOF_SAID, PROOF_SAID_TRIED, triedLine } from "./voice.mjs";

/** board.proof's values, off, summary, and steps, as the config says what each shows. */
export const PROOF_MODES = Object.keys(CHOICES["board.proof"]);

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

/**
 * A line's mark and words, from the row the latest lane's file gives it and the line's latest walk, each with `at`,
 * its lane's place in reading order, and the row with whether its chunk's full check was bypassed. A walk counts for a row only when it is as late: a walk kept in an earlier
 * lane's file never marks a later lane's row, save for a row that says the line was walked, which names it. `high` is
 * whether the story marks the line high-risk as it reads now, and `building` whether a chunk of the story is still open.
 * By the plain rules the row and the walk are weighed as on the evidence page (standsAs), the line's latest walk always. A
 * line nothing shows is then no fault of a finished story, unless it is high-risk.
 */
function sayLine({ config, clean, cleanName, isOpen, plain }, { words, high, building }, found, kept, steps) {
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
function liveSaid(reader, words, rows) {
  const shown = rows.filter((row) => !liveState(words, row) && !reader.live(row));
  const newest = shown.reduce((best, row) => (best && best.date > row.date ? best : row), null);
  return newest ? triedLine({ where: newest.where, date: `${shortDate(newest.date)} ${newest.date.slice(0, 4)}`, said: asWritten(newest.said) }) : "";
}

/** The line `wf board plan` and `sync` print for the built stories no proof file says anything of, from what `wanted` gives, or null with none; `writes` while testdata, whose command writes one, is on. */
export function unprovenLine(want, { writes = true } = {}) {
  const ids = want.filter((story) => story.unproven).map((story) => story.id);
  if (!ids.length) return null;
  const named = `${ids.slice(0, 10).join(", ")}${ids.length > 10 ? `, and ${ids.length - 10} more` : ""}`;
  return `note    ${ids.length} built ${ids.length === 1 ? "story shows" : "stories show"} no word of how ${ids.length === 1 ? "it was" : "they were"} checked, since no committed proof file says how ${ids.length === 1 ? "its" : "their"} lines were proven: ${named}${writes ? ". npx wf testdata proof --chunk <id> writes a chunk's" : ""}`;
}

/**
 * A reader of the proof files for every story of one run: each file read and split once, whatever number
 * of stories its chunk has, and clientChecker built once, with the build order's open chunks. `read` gives a tracked file's text, or "".
 * `plain` says that no test-data spec decides, and `cited` then gives the IDs the project's tests name now, asked for only once a story needs it;
 * `told` is then each line's rows, its latest sign-off, and its live checks, in every chunk's file, as files.mjs reads them.
 */
export function proofReader(config, read, { plain = false, cited = () => new Set() } = {}) {
  const prefixes = config.areas.map((area) => area.prefix).filter(Boolean);
  const refused = clientChecker(prefixes);
  const leak = leakChecker(prefixes);
  const files = new Map();
  const file = (chunk) => {
    if (!files.has(chunk)) {
      const text = read(proofPath(config, chunk));
      files.set(chunk, text ? readProofFile(text, chunk) : null);
    }
    return files.get(chunk);
  };
  const open = openChunks(read(config.buildOrder.file));
  // A name is one `people` lists, so only what cannot be a name is refused: DeShawn is no component.
  const cleanName = (text) => leak(text) === null && !/[<>{}@_\d]/.test(text);
  let named = null;
  let all = null;
  const told = () => {
    if (!all) {
      const files = proofFiles(config, [read(config.buildOrder.done), read(config.buildOrder.file)], read);
      // By the line, so a story looks up its own: a project has as many files as it has chunks.
      const tries = new Map();
      for (const file of files) for (const row of file.live) tries.set(row.id, [...(tries.get(row.id) ?? []), { row, file }]);
      all = { speaks: speaking(files), rows: lineRows(files), walks: latestWalks(files), tries };
    }
    return all;
  };
  return { config, file, plain, told, cited: (id) => (named ??= cited()).has(id), live: liveChecker(config), clean: (text) => refused(text) === null, cleanName, isOpen: (chunk) => open.has(chunk) };
}

/**
 * How each acceptance line a story still promises was checked: { lines: [{ id, mark, said, tried }] }, from the proof files of its `lanes`' chunks, through proofReader's `reader`, or null while none names one of
 * its lines. With a test-data spec, a later lane's row for a line replaces an earlier one's, with its own file's sentence, done lanes first, and a line's latest walk is
 * kept. `said` is plain text, and `tried` its newest live check, in any of the files, "" with none or while the line is
 * disputed, since a try that passed would argue with it. By the plain rules see plainWords.
 */
export function storyProof(reader, story, lanes, mode) {
  const { rows, walks, tries } = reader.plain ? plainWords(reader, story, mode) : laneWords(reader, lanes);
  const live = story.acceptance.filter((line) => !line.removed);
  if (!live.some((line) => rows.has(line.id))) return null;
  const high = new Set(riskLines(story).high.map((line) => line.id));
  const building = lanes.some((lane) => lane.state !== "done");
  const lines = live.map((line) => {
    const words = lineWords(line);
    const { mark, said } = sayLine(reader, { words, high: high.has(line.id), building }, rows.get(line.id), walks.get(line.id), mode === "steps");
    const tried = mode === "steps" && mark !== "disputed" ? liveSaid(reader, words, tries.get(line.id) ?? []) : "";
    return { id: line.id, mark, said: (tried && PROOF_SAID_TRIED.get(said)) || said, tried };
  });
  return { lines };
}

/** What the files of a story's lanes say, as { rows, walks, tries }, each by line ID: the later lane's row, and the latest walk. */
function laneWords(reader, lanes) {
  const rows = new Map();
  const walks = new Map();
  const tries = new Map();
  // Done lanes in the done list's order, then open ones: a lane still open is the newest, if it has a file at all.
  const ordered = [...lanes.filter((lane) => lane.state === "done"), ...lanes.filter((lane) => lane.state !== "done")];
  [...new Set(ordered.map((lane) => lane.chunk))].forEach((chunk, at) => {
    const found = CHUNK_ID.test(chunk) ? reader.file(chunk) : null;
    if (!found) return;
    for (const row of found.live) tries.set(row.id, [...(tries.get(row.id) ?? []), row]);
    for (const [id, row] of found.rows) rows.set(id, { row, at, bypassed: found.bypassed, sentence: found.sentences.get(id) });
    for (const [id, walk] of found.walks) if (!walks.has(id) || walk.date >= walks.get(id).walk.date) walks.set(id, { walk, at });
  });
  return { rows, walks, tries };
}

/**
 * The same by the plain rules, as the evidence page has it: from every chunk that builds the story or that a line was left
 * to, a row that shows nothing giving way to a test the code names now, unless the line was signed off. The live checks,
 * shown only in steps, are those in any file that speaks for a line of the story.
 */
function plainWords(reader, story, mode) {
  const { speaks, rows: every, walks, tries } = reader.told();
  const ids = story.acceptance.filter((line) => !line.removed).map((line) => line.id);
  const rows = new Map();
  const signed = new Map(ids.filter((id) => walks.has(id)).map((id) => [id, { walk: walks.get(id) }]));
  // Without a row for any line there is nothing to say yet, and no need to look in the code.
  for (const id of ids.some((each) => every.has(each)) ? ids : []) {
    const last = every.get(id)?.last;
    const found = byTest(last?.row) || walks.has(id) ? last : standing(every.get(id), reader.cited(id) ? "the code" : "");
    if (found) rows.set(id, { row: found.row, bypassed: Boolean(found.file?.bypassed), sentence: found.file?.sentences.get(id) });
  }
  const shown = ({ file }) => ids.some((id) => speaks(file, id));
  const tried = mode === "steps" ? ids.filter((id) => tries.has(id)).map((id) => [id, tries.get(id).filter(shown).map(({ row }) => row)]) : [];
  return { rows, walks: signed, tries: new Map(tried) };
}

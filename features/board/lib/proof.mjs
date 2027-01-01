// How each acceptance line of a story was checked, for its pinned comment while board.proof is on: read from the
// proof file `wf done chunk` commits for each of its chunks (docs/lib/logs/proof.mjs), each line's latest word kept,
// and said in the client's words (features/proof/lib/said.mjs). The sentence written for a line's tests (sentences.mjs there), a walk's
// note, and a walker's name go only when they pass clientChecker, and a name only when `people` lists the person; else
// the plain words stand. A test's name never goes. A live check goes under its line, beside that, and marks nothing.
// Where no test-data spec decides (features/proof/lib/rule.mjs), which file, row, and sign-off counts is worked out as for
// the evidence page (features/proof/lib/files.mjs), and each line nothing shows has a row, whatever its risk; so what
// counts, and the words, differ there.

import { CHOICES } from "../../config/lib/config.mjs";
import { CHUNK_ID } from "../../docs/lib/lanes.mjs";
import { proofPath, readProofFile } from "../../docs/lib/logs/proof.mjs";
import { lineWords } from "../../docs/lib/logs/live.mjs";
import { openChunks } from "../../docs/lib/shape.mjs";
import { riskLines } from "../../docs/lib/stories.mjs";
import { byTest, latestWalks, lineRows, proofFiles, speaking, standing } from "../../proof/lib/files.mjs";
import { PROOF_SAID_TRIED, liveSaid, sayLine, sayer } from "../../proof/lib/said.mjs";

/** board.proof's values, off, summary, and steps, as the config says what each shows. */
export const PROOF_MODES = Object.keys(CHOICES["board.proof"]);

/** The line `wf board plan` and `sync` print for the built stories no proof file says anything of, from what `wanted` gives, or null with none. */
export function unprovenLine(want) {
  const ids = want.filter((story) => story.unproven).map((story) => story.id);
  if (!ids.length) return null;
  const named = `${ids.slice(0, 10).join(", ")}${ids.length > 10 ? `, and ${ids.length - 10} more` : ""}`;
  return `note    ${ids.length} built ${ids.length === 1 ? "story shows" : "stories show"} no word of how ${ids.length === 1 ? "it was" : "they were"} checked, since no committed proof file says how ${ids.length === 1 ? "its" : "their"} lines were proven: ${named}. npx wf proof --chunk <id> writes a chunk's`;
}

/**
 * A reader of the proof files for every story of one run: each file read and split once, whatever number
 * of stories its chunk has, and the client's words checked by one sayer (said.mjs), with the build order's open chunks. `read` gives a tracked file's text, or "".
 * `plain` says that no test-data spec decides, and `cited` then gives the IDs the project's tests name now, asked for only once a story needs it;
 * `told` is then each line's rows, its latest sign-off, and its live checks, in every chunk's file, as files.mjs reads them.
 */
export function proofReader(config, read, { plain = false, cited = () => new Set() } = {}) {
  const files = new Map();
  const file = (chunk) => {
    if (!files.has(chunk)) {
      const text = read(proofPath(config, chunk));
      files.set(chunk, text ? readProofFile(text, chunk) : null);
    }
    return files.get(chunk);
  };
  const open = openChunks(read(config.buildOrder.file));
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
  return { ...sayer(config, { plain, isOpen: (chunk) => open.has(chunk) }), file, told, cited: (id) => (named ??= cited()).has(id) };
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

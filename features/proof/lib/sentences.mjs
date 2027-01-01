// `wf proof sentences --chunk <id>`: the sentence in plain words for each acceptance line a test shows, saying what the test
// tried and what happened. The command keeps a row for each in the chunk's proof file, with a stamp of the line's words and
// its tests; an agent writes the sentence there, from the tests. A chunk's evidence page shows it in every project
// (features/tracks/lib/evidence.mjs), and the client's board while board.proof is steps (features/board/lib/proof.mjs).
// What one still to write does at the chunk end is tracks.sentences' to say, or, where a test-data spec decides and the
// client is shown them, testdata.chunkChecks' (specHolds in rule.mjs); doc:check is sentencecheck.mjs. It also lists the docs
// where a try of the real thing may be written up, and holds the live checks an agent adds from them (livechecks.mjs).

import { dirname } from "node:path";

import { fail, ok, skip, warn } from "../../../shared/checkresult.mjs";
import { changeInside } from "../../../shared/files.mjs";
import { printable } from "../../../shared/words.mjs";
import { insideReader } from "../../config/lib/config.mjs";
import { featuresOn } from "../../config/lib/switches.mjs";
import { CHUNK_ID, chunkId } from "../../docs/lib/lanes.mjs";
import { LONGEST, lineWords, liveChecker } from "../../docs/lib/logs/live.mjs";
import { REREAD, asWritten, conflicted, partOf, proofPath, readLive, readProof, readSentences, stampOf, withLive, withSentences } from "../../docs/lib/logs/proof.mjs";
import { clientChecker } from "../../docs/lib/plan.mjs";
import { chunkRows, findChunk, openChunks } from "../../docs/lib/shape.mjs";
import { provingTests, testsCiting } from "./cites.mjs";
import { conflictSaid, testsWords } from "./part.mjs";
import { checkLive, recordLines, recordsFor, rowName } from "./livechecks.mjs";
import { sentencesShown, specHolds } from "./rule.mjs";
import { chunkTrace } from "./trace.mjs";

/** How the chunk trace starts its count of the lines whose sentence for the client is wanting; testdata's gate looks for it. */
export const SENTENCE_NOTE = "held by the chunk end for its sentence for the client: ";

// A line that is all comment says nothing of what a test does, save Rust's #[attributes].
const COMMENT = /^\s*(\/\/|#(?!\[))/;
/** A test's text as its stamp reads it: no comment line and no white space, so a reformat or a new citation changes nothing. */
const bare = (text) => text.split("\n").filter((line) => !COMMENT.test(line)).join("").replace(/\s+/g, "");

/** The stamp of a line's words and the tests that prove it, in any order: another once either changes, so its sentence is read again. */
export const stampFor = (words, tests) => stampOf(words, tests.map((test) => bare(test.text)).sort().join("\n"));

/** Why a sentence cannot stand as it is, or null: not written, waiting to be read again, too long, or holding the team's words, which no reader outside the team knows. `check` is clientChecker's. */
export function sentenceProblem(sentence, check) {
  const text = asWritten(sentence).trim();
  if (!text) return "not written yet";
  if (text.startsWith(REREAD)) return `its tests or its words changed: read them again, put the sentence right, and take ${REREAD} off`;
  if (text.length > LONGEST) return `${text.length} characters, over ${LONGEST}: say it shorter`;
  const leak = check(text);
  return leak && `${leak}; say it in plain words`;
}

/** What a command says of a chunk no row names. */
export const noRowSaid = (chunk) => `No row for ${chunk} in the build order or the done list; name it as the row does, such as CH-12 or 37d.`;

/** clientChecker for a project's areas. */
export const checkerFor = (config) => clientChecker(config.areas.map((area) => area.prefix).filter(Boolean));

/**
 * The chunk's lines a test proves, each { id, text, tests, rule, stamp, sentence, problem }, from its trace's `found` and
 * its proof file's `text`: `sentence` and `problem` are as the file has them now, `problem` null when nothing is wanting.
 */
export function chunkSentences(ctx, found, text) {
  const lines = found.proven.filter((at) => at.kind === "line");
  const cites = testsCiting(ctx, [...new Set(lines.flatMap((at) => [at.id, at.by]).filter(Boolean))], { any: Boolean(found.plain) });
  const rows = readSentences(text);
  const check = checkerFor(ctx.config);
  return lines.flatMap((at) => {
    const { tests, rule } = provingTests(cites, at.id, at.by);
    // A line walked by hand has the walk's own words.
    if (!tests.length) return [];
    const stamp = stampFor(lineWords(at), tests);
    const row = rows.get(at.id);
    const changed = row?.sentence && row.stamp !== stamp ? (row.stamp ? "its tests or its words changed since it was written" : "it has no stamp yet") : null;
    return [{ id: at.id, text: at.text, tests, rule, stamp, sentence: row?.sentence ?? "", kept: row?.stamp ?? "", problem: sentenceProblem(row?.sentence, check) ?? changed }];
  });
}

/** Every acceptance line of the chunk's stories, whatever proves it, from its trace's `found`: Map of ID to words. */
const everyLine = (found) => new Map([found.proven, found.walk, found.later, found.disputed, found.unproven, found.low].flat().filter((at) => at.kind === "line").map((at) => [at.id, lineWords(at)]));

/**
 * What is wanting of a chunk's sentences and live checks, from its trace's `found` and its proof file's `text`: { lines,
 * wanting, live, before }, every line a test shows, those whose sentence is, the live checks not right yet, and whether a
 * follow-up's chunk closed before it had any sentence. A small fix never owes a whole chunk's.
 */
export function wantingOf(ctx, found, text, { followUp = false } = {}) {
  const live = checkLive(ctx, everyLine(found), readLive(text), liveChecker(ctx.config)).filter((each) => each.problem);
  const lines = chunkSentences(ctx, found, text);
  return { lines, live, wanting: lines.filter((line) => line.problem), before: followUp && ![...readSentences(text).values()].some((row) => row.sentence) };
}

/**
 * The chunk end's gate for the sentences, by tracks.sentences, where testdata's gate does not hold them (specHolds in
 * rule.mjs): `warn` names each line with one still to write or to read again, and each live check to put right, and holds
 * nothing up, `fail` holds the chunk, and `off` says nothing. `spec` is as the chunk trace takes it, `read` gives a file's
 * text or "".
 */
export function sentenceGate(ctx, chunk, { read, spec = null, followUp = false }) {
  const mode = ctx.config.tracks.sentences ?? "warn";
  if (mode === "off") return skip("tracks.sentences is off");
  if (!chunk) return skip("no chunk named");
  const { found, noRow } = chunkTrace(ctx, chunk, read, { spec, followUp });
  // What cannot be told never passes a gate that holds.
  if (noRow) return (mode === "fail" ? fail : skip)(`no row in the build order or the done list names ${chunk}, so its stories are not known`);
  const { lines, live, wanting, before } = wantingOf(ctx, found, read(proofPath(ctx.config, chunk)), { followUp });
  const owed = before ? [] : wanting;
  const run = `npx wf proof sentences --chunk ${chunk}`;
  if (!owed.length && !live.length) {
    if (!lines.length) return skip("no test shows a line of its stories");
    return wanting.length ? skip(`the chunk closed before it had any; ${partOf(read(proofPath(ctx.config, chunk)), chunk) ? "" : `npx wf proof --chunk ${chunk} writes its proof, and then `}${run} lists the ${wanting.length} to write`) : ok();
  }
  const ready = writtenElsewhere(ctx, chunk, owed, read);
  const named = (each) => each.map((line) => line.id).join(", ");
  const write = owed.filter((line) => !ready.has(line.id));
  const said = [
    write.length && `${write.length} of ${lines.length} still to write, or to read again: ${named(write)}`,
    ready.size && `another chunk's file has the sentence for ${named(owed.filter((line) => ready.has(line.id)))}, and ${run} copies it in`,
    live.length && `live checks to put right: ${live.map(({ row }) => rowName(row)).join(", ")}`,
  ].filter(Boolean).join("; ");
  return (mode === "fail" ? fail : warn)(write.length || live.length ? `${said}; ${run} says what each needs` : said);
}

/**
 * What the chunk's trace says of the sentences still wanting, as { lines, held }: `held` while the chunk end waits on
 * them. A live check is held only to be right: with none, nothing waits. A follow-up to a chunk closed before there were any, whose file has none written, only says so: a small fix never owes
 * the whole chunk's sentences.
 */
export function sentenceLines(ctx, found, text, { followUp = false } = {}) {
  if (!sentencesShown(ctx.config, ctx.on ?? featuresOn(ctx.config, ctx.root))) return { lines: [], held: false };
  const run = `npx wf proof sentences --chunk ${found.chunk}`;
  const { live, wanting, before } = wantingOf(ctx, found, text, { followUp });
  const lines = [
    ...(wanting.length && before ? [`  no sentence for the client on ${wanting.length} lines, from before the chunk had any, not held: ${run} lists them`] : []),
    ...(wanting.length && !before ? [`  ${SENTENCE_NOTE}${wanting.length} (${wanting.map((line) => line.id).join(", ")})`] : []),
    ...(live.length ? [`  ${SENTENCE_NOTE}${live.length} live ${live.length === 1 ? "check" : "checks"} (${live.map(({ row }) => rowName(row)).join(", ")})`] : []),
  ];
  const held = live.length > 0 || (wanting.length > 0 && !before);
  return { lines: held ? [...lines, `  ${run} says what each needs.`] : lines, held };
}

/** The proof files there are, each { chunk, text }, an open chunk's first, then the done list's in its order, so the latest is last. */
function proofFiles(ctx, read) {
  const folder = `${ctx.config.logs.proof}/`;
  const order = chunkRows(read(ctx.config.buildOrder.done)).map((row) => chunkId(row.chunk));
  return ctx.tracked
    .filter((path) => path.startsWith(folder) && path.endsWith(".md") && CHUNK_ID.test(path.slice(folder.length, -3)))
    .map((path) => ({ chunk: path.slice(folder.length, -3), text: read(path) }))
    .sort((a, b) => order.indexOf(a.chunk) - order.indexOf(b.chunk));
}

/** Each sentence the other chunks' proof files have for these lines, the latest chunk's last: Map of line ID to [{ sentence, stamp }]. */
function fromOthers(ctx, chunk, ids, read) {
  const out = new Map(ids.map((id) => [id, []]));
  for (const other of proofFiles(ctx, read)) if (other.chunk !== chunk) for (const [id, row] of readSentences(other.text)) if (row.sentence) out.get(id)?.push(row);
  return out;
}

/** Whether a line's sentence waits only to be read again: it is written, and its tests or its words changed since. */
const outdated = (line) => Boolean(line.sentence) && (line.sentence.startsWith(REREAD) || line.kept !== line.stamp);

/** Of a chunk's `wanting` lines, blank or out of date, those another chunk's file has a sentence for that holds for the words and tests as they are: Map of line ID to its row, the latest chunk's. */
function writtenElsewhere(ctx, chunk, wanting, read) {
  const open = wanting.filter((line) => !line.sentence || outdated(line));
  const others = open.length ? fromOthers(ctx, chunk, open.map((line) => line.id), read) : new Map();
  const check = checkerFor(ctx.config);
  return new Map(open.flatMap((line) => {
    const row = others.get(line.id)?.findLast((each) => each.stamp === line.stamp);
    return row && !sentenceProblem(row.sentence, check) ? [[line.id, row]] : [];
  }));
}

/** The done chunk after this one in the done list whose own proof file has one of these lines, or "": the board shows that one's sentence for it. */
function shownFrom(ctx, chunk, ids, read) {
  const files = proofFiles(ctx, read);
  const at = files.findIndex((file) => file.chunk === chunk);
  const done = new Set(chunkRows(read(ctx.config.buildOrder.done)).map((row) => chunkId(row.chunk)));
  if (at < 0 || !done.has(chunk)) return "";
  return files.slice(at + 1).findLast((file) => ids.some((id) => readProof(file.text, file.chunk).has(id)))?.chunk ?? "";
}

/** A sentence marked to be read again, once. */
const marked = (sentence) => (sentence.startsWith(REREAD) ? sentence : `${REREAD} ${sentence}`);

/**
 * The rows the chunk's file should have: each line's own sentence, unless it is out of date and another chunk's holds, else one another chunk of the story wrote for the same
 * tests and words, else that chunk's latest to read again, else blank. A sentence whose stamp no longer fits is marked to
 * be read again, and one with no stamp, as in a row typed by hand, is taken as written for the tests as they are. One whose
 * line is in `waits`, since its sign-off speaks against it, stays as it is until that is settled.
 */
export function sentenceRowsFor(ctx, chunk, lines, text, read, waits = new Set()) {
  // A sentence whose line no test proves any more is kept, marked, so its words are not lost.
  const rows = new Map([...readSentences(text)].filter(([, row]) => row.sentence).map(([id, row]) => [id, waits.has(id) ? row : { ...row, sentence: marked(row.sentence) }]));
  const others = fromOthers(ctx, chunk, lines.filter((line) => !line.sentence).map((line) => line.id), read);
  const ready = writtenElsewhere(ctx, chunk, lines.filter((line) => line.problem), read);
  for (const { id, stamp, sentence, kept } of lines) {
    if (ready.has(id)) {
      rows.set(id, ready.get(id));
      continue;
    }
    const other = others.get(id)?.findLast((row) => row.stamp === stamp) ?? others.get(id)?.at(-1);
    const from = sentence ? { sentence, stamp: kept || stamp } : other;
    rows.set(id, { stamp, sentence: !from ? "" : from.stamp === stamp ? from.sentence : marked(from.sentence) });
  }
  return rows;
}

const how = (shown) => [
  "For each, say in the Sentence cell what its tests tried and what happened, such as: We used a code twice. The second time, it was refused.",
  `  Read the test's code, not only its name, and say only what it shows. Use words ${shown ? "the client knows" : "a person who is no developer knows"}: no IDs, file names, or code.`,
  "  When the test ran against a stand-in for a real service, end by saying so, such as: This used a stand-in for the email service, not the live one.",
];

/**
 * A chunk's sentences as its evidence page has them: { byId, wanting, again, copies, live }, or null when no row names the
 * chunk. `byId` is a Map of each line a test shows to { row, problem, again }, the row its own file has, else the last one
 * another chunk of its story wrote for the same words and tests, `problem` null while it holds. Of one `again`, to be read
 * again since its tests or its words changed, `row` is there while its words alone are as they were. `wanting` is the IDs no
 * file has one for, `again` those out of date, `copies` those its own file has still to copy from another's, and `live` the
 * live checks to put right.
 */
export function chunkSentencesNow(ctx, chunk, { read, spec = null, closed = false }) {
  const { found, noRow } = chunkTrace(ctx, chunk, read, { spec, followUp: closed });
  if (noRow) return null;
  const { lines, live, wanting } = wantingOf(ctx, found, read(proofPath(ctx.config, chunk)));
  const ready = writtenElsewhere(ctx, chunk, wanting, read);
  const check = checkerFor(ctx.config);
  const byId = new Map(lines.map((line) => {
    const own = { sentence: line.sentence, stamp: line.kept || line.stamp };
    const row = ready.get(line.id) ?? (line.problem ? undefined : own);
    const again = !row && outdated(line);
    const wordsHold = again && !sentenceProblem(line.sentence, check) && own.stamp.split("-")[0] === line.stamp.split("-")[0];
    return [line.id, { row: row ?? (wordsHold ? own : undefined), problem: row ? null : line.problem, again }];
  }));
  const named = (keep) => wanting.filter(keep).map((line) => line.id);
  return { byId, wanting: named((line) => !ready.has(line.id) && !outdated(line)), again: named((line) => !ready.has(line.id) && outdated(line)), copies: named((line) => ready.has(line.id)), live: live.map(({ row }) => rowName(row)) };
}

/** What to do once the sentences are written, by what asks for them: testdata's gate, or tracks.sentences. */
function nextSaid(ctx, chunk, on, read) {
  const done = `npx wf done chunk ${chunk}`;
  const mode = specHolds(ctx.config, on, read) ? (ctx.config.testdata.chunkChecks ?? "fail") : (ctx.config.tracks.sentences ?? "warn");
  if (mode === "off") return "Then run this again. Nothing else asks for them, as the project's settings say.";
  return mode === "warn" ? `Then run this again. ${done} names any still to write, and waits on none.` : `Then run this again, or ${done}, which waits on them.`;
}

/** `wf proof sentences --chunk <id>`, and `wf testdata sentences`: keep the chunk's rows, and list what is still to write, and where a live check may be written up; 1 while a sentence or a live check is wanting, 2 when no row names the chunk. */
export function runSentences(ctx, args, { on, spec = null }, log = console.log) {
  const { root } = ctx;
  const at = args.indexOf("--chunk");
  const chunk = at === -1 ? null : args[at + 1];
  if (!chunk || args.length !== 2 || !CHUNK_ID.test(chunk)) {
    log("Usage: wf proof sentences --chunk <id>   the plain sentence for each acceptance line a test shows, kept in the chunk's proof file");
    return 2;
  }
  const read = insideReader(root);
  const shown = sentencesShown(ctx.config, on);
  // A chunk already done goes by what it was closed with too, as in a follow-up.
  const { found, noRow } = chunkTrace(ctx, chunk, read, { spec, followUp: Boolean(findChunk([read(ctx.config.buildOrder.done)], chunk)) });
  if (noRow) {
    log(noRowSaid(chunk));
    return 2;
  }
  const path = proofPath(ctx.config, chunk);
  const before = read(path);
  if (conflicted(before)) {
    log(conflictSaid(path));
    return 1;
  }
  const lines = chunkSentences(ctx, found, before);
  // Objected to, or with a sign-off that cannot be read: whether a test shows it is not the question then.
  const waits = new Set(found.unproven.filter((at) => at.walk).map((at) => at.id));
  const rows = sentenceRowsFor(ctx, chunk, lines, before, read, waits);
  const written = rows.size || readSentences(before).size ? withSentences(before, chunk, rows) : before;
  const live = checkLive(ctx, everyLine(found), readLive(before), liveChecker(ctx.config), { stamp: true });
  const after = live.length ? withLive(written, chunk, live.map(({ row }) => row), dirname(path)) : written;
  if (after !== before) changeInside(root, path, () => after);
  const kept = [...readSentences(after)].filter(([id, row]) => row.sentence && !lines.some((line) => line.id === id)).map(([id]) => id);
  const unproven = kept.filter((id) => !waits.has(id));
  const waiting = kept.filter((id) => waits.has(id));
  if (waiting.length) log(`The sentence for ${waiting.join(", ")} is left as it is: the sign-off of it has to be settled first, as npx wf evidence --chunk ${chunk} says.`);
  if (unproven.length) log(`No test proves ${unproven.join(", ")} here any more, so its sentence is marked ${REREAD} and is not shown: cite the line in the test that shows it, or take the row out.`);
  const wanting = chunkSentences(ctx, found, after).filter((line) => line.problem);
  const wrong = live.filter((each) => each.problem);
  if (!shown) log(`No client is shown these, as that takes the board on and board.proof at "steps": they are on the chunk's page, npx wf evidence --chunk ${chunk}.`);
  if (!lines.length) log(`${chunk}: no test shows an acceptance line of its stories, so there is no sentence to write.`);
  else log(`${path}: ${lines.length - wanting.length} of ${lines.length} ${lines.length === 1 ? "sentence" : "sentences"}${shown ? " for the client" : ""} written${wanting.length ? `; ${wanting.length} to go, under "## Client sentences":` : "; commit it with the chunk."}`);
  for (const { id, text, tests, rule, problem } of wanting) {
    log(`  ${id}  ${printable(text)}`);
    log(`    proven by ${printable(testsWords(tests, Infinity))}${rule ? `, which cites ${rule}: say only what it shows of this line` : ""}`);
    log(`    ${printable(problem)}`);
  }
  const later = shownFrom(ctx, chunk, lines.map((line) => line.id), read);
  if (shown && later) log(`${later} was done after ${chunk} and has some of these lines, so the board shows its sentences for them: run npx wf proof sentences --chunk ${later} next, which starts from these.`);
  if (wanting.length) for (const line of [...how(shown), nextSaid(ctx, chunk, on, read)]) log(line);
  if (live.length) log(`${path}: ${live.length - wrong.length} of ${live.length} live ${live.length === 1 ? "check" : "checks"} held to ${live.length === 1 ? "its" : "their"} source${wrong.length ? "; put right:" : "."}`);
  // A chunk still open has its table from wf done chunk; one closed before there was any has none, and its readers start from it.
  if ((lines.length || live.length) && !readProof(after, chunk).size && !openChunks(read(ctx.config.buildOrder.file)).has(chunk)) log(`${shown ? "The board and the chunk's page show" : "The chunk's page shows"} none of ${path} until it says how each line was proven: run npx wf proof --chunk ${chunk}.`);
  for (const { row, problem } of wrong) log(`  ${rowName(row)}  ${printable(problem)}`);
  for (const line of recordLines(recordsFor(ctx, chunk, found.stories), chunk, found.stories)) log(line);
  return wanting.length || wrong.length ? 1 : 0;
}

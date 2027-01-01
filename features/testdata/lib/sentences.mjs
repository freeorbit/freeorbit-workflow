// `wf testdata sentences --chunk <id>`: the sentence the client reads on the board for each acceptance line a test
// proves, saying what the test tried and what happened. The command keeps a row for each in the chunk's proof file, with
// a stamp of the line's words and its tests; an agent writes the sentence there, from the tests. The chunk trace
// (cli.mjs) holds the chunk end until each is written, and doc:check (proofcheck.mjs) warns when a branch changes the
// tests behind one. The board shows it while board.proof is steps (features/board/lib/proof.mjs). It also lists the docs
// where a try of the real thing may be written up, and holds the live checks an agent adds from them (livechecks.mjs).

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

import { changeInside } from "../../../shared/files.mjs";
import { printable } from "../../../shared/words.mjs";
import { readText } from "../../config/lib/config.mjs";
import { featuresOn } from "../../config/lib/switches.mjs";
import { CHUNK_ID, chunkId } from "../../docs/lib/lanes.mjs";
import { LONGEST, lineWords, liveChecker } from "../../docs/lib/logs/live.mjs";
import { REREAD, asWritten, proofPath, readLive, readProof, readSentences, stampOf, withLive, withSentences } from "../../docs/lib/logs/proof.mjs";
import { clientChecker } from "../../docs/lib/plan.mjs";
import { chunkRows, openChunks } from "../../docs/lib/shape.mjs";
import { provingTests, testsCiting } from "../../proof/lib/cites.mjs";
import { testsWords } from "../../proof/lib/part.mjs";
import { checkLive, recordLines, recordsFor, rowName } from "./livechecks.mjs";
import { SENTENCE_NOTE, chunkTrace } from "./trace.mjs";

/** Whether the client is shown these sentences, so the chunk end waits on them: the board is on, and board.proof is steps. */
export const sentencesShown = (config, root) => config.board.proof === "steps" && featuresOn(config, root).has("board");

// A line that is all comment says nothing of what a test does, save Rust's #[attributes].
const COMMENT = /^\s*(\/\/|#(?!\[))/;
/** A test's text as its stamp reads it: no comment line and no white space, so a reformat or a new citation changes nothing. */
const bare = (text) => text.split("\n").filter((line) => !COMMENT.test(line)).join("").replace(/\s+/g, "");

/** The stamp of a line's words and the tests that prove it, in any order: another once either changes, so its sentence is read again. */
export const stampFor = (words, tests) => stampOf(words, tests.map((test) => bare(test.text)).sort().join("\n"));

/** Why a sentence cannot go to the client as it stands, or null: not written, waiting to be read again, too long, or holding the team's words. `check` is clientChecker's. */
export function sentenceProblem(sentence, check) {
  const text = asWritten(sentence).trim();
  if (!text) return "not written yet";
  if (text.startsWith(REREAD)) return `its tests or its words changed: read them again, put the sentence right, and take ${REREAD} off`;
  if (text.length > LONGEST) return `${text.length} characters, over ${LONGEST}: say it shorter`;
  const leak = check(text);
  return leak && `${leak}; say it in words the client knows`;
}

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
 * What the chunk's trace says of the sentences still wanting, as { lines, held }: `held` while the chunk end waits on
 * them. A live check is held only to be right: with none, nothing waits. A follow-up to a chunk closed before there were any, whose file has none written, only says so: a small fix never owes
 * the whole chunk's sentences.
 */
export function sentenceLines(ctx, found, text, { followUp = false } = {}) {
  if (!sentencesShown(ctx.config, ctx.root)) return { lines: [], held: false };
  const run = `npx wf testdata sentences --chunk ${found.chunk}`;
  const live = checkLive(ctx, everyLine(found), readLive(text), liveChecker(ctx.config)).filter((each) => each.problem);
  const wanting = chunkSentences(ctx, found, text).filter((line) => line.problem);
  const before = followUp && ![...readSentences(text).values()].some((row) => row.sentence);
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
 * The rows the chunk's file should have: each line's own sentence, else one another chunk of the story wrote for the same
 * tests and words, else that chunk's latest to read again, else blank. A sentence whose stamp no longer fits is marked to
 * be read again, and one with no stamp, as in a row typed by hand, is taken as written for the tests as they are.
 */
export function sentenceRowsFor(ctx, chunk, lines, text, read) {
  // A sentence whose line no test proves any more is kept, marked, so its words are not lost.
  const rows = new Map([...readSentences(text)].filter(([, row]) => row.sentence).map(([id, row]) => [id, { ...row, sentence: marked(row.sentence) }]));
  const others = fromOthers(ctx, chunk, lines.filter((line) => !line.sentence).map((line) => line.id), read);
  for (const { id, stamp, sentence, kept } of lines) {
    const other = others.get(id)?.findLast((row) => row.stamp === stamp) ?? others.get(id)?.at(-1);
    const from = sentence ? { sentence, stamp: kept || stamp } : other;
    rows.set(id, { stamp, sentence: !from ? "" : from.stamp === stamp ? from.sentence : marked(from.sentence) });
  }
  return rows;
}

const HOW = [
  "For each, say in the Sentence cell what its tests tried and what happened, such as: We used a code twice. The second time, it was refused.",
  "  Read the test's code, not only its name, and say only what it shows. Use words the client knows: no IDs, file names, or code.",
  "  When the test ran against a stand-in for a real service, end by saying so, such as: This used a stand-in for the email service, not the live one.",
];

/** `wf testdata sentences --chunk <id>`: keep the chunk's rows, and list what is still to write, and where a live check may be written up; 1 while a sentence or a live check is wanting, 2 when no row names the chunk. */
export function runSentences(root, ctx, args, log = console.log) {
  const at = args.indexOf("--chunk");
  const chunk = at === -1 ? null : args[at + 1];
  if (!chunk || args.length !== 2 || !CHUNK_ID.test(chunk)) {
    log("Usage: wf testdata sentences --chunk <id>   the client's sentence for each acceptance line a test proves, kept in the chunk's proof file");
    return 2;
  }
  const read = (path) => (path && existsSync(join(root, path)) ? readText(join(root, path)) : "");
  const { found, noRow } = chunkTrace(ctx, chunk, read);
  if (noRow) {
    log(`No row for ${chunk} in the build order or the done list; name it as the row does, such as CH-12 or 37d.`);
    return 2;
  }
  const path = proofPath(ctx.config, chunk);
  const before = read(path);
  if (/^(<{7}|>{7}) /m.test(before)) {
    log(`${path} has a merge conflict still in it. Settle it, then run this again; nothing was written.`);
    return 1;
  }
  const lines = chunkSentences(ctx, found, before);
  const rows = sentenceRowsFor(ctx, chunk, lines, before, read);
  const written = rows.size || readSentences(before).size ? withSentences(before, chunk, rows) : before;
  const live = checkLive(ctx, everyLine(found), readLive(before), liveChecker(ctx.config), { stamp: true });
  const after = live.length ? withLive(written, chunk, live.map(({ row }) => row), dirname(path)) : written;
  if (after !== before) changeInside(root, path, () => after);
  const unproven = [...readSentences(after)].filter(([id, row]) => row.sentence && !lines.some((line) => line.id === id)).map(([id]) => id);
  if (unproven.length) log(`No test proves ${unproven.join(", ")} here any more, so its sentence is marked ${REREAD} and stays off the board: cite the line in the test that shows it, or take the row out.`);
  const wanting = chunkSentences(ctx, found, after).filter((line) => line.problem);
  const wrong = live.filter((each) => each.problem);
  if (!sentencesShown(ctx.config, root)) log('The client is not shown these: that takes the board on and board.proof at "steps", so wf done chunk does not wait on them.');
  if (!lines.length) log(`${chunk}: no test proves an acceptance line of its stories, so there is no sentence to write.`);
  else log(`${path}: ${lines.length - wanting.length} of ${lines.length} ${lines.length === 1 ? "sentence" : "sentences"} for the client written${wanting.length ? `; ${wanting.length} to go, under "## Client sentences":` : "; commit it with the chunk."}`);
  for (const { id, text, tests, rule, problem } of wanting) {
    log(`  ${id}  ${printable(text)}`);
    log(`    proven by ${printable(testsWords(tests, Infinity))}${rule ? `, which cites ${rule}: say only what it shows of this line` : ""}`);
    log(`    ${printable(problem)}`);
  }
  const later = shownFrom(ctx, chunk, lines.map((line) => line.id), read);
  if (later) log(`${later} was done after ${chunk} and has some of these lines, so the board shows its sentences for them: run npx wf testdata sentences --chunk ${later} next, which starts from these.`);
  // By the plain rules the chunk end has no gate for them: one left out reads as the plain words on the board.
  const then = found.plain ? "Then run this again. wf done chunk waits on none of them while no area has a test-data spec." : `Then run this again, or wf done chunk ${chunk}, which waits on them.`;
  if (wanting.length) for (const line of [...HOW, then]) log(line);
  if (live.length) log(`${path}: ${live.length - wrong.length} of ${live.length} live ${live.length === 1 ? "check" : "checks"} held to ${live.length === 1 ? "its" : "their"} source${wrong.length ? "; put right:" : "."}`);
  // A chunk still open has its table from wf done chunk; one closed before there was any has none, and the board starts from it.
  if (live.length && !readProof(after, chunk).size && !openChunks(read(ctx.config.buildOrder.file)).has(chunk)) log(`  The board shows none of ${path} until it says how each line was proven: run npx wf testdata proof --chunk ${chunk}.`);
  for (const { row, problem } of wrong) log(`  ${rowName(row)}  ${printable(problem)}`);
  for (const line of recordLines(recordsFor(ctx, chunk, found.stories), chunk, found.stories)) log(line);
  return wanting.length || wrong.length ? 1 : 0;
}

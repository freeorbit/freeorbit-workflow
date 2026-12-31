// doc:check's check of the proof files: each chunk the branch moves to the done list says how every acceptance line of
// its stories was proven, as `wf done chunk` writes it (proof.mjs), so one closed by hand cannot leave it out unseen.
// While the board shows the client a sentence for each (sentences.mjs), it also warns of one still to write or to read
// again, and of a line left to a chunk the branch closes.

import { git } from "../../../shared/process.mjs";
import { matcher } from "../../config/lib/config.mjs";
import { chunkRows, openChunks, storiesIn } from "../../docs/lib/shape.mjs";
import { CHUNK_ID, chunkId, laneOf } from "../../docs/lib/lanes.mjs";
import { textAt } from "../../docs/lib/logs/chunkQuestions.mjs";
import { REREAD, proofPath, readProof, readProofFile } from "../../docs/lib/logs/proof.mjs";
import { readStories } from "../../docs/lib/stories.mjs";
import { branchBase, branchChanges } from "../../git/lib/changes.mjs";
import { lineWords, liveChecker } from "../../docs/lib/logs/live.mjs";
import { checkLive, rowName } from "./livechecks.mjs";
import { checkerFor, sentenceProblem, sentencesShown, stampFor } from "./sentences.mjs";
import { provingTests, testsCiting } from "./trace.mjs";

/** The most lines, or chunks, one message names. */
const SHOWN = 5;
/** IDs as a sentence lists them, with a count in place of those past SHOWN. */
function listed(ids) {
  const parts = ids.length > SHOWN ? [...ids.slice(0, SHOWN), `${ids.length - SHOWN} more`] : ids;
  return parts.length < 3 ? parts.join(" and ") : `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`;
}

/** The stories still promised that an area with a docs folder has, each { id, path, lines: [{ id, text }] }. */
function promisedStories({ config, tracked, files }) {
  const prefixes = config.areas.filter((area) => area.docs && area.prefix).map((area) => area.prefix);
  const stories = tracked.filter(matcher(config.stories.files)).flatMap((path) => readStories(files(path), prefixes, path).map((story) => ({ story, path })));
  return stories.filter(({ story }) => !story.removed).map(({ story, path }) => ({ id: story.id, path, lines: story.acceptance.filter((line) => !line.removed) }));
}

/** The acceptance lines still promised of each story: Map of story ID to line IDs. */
const promised = (context) => new Map(promisedStories(context).map((story) => [story.id, story.lines.map((line) => line.id)]));

/**
 * Each done chunk whose proof file leaves out an acceptance line of its stories, in the done list's order:
 * [{ chunk, path, lines }], `path` null when the row's cell is no chunk's ID, so no file can be found for it.
 */
function unproven(context, done) {
  const { config, tracked, files } = context;
  const lines = promised(context);
  const present = new Set(tracked);
  return chunkRows(files(done)).flatMap((row) => {
    const chunk = chunkId(row.chunk);
    const path = CHUNK_ID.test(chunk) ? proofPath(config, chunk) : null;
    const proven = path && present.has(path) ? readProof(files(path), chunk) : new Map();
    const missing = storiesIn(row.stories).flatMap((id) => lines.get(id) ?? []).filter((id) => !proven.has(id));
    return missing.length ? [{ chunk, path, lines: missing }] : [];
  });
}

/** What is wrong with one chunk's proof, and what writes it. */
const said = (done, { chunk, path, lines }) =>
  path
    ? `${done}: ${chunk} is done, and ${path} does not say how ${listed(lines)} ${lines.length === 1 ? "was" : "were"} proven; run npx wf done chunk ${chunk}, which writes it once every gate passes, or npx wf testdata proof --chunk ${chunk}, which writes it alone, and commit it`
    : `${done}: the chunk cell "${chunk.slice(0, 40)}" is not a chunk's ID alone, such as CH-12, so no proof of its ${lines.length} acceptance ${lines.length === 1 ? "line" : "lines"} can be found; write only the ID there`;

/** Whether a proof row says a test proves the line, its own or a rule's. */
const byTest = (row) => row.how === "test" || row.how.startsWith("test of ");

/** The ID of the rule whose test proves a row's line, or "" when its own does. */
const ruleOf = (row) => row.how.match(/^test of (\S+)$/)?.[1] ?? "";

/** The changed files that named each of these IDs on the base, so a test taken out, or its citation, is still seen: Map of ID to paths. */
function namedBefore(root, base, ids, changes) {
  const out = new Map(ids.map((id) => [id, []]));
  // Every ID there, by one pattern: git takes seconds to look for a whole project's one by one.
  const said = git(root, ["-c", "core.quotePath=false", "grep", "-owE", "([A-Z]+-)+[0-9]+(\\.[0-9]{1,2})?", base, "--", ":!docs"], { quiet: true });
  for (const line of said.split("\n")) {
    const [, path, id] = line.slice(base.length).match(/^:(.+):([^:]+)$/) ?? [];
    if (changes.has(path)) out.get(id)?.push(path);
  }
  return out;
}

/**
 * What doc:check warns of the client's sentences, while the board shows them, as one line per chunk and reason:
 *   - a chunk not on the base's done list, `already`, that has one still to write;
 *   - a done chunk's sentence marked to be read again, or whose tests or line changed, where this branch changed any of them;
 *   - a live check that is not yet held to its source, or cannot go to the client, in a file or on a line this branch changed;
 *   - a line another chunk's file left to a chunk this branch closes, which that file still calls planned.
 * A line's latest done chunk alone is asked of its sentence, since the board shows that one's. Only what the branch
 * changed is asked about, so an older chunk is never named on a branch that has nothing to do with it.
 */
function sentenceWarnings(context, base, already, env) {
  const { root, config, tracked, files } = context;
  if (!sentencesShown(config, root)) return [];
  const present = new Set(tracked);
  const ids = [...new Set(chunkRows(files(config.buildOrder.done)).map((row) => chunkId(row.chunk)))].filter((chunk) => CHUNK_ID.test(chunk));
  const chunks = ids.map((chunk) => ({ chunk, path: proofPath(config, chunk) })).filter(({ path }) => present.has(path)).map((each) => ({ ...each, ...readProofFile(files(each.path), each.chunk) }));
  const check = checkerFor(config);
  const one = (list, single, many) => (list.length === 1 ? single : many);
  const out = [];
  const closed = ids.filter((id) => !already.has(id));

  const latest = new Map(chunks.flatMap((each) => [...each.rows].map(([id, row]) => [id, { ...each, row, written: each.sentences.get(id) }])));
  const open = openChunks(files(config.buildOrder.file));
  // Left to a chunk this branch closed the last of: one lane still open keeps the line planned, as the board says.
  const isDue = (row) => row.how === "later" && !open.has(row.by) && closed.some((id) => id === row.by || laneOf(id)?.base === row.by);

  for (const { chunk, path, rows, sentences } of chunks) {
    if (!already.has(chunk)) {
      const blank = [...rows].filter(([id, row]) => byTest(row) && sentenceProblem(sentences.get(id)?.sentence, check)).map(([id]) => id);
      if (blank.length) out.push(`${path}: the client reads no sentence on how ${listed(blank)} ${one(blank, "was", "were")} checked; npx wf testdata sentences --chunk ${chunk} says what each needs`);
    }
    const left = [...rows].filter(([id, row]) => latest.get(id).chunk === chunk && isDue(row)).map(([id]) => id);
    if (left.length) out.push(`${path}: ${listed(left)} ${one(left, "was", "were")} left to a chunk this branch closes; run npx wf testdata proof --chunk ${chunk}, so the client reads how ${one(left, "it was", "each was")} checked`);
  }

  // A sentence goes stale by its tests, its line, or its own file, so a branch with other docs alone has none to look for.
  const isStory = matcher(config.stories.files);
  const changes = new Set((branchChanges(root, config.design.base, env) ?? []).filter((path) => !path.startsWith("docs/") || isStory(path) || path.startsWith(`${config.logs.proof}/`)));
  if (!changes.size) return out;
  const lines = new Map(promisedStories(context).flatMap((story) => story.lines.map((line) => [line.id, { words: lineWords(line), path: story.path }])));
  // A live check may be added long after its chunk closed, with no wf done to hold it, so it is held here.
  const words = new Map([...lines].map(([id, line]) => [id, line.words]));
  const liveCheck = liveChecker(config);
  for (const { chunk, path, live } of chunks) {
    const near = live.filter((row) => changes.has(path) || changes.has(lines.get(row.id)?.path));
    const wrong = [...new Set(checkLive(context, words, near, liveCheck).filter((each) => each.problem).map(({ row }) => rowName(row)))];
    if (wrong.length) out.push(`${path}: the client reads no live check of ${listed(wrong)} until ${one(wrong, "it is", "each is")} put right; npx wf testdata sentences --chunk ${chunk} says what each needs`);
  }
  const written = [...latest].filter(([, { chunk, row, written }]) => byTest(row) && written?.sentence && (already.has(chunk) || !sentenceProblem(written.sentence, check)));
  if (!written.length) return out;
  const named = [...new Set(written.flatMap(([id, { row }]) => [id, ruleOf(row)]).filter(Boolean))];
  const cites = testsCiting(context, named);
  const before = namedBefore(root, base, named, changes);
  const stale = new Map();
  for (const [id, { chunk, path, row, written: { sentence, stamp } }] of written) {
    const line = lines.get(id);
    if (!line) continue;
    const { tests } = provingTests(cites, id, ruleOf(row));
    const behind = [path, line.path, ...tests.map((test) => test.path)].some((each) => changes.has(each)) || [id, ruleOf(row)].some((each) => before.get(each)?.length);
    if (behind && (sentence.startsWith(REREAD) || !tests.length || stampFor(line.words, tests) !== stamp)) stale.set(chunk, { path, ids: [...(stale.get(chunk)?.ids ?? []), id] });
  }
  for (const [chunk, { path, ids: each }] of stale) out.push(`${path}: the tests or the words of ${listed(each)} changed since the client's sentence was written; run npx wf testdata sentences --chunk ${chunk}, and read ${one(each, "it", "each")} again`);
  return out;
}

/**
 * What doc:check says of the proof files, as { problems, warnings }: each chunk the branch adds to the done list whose
 * file leaves a line out, a problem, or a warning while testdata.chunkChecks is warn, and nothing while it is off. A
 * chunk done on the base already is left alone, as one from before the proof files is. With no base to compare with,
 * as in a clone of one commit, it warns that it cannot tell. Inside `wf done chunk`, which sets WF_CLOSING, it says
 * nothing: that run writes its chunk's proof once this check, with the rest, passed, and another chunk's is that
 * chunk's own run to write; the next doc:check, in a hook or in CI, holds them all. The client's sentences only warn:
 * wf done chunk holds them, and with none the board says a plain "Checked by an automated test."
 */
export function proofGaps(context, { env = process.env } = {}) {
  const { root, config, tracked } = context;
  const { done } = config.buildOrder;
  const none = { problems: [], warnings: [] };
  const mode = config.testdata.chunkChecks ?? "fail";
  const present = new Set(tracked);
  // With no test-data spec in the project, wf done chunk writes no proof.
  if (env.WF_CLOSING || mode === "off" || !present.has(done) || !config.areas.some((area) => area.docs && present.has(`${area.docs}/test-data/README.md`))) return none;
  const gaps = unproven(context, done);
  const shown = sentencesShown(config, root);
  if (!gaps.length && !shown) return none;
  const base = branchBase(root, config.design.base, env);
  const before = base ? textAt(root, base, done) : "";
  if (!before) {
    if (!gaps.length) return none;
    const why = base ? `${done} is not on ${config.design.base} yet` : `there is no ${config.design.base} here to compare with, as in a clone of one commit; in CI, run npx wf github sync so the checkout reads two`;
    return { ...none, warnings: [`${done}: ${listed(gaps.map((gap) => gap.chunk))} ${gaps.length === 1 ? "has" : "have"} acceptance lines with no proof, and whether this branch finished ${gaps.length === 1 ? "it" : "them"} cannot be told: ${why}`] };
  }
  const already = new Set(chunkRows(before).map((row) => chunkId(row.chunk)));
  const found = gaps.filter((gap) => !already.has(gap.chunk)).map((gap) => said(done, gap));
  const sentences = sentenceWarnings(context, base, already, env);
  return mode === "warn" ? { ...none, warnings: [...found, ...sentences] } : { problems: found, warnings: sentences };
}

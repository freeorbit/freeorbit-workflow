// doc:check's look at the plain sentences (sentences.mjs) of the chunks a branch closes or touches: one still to write, one
// whose tests or line changed since, and a live check not held to its source yet. Testdata's proofcheck.mjs asks it where
// its chunk end holds the sentences the client is shown; everywhere else tracks.sentences says what it does with one.

import { git } from "../../../shared/process.mjs";
import { matcher } from "../../config/lib/config.mjs";
import { CHUNK_ID, chunkId, laneOf } from "../../docs/lib/lanes.mjs";
import { lineWords, liveChecker } from "../../docs/lib/logs/live.mjs";
import { REREAD, proofPath, readProofFile } from "../../docs/lib/logs/proof.mjs";
import { chunkRows, openChunks } from "../../docs/lib/shape.mjs";
import { branchChanges } from "../../git/lib/changes.mjs";
import { provingTests, testsCiting } from "./cites.mjs";
import { doneBefore, doneChunks, firstFew, promisedStories } from "./gaps.mjs";
import { checkLive, rowName } from "./livechecks.mjs";
import { plainProof, sentencesShown, specHolds } from "./rule.mjs";
import { checkerFor, sentenceProblem, stampFor } from "./sentences.mjs";

/** Whether a proof row says a test proves the line, its own or a rule's, in the words wf done chunk writes: with a spec one typed in capitals asks for no sentence, as it never has, so files.mjs's byTest is not used here. */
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
 * What doc:check has to say of the sentences, one line per chunk and reason, as { blank, rest }, the first apart since a
 * project may hold a branch for it. `shown` says that the client reads them, and `plain` that the plain rules hold (rule.mjs):
 *   - a chunk not on the base's done list, `already`, that has one still to write;
 *   - a done chunk's sentence marked to be read again, or whose tests or line changed, where this branch changed any of them;
 *   - a live check that is not yet held to its source, or cannot go to the client, in a file or on a line this branch changed;
 *   - a line another chunk's file left to a chunk this branch closes, which that file still calls planned, where the client
 *     reads that file's word alone, as with a spec.
 * Where the client reads them, a line's latest done chunk alone is asked of its sentence, since the board shows that one's;
 * anywhere else each chunk that has one is, since its own page shows it. Only what the branch
 * changed is asked about, so an older chunk is never named on a branch that has nothing to do with it.
 */
export function sentenceWarnings(context, base, already, env, { shown, plain }) {
  const { root, config, tracked, files } = context;
  const present = new Set(tracked);
  const read = (path) => (present.has(path) ? files(path) : "");
  const ids = [...new Set(chunkRows(read(config.buildOrder.done)).map((row) => chunkId(row.chunk)))].filter((chunk) => CHUNK_ID.test(chunk));
  const chunks = ids.map((chunk) => ({ chunk, path: proofPath(config, chunk) })).filter(({ path }) => present.has(path)).map((each) => ({ ...each, ...readProofFile(files(each.path), each.chunk) }));
  const check = checkerFor(config);
  const one = (list, single, many) => (list.length === 1 ? single : many);
  const blanks = [];
  const out = [];
  // With no client, the reader is whoever opens the chunk's evidence page.
  const reads = (what) => (shown ? `the client reads no ${what}` : `there is no ${what}`);
  const closed = ids.filter((id) => !already.has(id));

  const latest = new Map(chunks.flatMap((each) => [...each.rows].map(([id, row]) => [id, { ...each, row, written: each.sentences.get(id) }])));
  const open = openChunks(read(config.buildOrder.file));
  // Left to a chunk this branch closed the last of: one lane still open keeps the line planned, as the board says.
  const isDue = (row) => row.how === "later" && !open.has(row.by) && closed.some((id) => id === row.by || laneOf(id)?.base === row.by);

  for (const { chunk, path, rows, sentences } of chunks) {
    if (!already.has(chunk)) {
      const blank = [...rows].filter(([id, row]) => byTest(row) && sentenceProblem(sentences.get(id)?.sentence, check)).map(([id]) => id);
      if (blank.length) blanks.push(`${path}: ${reads("sentence")} on how ${firstFew(blank)} ${one(blank, "was", "were")} checked; npx wf proof sentences --chunk ${chunk} says what each needs, and copies in any another chunk wrote`);
    }
    const left = plain || !shown ? [] : [...rows].filter(([id, row]) => latest.get(id).chunk === chunk && isDue(row)).map(([id]) => id);
    if (left.length) out.push(`${path}: ${firstFew(left)} ${one(left, "was", "were")} left to a chunk this branch closes; run npx wf proof --chunk ${chunk}, so the client reads how ${one(left, "it was", "each was")} checked`);
  }

  // A sentence goes stale by its tests, its line, or its own file, so a branch with other docs alone has none to look for.
  const isStory = matcher(config.stories.files);
  const changes = new Set((branchChanges(root, config.design.base, env) ?? []).filter((path) => !path.startsWith("docs/") || isStory(path) || path.startsWith(`${config.logs.proof}/`)));
  if (!changes.size) return { blank: blanks, rest: out };
  const lines = new Map(promisedStories(context, { docs: !plain }).flatMap((story) => story.lines.map((line) => [line.id, { words: lineWords(line), path: story.path }])));
  // A live check may be added long after its chunk closed, with no wf done to hold it, so it is held here.
  const words = new Map([...lines].map(([id, line]) => [id, line.words]));
  const liveCheck = liveChecker(config);
  for (const { chunk, path, live } of chunks) {
    const near = live.filter((row) => changes.has(path) || changes.has(lines.get(row.id)?.path));
    const wrong = [...new Set(checkLive(context, words, near, liveCheck).filter((each) => each.problem).map(({ row }) => rowName(row)))];
    if (wrong.length) out.push(`${path}: ${shown ? "the client reads no live check of" : "no live check counts for"} ${firstFew(wrong)} until ${one(wrong, "it is", "each is")} put right; npx wf proof sentences --chunk ${chunk} says what each needs`);
  }
  const each = shown ? [...latest] : chunks.flatMap((at) => [...at.rows].map(([id, row]) => [id, { ...at, row, written: at.sentences.get(id) }]));
  const written = each.filter(([, { chunk, row, written }]) => byTest(row) && written?.sentence && (already.has(chunk) || !sentenceProblem(written.sentence, check)));
  if (!written.length) return { blank: blanks, rest: out };
  const named = [...new Set(written.flatMap(([id, { row }]) => [id, ruleOf(row)]).filter(Boolean))];
  const cites = testsCiting(context, named, { any: plain });
  const before = namedBefore(root, base, named, changes);
  const stale = new Map();
  for (const [id, { chunk, path, row, written: { sentence, stamp } }] of written) {
    const line = lines.get(id);
    if (!line) continue;
    const { tests } = provingTests(cites, id, ruleOf(row));
    const behind = [path, line.path, ...tests.map((test) => test.path)].some((each) => changes.has(each)) || [id, ruleOf(row)].some((each) => before.get(each)?.length);
    if (behind && (sentence.startsWith(REREAD) || !tests.length || stampFor(line.words, tests) !== stamp)) stale.set(chunk, { path, ids: [...(stale.get(chunk)?.ids ?? []), id] });
  }
  for (const [chunk, { path, ids: each }] of stale) out.push(`${path}: the tests or the words of ${firstFew(each)} changed since ${one(each, "its", "their")} sentence was written; run npx wf proof sentences --chunk ${chunk}, and read ${one(each, "it", "each")} again`);
  return { blank: blanks, rest: out };
}

/**
 * What doc:check says of the sentences, as { problems, warnings }, by tracks.sentences: one still to write in a chunk the
 * branch adds to the done list is warned of at `warn`, a problem at `fail`, and not said at `off`; the rest only warn. It
 * says nothing where testdata's check does (specHolds), nor inside `wf done chunk`, which sets WF_CLOSING and has a gate
 * for it. At `fail` a chunk the branch closes with no proof written is a problem too, or skipping its chunk end would pass.
 * With no base to compare with it warns at `fail` that it cannot tell, and says nothing at `warn`. `on` is the
 * features that are on.
 */
export function sentenceGaps(context, on, { env = process.env } = {}) {
  const { config, tracked, files } = context;
  const { done } = config.buildOrder;
  const none = { problems: [], warnings: [] };
  const mode = config.tracks.sentences ?? "warn";
  const present = new Set(tracked);
  const read = (path) => (present.has(path) ? files(path) : "");
  if (env.WF_CLOSING || mode === "off" || !read(done) || (mode !== "fail" && !tracked.some((path) => path.startsWith(`${config.logs.proof}/`))) || specHolds(config, on, read)) return none;
  const { base, already, why } = doneBefore(context, env);
  if (why) return mode === "fail" ? { ...none, warnings: [`${done}: whether this branch finished a chunk with a sentence still to write cannot be told: ${why}`] } : none;
  const plain = plainProof(config, on, read);
  const { blank, rest } = sentenceWarnings(context, base, already, env, { shown: sentencesShown(config, on), plain });
  const bare = mode === "fail" ? doneChunks(context, { docs: !plain, skip: already }).filter(({ path, rows }) => path && !rows.size) : [];
  const unwritten = bare.map(({ chunk, path }) => `${done}: ${chunk} is done, and ${path} does not say how its lines were proven, so whether a sentence is missing cannot be told; run npx wf done chunk ${chunk}`);
  return mode === "fail" ? { problems: [...unwritten, ...blank], warnings: rest } : { ...none, warnings: [...blank, ...rest] };
}

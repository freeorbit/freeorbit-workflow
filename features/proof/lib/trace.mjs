// How each acceptance line of a chunk's stories stands: shown by a test, signed off by hand, left to a later chunk, or shown
// by nothing. Testdata's trace.mjs passes what its spec says, in `spec`; without one the plain rules hold (rule.mjs).
//
// Never import features/tracks/lib/tracks.mjs here, nor anywhere in this folder: it loads every feature's gates.mjs while
// it is itself loading, and testdata's loads this file, so wf would not start.

import { matcher } from "../../config/lib/config.mjs";
import { RULE_ID } from "../../docs/lib/ids/ids.mjs";
import { CHUNK_ID, chunkId } from "../../docs/lib/lanes.mjs";
import { proofPath, readByHand, readProof } from "../../docs/lib/logs/proof.mjs";
import { chunkRows, chunkStories, openChunks, storiesIn } from "../../docs/lib/shape.mjs";
import { readStories, riskLines } from "../../docs/lib/stories.mjs";
import { namedInCode } from "./cites.mjs";
import { latestWalks, leftBy, leftTo, proofFiles, rowKind, ruleOf } from "./files.mjs";

/**
 * A chunk's acceptance lines and accepted rules: the lines of its `stories`,
 * and the rules naming one of them or whose By names this chunk. Each is
 * sorted into `proven` (a test or a scenario cites it, or By says `walked <a
 * done chunk>`), `walk` (for the owner's sign-off page), `later` (By names
 * another open chunk), `disputed` (an open gap of kind `dispute` names it),
 * or, proven by nothing, `unproven` (a high-risk line, or a product, safety,
 * or untyped rule, which the chunk end waits on), `low` (a low-risk line,
 * only counted, unless `testdata.chunkScope` is "all"), or `ungated` (a craft
 * rule). A line's By
 * is its row in the area's proof table, `| Line | By |`; a By that names a
 * rule proves the line once a test cites that rule. A By naming no open
 * chunk, or `walked` a chunk not done, proves nothing: it is unproven, with
 * `bad` saying why. `legacy` counts the check rows naming the stories, and
 * how many a test cites; none is gated. `open` and `done` are the build
 * order's and the done list's chunk ids.
 *
 * `spec(ctx, area)` gives what an area's test-data spec says, as testdata's
 * chunkSpec does: { disputes, proof, rules, checks }. Without it the plain
 * rules hold, and `plain` says so: every line of every area with a prefix is
 * held, whatever its risk; a test in any language counts; a line is proven by
 * its sign-off in `walks`, and an objection there stands over a test; a
 * line's By is in `byHand`, a later open chunk or `walk`; and the lines of
 * other stories that other chunks left to this one, in `left`, are its too.
 * `earlier` holds the rows a follow-up's chunk was closed with, maybe while a
 * spec said more: a person's word there stands, as `kept`, and so does a
 * rule's test while a test still cites that rule.
 */
export function chunkChecks(ctx, chunk, stories, { open = [], done = [], spec = null, walks = new Map(), byHand = new Map(), left = new Map(), earlier = new Map() } = {}) {
  const { config, tracked, files } = ctx;
  const plain = !spec;
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const mine = new Set(stories);
  const named = namedInCode(ctx, { tests: true, any: plain });
  const out = { chunk, stories: [...mine], proven: [], walk: [], later: [], disputed: [], unproven: [], ungated: [], low: [], legacy: { checks: 0, cited: 0 }, ...(plain ? { plain } : {}) };
  // "high" holds a chunk to its high-risk lines; "all" to every line, as before v0.76.0.
  // Any other value holds every line too: a mistyped setting never relaxes the gate, and doc:check names it.
  const everyLine = plain || (config.testdata.chunkScope ?? "high") !== "high";
  const sort = (at, by, disputes, gated) => {
    const byChunk = CHUNK_ID.test(by) ? by : null;
    const walked = /^walked\s+(\S+)/i.exec(by)?.[1] ?? null;
    // A By that proves nothing is a fault in the proof table, whatever the line's risk.
    const leftOpen = (each) => (each.bad || gated ? out.unproven : each.kind === "line" ? out.low : out.ungated).push(each);
    // A line a rule covers, such as "the step finishes with AI off", is proven by that rule's one test.
    const byRule = RULE_ID.test(by) ? by : null;
    const walk = plain ? walks.get(at.id) : null;
    const was = earlier.get(at.id);
    const wasRule = ruleOf(was);
    // One that cannot be read may be an objection, so it stands over a test too, until its row is put right.
    if (walk?.bad) out.unproven.push({ ...at, walk, bad: `its sign-off in ${walk.chunk}'s file ${walk.bad}` });
    // An objection stands over a test until the line is signed off again.
    else if (walk?.verdict === "object") out.unproven.push({ ...at, walk, bad: "objected to on the sign-off page" });
    else if (named.has(at.id)) out.proven.push(at);
    else if (walk?.verdict === "done") out.proven.push({ ...at, walk });
    else if (rowKind(was) === "person") out.proven.push({ ...at, kept: was });
    else if (wasRule && named.has(wasRule)) out.proven.push({ ...at, by: wasRule });
    else if (byRule && named.has(byRule)) out.proven.push(at);
    else if (byRule) leftOpen({ ...at, bad: `By names ${byRule}, which no test cites` });
    // The sign-offs themselves are read, so a By that only says there was one proves nothing.
    else if (walked && plain) leftOpen({ ...at, bad: `By says walked ${walked}, and no sign-off is kept for it` });
    else if (walked && done.some((id) => same(id, walked))) out.proven.push(at);
    else if (walked) leftOpen({ ...at, bad: `By says walked ${walked}, which is not a done chunk` });
    else if (/^walk$/i.test(by)) out.walk.push(at);
    else if (disputes.has(at.id)) out.disputed.push({ ...at, gap: disputes.get(at.id) });
    else if (byChunk && !same(byChunk, chunk) && open.some((id) => same(id, byChunk))) out.later.push(at);
    else if (byChunk && !same(byChunk, chunk)) leftOpen({ ...at, bad: `By names ${byChunk}, which is not an open chunk` });
    else if (at.left && !by) leftOpen({ ...at, bad: leftBy(at.left) });
    else if (wasRule && !by) leftOpen({ ...at, bad: `its file says a test of ${wasRule}, which no test cites now` });
    else leftOpen(plain && by ? { ...at, bad: `By says "${by.slice(0, 40)}", which is neither walk nor another open chunk` } : at);
  };
  const storyFiles = tracked.filter(matcher(config.stories.files));
  const byHandAlone = { disputes: new Map(), proof: byHand, rules: [], checks: [] };
  for (const area of config.areas.filter((a) => (plain ? a.prefix : a.docs))) {
    const { disputes, proof, rules, checks } = plain ? byHandAlone : spec(ctx, area);
    // The stories' acceptance lines. A high-risk one is gated; a low-risk one with no proof is only counted,
    // unless testdata.chunkScope is "all". A proof row is honoured for either: a walk goes to sign-off.
    for (const path of area.prefix ? storyFiles : []) for (const story of readStories(files(path), [area.prefix], path)) {
      if (story.removed) continue;
      const own = mine.has(story.id);
      const lines = story.acceptance.filter((each) => !each.removed && (own || left.has(each.id)));
      if (!lines.length) continue;
      const high = new Set(riskLines(story).high.map((each) => each.id));
      for (const line of lines) {
        const by = proof.get(line.id) ?? "";
        sort({ id: line.id, kind: "line", path, line: story.line, by, text: line.text, sub: line.sub, ...(own ? {} : { left: left.get(line.id) }) }, by, disputes, everyLine || high.has(line.id));
      }
    }
    // Accepted rules: a proposed rule is the reviewer's to accept first.
    for (const row of rules) {
      const by = row.by ?? "";
      // Ours: it names one of the chunk's stories (By may hand it to a later chunk), or its By names this chunk.
      const ours = (CHUNK_ID.test(by) && same(by, chunk)) || storiesIn(row.stories).some((s) => mine.has(s));
      if (ours) sort({ id: row.id, kind: "rule", path: row.path, line: row.line, by, type: row.type ?? "" }, by, disputes, row.gated);
    }
    for (const row of checks.filter((each) => storiesIn(each.stories).some((s) => mine.has(s)))) {
      out.legacy.checks++;
      if (named.has(row.id)) out.legacy.cited++;
    }
  }
  return out;
}

/**
 * The chunk view from the build order: `{ found }`, or `{ noRow: true }`
 * when neither the build order nor the done list has the chunk. `read(path)`
 * gives a file's text. With `spec`, as chunkChecks takes it, a `walked` By
 * that names this chunk proves its line; without it, the plain rules hold,
 * and with `followUp` the rows the chunk was closed with count too.
 */
export function chunkTrace(ctx, chunk, read, { spec = null, followUp = false } = {}) {
  const { config } = ctx;
  const order = read(config.buildOrder.file);
  const doneText = read(config.buildOrder.done);
  const stories = chunkStories(chunk, [order, doneText]);
  if (!stories) return { noRow: true };
  const ids = (text) => chunkRows(text).map((row) => chunkId(row.chunk));
  // A line walked in this chunk is proven, though its row has not moved yet: the walk was signed off here.
  if (spec) return { found: chunkChecks(ctx, chunk, stories, { open: ids(order), done: [...ids(doneText), chunk], spec }) };
  const proofs = proofFiles(config, [doneText, order], read);
  const open = openChunks(order, { but: chunk });
  const own = CHUNK_ID.test(chunk) ? read(proofPath(config, chunk)) : "";
  return { found: chunkChecks(ctx, chunk, stories, { open: [...open], walks: latestWalks(proofs), byHand: readByHand(own), left: leftTo(proofs, chunk, open), earlier: followUp ? readProof(own, chunk) : undefined }) };
}

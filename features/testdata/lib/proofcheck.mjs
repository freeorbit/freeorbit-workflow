// doc:check's check of the proof files: each chunk the branch moves to the done list says how every acceptance line of
// its stories was proven, as `wf done chunk` writes it (proof.mjs), so one closed by hand cannot leave it out unseen.

import { matcher } from "../../config/lib/config.mjs";
import { chunkRows, storiesIn } from "../../docs/lib/shape.mjs";
import { CHUNK_ID, chunkId } from "../../docs/lib/lanes.mjs";
import { textAt } from "../../docs/lib/logs/chunkQuestions.mjs";
import { proofPath, readProof } from "../../docs/lib/logs/proof.mjs";
import { readStories } from "../../docs/lib/stories.mjs";
import { branchBase } from "../../git/lib/changes.mjs";

/** The most lines, or chunks, one message names. */
const SHOWN = 5;
/** IDs as a sentence lists them, with a count in place of those past SHOWN. */
function listed(ids) {
  const parts = ids.length > SHOWN ? [...ids.slice(0, SHOWN), `${ids.length - SHOWN} more`] : ids;
  return parts.length < 3 ? parts.join(" and ") : `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`;
}

/** The acceptance lines still promised of each story an area with a docs folder has: Map of story ID to line IDs. */
function promised({ config, tracked, files }) {
  const prefixes = config.areas.filter((area) => area.docs && area.prefix).map((area) => area.prefix);
  const stories = tracked.filter(matcher(config.stories.files)).flatMap((path) => readStories(files(path), prefixes, path));
  return new Map(stories.filter((story) => !story.removed).map((story) => [story.id, story.acceptance.filter((line) => !line.removed).map((line) => line.id)]));
}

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

/**
 * What doc:check says of the proof files, as { problems, warnings }: each chunk the branch adds to the done list whose
 * file leaves a line out, a problem, or a warning while testdata.chunkChecks is warn, and nothing while it is off. A
 * chunk done on the base already is left alone, as one from before the proof files is. With no base to compare with,
 * as in a clone of one commit, it warns that it cannot tell. Inside `wf done chunk`, which sets WF_CLOSING, it says
 * nothing: that run writes its chunk's proof once this check, with the rest, passed, and another chunk's is that
 * chunk's own run to write; the next doc:check, in a hook or in CI, holds them all.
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
  if (!gaps.length) return none;
  const base = branchBase(root, config.design.base, env);
  const before = base ? textAt(root, base, done) : "";
  if (!before) {
    const why = base ? `${done} is not on ${config.design.base} yet` : `there is no ${config.design.base} here to compare with, as in a clone of one commit; in CI, run npx wf github sync so the checkout reads two`;
    return { ...none, warnings: [`${done}: ${listed(gaps.map((gap) => gap.chunk))} ${gaps.length === 1 ? "has" : "have"} acceptance lines with no proof, and whether this branch finished ${gaps.length === 1 ? "it" : "them"} cannot be told: ${why}`] };
  }
  const already = new Set(chunkRows(before).map((row) => chunkId(row.chunk)));
  const found = gaps.filter((gap) => !already.has(gap.chunk)).map((gap) => said(done, gap));
  return mode === "warn" ? { ...none, warnings: found } : { ...none, problems: found };
}

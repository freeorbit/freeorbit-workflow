// doc:check's look at the chunks a branch moves to the done list: whether each one's proof file says how every acceptance
// line of its stories was shown. Testdata's proofcheck.mjs and plainGaps here share the finding and differ in what they
// ask of it. By the plain rules (rule.mjs) a row that shows nothing is a gap too, as it is at `wf done chunk`.

import { matcher } from "../../config/lib/config.mjs";
import { CHUNK_ID, chunkId } from "../../docs/lib/lanes.mjs";
import { textAt } from "../../docs/lib/logs/chunkQuestions.mjs";
import { proofPath, readProof } from "../../docs/lib/logs/proof.mjs";
import { chunkRows, openChunks, storiesIn } from "../../docs/lib/shape.mjs";
import { readStories } from "../../docs/lib/stories.mjs";
import { branchBase } from "../../git/lib/changes.mjs";
import { stillOpen } from "./plain.mjs";
import { latestWalks, leftBy, leftTo, proofFiles, standsAs } from "./files.mjs";

/** The most lines, or chunks, one message names. */
const SHOWN = 5;
/** The first few of a list, as a sentence has them, with a count in place of those past SHOWN. Where each must be named, as by the plain rules, stillOpen names them all. */
export function firstFew(ids) {
  const parts = ids.length > SHOWN ? [...ids.slice(0, SHOWN), `${ids.length - SHOWN} more`] : ids;
  return parts.length < 3 ? parts.join(" and ") : `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`;
}

/** The stories still promised, each { id, path, lines: [{ id, text }] }, of the areas with a prefix; with `docs`, of those with a docs folder too. */
export function promisedStories({ config, tracked, files }, { docs = false } = {}) {
  const prefixes = config.areas.filter((area) => area.prefix && (!docs || area.docs)).map((area) => area.prefix);
  const stories = tracked.filter(matcher(config.stories.files)).flatMap((path) => readStories(files(path), prefixes, path).map((story) => ({ story, path })));
  return stories.filter(({ story }) => !story.removed).map(({ story, path }) => ({ id: story.id, path, lines: story.acceptance.filter((line) => !line.removed) }));
}

/**
 * The done chunks with an acceptance line to show, less those in `skip`, in the done list's order: [{ chunk, path, rows,
 * lines, missing }], `lines` those of its stories and those `leftTo(chunk)` gives of others, `rows` what the proof file
 * says of each line, `missing` the lines it leaves out, and `path` null when the row's cell is no chunk's ID, so no file
 * can be found for it.
 */
export function doneChunks(context, { docs = false, skip = new Set(), leftTo = () => [] } = {}) {
  const { config, tracked, files } = context;
  const promised = new Map(promisedStories(context, { docs }).map((story) => [story.id, story.lines.map((line) => line.id)]));
  const every = new Set([...promised.values()].flat());
  const present = new Set(tracked);
  return chunkRows(files(config.buildOrder.done)).filter((row) => !skip.has(chunkId(row.chunk))).flatMap((row) => {
    const chunk = chunkId(row.chunk);
    const path = CHUNK_ID.test(chunk) ? proofPath(config, chunk) : null;
    const rows = path && present.has(path) ? readProof(files(path), chunk) : new Map();
    const lines = [...new Set([...storiesIn(row.stories).flatMap((id) => promised.get(id) ?? []), ...leftTo(chunk).filter((id) => every.has(id))])];
    return lines.length ? [{ chunk, path, rows, lines, missing: lines.filter((id) => !rows.has(id)) }] : [];
  });
}

/** The chunks done where this branch left the base, as { base, already }, or { why }, a reason in words, when that cannot be told. */
export function doneBefore({ root, config }, env) {
  const { done } = config.buildOrder;
  const base = branchBase(root, config.design.base, env);
  if (!base) return { why: `there is no ${config.design.base} here to compare with, as in a clone of one commit; in CI, run npx wf github sync so the checkout reads two` };
  const before = textAt(root, base, done);
  return before ? { base, already: new Set(chunkRows(before).map((row) => chunkId(row.chunk))) } : { why: `${done} is not on ${config.design.base} yet` };
}

/** What is wrong with a chunk whose proof file leaves lines out, and what writes it; `alone`, a command that writes the file alone, when there is one. */
export const leftOut = (done, { chunk, path, missing, lines }, alone = null) =>
  path
    ? `${done}: ${chunk} is done, and ${path} does not say how ${firstFew(missing)} ${missing.length === 1 ? "was" : "were"} proven; run npx wf done chunk ${chunk}, which writes it once every gate passes,${alone ? ` or ${alone}, which writes it alone,` : ""} and commit it`
    : `${done}: the chunk cell "${chunk.slice(0, 40)}" is not a chunk's ID alone, such as CH-12, so no proof of its ${lines.length} acceptance ${lines.length === 1 ? "line" : "lines"} can be found; write only the ID there`;

/**
 * What a chunk's file says of each line it names, by the plain rules: `open`, those nothing shows, or someone objected to, or
 * whose sign-off cannot be read, as stillOpen takes them, and `left`, those left to a chunk that is not open now. As on the
 * evidence page, the latest sign-off counts over the row, whichever chunk of the story it was given in.
 */
function weigh({ rows, lines }, walks, open) {
  const out = { open: [], left: [] };
  for (const id of lines.filter((each) => rows.has(each))) {
    const walk = walks.get(id);
    const kind = standsAs(rows.get(id), walk);
    if (["test", "person", "walk"].includes(kind)) continue;
    if (kind === "later") { if (!open.has(rows.get(id).by)) out.left.push(id); }
    else out.open.push({ id, ...(["objected", "misread"].includes(kind) ? { walk: walk ?? { verdict: "object" } } : {}) });
  }
  return out;
}

/**
 * What doc:check says of the proof files by the plain rules, as { problems, warnings }, by tracks.proof: each chunk the
 * branch adds to the done list whose file leaves out a line of its stories, or one another chunk left to it, or says that nothing shows one, warned of at `warn`, a problem
 * at `fail`, and not said at `off`. A chunk done on the base is left alone. So is every chunk with no base to compare with,
 * and at `fail` a warning says that it cannot be told, naming none, since any may be from before the proof was kept. Inside
 * `wf done chunk`, which sets WF_CLOSING, nothing is said: that run has a gate for it, and writes the file last.
 */
export function plainGaps(context, { env = process.env } = {}) {
  const { config, tracked, files } = context;
  const { file: order, done } = config.buildOrder;
  const none = { problems: [], warnings: [] };
  const mode = config.tracks.proof ?? "warn";
  const present = new Set(tracked);
  const read = (path) => (present.has(path) ? files(path) : "");
  if (env.WF_CLOSING || mode === "off" || !read(done)) return none;
  const { already, why } = doneBefore(context, env);
  if (why && mode !== "fail") return none;
  if (already && chunkRows(read(done)).every((row) => already.has(chunkId(row.chunk)))) return none;
  const open = openChunks(read(order));
  const proofs = proofFiles(config, [read(done), read(order)], read);
  const walks = latestWalks(proofs);
  const found = doneChunks(context, { skip: already, leftTo: (chunk) => [...leftTo(proofs, chunk, open).keys()] }).flatMap((each) => {
    const { chunk, path, missing } = each;
    const others = leftTo(proofs, chunk, open);
    const left = weigh(each, walks, open);
    const asked = left.open.map((at) => (others.has(at.id) && !at.walk && !at.bad ? { ...at, bad: leftBy(others.get(at.id)) } : at));
    const again = `run npx wf done chunk ${chunk} again, and commit ${path}`;
    return [
      ...(missing.length ? [leftOut(done, { ...each, missing: missing.map((id) => (others.has(id) ? `${id} (${leftBy(others.get(id))})` : id)) })] : []),
      ...(asked.length ? [`${done}: ${chunk} is done, and ${stillOpen(asked, path)}; then ${again}`] : []),
      ...(left.left.length ? [`${done}: ${chunk} is done, and ${path} leaves ${firstFew(left.left)} to a chunk that is not open now; ${again}`] : []),
    ];
  });
  if (!found.length) return none;
  if (why) return { ...none, warnings: [`${done}: whether this branch finished a chunk with an acceptance line nothing shows cannot be told: ${why}`] };
  return mode === "fail" ? { ...none, problems: found } : { ...none, warnings: found };
}

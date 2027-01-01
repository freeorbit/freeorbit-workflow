// doc:check's check of the proof files: each chunk the branch moves to the done list says how every acceptance line of
// its stories was proven, as `wf done chunk` writes it (proof.mjs), so one closed by hand cannot leave it out unseen.
// While the board shows the client a sentence for each, it also warns of one still to write or to read again, and of a
// line left to a chunk the branch closes (features/proof/lib/sentencecheck.mjs). It looks only while an area has a
// test-data spec; the finding is shared with the plain rules, which hold without one (features/proof/lib/gaps.mjs).

import { featuresOn } from "../../config/lib/switches.mjs";
import { doneBefore, doneChunks, firstFew, leftOut } from "../../proof/lib/gaps.mjs";
import { hasSpec, sentencesShown } from "../../proof/lib/rule.mjs";
import { sentenceWarnings } from "../../proof/lib/sentencecheck.mjs";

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
  const { root, config, tracked, files } = context;
  const { done } = config.buildOrder;
  const none = { problems: [], warnings: [] };
  const mode = config.testdata.chunkChecks ?? "fail";
  const present = new Set(tracked);
  // With no test-data spec in the project, plainGaps (features/proof/lib/gaps.mjs) looks instead.
  if (env.WF_CLOSING || mode === "off" || !present.has(done) || !hasSpec(config, (path) => (present.has(path) ? files(path) : ""))) return none;
  const gaps = doneChunks(context, { docs: true }).filter((each) => each.missing.length);
  const shown = sentencesShown(config, featuresOn(config, root));
  if (!gaps.length && !shown) return none;
  const { base, already, why } = doneBefore(context, env);
  if (why) {
    if (!gaps.length) return none;
    return { ...none, warnings: [`${done}: ${firstFew(gaps.map((gap) => gap.chunk))} ${gaps.length === 1 ? "has" : "have"} acceptance lines with no proof, and whether this branch finished ${gaps.length === 1 ? "it" : "them"} cannot be told: ${why}`] };
  }
  const found = gaps.filter((gap) => !already.has(gap.chunk)).map((gap) => leftOut(done, gap, `npx wf proof --chunk ${gap.chunk}`));
  const { blank, rest } = shown ? sentenceWarnings(context, base, already, env, { shown, plain: false }) : { blank: [], rest: [] };
  const sentences = [...blank, ...rest];
  return mode === "warn" ? { ...none, warnings: [...found, ...sentences] } : { problems: found, warnings: sentences };
}

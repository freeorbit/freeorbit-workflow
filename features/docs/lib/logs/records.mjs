// The docs where a try of the real thing may be written up, for `wf testdata sentences` to list and `wf evidence` to read:
// which files they are, whether one is named after a chunk, and a doc's lines with the heading each sits under.

import { matcher } from "../../../config/lib/config.mjs";
import { escapeRe } from "../ids/ids.mjs";
import { laneOf } from "../lanes.mjs";

/** A doc's lines outside its code blocks, each { number, text, heading }, `heading` the one it sits under, or its own. */
export function plainLines(text) {
  const out = [];
  let fenced = false;
  let heading = "";
  text.split(/\r?\n/).forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    else if (!fenced) {
      heading = line.match(/^#{1,6}\s+(\S.*)$/)?.[1].trim() ?? heading;
      out.push({ number: i + 1, text: line, heading });
    }
  });
  return out;
}

const listed = new WeakMap();

/** The project's docs a run may be written up in: every Markdown file but the kit's own logs, the stories, the test data, the design, and history. */
export function recordDocs(context) {
  if (!listed.has(context)) listed.set(context, listRecordDocs(context));
  return listed.get(context);
}

/** recordDocs' work, done once a context: its globs over every file, which each open chunk would ask for again. */
function listRecordDocs({ config, tracked }) {
  const { docs, logs, buildOrder, stories, design } = config;
  const under = (folders) => folders.filter(Boolean).map((folder) => `${folder}/**`);
  // Named here and never taken from docs.notHeld, where a project may list its runbooks. The notes beside the build order stay in.
  const left = matcher(
    [
      ...docs.history, ...stories.files, docs.index, buildOrder.file, buildOrder.done, design.doc,
      logs.openQuestions, logs.questionsResolved, logs.feedback, logs.efficiencyLog, logs.troubleshooting, logs.e2eRuns, logs.ledger, logs.ledgerClosed,
      ...under([docs.workflow, logs.ledgerReviews, logs.ledgerClosedDetails, logs.decisions, logs.decisionsClosed, logs.proof, design.frames, design.review]),
      ...config.areas.filter((area) => area.docs).flatMap((area) => [`${area.docs}/test-data/**`, `${area.docs}/story-changes.md`, ...(design.screens ? [`${area.docs}/${design.screens}`] : [])]),
      ".*/**",
    ].filter(Boolean),
  );
  return tracked.filter((path) => path.endsWith(".md") && !left(path));
}

/**
 * Whether a doc's file name names a chunk, as a function of its path: ch-12-restore.md and ch-12-13-move.md for CH-12, and
 * for its lanes, unless the name is of another of `lanes`, as ch-12-fe-screens.md is; never ch-12b, nor a day such as
 * ch-12-2026-12-31. A bare number, such as 37d, says nothing in a name.
 */
export function namedAfter(chunk, lanes = []) {
  const { base, lane } = laneOf(chunk) ?? { base: String(chunk), lane: "" };
  const others = lane ? lanes.filter((each) => each !== lane).map(escapeRe) : [];
  const [, letters, number] = base.match(/^([A-Z]+-)(.+)$/) ?? [];
  if (!letters) return () => false;
  // Two chunks' doc has both numbers, one after the other; a number of four digits is a year.
  const name = new RegExp(`(?:^|[_-])${escapeRe(letters)}(?:\\d{1,3}[a-z]?-){0,4}${escapeRe(number)}(?![a-z0-9])${others.length ? `(?!-(?:${others.join("|")})(?![a-z0-9]))` : ""}`, "i");
  return (path) => name.test(path.split("/").pop());
}

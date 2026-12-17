// A kit doc's lines that belong to one feature, kept or dropped by the
// project's switches as wf docs sync writes the doc (docs/design/feature-switches.md).
//
//   <!-- wf:feature review -->     a block: the lines up to its closing line
//   <!-- /wf:feature review -->    belong to review
//   <!-- wf:feature !ask -->       a block shown only while ask is off
//   text <!-- wf:feature board -->  one line, such as a table row, that belongs to board
//   text <!-- wf:feature design|app -->  a line either feature needs: kept while any is on
//
// Blocks nest, and markers on one line must all show for it to stay. Sync removes every marker, so a project with every feature on
// gets the text it got before the markers were added. A wf:local slot never
// sits inside a block, since dropping it would drop the project's own part.

import { FEATURE_IDS, featureOf, FEATURES, names } from "../features.mjs";

const BLOCK = /^<!-- (\/?)wf:feature (!?)([a-z0-9|-]+) -->$/;
const INLINE = / ?<!-- wf:feature (!?)([a-z0-9|-]+) -->/g;
const SLOT = /^<!-- \/?wf:local [a-z0-9-]+(?:: [^\n]*)? -->$/;

/** Every feature on, as a project with no switch set and every plugin gets. */
export const ALL_ON = new Set(FEATURE_IDS);

/** The feature that owns a kit doc whole, such as "review" for "code-standards" or "languages/rust", or null. */
export function docOwner(name) {
  return FEATURES.find((feature) => feature.parts.docs.some((entry) => names(entry, name)))?.id ?? null;
}

/** Whether a kit doc is written: one no feature owns always is, and one a feature owns while that feature is on. */
export const docIsOn = (name, on) => {
  const owner = docOwner(name);
  return !owner || on.has(owner);
};

/** Whether a marker's text shows: `a|b` while any of them is on, `!a|b` while all are off. Throws for an ID the kit lacks. */
function shows(ids, not, on) {
  const list = ids.split("|");
  for (const id of list) if (!featureOf(id)) throw new Error(`a wf:feature marker names ${id}, which is no feature; the features are ${FEATURE_IDS.join(", ")}`);
  return list.some((id) => on.has(id)) !== not;
}

/** A kit doc's text with each feature's lines kept or dropped by `on`, and every marker removed. Throws on a marker out of place. */
export function withFeatures(text, on) {
  const out = [];
  const open = [];
  for (const line of text.split("\n")) {
    const block = line.match(BLOCK);
    if (block) {
      const [, close, not, id] = block;
      shows(id, Boolean(not), on);
      if (!close) open.push({ id, not: Boolean(not) });
      else {
        const top = open.pop();
        if (!top || top.id !== id || top.not !== Boolean(not)) throw new Error(`<!-- /wf:feature ${not}${id} --> closes no open block of that name`);
      }
      continue;
    }
    if (open.length && SLOT.test(line)) throw new Error(`a wf:local slot sits inside the wf:feature ${open.at(-1).id} block, so turning it off would drop the project's part`);
    if (!open.every((each) => shows(each.id, each.not, on))) continue;
    let keep = true;
    const plain = line.replace(INLINE, (_, not, id) => {
      if (!shows(id, Boolean(not), on)) keep = false;
      return "";
    });
    if (keep) out.push(plain);
  }
  if (open.length) throw new Error(`<!-- wf:feature ${open.at(-1).not ? "!" : ""}${open.at(-1).id} --> is never closed`);
  return renumbered(out).join("\n");
}

/**
 * Each numbered list counted again from 1, so a step dropped with its feature leaves no gap, as 2, 6, 7 would.
 * A list runs over blank and indented lines, and ends at any other line; a fenced block is left as it is.
 * The kit's lists already count from 1, so a doc with every feature on is unchanged.
 */
function renumbered(lines) {
  let next = 1;
  let fenced = false;
  return lines.map((line) => {
    if (/^(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) return line;
    const item = line.match(/^\d+\. /);
    if (item) return `${next++}. ${line.slice(item[0].length)}`;
    if (line.trim() && !/^\s/.test(line)) next = 1;
    return line;
  });
}

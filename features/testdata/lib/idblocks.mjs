// The runs of rule, gap, and dataset IDs `wf testdata budget` reserves for the test-data designer, who writes its own
// IDs and can reach no counter. A run not used up is kept in .cache/id-blocks.json and given again next time, so a
// second refresh in the same checkout does not skip numbers for nothing.

import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

import { numbersSeen } from "../../docs/lib/ids/seen.mjs";
import { idOf, reserve, want } from "../../docs/lib/ids/reserve.mjs";
import { writeWhole } from "../../../shared/files.mjs";
import { readJson } from "../../../shared/json.mjs";

const KEPT = ".cache/id-blocks.json";
// About what one run writes; fewer than this many left of a kept block, and a new one is reserved.
const SIZE = { R: 20, G: 10, DS: 10 };
const ENOUGH = 0.5;
const KIND = { R: "rule", G: "gap", DS: "dataset" };

const numberOf = (id) => Number(id.slice(id.lastIndexOf("-") + 1));
const whole = (span) => Array.isArray(span) && span.length === 2 && span.every((n) => Number.isInteger(n) && n > 0);

/** The numbers in sight, or null when they cannot be read, and a kept run then cannot be trusted. */
function inSight(root, config, wants) {
  try {
    return numbersSeen(root, config, wants);
  } catch {
    return null;
  }
}

/**
 * The IDs the designer may use in one area: `block`, a reserved run of each kind, as "R-GM-13 to R-GM-32", and `next`,
 * the next one in sight of each kind that has none reserved. `next` given is budget()'s own next ID of each. A run is
 * given again until its IDs are in the spec, so one area has one designer at a time in a checkout.
 */
export function idBlocks(root, config, prefix, next) {
  const file = join(root, KEPT);
  const kept = readJson(file, {}) ?? {};
  const letters = Object.keys(SIZE);
  const wants = letters.map((letter) => want(KIND[letter], `${letter}-${prefix}`, { count: SIZE[letter], next: numberOf(next[letter]) }));
  const seen = wants.some(({ series }) => whole(kept[series])) ? inSight(root, config, wants) : null;
  const spans = new Map();
  for (const { series, count } of seen ? wants : []) {
    const span = kept[series];
    if (!whole(span)) continue;
    const used = Math.max(span[0] - 1, ...[...seen.get(series)].filter((n) => n >= span[0] && n <= span[1]));
    if (span[1] - used >= count * ENOUGH) spans.set(series, [used + 1, span[1]]);
  }
  const short = wants.filter(({ series }) => !spans.has(series));
  const loose = new Map();
  if (short.length) {
    const { ids, reserved, note } = reserve(root, config, short);
    if (note) console.error(note);
    short.forEach(({ series }, i) => (reserved ? spans.set(series, [numberOf(ids[i][0]), numberOf(ids[i].at(-1))]) : loose.set(series, ids[i][0])));
    if (reserved) {
      mkdirSync(dirname(file), { recursive: true });
      writeWhole(file, `${JSON.stringify({ ...kept, ...Object.fromEntries(spans) }, null, 2)}\n`);
    }
  }
  const of = (map, shown) => Object.fromEntries(wants.flatMap((each, i) => (map.has(each.series) ? [[letters[i], shown(each, map.get(each.series))]] : [])));
  return { block: of(spans, (each, [from, to]) => `${idOf(each, from)} to ${idOf(each, to)}`), next: of(loose, (_, id) => id) };
}

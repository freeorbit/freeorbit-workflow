// `wf id next <kind> [area] [--count <n>]`: reserve the next ID of a kind a person or an agent writes by hand, such as a
// story, a chunk, or a plan step, and print it. `wf decision add`, `wf question add`, `wf ledger add`, and
// `wf testdata budget` reserve their own.

import { chunkRows, readBuildOrder } from "../shape.mjs";
import { decisionFiles } from "../logs/decisions.mjs";
import { reserve, want } from "./reserve.mjs";

const MOST = 100;

/** An area's prefix from its id or the prefix itself. */
function areaPrefix(config, name) {
  const area = config.areas.find((each) => each.prefix && (each.id === name || each.prefix === name));
  if (!area) throw new Error(`no area ${name ?? ""} with a prefix; one of ${config.areas.filter((each) => each.prefix).map((each) => each.id).join(", ") || "none yet"}`);
  return area.prefix;
}

/** The letters this project's chunks carry, from the last row of its build order: CH, or "" for a bare 37n. */
function chunkSeries(root, config) {
  const { buildOrder, done } = readBuildOrder(root, config);
  const last = [...chunkRows(done ?? ""), ...chunkRows(buildOrder ?? "")].map((row) => /^(?:([A-Z]+)-)?\d/.exec(row.chunk)).filter(Boolean).at(-1);
  return last ? last[1] ?? "" : "CH";
}

/** Each kind's series, from the word after it. */
const KINDS = {
  story: (root, config, name) => areaPrefix(config, name),
  work: (root, config, name) => `W-${areaPrefix(config, name)}`,
  rule: (root, config, name) => `R-${areaPrefix(config, name)}`,
  gap: (root, config, name) => `G-${areaPrefix(config, name)}`,
  dataset: (root, config, name) => `DS-${areaPrefix(config, name)}`,
  chunk: chunkSeries,
  question: () => "Q",
  decision(root, config, name) {
    const files = decisionFiles(config);
    const file = files.find((each) => each.id === name || each.prefix === name);
    if (!file) throw new Error(`no decisions file ${name ?? ""}; one of ${files.map((each) => each.id).join(", ")}`);
    return `D-${file.prefix}`;
  },
  finding(root, config, name) {
    if (!/^[A-Z][A-Z0-9]*$/.test(name ?? "")) throw new Error("a finding's prefix is capital letters, such as SEC");
    return name;
  },
};
const ALONE = new Set(["chunk", "question"]);

const USAGE = [
  "Usage: wf id next <kind> [area] [--count <n>]   reserve the next ID, so no other branch takes it",
  "       story | work | rule | gap | dataset <area>, decision <file>, finding <prefix>, chunk, question",
].join("\n");

/** `wf id next`: the IDs reserved, one a line; 2 for words it does not take. */
export function runNext(root, config, args) {
  const at = args.indexOf("--count");
  const count = at === -1 ? 1 : Number(args[at + 1]);
  const [kind, name, ...more] = at === -1 ? args : args.filter((_, i) => i !== at && i !== at + 1);
  if (!Object.hasOwn(KINDS, kind ?? "") || more.length || (name !== undefined) === ALONE.has(kind) || !Number.isInteger(count) || count < 1 || count > MOST) {
    console.log(USAGE);
    return 2;
  }
  const { ids, reserved, note } = reserve(root, config, [want(kind, KINDS[kind](root, config, name), { count })]);
  if (note || !reserved) console.error(note || "Not reserved, with no origin or ids.shared off: write it down before you ask for the next, or you get it again.");
  for (const id of ids[0]) console.log(id);
  return 0;
}

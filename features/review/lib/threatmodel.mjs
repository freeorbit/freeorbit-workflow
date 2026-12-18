// Whether a project past Step 3 has drafted its threat model and its hot-paths doc, the two docs the code review
// reads: doc:check's line for each still missing or still the kit's empty template.

import { pastStep3, stillTemplate } from "../../docs/lib/check.mjs";
import { areaRows } from "../../docs/lib/shape.mjs";

/**
 * Once an area's Architecture is done, the review needs a threat model that is
 * no longer the kit's empty template, and a hot-paths doc the same when
 * review.hotPaths names one. A project that sets no hot-paths doc is not asked
 * for one: its performance pass walks the PERF rules alone.
 */
export function threatModelProblems({ config, files, tracked }) {
  const present = new Set(tracked);
  const has = (path) => present.has(path);
  const { file, stepWords } = config.buildOrder;
  if (!has(file)) return [];
  const rows = areaRows(files(file));
  if (rows.length && rows.every((row) => !("Architecture" in row.steps))) return [`${file}: its Areas table has no Architecture column, so the threat model cannot be checked`];
  const past = rows.find((row) => pastStep3(row, stepWords));
  if (!past) return [];
  const why = `${past.area} is past Step 3`;
  const drafted = (doc, setting, what, template) => {
    if (!has(doc)) return [`${doc}: ${why}, and the ${what} ${setting} names is missing`];
    if (stillTemplate(files(doc), template)) return [`${doc}: ${why}, and it is still the kit's empty template; draft it and have the owner review it`];
    return [];
  };
  const model = config.review.threatModel;
  const out = model ? drafted(model, "review.threatModel", "threat model", "threat-model") : [`.workflow/config.json: ${why}, and review.threatModel is not set; draft one from the kit's features/review/templates/threat-model.md`];
  if (config.review.hotPaths) out.push(...drafted(config.review.hotPaths, "review.hotPaths", "hot-paths doc", "hot-paths"));
  return out;
}

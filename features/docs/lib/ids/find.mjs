// `wf id <ID> [--all]`: where an ID is defined, and every place that cites
// it, across the docs, the logs, the spec, and the code. The kind comes from
// the one table of ID patterns (ids.mjs, beside this file), so a lookup never guesses a
// pattern: R-GM-1 is never found inside R-GM-12.

import { matcher } from "../../../../lib/config/config.mjs";
import { readStories } from "../stories.mjs";
import { TEXT, escapeRe as escape, idKinds, kindOf, phaseOf, prefixesOf, within } from "./ids.mjs";
import { readPlanDocs } from "../plan.mjs";

/** Where a citing path sits: the test-data spec, the logs, other docs, tests, or code. */
export function citationPlace(path) {
  if (/\/test-data\//.test(path) && path.endsWith(".md")) return "spec";
  if (/^docs\/log\//.test(path)) return "logs";
  if (path.endsWith(".md")) return "docs";
  if (/(^|\/)tests?\//.test(path) || /\.test\.[a-z]+$/.test(path) || /_tests?\.rs$/.test(path)) return "tests";
  return "code";
}

/**
 * One ID's kind, definitions, and citations: `{ id, kind, means, defined:
 * [{ path, line, text }], cited: [{ path, line, text, place }] }`. A name (a
 * fixture, a state, an input) is also found written with underscores, as code
 * names it.
 */
export function findId({ config, tracked, files }, id) {
  const kind = kindOf(id, config);
  const info = idKinds(config).find((each) => each.kind === kind);
  const forms = kind === "name" ? [...new Set([id, id.replace(/-/g, "_")])] : [id];
  const finds = forms.map(within);
  // A definition: the first cell of a table row, a heading, or a ledger link.
  const define = new RegExp(`^(\\|\\s*\`?\\[?${escape(id)}\`?\\]?(\\([^)]*\\))?\\s*\\||#{2,4}\\s+\\[?${escape(id)}\\b)`);
  const defined = [];
  const cited = [];
  // An acceptance line is defined by its place in its story, not by a row that names it.
  if (kind === "acceptance") {
    for (const path of tracked.filter(matcher(config.stories.files))) {
      for (const story of readStories(files(path), prefixesOf(config), path)) {
        const line = story.acceptance.find((each) => each.id === id);
        if (line) defined.push({ path, line: story.line, text: `${story.id}. ${story.title}: ${line.text}` });
      }
    }
  }
  // A phase of a plan is defined by its heading, W-GM-P2 by "## Phase 2." in the GM area's plan doc, and W-GM-AWS-P2 in its plan listed as aws.
  const phase = kind === "work" ? phaseOf(id) : null;
  if (phase) {
    const plan = readPlanDocs({ config, tracked, files }).plans.find((each) => each.area.prefix === phase.prefix && each.key === phase.key);
    const found = plan?.read.phases.find((each) => each.number === phase.number);
    if (found) defined.push({ path: plan.path, line: found.line, text: `## ${found.title}` });
  }
  for (const path of tracked.filter((p) => TEXT.test(p))) {
    const text = files(path);
    if (!text || !forms.some((form) => text.includes(form))) continue;
    text.split("\n").forEach((line, i) => {
      if (!finds.some((re) => re.test(line))) return;
      const at = { path, line: i + 1, text: line.trim() };
      // A name is defined in the test-data spec only; a design doc that lists it cites it. A ref is defined by a chunk's row.
      const refRow = kind === "ref" && [config.buildOrder.file, config.buildOrder.done].includes(path) && /^\|\s*CH-/i.test(line);
      if (refRow || (kind !== "ref" && path.endsWith(".md") && define.test(line) && (kind !== "name" || /\/test-data\//.test(path)))) defined.push(at);
      else cited.push({ ...at, place: citationPlace(path) });
    });
  }
  return { id, kind, means: info?.means ?? (kind === "name" ? "A fixture, a journey state, or an input, by its name" : kind?.startsWith("old ") ? "An ID from before areas qualified them; npx wf testdata rename-ids qualifies it" : "Not an ID the workflow makes"), defined, cited };
}

/** The lookup as lines to print. */
export function idLines(found, { all = false } = {}) {
  // A line from a file may hold terminal escapes; shown as � they cannot rewrite what is printed.
  const cut = (raw) => {
    const s = raw.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "\ufffd");
    return s.length > 150 ? `${s.slice(0, 149)}…` : s;
  };
  const lines = [`${found.id}: ${found.kind ?? "unknown"}. ${found.means}.`];
  if (!found.defined.length) lines.push("Defined nowhere in the tracked docs.");
  else {
    if (found.defined.length > 1) lines.push(`Defined ${found.defined.length} times: an ID is defined once, so one of these is a duplicate.`);
    for (const d of found.defined) lines.push(`Defined at ${d.path}:${d.line}`, `  ${cut(d.text)}`);
  }
  const by = {};
  for (const c of found.cited) by[c.place] = (by[c.place] ?? 0) + 1;
  lines.push(found.cited.length ? `Cited ${found.cited.length} ${found.cited.length === 1 ? "time" : "times"}: ${Object.entries(by).map(([k, n]) => `${k} ${n}`).join(", ")}` : "Cited nowhere.");
  for (const c of all ? found.cited : found.cited.slice(0, 15)) lines.push(`  ${c.path}:${c.line}  ${cut(c.text)}`);
  if (!all && found.cited.length > 15) lines.push("  … --all lists every one.");
  return lines;
}

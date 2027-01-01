// What the agent recommends on an open settings page, `wf ask more settings
// <row> --recommend`, checked before the person sees it: each a real setting, a
// value it can hold, and a reason. One the page does not hold, such as the list
// of checks, is shown whole, before and after. The page offers each with Use
// it, and never takes one by itself.

import { isDeepStrictEqual } from "node:util";

import { MORE_LIMITS } from "../../ask/lib/life/more.mjs";
import { RULES } from "../../ask/lib/rules.mjs";
import { configFrom } from "../../setup/lib/init.mjs";
import { initAnswers } from "../../setup/lib/setuppage.mjs";
import { landingBranch } from "../../setup/lib/survey.mjs";
import { lineDiff } from "../../../shared/linediff.mjs";
import { git } from "../../../shared/process.mjs";
import { care } from "./care.mjs";
import { CHOICES, isObject, projectGiven, resolveConfig } from "./config.mjs";
import { DEFAULTS } from "./defaults.mjs";
import { ENTRIES, toRows } from "./entries.mjs";
import { asHeld, extraField, parted, rowOwning, shown, stored, wholeField } from "./settingspage.mjs";
import { enabledPlugins } from "./switches.mjs";
import { fits, MAPS, shapeWords } from "./types.mjs";
import { at, placeOf, planEdits } from "./write.mjs";

/** The most lines of a change the page shows, all of them; one longer is no change to read there. */
const DIFF_LINES = 400;
/** What a value is as lines, without the commas between, so an entry added after another does not make that one look changed. */
const asLines = (value) => `${JSON.stringify(value, null, 2).replace(/,$/gm, "")}\n`;
/** A list as its entries, a line each. */
const entries = (value) => [value === "" ? [] : value].flat().map((one) => `${one}\n`).join("");
/** Whether a setting's control can hold a value: not none where empty means the default, a list with a comma in an entry, or a text or a list too long for it. */
const holds = (f, value) => !(!f.none && !f.nullable && RULES.sameValue(value, "") && !RULES.sameValue(f.normal, "")) && !(f.kind === "list" && [value].flat().some((one) => typeof one === "string" && parted(one))) && !((f.kind === "text" ? typeof value === "string" : f.kind === "list" && Array.isArray(value) && value.every((one) => typeof one === "string")) && RULES.settingProblem(f, value));
/** A setting the page has no control for, with what it is now and what is proposed, and every line between them. */
function proposed(path, keys, value, config) {
  const field = wholeField(path, keys, config);
  // Each proposal keeps what it was made against, so a config changed since is told from the one the person was shown.
  return { ...field, care: care(path), offers: [{ value, was: field.value, diff: lineDiff(asLines(field.value), asLines(value)) }] };
}

/** A config's value at a dotted path. */
const own = (config, path) => path.split(".").reduce((node, key) => node?.[key], config);

/** What a set-up writes for the page as it stands with nothing more picked, so a suggestion there is shown against that, not the kit's defaults. */
const setupGiven = (root, spec) => configFrom(initAnswers(spec, {}, "", landingBranch((args) => git(root, args, { quiet: true }))).answers);
/** Whether one path holds the other, or is it. */
const overlap = (one, two) => one.slice(0, two.length).every((key, i) => key === two[i]);

/**
 * What the agent recommends, `wanted`, each { setting, value, why }, held to the page and the config, as { recommend,
 * problems, warnings }: `recommend` as the page takes it, `problems` what stops the whole reply, and `warnings` what the
 * config would refuse of one on its own, which others with it may mend. A value is given as the config holds it.
 */
export function suggestions(root, spec, wanted) {
  const problems = [];
  const warnings = [];
  const recommend = [];
  if (spec.template !== "settings") return { recommend, problems: [`${spec.id} is no settings page, so it takes no recommendation`], warnings };
  const given = spec.setup ? setupGiven(root, spec) : projectGiven(root);
  const config = resolveConfig(given);
  const plugins = enabledPlugins(root);
  // A set-up has no row for what is settled later, so one suggested there goes with the project.
  const rowFor = (path) => { const id = rowOwning(path); return spec.questions.some((q) => q.id === id) ? id : "project"; };
  for (const [i, each] of wanted.entries()) {
    const path = String(each?.setting ?? "");
    // The value as the config would hold it, for what it would refuse of it.
    let written = each?.value;
    const say = (text) => problems.push(`recommendation ${i + 1}${path ? ` (${path})` : ""}: ${text}`);
    const why = String(each?.why ?? "").replace(/\s+/g, " ").trim();
    const extra = Object.keys(each ?? {}).filter((key) => !["setting", "value", "why"].includes(key));
    if (extra.length) say(`it holds setting, value, and why, not ${extra.join(", ")}`);
    if (!path || each.value === undefined) { say("it names a setting and its value"); continue; }
    if (!why) say("it says why, from what the project or the person shows");
    if (why.length > MORE_LIMITS.why) say(`its why is at most ${MORE_LIMITS.why} characters`);
    const q = spec.questions.find((row) => row.switch?.id === path);
    if (q) {
      const word = { true: "on", false: "off" }[String(each.value)] ?? each.value;
      if (word !== "on" && word !== "off") say("a feature is recommended on or off");
      else recommend.push({ row: q.id, id: path, value: word, why, care: word === "on" ? care(path) : care(path, word, q.switch.on ? "on" : "off") });
      continue;
    }
    const row = spec.questions.find((one) => one.fields.some((f) => f.id === path && f.kind !== "whole"));
    let f = row?.fields.find((one) => one.id === path);
    let added = null;
    // One of the less common that its control cannot hold is shown whole in its place.
    if (f?.extra && (!holds(f, each.value) || recommend.some((one) => one.id === path && one.field?.kind === "whole"))) f = null;
    if (!f) {
      // One the page does not show comes with its own control, where one can hold what is suggested.
      const { keys, problem } = placeOf(path, given);
      if (problem) { say(problem); continue; }
      // One suggested whole before stays so, for each proposal to be one to pick.
      const whole = [...spec.questions.flatMap((one) => one.fields), ...recommend.flatMap((one) => one.field ?? [])].some((one) => one.id === path && one.kind === "whole" && one.offers.length);
      const control = whole || isObject(at(DEFAULTS, keys)) ? null : extraField(path, keys, config);
      if (control && control.kind !== "whole" && holds(control, each.value)) f = added = control;
    }
    // A list of entries is suggested as the config holds it, and shown as its entries, with the lines between.
    /** Whether a map and an entry of it are both suggested, which would write over each other: said, when they are. */
    const clashing = (id, keys) => {
      const other = [...spec.questions.flatMap((one) => one.fields), ...recommend.flatMap((one) => one.field ?? { id: one.id, recommended: true })].filter((one) => one.recommended || one.offers?.length).find((one) => one.id !== id && overlap(...[one.keys ?? one.id.split("."), keys].sort((x, y) => y.length - x.length)));
      if (other) say(`${other.id} is suggested already, and one of the two holds the other: suggest only that one`);
      return Boolean(other);
    };
    const listed = f?.kind === "rows" && Object.hasOwn(ENTRIES, path);
    if (listed) {
      const { shape } = placeOf(path, given);
      if (clashing(path, path.split("."))) continue;
      if (shape !== "any" && !fits(each.value, shape)) { say(`it is ${shapeWords(shape)}`); continue; }
      const value = toRows(path, each.value, config);
      const before = own(config, path) ?? null;
      const diff = lineDiff(asLines(before), asLines(each.value));
      const wrong = value === null ? "its entries are not of the fields the page has for them" : RULES.settingProblem(RULES.fieldNow(spec.questions, {}, f), value);
      if (wrong) say(`${JSON.stringify(each.value).slice(0, 200)} is no value for it: ${wrong}`);
      else if (diff.length > DIFF_LINES) say(`its change is over ${DIFF_LINES} lines, too long to read on the page; show it in the chat and change it with npx wf config set`);
      else if (isDeepStrictEqual(before, each.value)) say("it is that already");
      else {
        // What it is now, where the config moved on since the page was built, so a pick is held to that.
        const now = toRows(path, before, config);
        recommend.push({ row: row.id, id: path, value, why, care: care(path), diff, ...(RULES.sameJson(now, f.value) ? {} : { now }) });
      }
      written = each.value;
    } else if (f) {
      let value = shown(f.kind, each.value);
      const wrong = f.kind === "list" && Array.isArray(value) && value.some((one) => typeof one === "string" && parted(one)) ? "an entry is empty, or holds a line break or a space at its end; change it with npx wf config set" : f.kind === "rows" ? "the person fills in this list" : !f.none && !f.nullable && RULES.sameValue(value, "") && !RULES.sameValue(f.normal, "") ? "it recommends a value, not none; the page reads an empty field as the default, so set it with npx wf config set" : RULES.settingProblem(f, value);
      if (wrong) say(`${JSON.stringify(each.value)} is no value for it: ${wrong}${f.options.length ? ` It takes ${f.options.map((o) => o.id).join(", ")}.` : ""}`);
      else {
        // Several picked have no order: they stand as the page ticks them, or as the config has them when they are the same.
        if (f.kind === "many" && Array.isArray(value)) value = value.length === f.value?.length && value.every((id) => f.value.includes(id)) ? f.value : f.options.map((o) => o.id).filter((id) => value.includes(id));
        if (added && RULES.sameValue(value, f.value)) { say("it is that already"); continue; }
        recommend.push({ row: row?.id ?? rowFor(path), id: path, value, why, care: care(path, value, f.value), ...(["list", "numbers"].includes(f.kind) ? { diff: lineDiff(entries(f.value), entries(value)) } : {}), ...(added ? { field: added } : {}) });
        written = stored(path, value);
      }
    } else {
      const { keys, shape, problem } = placeOf(path, given);
      if (problem) { say(problem); continue; }
      if (isObject(at(DEFAULTS, keys)) && !Object.hasOwn(MAPS, path)) { say(`it is a group: name the settings in it, such as ${path}.${Object.keys(at(DEFAULTS, keys))[0]}`); continue; }
      if (shape !== "any" && !fits(each.value, shape)) { say(`it is ${shapeWords(shape)}`); continue; }
      const words = CHOICES[path];
      const odd = words ? [each.value].flat().filter((one) => one != null && !Object.hasOwn(words, one)) : [];
      if (odd.length) { say(`${JSON.stringify(odd[0])} is no value for it. It takes ${Object.keys(words).join(", ")}`); continue; }
      if (clashing(path, keys)) continue;
      const value = asHeld(keys, each.value);
      const field = proposed(path, keys, value, config);
      if (field.offers[0].diff.length > DIFF_LINES) say(`its change is over ${DIFF_LINES} lines, too long to read on the page; show it in the chat and change it with npx wf config set`);
      else if (isDeepStrictEqual(field.value, value)) say("it is that already");
      else recommend.push({ row: rowFor(path), id: path, value, why, field });
    }
    // A project not set up yet has no config to hold it to; init checks its answers whole.
    if (!spec.setup && !problems.length) for (const refused of planEdits(root, [{ path, value: written }], plugins).problems) warnings.push(`${path}, on its own, would be refused: ${refused}`);
  }
  const rows = new Set(spec.questions.map(({ id }) => id));
  for (const each of recommend) if (!rows.has(each.row)) problems.push(`${each.id}: the page has no row ${each.row} to show it in`);
  return { recommend, problems, warnings };
}

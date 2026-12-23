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
import { CHOICES, isObject, projectGiven, resolveConfig } from "./config.mjs";
import { DEFAULTS } from "./defaults.mjs";
import { DESCRIPTIONS } from "./descriptions.mjs";
import { asHeld, parted, rowOwning, shown, stored } from "./settingspage.mjs";
import { enabledPlugins } from "./switches.mjs";
import { fits, MAPS, shapeWords } from "./types.mjs";
import { at, placeOf, planEdits } from "./write.mjs";

/** The settings that hold a command, or name a program, a script, or a module, that the kit runs on the person's computer or in CI: features/config/test/suggest.test.mjs holds the list to every setting's description. */
const RUNS = ["check.steps", "tracks.check", "tracks.fullCheck", "lanes.contract", "release.commands", "testdata.commands", "review.scans", "app.build", "app.binary", "app.vite", "app.hooks", "app.web.servers", "app.try", "release.workflows", "github.check", "screens.build", "screens.scenarios", "screens.scope", "design.browser", "hooks.chain", "e2e.evals", "extensions"];
/** What else is read before it is taken: what loosens a protection, deletes files, or sends the project's pages elsewhere. */
const CARE = [
  [RUNS, "This runs on your computer or on GitHub."],
  [["hooks.blindness", "app.web.sandbox", "review.webDomains", "e2e.reads", "testdata.reads"], "This changes what keeps an agent, or the browser it drives, contained."],
  [["github.adminBypass", "branches.protected"], "This changes what protects your branches."],
  [["disk.leftovers", "disk.incremental", "disk.stale"], "The disk check deletes what this names."],
  [["ask.keep", "logs.ledgerKeep", "logs.ledgerKeepFor"], "This decides what a clean-up deletes."],
  [["teamServer.url"], "Your pages are sent to this address."],
  [["features.team"], "Your pages are sent to the team server."],
  [["features.board", "board.boardId", "board.show", "board.proof", "board.workItems"], "This decides what is sent to the client's board."],
  [["teamServer.tokenEnv", "board.tokenEnv"], "What this variable holds is sent as the token."],
];
/** The checks work goes through, each value from the least to the most: going down is read first, going up is not. */
const CHECKS = { "review.gates.pr": ["off", "light", "deep"], "review.gates.commit": ["off", "light", "deep"], "review.gates.chunk": ["choose", "light", "deep"], "testdata.chunkChecks": ["off", "warn", "fail"], "features.review": ["off", "on"], "features.testdata": ["off", "on"], "github.checkWorkflow": ["false", "true"] };
/** What the page says of a setting to read before it is taken, "" for most; with the value suggested and the one now, of a check made less too. */
export const care = (path, value = null, now = null) => {
  const order = CHECKS[path];
  const said = CARE.find(([list]) => list.some((each) => path === each || path.startsWith(`${each}.`)))?.[1] ?? (order && order.indexOf(String(value)) < order.indexOf(String(now)) ? "Less is checked with this than now." : "");
  return said ? `${said} Read it before you take it.` : "";
};

/** The most lines of a change the page shows, all of them; one longer is no change to read there. */
const DIFF_LINES = 400;
/** The start of a setting's description, for a line of the page. */
const short = (text = "") => (text.length <= 160 ? text : `${text.slice(0, 157).replace(/\s+\S*$/, "")}...`);

/** A path as words, for a setting with no label of its own: "Check steps" from check.steps. */
const words = (path) => {
  const text = path.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[._]/g, " ").toLowerCase();
  return `${text[0].toUpperCase()}${text.slice(1)}`;
};

/** A setting the page has no control for, as a field that holds what it is now and what is proposed, with every line between them. */
function wholeField(path, keys, value, config) {
  const now = at(config, keys) ?? null;
  const text = (each) => `${JSON.stringify(each, null, 2)}\n`;
  return {
    id: path, keys, label: words(path), help: short(DESCRIPTIONS[path] ?? DESCRIPTIONS[keys[0]]), kind: "whole", options: [], placeholder: "", unit: "", min: null, max: null, must: false, needs: null, start: null,
    value: now, normal: at(DEFAULTS, keys) ?? null, care: care(path),
    // Each proposal keeps what it was made against, so a config changed since is told from the one the person was shown.
    offers: [{ value, was: now, diff: lineDiff(text(now), text(value)) }],
  };
}

/** What a set-up writes for the page as it stands with nothing more picked, so a suggestion there is shown against that, not the kit's defaults. */
const setupGiven = (root, spec) => configFrom(initAnswers(spec, RULES.startAnswers(spec.questions), "", landingBranch((args) => git(root, args, { quiet: true }))).answers);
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
  const given = spec.steps ? setupGiven(root, spec) : projectGiven(root);
  const config = resolveConfig(given);
  const plugins = enabledPlugins(root);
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
    const f = row?.fields.find((one) => one.id === path);
    if (f) {
      let value = shown(f.kind, each.value);
      const wrong = f.kind === "list" && Array.isArray(value) && value.some((one) => typeof one === "string" && parted(one)) ? "an entry holds a comma, or a space at its end, which the page's field would part; change it with npx wf config set" : f.kind === "rows" ? "the person fills in this list" : RULES.sameValue(value, "") && !RULES.sameValue(f.normal, "") ? "it recommends a value, not none; empty puts it back to its default, with npx wf config unset" : RULES.settingProblem(f, value);
      if (wrong) say(`${JSON.stringify(each.value)} is no value for it: ${wrong}${f.options.length ? ` It takes ${f.options.map((o) => o.id).join(", ")}.` : ""}`);
      else {
        // Several picked have no order: they stand as the page ticks them, or as the config has them when they are the same.
        if (f.kind === "many") value = value.length === f.value.length && value.every((id) => f.value.includes(id)) ? f.value : f.options.map((o) => o.id).filter((id) => value.includes(id));
        recommend.push({ row: row.id, id: path, value, why, care: care(path, value, f.value) });
        written = stored(path, value);
      }
    } else if (spec.steps && ["team", "github.adminBypass"].includes(path)) say("it follows from the people on the page: suggest there who is missing");
    else {
      const { keys, shape, problem } = placeOf(path, given);
      if (problem) { say(problem); continue; }
      if (isObject(at(DEFAULTS, keys)) && !Object.hasOwn(MAPS, path)) { say(`it is a group: name the settings in it, such as ${path}.${Object.keys(at(DEFAULTS, keys))[0]}`); continue; }
      if (shape !== "any" && !fits(each.value, shape)) { say(`it is ${shapeWords(shape)}`); continue; }
      const words = CHOICES[path];
      const odd = words ? [each.value].flat().filter((one) => one != null && !Object.hasOwn(words, one)) : [];
      if (odd.length) { say(`${JSON.stringify(odd[0])} is no value for it. It takes ${Object.keys(words).join(", ")}`); continue; }
      // A map and an entry of it, both picked, would write over each other.
      const other = [...spec.questions.flatMap((row) => row.fields), ...recommend.flatMap((one) => one.field ?? [])].find((one) => one.id !== path && overlap(...[one.keys ?? one.id.split("."), keys].sort((x, y) => y.length - x.length)));
      if (other) { say(`${other.id} is on the page already, and one of the two holds the other: suggest only that one`); continue; }
      const value = asHeld(keys, each.value);
      const field = wholeField(path, keys, value, config);
      if (field.offers[0].diff.length > DIFF_LINES) say(`its change is over ${DIFF_LINES} lines, too long to read on the page; show it in the chat and change it with npx wf config set`);
      else if (isDeepStrictEqual(field.value, value)) say("it is that already");
      else recommend.push({ row: rowOwning(path), id: path, value, why, field });
    }
    // A project not set up yet has no config to hold it to; init checks its answers whole.
    if (!spec.steps && !problems.length) for (const refused of planEdits(root, [{ path, value: written }], plugins).problems) warnings.push(`${path}, on its own, would be refused: ${refused}`);
  }
  const rows = new Set(spec.questions.map(({ id }) => id));
  for (const each of recommend) if (!rows.has(each.row)) problems.push(`${each.id}: the page has no row ${each.row} to show it in`);
  return { recommend, problems, warnings };
}

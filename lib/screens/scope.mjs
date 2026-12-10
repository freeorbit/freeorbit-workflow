// Which screens are due on this checkout: the project's screens.scope
// module asked at each mark, the record read as marks, the lists, and
// `wf screens scope`, which prints them. The rules are due.mjs; the times,
// times.mjs.

import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { areasOf, inAreas, readAccepted, runContext, screensHere } from "./context.mjs";
import { dueLists, leftByLight, lostExtras, LOST_WHY, narrows, NEVER_WHY, sharedSplit, untilAccepted } from "./due.mjs";
import { parseReach } from "./list.mjs";
import { fromV1, readState } from "./state.mjs";
import { minutesFor, paceOf, paceWords, readTimes } from "./times.mjs";

/** Screens scope names for each reason they wait; the rest are a count. */
const NAMES_SHOWN = 30;
/** Said when a targeted list is asked of a project whose module gives none. */
export const NO_TARGETED = "the project's screens.scope module gives no targeted list, so there is no targeted run: run --deep, or have lists() give `targeted` and `untraced` (docs/design/screen-runs.md in the kit)";

/**
 * The project's screens.scope module. Its lists({ root, config, state, screens })
 * gives { light, deep }, maps of each screen's name to the changed files that
 * put it there: light since state.last, deep since state.deep. The kit asks it
 * once for each commit the marks name, with last and deep both that commit;
 * a commit reaches it only as a commit id, and the module passes it to git
 * after --end-of-options.
 *
 * It may also give `targeted`, a map like `deep` of the screens on its deep
 * list that the changed part of a shared file reaches, and `untraced`, the
 * changed files it could not narrow (dueLists in due.mjs). A module that
 * gives neither has no targeted run. The design is docs/design/screen-runs.md.
 *
 * `trace` tells it whether the kit will read those two: true for a targeted
 * run, a sample run, `scope`, and the choice page, false for a light or deep run and an
 * accept, so a module need not trace a change nobody asked about.
 */
async function scopeModule(ctx) {
  if (!ctx.config.screens.scope) throw new Error("screens.scope is not set: the project module whose lists() gives the light and deep lists");
  return import(pathToFileURL(join(ctx.root, ctx.config.screens.scope)).href);
}

/**
 * The record as marks. One from before version 2 is turned into them here,
 * with the deep list it gave, and is written so on the next accept.
 */
export async function currentState(ctx) {
  const state = readState(ctx.state, `origin/${ctx.config.design.base}`, ctx.root);
  if (state.version === 2) return state;
  const screens = screensHere(ctx);
  // With no screens.scope nothing was ever listed, so every screen keeps the last mark.
  const old = ctx.config.screens.scope ? await (await scopeModule(ctx)).lists({ root: ctx.root, config: ctx.config, state, screens }) : { light: new Map(), deep: new Map() };
  // A module's deep list may leave out its light one; a screen on either keeps the older, deep mark.
  return fromV1(state, new Map([...old.light, ...old.deep]), screens.map((screen) => screen.name), readAccepted(ctx));
}

/** The project's lists since one commit, asked once each, for dueLists; with `trace`, its targeted list too. */
export function listsFrom(ctx, state, trace = false) {
  const asked = new Map();
  const screens = screensHere(ctx);
  return async (at) => {
    if (!asked.has(at)) {
      const scope = await scopeModule(ctx);
      asked.set(at, scope.lists({ root: ctx.root, config: ctx.config, state: { last: at, deep: at, lightRuns: [], open: {}, deferred: state.deferred }, screens, trace }));
    }
    return asked.get(at);
  };
}

/** The lists for the pictures `shots` takes, and the record they come from; the targeted list only with `trace`, else null. */
export async function currentLists(ctx, shots = ["wide-default"], { trace = false } = {}) {
  const record = await currentState(ctx);
  const screens = screensHere(ctx);
  const names = screens.map((screen) => screen.name);
  // The record's pending list is every branch's: here, a screen is held only if this checkout can shoot it and so clear it.
  const reached = new Set(screens.filter((screen) => parseReach(screen.reach)).map((screen) => screen.name));
  const state = { ...record, pending: record.pending?.filter((name) => reached.has(name)) };
  const unaccepted = untilAccepted(screens, state, readAccepted(ctx), shots);
  return { state, names, unaccepted, ...(await dueLists(names, state, shots, listsFrom(ctx, state, trace), `origin/${ctx.config.design.base}`, unaccepted)) };
}

/**
 * The lists, how many of the deep list a light run leaves, how many of those only wait for an accept, which
 * shared files reach them (`split`), how many screens were never accepted or lost their mark, the record, and
 * about how long each run takes at one picture a screen, with the `pace` that says how it was reckoned; for wf choose.
 * `targeted` is the targeted list, or null when the project's module gives none, `untraced` the files it could not narrow,
 * and `names` every screen of the project.
 */
export async function scopeFacts(root, config) {
  const { state, names, light, deep, targeted, untraced, unaccepted } = await currentLists(runContext(root, config), undefined, { trace: true });
  const pace = paceOf(readTimes(root));
  return { state, names, light, deep, targeted, untraced, deepOnly: deep.size - light.size, ...leftByLight(light, deep), split: sharedSplit(light, deep, names.length), unaccepted: unaccepted.size, lostExtra: lostExtras(names, state), pace, minutes: { light: minutesFor(light.size, pace), deep: minutesFor(deep.size, pace), targeted: minutesFor(targeted?.size ?? 0, pace) } };
}

/** The lists and about how long each takes, or one list's names. */
export async function scope(ctx, args) {
  const { state, names, light: allLight, deep: allDeep, targeted: allTargeted, untraced, marks, unaccepted: allUnaccepted } = await currentLists(ctx, undefined, { trace: true });
  const areas = areasOf(args, ctx.config);
  const mine = new Set(inAreas(screensHere(ctx), areas, ctx.root, ctx.config).map((screen) => screen.name));
  const only = (list) => (areas ? new Map([...list].filter(([name]) => mine.has(name))) : list);
  const [light, deep, unaccepted] = [only(allLight), only(allDeep), only(allUnaccepted)];
  const targeted = allTargeted && only(allTargeted);
  const at = args.indexOf("--names");
  // A list of names is one a line and nothing else, so it can be given back to --accept as @<file>.
  if (areas && at < 0) console.log(`Only ${areas.join(", ")}.`);
  if (at >= 0) {
    const which = args[at + 1]?.startsWith("--") ? "light" : (args[at + 1] ?? "light");
    if (!["light", "deep", "targeted"].includes(which)) throw new Error("usage: wf screens scope --names light|deep|targeted");
    if (which === "targeted" && !targeted) throw new Error(NO_TARGETED);
    for (const name of [...{ light, deep, targeted }[which].keys()].sort()) console.log(name);
    return;
  }
  const pace = paceOf(readTimes(ctx.root));
  console.log(`Light: ${light.size} screens, about ${minutesFor(light.size, pace)} min for Default.`);
  for (const [name, why] of [...light].sort()) console.log(`  ${name}  (${why.join(", ")})`);
  console.log(`Deep: ${deep.size} screens, ${leftByLight(light, deep).shared} of them only through shared code, about ${minutesFor(deep.size, pace)} min for Default.`);
  // What a targeted run takes: the light list, and the deep screens the changed part of a shared file reaches.
  // Printed when it is a run of its own (narrows), as the page offers it; --names targeted lists it either way.
  if (narrows(light.size, deep.size, targeted?.size ?? null)) {
    console.log(`Targeted: ${targeted.size} screens, ${targeted.size - light.size} of them where the changed part of shared code shows, about ${minutesFor(targeted.size, pace)} min for Default; it leaves ${deep.size - targeted.size} for a deep run.`);
    if (untraced.length) console.log(`  not traced, so a targeted run does not cover what they reach${areas ? ", over every area" : ""}: ${untraced.join(", ")}`);
  }
  console.log(`  The times are ${paceWords(pace)}.`);
  // Shared code is two cases: a file every screen shows, and one several places import, whose screens are a list of their own.
  // Reckoned over every area, so "every screen" keeps its meaning under --area; the lines say so then.
  const split = sharedSplit(allLight, allDeep, names.length);
  const over = areas ? ", over every area" : "";
  if (split.every.files.length) console.log(`  every screen shows${over}: ${split.every.files.join(", ")}`);
  if (split.several.files.length) console.log(`  several places import, ${split.several.reach} screens in all${over}: ${split.several.files.map((file) => `${file} (${split.several.reachOf[file]})`).join(", ")}`);
  console.log(`Each screen is due from its own mark: ${marks} ${marks === 1 ? "commit" : "different commits"} now${state.last ? `; the last chunk-end run was at ${state.last.slice(0, 7)}` : ""}.`);
  for (const [why, label] of [[NEVER_WHY, "Never accepted"], [LOST_WHY, "Lost their marks, such as to a deleted worktree's commit"]]) {
    const waiting = [...unaccepted].filter(([, each]) => each === why).map(([name]) => name).sort();
    if (!waiting.length) continue;
    console.log(`${label}, so due until accepted: ${waiting.length} screens.`);
    // With no record every screen waits, and a line each says nothing more.
    if (why === NEVER_WHY && !Object.keys(state.marks).length && waiting.length === mine.size) console.log("  This computer has no accepted marks yet, so every screen is new here.");
    else {
      for (const name of waiting.slice(0, NAMES_SHOWN)) console.log(`  ${name}`);
      if (waiting.length > NAMES_SHOWN) console.log(`  and ${waiting.length - NAMES_SHOWN} more: wf screens scope --names deep lists every one`);
    }
  }
  const extras = lostExtras(mine, state);
  if (extras) console.log(`Lost their marks, Narrow or Stress: ${extras} pictures, due when a run takes them (--narrow, --stress).`);
  const pending = (state.pending ?? []).filter((name) => deep.has(name));
  if (pending.length) console.log(`Left out of an accept, or did not shoot, so due until accepted: ${pending.length} screens.`);
  if (state.deferred.count) console.log(`Deferred: ${state.deferred.count} times, last at ${state.deferred.at}`);
}

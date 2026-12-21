// The chunk-end screen review's choice page: light, targeted, deep, or defer, from
// the project's screens.scope lists and the record's state, with where the
// apps show, the areas, and the pictures a project sets as options. The
// answer is the `wf screens` command the screen-review skill runs. A light
// run with no screens is not offered; the design is docs/features/screen-runs.md.
//
// With --sample @<file>, the agent's short list from the deep list is a row
// too, with its groups and reasons shown under the runs. The kit checks the
// file and never recommends it: a sample is a look, and the lists are what
// say which screens a change reaches.


import { kwinFound } from "./lib/shoot.mjs";
import { reviewCoversHead } from "./lib/reviewed.mjs";
import { narrows } from "./lib/due.mjs";
import { scopeFacts } from "./lib/scope.mjs";
import { checkedSample, sampleFile } from "./lib/sample.mjs";
import { minutesFor, paceWords } from "./lib/times.mjs";
import { plural } from "../../shared/words.mjs";

/**
 * The run to recommend and why, by the skill's rule: light; deep when the
 * light list is empty and the deep one is not, or when a light run would
 * leave at least as many screens as it takes: those `shared` code reaches,
 * those `waiting` for an accept, and those left out of one; defer when both
 * are empty. Each screen has its own mark, so a light run also takes its
 * screens off the deep list.
 *
 * Targeted, in place of a deep run that shared code alone asks for (every
 * screen a light run would leave is shared code's: none waits for an accept
 * or was left out of one), when the project's module traced every changed
 * file (`untraced` is 0) to a list that narrows (`targeted`, its size, or
 * null with none): those are the screens the change can move, and the rest
 * stay due for a deep run.
 */
export function screensAdvice({ light, deep, deepOnly = deep - light, waiting = 0, shared = deepOnly - waiting, targeted = null, untraced = 0 }) {
  const advice = listAdvice({ light, deep, deepOnly, waiting, shared });
  if (advice.run !== "deep" || untraced || !shared || shared !== deepOnly || !narrows(light, deep, targeted)) return advice;
  return { run: "targeted", why: `Shared code reaches ${plural(shared, "screen")} by file; the parts that changed show on ${targeted - light}. A targeted run takes those${light ? " and the light list" : ""}, and leaves ${plural(deep - targeted, "screen")} due for a deep run.` };
}

function listAdvice({ light, deep, deepOnly, waiting, shared }) {
  if (!light && !deep) return { run: "defer", why: "Neither list has a screen, so there is nothing to shoot; deferring records that." };
  const waits = `${plural(waiting, "screen")} never accepted or with a lost mark`;
  if (!light) {
    if (waiting) return { run: "deep", why: `The light list is empty, and only a deep run takes the ${waits}${shared ? `, and the ${plural(shared, "screen")} shared code reached` : ""}.` };
    if (shared) return { run: "deep", why: "The light list is empty, but shared code reached screens on the deep list." };
    return { run: "deep", why: "The light list is empty, and screens left out of an accept wait on the deep list." };
  }
  if (deepOnly >= light) {
    if (shared === deepOnly) return { run: "deep", why: `Shared code alone reaches ${plural(deepOnly, "screen")}, at least as many as the light list; a deep run takes both.` };
    return { run: "deep", why: `A light run leaves ${plural(deepOnly, "screen")}, at least as many as it takes${waiting ? `, with ${waits} among them` : ""}; a deep run takes both.` };
  }
  if (waiting) return { run: "light", why: `A light run reads the screens a change reaches in one place. It leaves ${waits} for a deep run.` };
  return { run: "light", why: "A light run reads the screens a change reaches in one place, and takes them off the deep list too." };
}

/** This feature's `wf choose` point, which ask's choose command finds by the feature's id. */
export const point = {
  use: "The chunk-end screen review: light, targeted, deep, or defer, and with --sample @<file> the agent's short list, with where the apps show, the areas, and the pictures.",
  spec: (root, config, args) => screensSpec(root, config, args),
  takes: "--sample @<file>",
};

/** The screen review's launch spec, from the project at `root`; `args` may name the agent's sample, as `--sample` then `@<file>`. */
export async function screensSpec(root, config, args = []) {
  const { state, names, light, deep, targeted, untraced, deepOnly, waiting, shared, split, unaccepted, lostExtra, minutes, pace } = await scopeFacts(root, config);
  const { covers: reviewed, off: reviewOff } = reviewCoversHead(root, config);
  // A targeted run is offered when the project's module traced the change to fewer screens than the deep list, and more than the light one.
  const narrowed = narrows(light.size, deep.size, targeted?.size ?? null);
  const advice = screensAdvice({ light: light.size, deep: deep.size, deepOnly, waiting, shared, targeted: narrowed ? targeted.size : null, untraced: untraced.length });
  // The agent's pick, checked against the deep list; a wrong one stops here with what is wrong, and no page is made.
  if (args.length && (args.length !== 2 || args[0] !== "--sample")) throw new Error("usage: wf choose screens [--sample @<file>]");
  const file = sampleFile(args);
  const sample = file ? checkedSample(root, file, deep, config.screens.sample, names) : null;
  // Which files a tile is about: the first two by name, and how many more.
  const named = (files, reachOf = null) => `${files.slice(0, 2).map((file) => `${file.split("/").pop()}${reachOf ? ` (${reachOf[file]})` : ""}`).join(", ")}${files.length > 2 ? `, and ${files.length - 2} more` : ""}`;
  // A time is the last review run's pace here, or a guess that says it is one.
  const about = (min) => `about ${min} min${pace.measured ? "" : ", a guess"}`;
  const runs = [
    // A light run with no screens would shoot nothing, so it is said in the intro, not offered.
    ...(light.size ? [{ id: "light", label: "Light", why: `${plural(light.size, "screen")} a change reaches in one place only`, time: about(minutes.light), command: "npx wf screens --light" }] : []),
    ...(narrowed
      ? [{ id: "targeted", label: "Targeted", why: `${plural(targeted.size, "screen")}: the light list, and where the changed part of shared code shows; leaves ${deep.size - targeted.size} due${untraced.length ? `, and does not cover ${named(untraced)}` : ""}`, time: about(minutes.targeted), command: "npx wf screens --targeted" }]
      : []),
    ...(sample
      ? [{ id: "sample", label: "Sample", why: `${plural(sample.names.length, "screen")} the agent picked, from ${plural(sample.groups.length, "group")}, shown below; a look, not a list: leaves ${deep.size - sample.names.length} due`, time: about(minutesFor(sample.names.length, pace)), command: `npx wf screens --sample @${sample.file}` }]
      : []),
    { id: "deep", label: "Deep", why: `${plural(deep.size, "screen")}, ${shared} of them only through shared code${waiting ? `, ${waiting} only as never accepted or with a lost mark` : ""}`, time: about(minutes.deep), command: "npx wf screens --deep" },
    { id: "defer", label: "Defer", why: `Shoots nothing; the lists keep growing${state.deferred.count ? `, deferred ${plural(state.deferred.count, "time")} already` : ""}`, command: "npx wf screens --defer" },
  ];
  const shooting = runs.map((run) => run.id).filter((id) => id !== "defer");
  // An area narrows a list. A sample is its own list, so it takes none.
  const byList = shooting.filter((id) => id !== "sample");
  const set = config.screens.runs.review;
  const web = config.app?.kind === "web";
  const where = [
    { id: "set", label: `As set (${set.show}, ${set.jobs} at once)`, why: "screens.runs.review" },
    { id: "screen", label: "On my screen", why: "One app at a time, to watch", flag: "--show screen" },
    ...(!web && kwinFound() ? [{ id: "virtual", label: "On virtual displays", why: "Off your screen, several at once", flag: "--show virtual" }] : []),
    ...(web ? [{ id: "headless", label: "Headless", why: "No window, several at once", flag: "--show headless" }] : []),
  ];
  const areas = config.areas ?? [];
  const modifiers = [
    { id: "show", text: "Where should the apps show?", kind: "choice", runs: shooting, options: where, recommended: "set", why: "A review run is read from its pictures, so it need not be watched." },
    areas.length > 1 && areas.length <= 8
      ? { id: "area", text: "Which areas?", kind: "choice", runs: byList, detail: "An area run marks that area's screens.", options: [{ id: "all", label: "Every area", why: "Every due screen" }, ...areas.map((a) => ({ id: a.id, label: a.id, why: "Its screens only", flag: `--area ${a.id}` }))], recommended: "all", why: "Each screen has its own mark, so one area is fine, but every area leaves nothing due." }
      : areas.length > 8
        ? { id: "area", text: "Only these areas (ids, commas between; empty for all)", kind: "text", runs: byList, flag: "--area {value}", detail: "An area run marks that area's screens." }
        : null,
    // Before the code review covers HEAD, a chunk-end run refuses; --force is for a run asked for outside chunk end.
    reviewed ? null : { id: "force", text: "Run before the code review covers HEAD?", kind: "toggle", runs: shooting, flag: "--force", why: "At chunk end the screens are shot after the code review's fixes, so a fix cannot change them after." },
    config.screens.narrow ? { id: "narrow", text: `Take the narrow picture too (${config.screens.narrow})?`, kind: "toggle", runs: shooting, flag: "--wide --narrow", why: "Only when the designer asks for it." } : null,
    Object.keys(config.screens.stress ?? {}).length ? { id: "stress", text: "Take the stress look too?", kind: "toggle", runs: shooting, flag: "--wide --stress", why: "Only when the designer asks for it; it doubles the pictures." } : null,
  ].filter(Boolean);
  return {
    id: "screens-run",
    title: "Screen review: which run?",
    template: "launch",
    intro: `Pick a run for the screen review.${light.size || !deep.size ? "" : " The light list is empty, so there is no light run."}${reviewed ? "" : " The code review has not covered HEAD yet, so a run that shoots refuses unless you say to run it before."} The command above Send is what runs.`,
    from: "developer",
    blocks: [
      { type: "questions" },
      // What a sample run would shoot, a row a screen so none is cut off, each group's reason on its first: a person reads the whole pick before sending.
      ...(sample ? [{ type: "table", title: "The sample the agent picked", note: "Ask for other screens before sending; a sample run shoots only these.", columns: ["Why", "Screen"], rows: sample.groups.flatMap((group) => group.names.map((name, at) => [at ? "" : group.why || "No reason given", name])) }] : []),
      {
        type: "stats",
        title: "Due now",
        items: [
          { label: "Light", value: plural(light.size, "screen"), tone: "info", note: light.size ? about(minutes.light) : "" },
          ...(narrowed ? [{ label: "Targeted", value: plural(targeted.size, "screen"), tone: untraced.length ? "warn" : "info", note: untraced.length ? `not traced: ${named(untraced)}` : about(minutes.targeted) }] : []),
          { label: "Deep", value: plural(deep.size, "screen"), tone: deep.size > light.size ? "warn" : "info", note: about(minutes.deep) },
          // Shared code is two cases: a file every screen shows, and one several places import, whose screens are a shorter list.
          ...(shared
            ? [
                ...(split.every.screens ? [{ label: "Every screen shows it", value: String(split.every.screens), tone: deepOnly >= light.size ? "warn" : "info", note: named(split.every.files) }] : []),
                ...(split.several.screens ? [{ label: "Several places import it", value: String(split.several.screens), tone: "info", note: named(split.several.files, split.several.reachOf) }] : []),
              ]
            : [{ label: "Only through shared code", value: "0", tone: "info", note: "a light run leaves these" }]),
          ...(unaccepted ? [{ label: "Never accepted", value: String(unaccepted), tone: "warn", note: "or a lost mark; due until accepted" }] : []),
          ...(lostExtra ? [{ label: "Lost Narrow or Stress marks", value: String(lostExtra), tone: "warn", note: "due when a run takes them" }] : []),
          { label: "Code review", value: reviewOff ? "review is off" : reviewed ? "covers HEAD" : "not at HEAD", tone: reviewOff ? "info" : reviewed ? "ok" : "warn" },
          { label: "The times", value: pace.measured ? `${pace.seconds} s a screen` : "a guess", tone: pace.measured ? "info" : "warn", note: paceWords(pace) },
        ],
      },
    ],
    runs,
    recommended: advice.run,
    why: advice.why,
    modifiers,
  };
}

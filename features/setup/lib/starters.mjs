// The starter files `wf init` would have made for a feature turned on later,
// or for an area added later: a screen list for design, the runs log for e2e,
// the threat model and the hot paths doc for the review, and an area's stories,
// flows, and build order notes. `wf config set` offers them, and makes them
// with --starters. A file that is there is never touched.

import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { FEATURE_IDS, hook } from "../../index.mjs";
import { realWithin, relativeInside } from "../../../shared/files.mjs";
import { matcher } from "../../config/lib/config.mjs";
import { reviewDocs, starterFiles } from "./init.mjs";

/** A config with every switch said, so init's code sees the features that are on here, whatever plugin is. */
const switched = (config, on) => ({ ...config, features: Object.fromEntries(FEATURE_IDS.map((id) => [id, on.has(id) ? "on" : "off"])) });

/** The settings init writes for the review and a project without it leaves empty, as { path, value }: where its threat model and hot paths doc go. */
export const reviewSettings = (config) => Object.entries(reviewDocs(config.areas)).filter(([key]) => !config.review[key]).map(([key, value]) => ({ path: `review.${key}`, value }));

/** The setting init writes for an area's stories, as [{ path, value }]: stories.files with the stories of each area in `added` that it does not reach; none when it reaches them all. */
export function storySettings(config, added) {
  const reached = matcher(config.stories.files);
  const missed = added.filter((area) => area.docs).map((area) => `${area.docs}/user-stories.md`).filter((file) => !reached(file));
  return missed.length ? [{ path: "stories.files", value: [...config.stories.files, ...missed] }] : [];
}

/**
 * The files init would have made that are not there, as a Map of path to text or { template }: those of the features in
 * `now.on` that are not in `was.on`, and of the areas of `now.config` whose ids are not in `was.areas`, so one whose
 * folder moved is no new area. `on` is the ids of the features on, and the config is over the defaults.
 */
export function missingStarters(root, was, now) {
  // An area with no docs folder has no files of its own.
  const whole = (areas) => areas.filter((area) => area.id && area.docs);
  const all = starterFiles(switched({ ...now.config, areas: whole(now.config.areas) }, now.on), [...now.on]);
  const had = starterFiles(switched({ ...now.config, areas: whole(now.config.areas).filter((area) => was.areas.includes(area.id)) }, was.on), [...was.on]);
  return new Map([...all].filter(([file]) => !had.has(file) && !existsSync(path.join(root, file))));
}

/** Whether something that is no folder stands where a file's folder goes. */
function blocked(root, file) {
  for (let at = path.dirname(file); at !== "."; at = path.dirname(at)) {
    const found = statSync(path.join(root, at), { throwIfNoEntry: false });
    if (found) return !found.isDirectory();
  }
  return false;
}

/** Why a starter cannot be made, a line each: one that leads out of the project, or has a file where its folder goes. Asked before anything is written. */
export function starterProblems(root, files) {
  return [...files.keys()].flatMap((file) => {
    if (!relativeInside(file)) return [`${file} is not a path inside the project, so no starter file is made there`];
    if (blocked(root, file)) return [`${file} cannot be made: a file stands where its folder goes`];
    return realWithin(root, path.join(root, file), { missing: true }) === null ? [`${file} leads out of the project, so no starter file is made there`] : [];
  });
}

/** Write the starters missingStarters gives, once starterProblems finds nothing, each said to `made` as it is written. */
export function writeStarters(root, files, on, made) {
  for (const [file, text] of files) {
    const full = path.join(root, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text.template ? hook("review", "files", on).starterTemplates()[text.template] : text);
    made(file);
  }
}

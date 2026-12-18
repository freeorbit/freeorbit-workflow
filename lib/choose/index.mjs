// `wf choose <point>`: a launch page's spec for one of the kit's choice
// points, written from the project's state, for `wf ask page -`. Each point
// is a module that reads the state and gives the facts, the runs, and the
// options; the launch template draws them, and its answer is the command.
//
//   npx wf choose review | npx wf ask page -
//   npx wf choose screens [--sample @<file>] | npx wf ask page -
//   npx wf choose chunk | release | e2e | npx wf ask page -

import { existsSync } from "node:fs";

import { chunkSpec } from "./chunk.mjs";
import { e2eSpec } from "./e2e.mjs";
import { reviewSpec } from "./review.mjs";
import { screensSpec } from "./screens.mjs";

/** The order the points are listed in, whether a feature's page has moved into features/<id>/choose.mjs or not. */
const ORDER = ["review", "screens", "chunk", "release", "e2e"];

/** Each choice point still here: what it chooses, and its spec from the project. */
const HERE = {
  review: { use: "The code review: light, deep, full, or defer, with the performance and verify passes.", spec: reviewSpec },
  screens: { use: "The chunk-end screen review: light, targeted, deep, or defer, and with --sample @<file> the agent's short list, with where the apps show, the areas, and the pictures.", spec: screensSpec, takes: "--sample @<file>" },
  chunk: { use: "Chunk start: the chunk to start or carry on, from the build order, or a quick fix.", spec: chunkSpec },
  e2e: { use: "An end-to-end test: the area to walk, with its journeys counted.", spec: e2eSpec },
};

/** Each choice point, in ORDER: those here, and each moved feature's, from its choose.mjs, found by the feature's id. */
export const POINTS = await (async () => {
  const points = { ...HERE };
  for (const id of ORDER.filter((each) => !HERE[each])) {
    const file = new URL(`../../features/${id}/choose.mjs`, import.meta.url);
    if (existsSync(file)) points[id] = (await import(file)).point;
  }
  return Object.fromEntries(ORDER.filter((id) => points[id]).map((id) => [id, points[id]]));
})();

/** Print a point's spec as JSON, or list the points; returns the exit code: 3 when there is only one way, said on stderr, so a pipe into wf ask page stops. */
export async function choose(root, config, [point, ...rest], log = console.log, warn = console.error) {
  if (!POINTS[point]) {
    log("Usage: wf choose <point> | wf ask page -");
    for (const [name, each] of Object.entries(POINTS)) log(`  ${name.padEnd(8)} ${each.use}`);
    return point ? 2 : 0;
  }
  // What follows the point is the point's own, and only a point that takes words is given any: a mistyped flag is refused, not dropped.
  if (rest.length && !POINTS[point].takes) {
    (warn ?? log)(`wf choose ${point} takes no more words; got ${rest.length}. Usage: wf choose ${point} | wf ask page -`);
    return 2;
  }
  const spec = await POINTS[point].spec(root, config, rest);
  // One way is no choice: say it, and give its command, so nothing asks for nothing.
  if (spec.runs.length < 2) {
    const [only] = spec.runs;
    (warn ?? log)(only ? `Nothing to choose: ${only.label}. Run ${only.command}` : "Nothing to choose.");
    return 3;
  }
  log(JSON.stringify(spec, null, 2));
  return 0;
}

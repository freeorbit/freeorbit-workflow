// Whether the code review covers HEAD, which a chunk-end screen review waits for: review's own answer while review is
// on, through its gates.mjs; with review off there is no review to wait for.

import { featuresOn } from "../../config/lib/switches.mjs";
import { hook } from "../../index.mjs";

/** { covers, head } for the project at `root`: covers is true with review off, and head is then "". */
export function reviewCoversHead(root, config) {
  if (!featuresOn(config, root).has("review")) return { covers: true, head: "" };
  return hook("review", "gates").coversHead(root, config);
}

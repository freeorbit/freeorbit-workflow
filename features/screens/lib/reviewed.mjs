// Whether the code review covers HEAD, which a chunk-end screen review waits for: review's own answer while review is
// on, through its gates.mjs; with review off there is no review to wait for.

import { featuresOn } from "../../config/lib/switches.mjs";
import { hook } from "../../index.mjs";

/** { covers, head, off } for the project at `root`: with review off, covers is true, head "", and off true. */
export function reviewCoversHead(root, config) {
  const review = hook("review", "gates", featuresOn(config, root));
  return review ? review.coversHead(root, config) : { covers: true, head: "", off: true };
}

// What design adds to doc:check and doc:facts: each frame and its screen-list row, and the storyboards; and the screens'
// status line. doc:check and doc:facts find this file through the registry's hook() while design is on.

export { frameProblems as problems, screensStatus as status } from "./lib/docchecks.mjs";

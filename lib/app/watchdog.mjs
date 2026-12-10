// The time limit for a unit the Windows process runner started (runner.mjs):
// after the given seconds, stop the unit's process tree, if its pid still runs
// the same program. Started detached, by the kit's Node:
//
//   node watchdog.mjs <pid> <program> <seconds>

import { killTree, runs } from "../windows.mjs";

const [pid, image, seconds] = process.argv.slice(2);
const id = Number(pid);
const wait = Number(seconds);
if (Number.isInteger(id) && image && Number.isFinite(wait) && wait > 0) {
  setTimeout(() => {
    if (runs(id, image)) killTree(id);
  }, wait * 1000);
}

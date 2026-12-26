// A test file's own time limit, imported by npm test and CI into each file's process: a file that has not ended after 5
// minutes fails by name. --test-timeout stops a stuck test, and not a file whose tests are done while a browser or a
// server they left open keeps its process alive. Both are timers, so neither stops a file blocked in a synchronous call,
// such as spawnSync on a program that never ends: give that call a timeout of its own.

import { writeSync } from "node:fs";
import { relative } from "node:path";

// The slowest file takes about 2 minutes on CI's macOS and Windows runners. Only a test of this limit sets its own.
const LIMIT_MS = Number(process.env.WF_TEST_FILE_LIMIT_MS) || 300_000;

// The runner's own process imports this too, and has no limit: it lasts as long as all the files.
if (process.env.NODE_TEST_CONTEXT) {
  const limit = setTimeout(() => {
    // Written at once, so the exit cannot lose it.
    writeSync(2, `${relative(process.cwd(), process.argv[1])} did not end in ${LIMIT_MS / 1000} seconds. Still open: ${process.getActiveResourcesInfo().join(", ")}\n`);
    process.exit(1);
  }, LIMIT_MS);
  // A file that is done ends at once, not at its limit.
  limit.unref();
}

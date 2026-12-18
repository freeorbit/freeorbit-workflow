// Each test run's own temp folder: node --test's global setup makes one and points every test process's temp at it,
// TMPDIR, and TEMP and TMP for Windows, and its teardown removes it, so the folders tests make and do not remove
// leave nothing behind. It also points the kit's per-person config at a file that is not there.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let root = null;

/** Make the run's folder in the system's temp, and point every test process's temp at it. */
export async function globalSetup() {
  root = mkdtempSync(join(tmpdir(), "wf-tests-"));
  for (const name of ["TMPDIR", "TEMP", "TMP"]) process.env[name] = root;
  // A person's own kit config on this machine never reaches a test: each reads one that is not there, unless it writes its own.
  process.env.WF_USER_CONFIG = join(root, "no-user-config.json");
}

/**
 * Remove the run's folder, waiting out a browser's helpers that still write as they exit. One that still cannot go, as a
 * file a process holds on Windows, is said and left: the tests passed or failed on their own, and a red run with no
 * line would say neither.
 */
export async function globalTeardown() {
  if (!root) return;
  try {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (error) {
    console.error(`The test run's temp folder ${root} could not be removed (${error.code ?? error.message}); remove it by hand.`);
  }
}

// Each test run's own temp folder: node --test's global setup makes one and points every test process's temp at it,
// TMPDIR, and TEMP and TMP for Windows, and its teardown removes it, so the folders tests make and do not remove
// leave nothing behind.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let root = null;

/** Make the run's folder in the system's temp, and point every test process's temp at it. */
export async function globalSetup() {
  root = mkdtempSync(join(tmpdir(), "wf-tests-"));
  for (const name of ["TMPDIR", "TEMP", "TMP"]) process.env[name] = root;
}

/** Remove the run's folder, waiting out a browser's helpers that still write as they exit. */
export async function globalTeardown() {
  if (root) rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}

// A blind reader run by a script: Claude with every tool off, given text
// from outside on its stdin, its reply back to the script alone. The session
// that starts the script never sees that text, nor the reply before the
// script has checked it (SEC-MODEL).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { spawnProgram } from "./shell.mjs";

/** How long one reading may take before it is stopped. */
export const READER_MS = 600_000;

/** The JSON array in a model's reply, which may sit inside a code fence; null when there is none. */
export function arrayIn(reply) {
  const text = String(reply ?? "");
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end < start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Claude's reply to `ask` about `input`, sent as JSON on its stdin, with
 * `system` its whole prompt. It runs headless, with every tool, MCP server,
 * setting, and slash command off, from an empty folder, and without the
 * environment variables `without` names, such as a token the caller holds.
 * What may be long goes in `input`: a system limits one argument's length.
 */
export function runReader({ system, ask, input, without = [] }, { spawn = spawnProgram } = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !without.includes(key)));
  const empty = mkdtempSync(join(tmpdir(), "wf-reader-"));
  try {
    const run = spawn("claude", ["-p", "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands", "--no-session-persistence", "--output-format", "text", "--system-prompt", system, ask], { cwd: empty, env, input: JSON.stringify(input), encoding: "utf8", timeout: READER_MS, maxBuffer: 16 * 1024 * 1024 });
    if (run.error || run.status !== 0) {
      const why = { ETIMEDOUT: "it timed out", ENOENT: "claude is not installed" }[run.error?.code] ?? (run.error ? `claude could not be started (${run.error.code})` : "claude exited with an error; run claude once in a terminal to sign in");
      throw new Error(`the reader could not run: ${why}`);
    }
    return run.stdout;
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
}

// The ask tests' shared ground: no shared server, a throwaway registry, real
// pictures to copy, the kit's examples, and a project that has every picture
// an example names.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

import { EXAMPLES } from "../../lib/command/build.mjs";

// No shared server is started, and the registry is a throwaway one.
process.env.WF_ASK_NO_SERVER = "1";
process.env.WF_STATE_DIR = mkdtempSync(join(tmpdir(), "wf-ask-state-"));
// A one-pixel PNG, and another, so a page has real pictures to copy.
export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
export const PNG2 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
export const example = (name) => JSON.parse(readFileSync(join(EXAMPLES, `${name}.json`), "utf8"));

/** A project with every picture an example names, so its page builds. */
export function project(...specs) {
  const root = mkdtempSync(join(tmpdir(), "wf-ask-"));
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      if (typeof v.image === "string" && !existsSync(join(root, v.image))) {
        mkdirSync(dirname(join(root, v.image)), { recursive: true });
        writeFileSync(join(root, v.image), PNG);
      }
      Object.values(v).forEach(walk);
    }
  };
  specs.forEach(walk);
  return { root, view: join(root, ".cache/view") };
}

/** The answer steps, loaded as the page loads them. */
export function answerSteps() {
  const sandbox = { window: {} };
  for (const file of ["state.js", "settingsrules.js"]) runInNewContext(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../lib/browser", file), "utf8"), sandbox);
  return sandbox.window.wfAskState;
}

// The page's own rules, loaded from the file the page runs
// (features/ask/lib/browser/state.js and settingsrules.js): what an answer is, when a follow-up shows,
// whether a number is on a scale, and what is wrong with a form field. The
// kit's checks use these, so the page and the record read one rule.

import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const sandbox = { window: {} };
for (const file of ["state.js", "settingsrules.js"]) runInNewContext(readFileSync(new URL(`./browser/${file}`, import.meta.url), "utf8"), sandbox);

export const RULES = sandbox.window.wfAskState;

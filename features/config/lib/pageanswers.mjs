// Reads what a person sent on an ask page of the config's: the features page's
// and the settings page's answers, only those to the page as it is now, so
// picks made over an older config are never applied.

import { existsSync } from "node:fs";
import { join } from "node:path";

import { withMore } from "../../ask/lib/life/more.mjs";
import { answersPath, readSpec } from "../../ask/lib/life/store.mjs";
import { VIEW_DIR } from "../../ask/lib/view/view.mjs";
import { readJsonFile } from "../../../shared/json.mjs";

/** The page and its answers, as { spec, answers }, or { problem } for a page not answered, answered before it was built again, or a file that cannot be read. */
export function pageAnswers(root, id) {
  const view = join(root, VIEW_DIR);
  if (!existsSync(answersPath(view, id))) return { problem: `No answers for ${id}; send the page first, and wait for it with npx wf ask wait ${id}.` };
  let answers;
  try {
    answers = readJsonFile(answersPath(view, id), `.cache/view/answers/${id}.json`);
  } catch (error) {
    return { problem: `${error.message}; send the page again` };
  }
  // A page built again keeps its last round's answers until the next Send.
  const spec = readSpec(view, id);
  if (!spec || answers.hash !== spec.hash) return { problem: `The answers for ${id} are to an older page, or there is no page; answer the page as it is now, then run this again.` };
  // With the settings the agent brought to the page since, which the answers may take.
  return { spec: withMore(view, spec), answers };
}

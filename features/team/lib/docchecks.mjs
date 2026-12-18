// What a team server adds to doc:check: a note for each question left for later whose words or Needs in the open
// questions log changed since its page went to the server, so the page is sent again before anyone answers the old
// words. It reads only this clone's record of what it sent, .cache/view/team-questions.json, and the log.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { VIEW_DIR } from "../../ask/lib/view/view.mjs";
import { questionRows } from "../../docs/lib/logs/questions.mjs";
import { laterDigest } from "./digest.mjs";

/** The questions sent from here as they were, by Q-ID; {} with none, or a record that does not read. */
function sent(root) {
  const file = join(root ?? ".", VIEW_DIR, "team-questions.json");
  try {
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  } catch {
    return {};
  }
}

/** Each open question whose words or Needs changed since its page was sent from here: { id, line, words, needs }. */
export function changedSince(root, openText) {
  const kept = sent(root);
  return questionRows(openText)
    .filter((row) => kept[row.id]?.digest)
    .map((row) => ({ id: row.id, line: row.line, words: laterDigest(row.question) !== kept[row.id].digest, needs: Boolean(kept[row.id].needs) && kept[row.id].needs !== row.needs }))
    .filter((each) => each.words || each.needs);
}

/** doc:check's notes: a question sent with words or a Needs the log has changed since. */
export function laterWarnings(context) {
  const path = context.config.logs.openQuestions;
  if (!context.tracked.includes(path)) return [];
  return changedSince(context.root, context.files(path)).map((each) => `${path}:${each.line}: ${each.id}'s ${each.words ? "words" : "Needs"} changed since its page went to the team server; npx wf question publish ${each.id} sends it again${each.words ? ", marked reworded" : ""}`);
}

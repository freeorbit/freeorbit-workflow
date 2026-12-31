// What a live check in a chunk's proof file (proof.mjs) must be to go to the client: a dated try of the real thing, saying
// where it ran, in words that hold nothing of the team's. The chunk's end, doc:check, and the board all ask here, so a
// row the board would leave out is named where it can be put right.

import { clientChecker } from "../plan.mjs";
import { asWritten, liveStamp } from "./proof.mjs";

/** Where a live check ran: the system customers use, a test one such as dev or staging, or a practice run such as a restore. */
export const PLACES = ["live", "test", "drill"];

/** The most characters a sentence for the client has: two or three short sentences, as the client reads one under each line. */
export const LONGEST = 300;

// A commit's hash, which a record of a run names and a client never needs: hex of 7 or more with a letter and a digit.
const COMMIT = /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/;
const LETTERS = "[\\p{L}\\p{N}_]";

/** What a line promises, its sub-points too: a sentence or a live check was written for all of it. */
export const lineWords = ({ text, sub }) => [text, ...(sub ?? [])].join("\n");

/** Whether a text is a real day, as YYYY-MM-DD. */
export function isDay(text) {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00Z`) : null;
  return Boolean(at) && !Number.isNaN(at.getTime()) && at.toISOString().startsWith(text);
}

/**
 * A project's check of a live check's own cells: a function that says why a row { said, where, date } cannot go to the
 * client, or null. A name in `people` is refused, whole or in part, since the client reads what was tried, not by whom.
 * No check knows every name, so a customer's or a tester's is the reviewer's to see.
 */
export function liveChecker(config) {
  const check = clientChecker(config.areas.map((area) => area.prefix).filter(Boolean));
  const names = [...new Set((config.people ?? []).flatMap((person) => String(person.name ?? "").split(/\s+/)).filter((name) => name.length > 1))];
  const named = names.length ? new RegExp(`(?<!${LETTERS})(?:${names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?!${LETTERS})`, "u") : null;
  return ({ said, where, date }) => {
    if (said === null) return "is not a row of 6 cells: | Line | What happened | Where | Date | Source | Stamp |, the last one blank";
    const text = asWritten(said).trim();
    if (!text) return "says nothing of what happened";
    if (text.length > LONGEST) return `has ${text.length} characters, over ${LONGEST}: say it shorter`;
    const leak = check(text);
    if (leak) return `${leak}; say it in words the client knows`;
    const found = text.match(COMMIT)?.[0] ?? (named ? text.match(named)?.[0] : undefined);
    if (found) return `holds "${found}"; name no person and no version`;
    if (!PLACES.includes(where)) return `has Where "${where}", not live, test, or drill`;
    return isDay(date) ? null : `has Date "${date}", not a day such as 2026-12-31`;
  };
}

/** What the row's stamp says of it, against its line's words as they are: "" while it fits, "new" with none, "edited" when the row changed since, or "reworded" when the line did. */
export function liveState(words, row) {
  if (!row.stamp) return "new";
  const stamp = liveStamp(words, row);
  if (row.stamp === stamp) return "";
  return row.stamp.split("-")[0] === stamp.split("-")[0] ? "edited" : "reworded";
}

// The feedback reader's drafts: each comment's gist and its points, one for
// each thing it asks or says, checked against their shape before anything is
// logged or posted (SB-3). The session sees only what passes. The reader's
// prompt, features/board/agents/feedback-reader.md, says the same shape.

import { storyPattern } from "../../docs/lib/ids/ids.mjs";
import { fromCell } from "./clients.mjs";
import { beforeWords } from "./feedback.mjs";
import { MAIL_ID, POINT_WORDS, stamp, TYPES } from "./log.mjs";
import { LINK, withoutNumbers } from "./words.mjs";

/** The checked drafts, which `wf board log add` logs from, so no text of the reader's goes through a shell. */
export const POINTS_FILE = ".cache/board/points.json";
/** The most points one comment takes; an email's entry says its own `most`. */
const POINTS_MAX = 8;
/** The most words a question's text takes, for the questions log's own limit. */
const QUESTION_WORDS = 30;
/** How many words in a row, the same as the comment's, are a copy of it. At 12, 4 of 29 real comments failed twice over a limit or a list worth keeping exact (2026-12-22). */
const COPIED = 20;
const POINT_KEYS = ["type", "text", "story", "needs", "answers", "full", "row", "changed", "same"];
/** The types the reader gives; a comment with no points is logged as a note. */
const READER_TYPES = Object.keys(TYPES).filter((type) => type !== "note");

/**
 * Why a text for the logs is refused, or null: one line of plain words, at
 * most `most` of them, with nothing that shows as nothing, breaks a table
 * row, or reads as code, a link, an address, or HTML where the log is shown.
 */
export function textProblem(text, most) {
  if (typeof text !== "string" || !text.trim()) return "is empty";
  if (/[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u.test(text)) return "is not one line of characters that show";
  if (/[`|"$\\<>]/.test(text)) return "holds a backtick, a |, a double quote, a $, a backslash, a <, or a >";
  if (LINK.test(withoutNumbers(text)) || text.includes("@") || /\]\s*\(/.test(text)) return "holds a link, a web address, or an @";
  const count = text.trim().split(/\s+/).length;
  if (count > most) return `has ${count} words, more than ${most}`;
  if (text.length > most * 12) return `has ${text.length} characters, more than ${most * 12}`;
  return null;
}

const plainWords = (text) => String(text ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Why a text about one comment is refused, or null: textProblem's reasons, its author's name, its own words copied, or a story ID the board lacks. */
function aboutProblem(brief, entry, text, most) {
  const why = textProblem(text, most);
  if (why) return why;
  const said = ` ${plainWords(text).join(" ")} `;
  const author = plainWords(entry.author).join(" ");
  if (author.length > 3 && said.includes(` ${author} `)) return "names the comment's author";
  const mine = plainWords(text);
  const theirs = ` ${plainWords(entry.text).join(" ")} `;
  for (let at = 0; at + COPIED <= mine.length; at += 1) if (theirs.includes(` ${mine.slice(at, at + COPIED).join(" ")} `)) return `copies ${COPIED} words or more of the comment in a row; say it in the team's words`;
  const prefixes = [...new Set(brief.stories.flatMap((id) => id.match(/^([A-Z][A-Z0-9]*)-\d+$/)?.[1] ?? []))];
  // The log is read by doc:check's story rule when a question is made of it.
  if ([...text.matchAll(storyPattern(prefixes))].some(([id]) => !brief.stories.includes(id))) return "names a story that is not in stories; say it without the ID";
  return null;
}

/** The open questions a comment may answer: any in the brief, but none that was made from it, unless its thread or its words name it. */
const answerable = (brief, entry) => new Set([entry.answers, ...brief.questions.filter((q) => !(entry.qids ?? []).includes(q.id) || entry.text.includes(q.id)).map((q) => q.id)].filter(Boolean));

/** Whether a question may go to this role: one of the team's, with a specialty or not. */
const isRole = (brief, needs) => typeof needs === "string" && (brief.roles.includes(needs.split(":")[0]) && /^[a-z-]+(?::[a-z-]+)?$/.test(needs));

/** One point checked: { point } rebuilt from its fields, or { problems }. `places` gives the key of the nth point of each comment before it. */
function checkPoint(brief, entry, point, places) {
  const problems = [];
  if (!point || typeof point !== "object" || Array.isArray(point)) return { problems: ["is not an object"] };
  if (Object.keys(point).some((key) => !POINT_KEYS.includes(key))) problems.push(`has a key outside ${POINT_KEYS.join(", ")}`);
  if (!READER_TYPES.includes(point.type)) return { problems: [...problems, `type is one of ${READER_TYPES.join(", ")}`] };
  const why = aboutProblem(brief, entry, point.text, point.type === "question" ? QUESTION_WORDS : POINT_WORDS);
  if (why) problems.push(`text ${why}`);
  if (!brief.stories.includes(point.story)) problems.push("story is one of stories");
  const out = { type: point.type, text: String(point.text ?? "").trim(), story: point.story };
  if (point.type === "question") {
    if (!isRole(brief, point.needs)) problems.push(`needs is one of ${brief.roles.join(", ")}`);
    out.needs = point.needs;
  } else if (point.needs !== undefined) problems.push("needs goes with a question only");
  if (point.type === "answer") {
    if (!answerable(brief, entry).has(point.answers)) problems.push("answers is the ID of one of questions, and not one in the comment's own qids; if none fits, it is another type");
    if (typeof point.full !== "boolean") problems.push("full is true or false");
    Object.assign(out, { answers: point.answers, full: point.full });
  } else if (point.answers !== undefined || point.full !== undefined) problems.push("answers and full go with an answer only");
  const row = (entry.rows ?? []).find((each) => each.key === point.row);
  if (point.row !== undefined) {
    if (!row) problems.push("row is one of the comment's own rows");
    if (typeof point.changed !== "boolean") problems.push("changed is true or false beside row");
    // The words a row has are kept until what is asked changes: a person may have put them right by hand.
    Object.assign(out, { key: point.row, changed: point.changed, ...(point.changed === false && row ? { text: row.text } : {}) });
  } else if (point.changed !== undefined) problems.push("changed goes with row only");
  if (point.same !== undefined) {
    // `<id>#<n>` is by place in this input, since a point's number is not known to the reader; a key is a row's.
    const key = places.get(point.same) ?? (brief.rows.some((each) => each.key === point.same && !point.same.startsWith(`${entry.id}.`)) ? point.same : null);
    if (!key) problems.push("same is the key of a row in rows, or <comment id>#<n> for the nth point of a comment before it");
    out.same = key;
  }
  return problems.length ? { problems } : { point: out, row };
}

/** What a point is logged as when nobody says otherwise: a row it had keeps its outcome, but one that has become a question asks it. `ledTo` null is a question that gets its Q-ID when logged. */
export function startsAs(point, row = null) {
  if (row && !(point.type === "question" && row.type !== "question" && !/\bQ-\d/.test(row.ledTo))) return { outcome: row.outcome, ledTo: row.ledTo };
  if (point.same) return { outcome: "same", ledTo: point.same };
  if (point.type === "question") return { outcome: "asked", ledTo: null };
  if (point.type === "answer") return { outcome: "noted", ledTo: point.answers };
  return { outcome: TYPES[point.type], ledTo: "none" };
}

/** What `wf board log` needs of a comment besides its points: its story, who it is from, when it was last changed, and the rows it had when read. */
export const aboutEntry = (entry) => ({ id: entry.id, story: entry.story, from: fromCell(entry), said: stamp(entry.version), rows: (entry.rows ?? []).map(({ key, text }) => ({ key, text })) });

/**
 * The reader's drafts against the brief: { drafts, problems }. Each good
 * draft is rebuilt from its checked fields, with every point's key, in the
 * brief's order. Each problem is { id, why }, `id` null for the reply as a
 * whole, and says which rule was broken, never the reader's own text.
 */
export function checkDrafts(brief, drafts) {
  if (!Array.isArray(drafts)) return { drafts: [], problems: [{ id: null, why: "the drafts are not a JSON array" }] };
  const entries = [...brief.pending.map((entry) => ({ entry, edited: false })), ...brief.edited.map((entry) => ({ entry, edited: true })), ...brief.handled.map((entry) => ({ entry, edited: false }))];
  const known = new Set(entries.map(({ entry }) => entry.id));
  const problems = [];
  const strays = drafts.filter((draft) => !known.has(draft?.id)).length;
  if (strays) problems.push({ id: null, why: `${strays} draft${strays === 1 ? " is" : "s are"} for no comment in the brief` });
  const good = [];
  const places = new Map();
  for (const { entry, edited } of entries) {
    const mine = drafts.filter((draft) => draft?.id === entry.id);
    const bad = (why) => problems.push({ id: entry.id, why });
    if (mine.length !== 1) {
      bad(mine.length ? "is drafted twice" : "has no draft");
      continue;
    }
    const [draft] = mine;
    const before = problems.length;
    const allowed = edited ? ["id", "gist", "points", "change"] : ["id", "gist", "points"];
    if (Object.keys(draft).some((key) => !allowed.includes(key))) bad(`has a key outside ${allowed.join(", ")}`);
    const gist = aboutProblem(brief, entry, draft.gist, 25);
    if (gist) bad(`gist ${gist}`);
    const change = edited ? aboutProblem(brief, entry, draft.change, POINT_WORDS) : null;
    if (change) bad(`change ${change}`);
    const most = entry.most ?? POINTS_MAX;
    if (!Array.isArray(draft.points) || draft.points.length > most) {
      bad(`points is a list of at most ${most}`);
      continue;
    }
    // A point that is one of the comment's rows keeps its number; a new one takes the next.
    let next = Math.max(0, ...(entry.rows ?? []).map((row) => row.point));
    const used = new Set();
    const points = draft.points.flatMap((each, n) => {
      const checked = checkPoint(brief, entry, each, places);
      if (checked.problems) {
        for (const why of checked.problems) bad(`point ${n + 1} ${why}`);
        return [];
      }
      const key = checked.point.key ?? `${entry.id}.${(next += 1)}`;
      if (used.has(key)) bad(`point ${n + 1} is a second for one row`);
      used.add(key);
      return [{ ...checked.point, key, ...startsAs(checked.point, checked.row) }];
    });
    if (problems.length > before) continue;
    points.forEach((point, n) => places.set(`${entry.id}#${n + 1}`, point.key));
    good.push({
      ...aboutEntry(entry), gist: draft.gist.trim(), points,
      ...(edited ? { change: draft.change.trim() } : {}),
      ...(entry.truncated ? { truncated: true } : {}),
      ...(entry.handledAt || entry.rows?.length ? { before: beforeWords(entry) } : {}),
      // The rows no point matched: the client may have taken them back, which a person judges.
      ...(entry.rows?.length ? { unmatched: entry.rows.map((row) => row.key).filter((key) => !used.has(key)) } : {}),
    });
  }
  return { drafts: good, problems };
}

const pointLine = (point, home) => {
  const what = [point.type, point.type === "answer" ? `to ${point.answers}${point.full ? "" : ", in part"}` : "", point.needs ? `for ${point.needs}` : ""].filter(Boolean).join(" ");
  const known = point.changed === undefined ? "" : point.changed ? ", changed since it was logged" : ", as logged";
  const becomes = point.outcome === "same" ? `the same as ${point.ledTo}` : `${point.outcome}${[null, "none", point.answers].includes(point.ledTo) ? "" : ` ${point.ledTo}`}`;
  return `  ${point.key} ${what}${point.story === home ? "" : ` on ${point.story}`}: ${point.text} → ${becomes}${known}`;
};

/** The checked drafts as lines for the person: a comment's gist, then each point with its key and the outcome it would be logged with. */
export function draftLines(drafts) {
  return drafts.flatMap((draft) => [
    `${draft.story}, ${draft.id}, ${draft.from}${draft.before ? ` (${draft.before})` : ""}: ${draft.gist}${draft.truncated ? ` (cut: read the rest ${MAIL_ID.test(draft.id) ? "in the email" : "on the board"})` : ""}`,
    ...(draft.change ? [`  changed: ${draft.change}`] : []),
    ...(draft.points.length ? draft.points.map((point) => pointLine(point, draft.story)) : ["  nothing to do → noted"]),
    ...(draft.unmatched?.length ? [`  no longer in it: ${draft.unmatched.join(", ")}`] : []),
  ]);
}

// What the board should hold, from the repo: each story's values and its
// acceptance comment, and the client's open questions. index.mjs plans and
// writes the difference.

import { escapeAttribute, escapeHtml } from "../../../shared/html.mjs";
import { projectStories } from "../../docs/lib/stories.mjs";
import { isMailed } from "./clients.mjs";
import { statusOf, storiesDone, storyRows } from "./status.mjs";
import { repoUrl } from "../../git/lib/remote.mjs";
import { storyPr } from "./prs.mjs";
import { chunkPrs } from "../../git/lib/prs.mjs";
import { proofReader, storyProof } from "./proof.mjs";
import { CLOSED_IT, HEADING, MARK, PROOF_MARKS, PULLS_HEADING, PULLS_PARTIAL, pinnedNote, proofHeading } from "./voice.mjs";
import { laneOf } from "../../docs/lib/lanes.mjs";
import { CLIENT, questionRows } from "../../docs/lib/logs/questions.mjs";
import { storyIds } from "../../docs/lib/shape.mjs";

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
/** An area's name as its groups on the board show it: App, from the area id app. */
export const areaName = (areaId) => capital(String(areaId ?? ""));
/**
 * Inline Markdown a story uses, as HTML: bold, and code as its plain words.
 * monday keeps <strong> and drops <code>, keeping its words (Atlas NX's board,
 * 2026-11-20), so a comment sent with <code> never matched what monday kept,
 * and was planned for an edit on every run.
 */
const inline = (text) =>
  escapeHtml(text)
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

/** The pinned comment's part listing a story's pull requests, { lines: [{ chunk, prs: [{ number, url, closing }] }], partial }, or "". */
function pullsHtml(pulls) {
  if (!pulls?.lines.length) return "";
  const link = (pr) => `<a href="${escapeAttribute(pr.url)}">#${pr.number}</a>${pr.closing ? ` ${CLOSED_IT}` : ""}`;
  const items = pulls.lines.map((line) => `<li>${escapeHtml(line.chunk)}: ${line.prs.map(link).join(", ")}</li>`).join("");
  return `<p><strong>${PULLS_HEADING}</strong></p><ul>${items}</ul>${pulls.partial ? `<p>${escapeHtml(PULLS_PARTIAL)}</p>` : ""}`;
}

/**
 * The pinned comment's HTML for a story, with its pull requests when `pulls` lists any. With `proof`, storyProof's
 * { lines, checked, chosen, total }, each acceptance line has its mark, and how it was checked under it, after its own sub-points.
 */
export function commentHtml(story, botName = "Orbit", pulls = null, proof = null) {
  const how = new Map((proof?.lines ?? []).map((line) => [line.id, line]));
  const item = (line) => {
    const checked = how.get(line.id);
    const under = [...line.sub.map(inline), ...(checked ? [checked.said, checked.tried].filter(Boolean).map(escapeHtml) : [])];
    return `<li>${checked ? `${PROOF_MARKS[checked.mark]} ` : ""}${inline(line.text)}${under.length ? `<ul>${under.map((each) => `<li>${each}</li>`).join("")}</ul>` : ""}</li>`;
  };
  // A line taken out keeps its place in the story so no ID moves; the client is shown only what is promised.
  const items = story.acceptance.filter((line) => !line.removed).map(item).join("");
  // The count has a line of its own: sync finds the comment by a line that is HEADING alone.
  const count = how.size ? `<p><strong>${escapeHtml(proofHeading(proof))}</strong></p>` : "";
  return `<blockquote><p>${MARK} ${escapeHtml(pinnedNote(botName))}</p></blockquote><p><strong>${HEADING}</strong></p><p>${inline(story.as)}</p>${count}${items ? `<ul>${items}</ul>` : ""}${pullsHtml(pulls)}`;
}

/** The open questions the client answers, each { id, question, stories, mailed }; a Story of none names no story, and `mailed` is one a client's email raised, which is never asked on the board. */
export function clientQuestions({ config, tracked, files }) {
  if (!tracked.includes(config.logs.openQuestions)) return [];
  const prefixes = config.areas.map((area) => area.prefix).filter(Boolean);
  return questionRows(files(config.logs.openQuestions))
    .filter((row) => row.needs === CLIENT && /^Q-\d{3,}$/.test(row.id))
    .map((row) => ({ id: row.id, question: row.question, stories: [...storyIds(row.story, prefixes)], mailed: isMailed(row.from) }));
}

/**
 * A story's pull requests by chunk, for its pinned comment: each of its chunks, a lane
 * its own, with the numbers its Track: lines and branch names give, and the one that
 * closed it. `partial` while the older ones could not be read: any chunk may have some.
 * `pulls` is { tracked, older }, older null when unread.
 */
export function storyPulls(lanes, prs, pulls, repo) {
  if (!repo) return null;
  const chunks = [...new Set(lanes.map((lane) => lane.chunk))];
  const lines = chunks.flatMap((chunk) => {
    const closing = prs.get(chunk);
    const numbers = new Set([...(pulls.tracked.byChunk.get(chunk) ?? []), ...(pulls.older?.get(chunk) ?? []), ...(closing ? [closing.number] : [])]);
    const list = [...numbers].sort((a, b) => a - b).map((number) => ({ number, url: `${repo}/pull/${number}`, closing: number === closing?.number }));
    return list.length ? [{ chunk, prs: list }] : [];
  });
  return { lines, partial: !pulls.older && lines.length > 0 };
}

/**
 * What the board should hold for each live story: { id, name, group, values, comment, story, checked }; `pulls` lists
 * every pull request, while board.show.pullRequests is on, and `checked` counts the lines checked while board.proof is.
 */
export function wanted(context, { git = () => "", env = {}, pulls = null } = {}) {
  const { config, tracked, files } = context;
  const present = new Set(tracked);
  const read = (path) => (present.has(path) ? files(path) : "");
  const order = read(config.buildOrder.file);
  const rows = storyRows(config, order, read(config.buildOrder.done));
  const doneChunks = [...new Set([...rows.values()].flat().filter((lane) => lane.state === "done").map((lane) => lane.chunk))];
  const prs = chunkPrs(git, config.buildOrder.done, doneChunks);
  const repo = prs.size || pulls ? repoUrl(git, env) : null;
  const proofs = ["summary", "steps"].includes(config.board.proof) ? proofReader(config, read) : null;
  return projectStories(context).map((story) => {
    const area = areaName(story.area?.id ?? story.id.split("-")[0].toLowerCase());
    const lanes = rows.get(story.id) ?? [];
    const status = statusOf(storiesDone(order, story.area?.id), lanes);
    const pr = repo ? storyPr(lanes, prs) : null;
    const listed = pulls ? storyPulls(lanes, prs, pulls, repo) : null;
    const proof = proofs ? storyProof(proofs, story, lanes, config.board.proof) : null;
    // A built story's delivery: each done chunk, lanes taken as their chunk, with its For the client sentences.
    const delivery = [];
    for (const lane of status === "done" ? lanes.filter((each) => each.state === "done") : []) {
      const chunk = laneOf(lane.chunk)?.base ?? lane.chunk;
      let entry = delivery.find((each) => each.chunk === chunk);
      if (!entry) delivery.push((entry = { chunk, lines: [] }));
      if (lane.forClient && !entry.lines.includes(lane.forClient)) entry.lines.push(lane.forClient);
    }
    return {
      id: story.id,
      removed: story.removed,
      name: `${story.id} · ${story.title}`,
      group: story.group ? `${area} · ${story.group}` : area,
      values: { storyId: story.id, area: story.area?.id ?? "", status: config.board.statuses[status], chunk: lanes.map((lane) => lane.chunk).join(", "), story: story.as },
      comment: commentHtml(story, config.board.bot.name, listed, proof),
      // gh failed this once: a comment already on the board keeps its list, so the next run that reads it edits nothing.
      holdComment: Boolean(listed?.partial && pulls.problem && !pulls.lasting),
      // The pull request of the lane finished last, or null; sync never clears a link it cannot work out.
      pr: pr ? { url: `${repo}/pull/${pr.number}`, text: `#${pr.number}` } : null,
      delivery,
      checked: proof ? { checked: proof.checked, chosen: proof.chosen, total: proof.total } : null,
      // Built, with lines to check, and no proof file says how one was proven: the comment leaves the part out, so the run says it.
      unproven: Boolean(proofs) && !proof && !story.removed && status === "done" && story.acceptance.some((line) => !line.removed),
      story,
    };
  });
}

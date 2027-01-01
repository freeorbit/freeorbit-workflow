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
import { featuresOn } from "../../config/lib/switches.mjs";
import { namedInCode } from "../../proof/lib/cites.mjs";
import { plainProof } from "../../proof/lib/rule.mjs";
import { CLOSED_IT, HEADING, MARK, PROOF_COLORS, PROOF_MARKS, PULLS_HEADING, PULLS_PARTIAL, pinnedNote, proofHeading } from "./voice.mjs";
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
const inline = (text) => coded(text).replace(BOLD, "<strong>$1</strong>");
/** The same, all bold: one <strong> round it, since one inside another is markup monday may drop. */
const bold = (text) => `<strong>${coded(text).replace(BOLD, "$1")}</strong>`;
const BOLD = /\*\*([^*]+)\*\*/g;
const coded = (text) => escapeHtml(text).replace(/`([^`]+)`/g, "$1");

/** The pinned comment's part listing a story's pull requests, { lines: [{ chunk, prs: [{ number, url, closing }] }], partial }, or "". */
function pullsHtml(pulls) {
  if (!pulls?.lines.length) return "";
  const link = (pr) => `<a href="${escapeAttribute(pr.url)}">#${pr.number}</a>${pr.closing ? ` ${CLOSED_IT}` : ""}`;
  const items = pulls.lines.map((line) => `<li>${escapeHtml(line.chunk)}: ${line.prs.map(link).join(", ")}</li>`).join("");
  return `<p><strong>${PULLS_HEADING}</strong></p><ul>${items}</ul>${pulls.partial ? `<p>${escapeHtml(PULLS_PARTIAL)}</p>` : ""}`;
}

/**
 * The pinned comment's HTML for a story, with its pull requests when `pulls` lists any. With `proof`, storyProof's
 * { lines }, how each acceptance line was checked goes by `look`, { layout, marks }, which are board.proofLayout and
 * board.proofMarks, each under a line that counts the checked ones:
 * - after: the criteria a list of their own, as with no proof, so they copy clean, then a list of each again after its
 *   mark, in bold, with how it was checked as its points;
 * - list: one list, each line in bold after its mark, with its sub-points, then how;
 * - quoted: as list, but a paragraph for each, with how in a quote block, which monday shows grey and italic.
 */
export function commentHtml(story, botName = "Orbit", pulls = null, proof = null, look = { layout: "after", marks: "color" }) {
  const how = new Map((proof?.lines ?? []).map((line) => [line.id, line]));
  const listed = (points) => (points.length ? `<ul>${points.map((each) => `<li>${each}</li>`).join("")}</ul>` : "");
  const subs = (line) => line.sub.map(inline);
  const said = (line) => [how.get(line.id).said, how.get(line.id).tried].filter(Boolean).map(escapeHtml);
  const marked = (line, text = line.text) => {
    const { mark } = how.get(line.id);
    const drawn = PROOF_MARKS[look.marks][mark];
    const colour = look.marks === "color" && PROOF_COLORS[mark];
    return `${drawn && `${colour ? `<span style="color:${colour}">${drawn}</span>` : drawn} `}${bold(text)}`;
  };
  // A line taken out keeps its place in the story so no ID moves; the client is shown only what is promised.
  const live = story.acceptance.filter((line) => !line.removed);
  const alone = () => listed(live.map((line) => `${inline(line.text)}${listed(subs(line))}`));
  const count = () => `<p><strong>${proofHeading(proof.lines.filter((line) => line.mark === "checked").length, proof.lines.length)}</strong></p>`;
  const layouts = {
    // A line's own points are in the list above, so one that ends "shows:" goes without its colon here.
    after: () => `${alone()}${count()}${listed(live.map((line) => `${marked(line, line.text.replace(/\s*:([*`]*)$/, "$1"))}${listed(said(line))}`))}`,
    list: () => `${count()}${listed(live.map((line) => `${marked(line)}${listed([...subs(line), ...said(line)])}`))}`,
    quoted: () => `${count()}${live.map((line) => `<p>${marked(line)}</p>${listed(subs(line))}<blockquote>${said(line).map((each) => `<p>${each}</p>`).join("")}</blockquote>`).join("")}`,
  };
  const criteria = how.size ? layouts[look.layout]() : alone();
  // The heading has a line of its own: sync finds the comment by it.
  return `<blockquote><p>${MARK} ${escapeHtml(pinnedNote(botName))}</p></blockquote><p><strong>${HEADING}</strong></p><p>${inline(story.as)}</p>${criteria}${pullsHtml(pulls)}`;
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
 * What the board should hold for each live story: { id, name, group, values, comment, story, proven }; `pulls` lists
 * every pull request, while board.show.pullRequests is on, `on` holds the features that are on, and `proven` is whether the comment says how its lines were checked.
 */
export function wanted(context, { git = () => "", env = {}, pulls = null, on = null } = {}) {
  const { config, tracked, files } = context;
  const present = new Set(tracked);
  const read = (path) => (present.has(path) ? files(path) : "");
  const order = read(config.buildOrder.file);
  const rows = storyRows(config, order, read(config.buildOrder.done));
  const doneChunks = [...new Set([...rows.values()].flat().filter((lane) => lane.state === "done").map((lane) => lane.chunk))];
  const prs = chunkPrs(git, config.buildOrder.done, doneChunks);
  const repo = prs.size || pulls ? repoUrl(git, env) : null;
  const proofs = ["summary", "steps"].includes(config.board.proof) ? proofReader(config, read, { plain: plainProof(config, on ?? featuresOn(config, context.root), read), cited: () => namedInCode(context, { tests: true, any: true }) }) : null;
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
      comment: commentHtml(story, config.board.bot.name, listed, proof, { layout: config.board.proofLayout, marks: config.board.proofMarks }),
      // gh failed this once: a comment already on the board keeps its list, so the next run that reads it edits nothing.
      holdComment: Boolean(listed?.partial && pulls.problem && !pulls.lasting),
      // The pull request of the lane finished last, or null; sync never clears a link it cannot work out.
      pr: pr ? { url: `${repo}/pull/${pr.number}`, text: `#${pr.number}` } : null,
      delivery,
      proven: Boolean(proof),
      // Built, with lines to check, and no proof file says how one was proven: the comment leaves the part out, so the run says it.
      unproven: Boolean(proofs) && !proof && !story.removed && status === "done" && story.acceptance.some((line) => !line.removed),
      story,
    };
  });
}

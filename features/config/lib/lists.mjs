// The closed sets of words some settings take, as choices on the settings page,
// read from where the kit keeps them, so a rubric or a doc it gains is there to pick.

import { readdirSync } from "node:fs";

import { BLOCK_KINDS, FEATURES, RICH_TYPES } from "../../ask/lib/blocks.mjs";
import { CHOICES } from "./config.mjs";
import { ROWS } from "./presentation.mjs";

const docsIn = (folder) => readdirSync(new URL(`../../../sync/${folder}/`, import.meta.url)).filter((file) => file.endsWith(".md")).map((file) => file.slice(0, -3)).sort();

/** The languages the kit has review rules for. */
export const LANGUAGES = docsIn("languages");

const kindWords = ROWS.flatMap((row) => row.settings).find(({ path }) => path === "kind").options;
/** The kinds of project, which one part of it may have for itself. */
export const KINDS = Object.keys(CHOICES.kind).map((id) => ({ id, label: kindWords[id].label, why: kindWords[id].line }));

const DOC_NAMES = { "ai-tools": "Each AI tool's files", asking: "When the agent asks", branches: "Branches", "build-order": "The plan of work", "code-standards": "Code standards", "data-standards": "Data standards", efficiency: "Wasting less", "four-steps": "The four steps of the work", ids: "ID numbers", overview: "Overview", "performance-standards": "Speed standards", "project-kinds": "Kinds of project", releasing: "Releasing", "test-data-formats": "Test data: formats", "test-data-process": "Test data: how it is made", tools: "Tools and packages", "writing-docs": "Writing docs" };
/** The kit's docs a project may take, each by the name `docs.synced` holds. */
export const KIT_DOCS = [...docsIn("workflow").map((id) => ({ id, label: DOC_NAMES[id] ?? id })), ...docsIn("root").map((id) => ({ id: `root/${id}`, label: `${id}.md` }))];

const PART_NAMES = {
  text: "Plain text", code: "Code", stats: "Figures", table: "Tables", diff: "Before and after", chart: "Charts", diagram: "Diagrams", erd: "Data models", timeline: "Timelines", board: "Boards", pictures: "Pictures",
  scale: "Questions on a scale", grid: "Questions in a grid", buckets: "Sorting into groups", edits: "Edits to accept or reject", form: "Forms",
  bulk: "Answering many at once", outline: "The list of questions", palette: "The command list", pins: "Comments on a picture", compare: "Comparing two pictures", regions: "Marked parts of a picture", followups: "Follow-up questions", owners: "Who a question is for", live: "Live progress", replies: "Your replies", more: "Asking for more", history: "Earlier answers", changes: "What changed since", notify: "Notifications", tabcount: "The count on the browser tab", waiting: "Whether an agent waits", motion: "Movement",
};
/** The parts a question page can leave out. The settings page is made of one of them, which is not offered: with it off, no page could turn it back on. */
export const PAGE_PARTS = [...BLOCK_KINDS.filter((id) => !["questions", "part"].includes(id)), ...RICH_TYPES.filter((id) => id !== "settings"), ...FEATURES].map((id) => ({ id, label: PART_NAMES[id] ?? id }));

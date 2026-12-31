// The board's part of a chunk's evidence page: what the client and the team asked for on the chunk's stories, and what came of
// each, from the feedback log. It asks the board nothing.

import { plain, table } from "../../shared/markdown.mjs";
import { plural } from "../../shared/words.mjs";
import { logRows, OUTCOMES } from "./lib/log.mjs";

/** The feedback on the chunk's stories, as { title, said, todo, body }, or null when no log is kept in the project. */
export function evidence({ config, read, stories }) {
  const text = read(config.logs.feedback);
  if (!text) return null;
  const rows = logRows(text).filter((row) => stories.includes(row.story));
  const title = "Client feedback";
  if (!rows.length) return { title, said: "None is logged on its stories.", todo: [], body: ["None is logged on its stories."] };
  const counts = Object.keys(OUTCOMES).map((outcome) => [outcome, rows.filter((row) => row.outcome === outcome).length]).filter(([, count]) => count);
  const fresh = rows.filter((row) => row.outcome === "new");
  return {
    title,
    said: `${plural(rows.length, "point")} on its stories: ${counts.map(([outcome, count]) => `${count} ${outcome}`).join(", ")}.`,
    todo: fresh.length ? [`Decide on ${plural(fresh.length, "point")} of feedback on ${[...new Set(fresh.map((row) => row.story))].join(", ")}, in ${config.logs.feedback}`] : [],
    body: table(["Story", "What they ask", "Type", "Outcome", "Led to"], rows.map((row) => [row.story, row.text, row.type, row.outcome, row.ledTo].map((each) => plain(each, 400)))),
  };
}

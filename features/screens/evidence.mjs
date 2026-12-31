// The screens' part of a chunk's evidence page: each design frame that shows a story of the chunk, whether a check reaches
// it, and its built picture when the project keeps one.

import { allScreens, builtPath, gateProblems, unreached } from "../docs/lib/screens.mjs";
import { areaOf } from "../docs/lib/stories.mjs";
import { listed, plain, table } from "../../shared/markdown.mjs";
import { plural } from "../../shared/words.mjs";

/** The screens' part, as { title, said, todo, body }, or null when the project lists no screens. */
export function evidence({ root, config, tracked, chunk, stories, closed, link }) {
  const all = allScreens(root, config);
  if (!all.length) return null;
  const title = "Screens";
  const frames = all.filter((screen) => screen.framed && screen.stories.some((story) => stories.includes(story)));
  if (!frames.length) return { title, said: "No designed screen shows its stories.", todo: [], body: ["No designed screen shows its stories."] };
  const state = (screen) => {
    const gap = unreached(screen.reach);
    if (!gap) return screen.reach ? "opened by a check" : "no Reach";
    return gap.kind === "waiting" ? `waits on ${gap.chunk}` : gap.kind === "cannot" ? `cannot be opened by a check: ${gap.reason}` : "not reached";
  };
  const reached = frames.filter((screen) => screen.reach && !unreached(screen.reach)).length;
  const missing = new Set(gateProblems(frames, chunk, stories).map((line) => line.split(" shows ")[0]));
  const rows = frames.map((screen) => {
    const area = areaOf(config, screen.stories.find((story) => stories.includes(story)));
    const picture = area ? builtPath(config, area.id, screen.name) : "";
    return [plain(screen.name, 120), plain(screen.stories.join(", "), 200), plain(state(screen), 300), tracked.includes(picture) ? link(picture) : ""];
  });
  return {
    title,
    said: `${reached} of ${plural(frames.length, "designed screen")} ${reached === 1 ? "is" : "are"} opened by a check.`,
    todo: closed && missing.size ? [`Have a check open ${listed([...missing])}, as npx wf screens --gate ${chunk} says`] : [],
    body: table(["Screen", "Stories", "State", "As built"], rows),
  };
}

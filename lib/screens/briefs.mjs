// The listed screens as briefs for the screen-reader agent, and
// `wf screens --brief`, which writes them.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { captionLines } from "../../features/design/lib/storyboard.mjs";
import { screensHere } from "./context.mjs";

/** Pictures one screen-reader agent reads, so each agent's context stays small. */
export const PICTURES_IN_A_BRIEF = 24;

/**
 * The listed screens as briefs for the screen-reader agent: each screen's
 * name, why it is listed, its stories, what its row says it shows, and its
 * pictures. A brief holds whole screens, up to `size` pictures, so a run of
 * one picture a screen needs fewer readers than one with narrow and stress
 * pictures. A screen with more pictures than that has a brief of its own.
 */
export function briefs(items, screens, size = PICTURES_IN_A_BRIEF) {
  const rows = new Map(screens.map((screen) => [screen.name, screen]));
  const groups = [];
  let held = 0;
  for (const item of items) {
    const count = Math.max(1, item.pictures.length);
    if (!groups.length || held + count > size) {
      groups.push([]);
      held = 0;
    }
    groups.at(-1).push(item);
    held += count;
  }
  const out = [];
  for (const group of groups) {
    const lines = [];
    for (const item of group) {
      const row = rows.get(item.name) ?? {};
      const [lead, ...bullets] = captionLines(row.caption);
      lines.push(
        `## ${item.name}`,
        "",
        `- Listed: ${item.why}${item.framed ? "" : ", no frame"}`,
        `- Stories: ${(row.stories ?? []).join(", ") || "none"}`,
        `- Shows: ${lead ?? "(no caption)"}`,
        ...bullets.map((bullet) => `  - ${bullet}`),
        "- Pictures:",
        ...item.pictures.map((path) => `  - ${path}${path.endsWith("-pair.png") ? " (frame left, app right)" : ""}`),
        "",
      );
    }
    out.push(lines.join("\n"));
  }
  return out;
}

/** Write the briefs to .cache/screens/briefs, and print each path and the reader's model. */
export function writeBriefs(ctx) {
  const items = existsSync(ctx.toRead) ? JSON.parse(readFileSync(ctx.toRead, "utf8")) : [];
  const dir = join(ctx.out, "briefs");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  briefs(items, screensHere(ctx)).forEach((text, at) => {
    const path = join(dir, `brief-${at + 1}.md`);
    writeFileSync(path, text);
    console.log(path);
  });
  console.log(items.length ? `Run one screen-reader a brief, on ${ctx.config.screens.readerModel}.` : "Nothing listed to read.");
}

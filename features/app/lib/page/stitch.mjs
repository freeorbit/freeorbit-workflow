// `page <file>` for the tauri kind: WebKit shoots only the window, so the
// whole page is the window's tallest scrolling box, shot a window at a time
// and joined with ImageMagick, so what is below the fold is seen too.

import { readFileSync, rmSync, writeFileSync } from "node:fs";

import { magickProgram } from "../../../../shared/platform.mjs";
import { sh, sleep } from "../../../../shared/process.mjs";
import { BESIDE, LEAVE, SCROLLER, SCROLL_TO, STILL } from "./page.mjs";

/**
 * Shoot the page to `out` a window at a time and join the shots. Resolves with how many windows it took.
 * It runs ImageMagick through the kit's own sh, not one the driver passes, since the driver has none.
 */
export async function stitchPage(p, out, capture) {
  const box = JSON.parse(await p.evaluate(SCROLLER));
  // Only the windows after the first need it, read once a dialog's backdrop is gone.
  let beside = null;
  const parts = [];
  let overlap = 0;
  try {
    for (let top = 0, i = 0; ; i++) {
      const at = Math.min(top, box.max);
      overlap = top - at;
      await p.evaluate(`(${SCROLL_TO})(${at})`);
      await sleep(150);
      const size = JSON.parse(await p.evaluate("JSON.stringify([innerWidth, innerHeight])"));
      const part = `${out}.part${i}.png`;
      writeFileSync(part, await capture(p, size[0], size[1]));
      parts.push(part);
      if (at >= box.max) break;
      // What stays put in the window is drawn once, in the first.
      if (i === 0) {
        await p.evaluate(STILL);
        beside = JSON.parse(await p.evaluate(BESIDE));
      }
      top += box.step;
    }
  } finally {
    await p.evaluate(LEAVE);
    await p.evaluate(`(${SCROLL_TO})(0)`);
  }
  // The first window shows the whole screen, as wide as the window, down to the
  // box's foot. The rest show only the box, at its place across, so the sidebar
  // and the status bar are not repeated; beside it is the colour that stood there.
  const width = readFileSync(parts[0]).readUInt32BE(16);
  const scale = width / JSON.parse(await p.evaluate("innerWidth"));
  const [x, y, w, h] = box.box.map((n) => Math.round(n * scale));
  const args = [];
  args.push("(", parts[0], "-gravity", "northwest", "-crop", `${width}x${y + h}+0+0`, "+repage", ")");
  for (const [i, part] of parts.slice(1).entries()) {
    const chop = i === parts.length - 2 ? Math.round(overlap * scale) : 0;
    args.push("(", part, "-gravity", "northwest", "-crop", `${w}x${h - chop}+${x}+${y + chop}`, "+repage",
      "-background", beside[0], "-splice", `${x}x0`,
      "-gravity", "northeast", "-background", beside[1], "-splice", `${Math.max(0, width - x - w)}x0`, ")");
  }
  // No date chunks, so the same page always gives the same bytes and the same hash.
  let joined;
  try {
    joined = sh(magickProgram(), [...args, "-gravity", "northwest", "-append", "-define", "png:exclude-chunks=date,time", out]);
  } finally {
    for (const part of parts) rmSync(part, { force: true });
  }
  if (!joined.ok) throw new Error(`magick could not join the shots:\n${joined.out}`);
  return parts.length;
}

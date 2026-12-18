// What every step of `wf screens` starts from: one run's context, the
// project's screens, the accepted pictures, and the areas a run is narrowed
// to, with which runs are review runs and why a screen is read again. The
// run is run.mjs, the accept accept.mjs, the lists scope.mjs, the briefs
// briefs.mjs.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { allScreens } from "../../../lib/docs/screens.mjs";
import { recordDir } from "./state.mjs";

/**
 * One run's context: the project, its config, where the run keeps its
 * pictures, and the app instance and browser mode it shoots with. Passed to
 * each step, so a second run in one process never sees the last one's.
 */
export function runContext(root, config) {
  const out = join(root, ".cache/screens");
  const record = recordDir(root);
  const latest = join(out, "latest");
  return {
    root,
    config,
    out,
    latest,
    // The record is shared by every worktree; the run's pictures and lists are this checkout's own.
    record,
    accepted: join(record, "accepted.json"),
    run: join(latest, "run.json"),
    toRead: join(out, "to-read.json"),
    state: join(record, "state.json"),
    instance: 0,
    // Whether this run's web browsers run headless, from where it shows; set by run(), and by a worker from its job.
    headless: null,
    // Where this run's apps show: screen, virtual, or headless; set by run().
    show: null,
  };
}
export const screensHere = (ctx) => allScreens(ctx.root, ctx.config);

/** The accepted hashes. Older ones named the two pictures wide and narrow. */
export function migrate(kept) {
  return Object.fromEntries(
    Object.entries(kept).map(([name, hashes]) => {
      const { wide, narrow, ...rest } = hashes;
      return [name, { ...(wide ? { "wide-default": wide } : {}), ...(narrow ? { "narrow-stress": narrow } : {}), ...rest }];
    }),
  );
}

/** The accepted hashes as kept; an entry that is not hashes is no accepted picture. */
export function readAccepted(ctx) {
  if (!existsSync(ctx.accepted)) return {};
  let kept;
  try {
    kept = JSON.parse(readFileSync(ctx.accepted, "utf8"));
  } catch {
    throw new Error(`${ctx.accepted} is not JSON, so what was accepted is unknown: mend it, or remove it, and then every screen is due until accepted`);
  }
  const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  return isRecord(kept) ? migrate(Object.fromEntries(Object.entries(kept).filter(([, hashes]) => isRecord(hashes)))) : {};
}

/** The areas --area names, or null without it. Throws on an area the config does not have. */
export function areasOf(args, config) {
  const at = args.indexOf("--area");
  if (at < 0) return null;
  const ids = (args[at + 1] ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  const have = config.areas.filter((area) => area.docs).map((area) => area.id);
  const unknown = ids.filter((id) => !have.includes(id));
  if (ids.length === 0 || unknown.length) throw new Error(`usage: --area ${have.join("|")}, or several joined by commas${unknown.length ? `; no area ${unknown.join(", ")}` : ""}`);
  return ids;
}

/** Only the screens whose list is in one of these areas. */
export function inAreas(screens, ids, root, config) {
  if (!ids) return screens;
  const files = config.areas.filter((area) => ids.includes(area.id) && area.docs).map((area) => join(root, area.docs, config.design.screens));
  return screens.filter((screen) => files.includes(screen.file));
}

/** The review runs, the widest first: a run that names two is the widest. A sample is the narrowest, a short list the agent picked. */
export const REVIEW_MODES = ["deep", "targeted", "light", "sample"];
/** Whether a review run is the chunk end's: its accept is the last run and clears a deferral. A sample is a look before one, and is neither. */
export const chunkEnd = (mode) => REVIEW_MODES.includes(mode) && mode !== "sample";

/**
 * Why a screen must be read again, from its hashes now and when accepted:
 * "new", "app changed", "frame changed", "both", or null when nothing did.
 * Only the pictures taken now count; one never taken before makes it new.
 */
export function why(now, kept) {
  if (!kept) return "new";
  const shots = Object.keys(now).filter((key) => key !== "frame");
  if (shots.some((key) => !(key in kept))) return "new";
  const app = shots.some((key) => now[key] !== kept[key]);
  const frame = (now.frame ?? null) !== (kept.frame ?? null);
  if (app && frame) return "both";
  if (app) return "app changed";
  if (frame) return "frame changed";
  return null;
}

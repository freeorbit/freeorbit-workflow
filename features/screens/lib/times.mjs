// How long a chunk-end review run took on this computer, kept so the next
// estimate is measured: `.cache/screens/times.json`.
//
//   { "review": { "seconds": 5.4, "jobs": 4, "show": "virtual", "screens": 310, "at": "…" } }
//
// Only a --light, --targeted, or --deep run that took Default alone and shot every screen
// is kept: a run that failed stops early or waits out timeouts, and one that
// took more pictures a screen has another pace, so neither says how long the
// next Default run takes. A run by name is not kept, since nothing estimates
// one, nor is a sample, a few screens whose time is mostly the apps starting.
//
// The file is this checkout's, like the run's pictures: a time is a fact
// about this computer, not about the project. It is read as text from
// outside the kit, so each field is checked before it is used or shown.

import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { writeWhole } from "../../../shared/files.mjs";

/** Seconds a screen when no review run was timed here: a guess, and said to be one. */
export const SECONDS_A_SHOT = 3;
/** A run shorter than this is mostly the apps starting, so it is not kept as a measure. */
export const TIMED_FROM = 10;
/** The most seconds a screen a kept time may say; past it, the file is not a measure. */
const SLOWEST = 600;
const SHOWS = ["screen", "virtual", "headless"];

const timesPath = (root) => join(root, ".cache/screens/times.json");

/** The times kept here; {} when none, or when the file is not theirs. */
export function readTimes(root) {
  try {
    const kept = existsSync(timesPath(root)) ? JSON.parse(readFileSync(timesPath(root), "utf8")) : {};
    return kept && typeof kept === "object" && !Array.isArray(kept) ? kept : {};
  } catch {
    return {};
  }
}

/**
 * Keep how long a review run's shooting took, as seconds a screen with every
 * app it ran at once counted in. Null, and nothing kept, for a run with a
 * screen that `failed`, one that took other `shots` than Default alone, a
 * short one, and when the file cannot be written: an estimate is a
 * convenience, and never ends a run.
 */
export function keepTime(root, { screens, failed = 0, shots = ["wide-default"], ms, jobs, show, now = new Date() }) {
  if (failed || shots.length !== 1 || shots[0] !== "wide-default" || !(screens >= TIMED_FROM) || !(ms > 0)) return null;
  const time = { seconds: Math.round(ms / screens / 100) / 10, jobs, show, screens, at: now.toISOString() };
  try {
    mkdirSync(dirname(timesPath(root)), { recursive: true });
    writeWhole(timesPath(root), `${JSON.stringify({ review: time }, null, 1)}\n`);
  } catch {
    return null;
  }
  return time;
}

/**
 * The seconds a screen to estimate a review run from: the last one measured
 * here, else the guess. A kept time is used only when its seconds are a
 * number a run could take; its jobs, where it showed, and its screens are
 * passed on only when each is what the kit writes.
 */
export function paceOf(times) {
  const kept = times?.review;
  const seconds = Math.round(Number(kept?.seconds) * 10) / 10;
  if (!kept || typeof kept.seconds !== "number" || !(seconds > 0) || seconds > SLOWEST) return { seconds: SECONDS_A_SHOT, measured: false };
  const whole = (n, most) => (Number.isInteger(n) && n >= 1 && n <= most ? n : undefined);
  return { seconds, measured: true, jobs: whole(kept.jobs, 16), show: SHOWS.includes(kept.show) ? kept.show : undefined, screens: whole(kept.screens, 100_000) };
}

/** About how many minutes `screens` take at a pace, at least one when there is any. */
export const minutesFor = (screens, pace) => (screens ? Math.max(1, Math.round((screens * pace.seconds) / 60)) : 0);

/** How an estimate was made, in a few words, for a line or a page. */
export const paceWords = (pace) => (pace.measured ? `as the last review run went: ${pace.seconds} s a screen${pace.jobs ? `, ${pace.jobs} at once` : ""}` : `a guess of ${pace.seconds} s a screen; no review run was timed here yet`);

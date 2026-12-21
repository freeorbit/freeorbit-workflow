// Today's date as a person writes it: in this computer's time zone, and the latest anywhere on Earth.

/** Today in this computer's time zone, as YYYY-MM-DD. */
export function localToday(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/**
 * The latest date anywhere on Earth now: the date at UTC+14, the furthest
 * ahead any time zone runs. A date a person writes can be no later than this,
 * wherever they or the check run. Comparing against the runner's own today
 * failed a date written in Australia (UTC+11) on a CI runner in UTC, still on
 * the day before (2026-11-11, PR #45); today plus a day would let through a
 * date no time zone has reached yet.
 */
export function latestToday(now = new Date()) {
  return new Date(now.getTime() + 14 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// A check's result as the tracks and their gates say it: OK with an optional note, WARN or FAIL with why, or SKIP with why.

/** A check that passed, with a note to show beside it, if any. */
export const ok = (note = "") => ({ status: "OK", note });

/** A check that found something to look at and holds nothing up, with what. */
export const warn = (note) => ({ status: "WARN", note });

/** A check that failed, with what to do. */
export const fail = (note) => ({ status: "FAIL", note });

/** A check that did not apply here, with why. */
export const skip = (note) => ({ status: "SKIP", note });

/** Whether a command's run, as spawnSync gives it, exited 0. */
export const passes = (result) => result.status === 0;

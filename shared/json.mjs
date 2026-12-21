// Reading a JSON file the kit writes whole: once, with a fallback for one not
// there or broken; its stamp, which says whether it changed; and a poll's
// read, kept by that stamp, so a file read every few seconds is parsed again
// only once it changed.

import { readFileSync, statSync } from "node:fs";

/** A JSON file, a byte-order mark before it or none, or `fallback` when it is not there or does not parse. */
export function readJson(file, fallback = null) {
  try {
    return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}

/** A file's stamp from its stat: its time, inode, and size, since a file written whole twice in one millisecond keeps its time. */
export const stamped = (st) => `${st.mtimeMs}:${st.ino}:${st.size}`;

/** A file as it is now, as its stamp, or null when it is not there. */
export function stampOf(file) {
  const st = statSync(file, { throwIfNoEntry: false });
  return st ? stamped(st) : null;
}

// The files a poll reads, as last parsed, by path, with the stamp they had: up to four a page, its live status,
// replies, asks, and more. Each is written whole, by a rename, so a new write is a new inode. What is kept is frozen,
// since every reader shares it. At most KEPT_FILES files, 250 pages' worth, and KEPT_BYTES of them are kept, the
// least read going first; a file larger than a tenth of that is read each time.
const KEPT_FILES = 1000;
const KEPT_BYTES = 32 * 1024 * 1024;
const kept = new Map();
let keptBytes = 0;

const unkeep = (file) => {
  keptBytes -= kept.get(file)?.size ?? 0;
  kept.delete(file);
};

const frozen = (value) => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const each of Object.values(value)) frozen(each);
  }
  return value;
};

/**
 * A JSON file for a poll, or `fallback`: parsed again only once its stamp
 * changed, and frozen, as every reader shares it. Read `fresh` to change and
 * write it: then it is parsed now, as a copy of its own, and nothing is kept.
 */
export function keptJson(file, fallback = null, { fresh = false } = {}) {
  const st = statSync(file, { throwIfNoEntry: false });
  if (!st) {
    unkeep(file);
    return fallback;
  }
  if (fresh) return readJson(file, fallback);
  const stamp = stamped(st);
  const was = kept.get(file);
  if (was?.stamp === stamp) {
    kept.delete(file);
    kept.set(file, was);
    return was.value;
  }
  let value;
  try {
    value = frozen(JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")));
  } catch {
    return fallback;
  }
  unkeep(file);
  if (st.size > KEPT_BYTES / 10) return value;
  kept.set(file, { stamp, value, size: st.size });
  keptBytes += st.size;
  while (kept.size > KEPT_FILES || keptBytes > KEPT_BYTES) unkeep(kept.keys().next().value);
  return value;
}

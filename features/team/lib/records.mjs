// The team server's record files in `<data>/team/`, each read once and kept
// in memory with an index by the key every request looks one up by: a
// session or a kit token by its hash, a member by name. Only the server
// writes them, so a sign-in check reads no file and walks no list (PERF-1).

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { writeWhole } from "../../../shared/files.mjs";

/** A secret's or a code's SHA-256, the only form of it kept. */
export const hash = (secret) => createHash("sha256").update(String(secret)).digest("hex");
/** Whether two hashes are the same, in a time that does not depend on where they differ. */
export const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
/** A new secret: 32 random bytes. */
export const fresh = () => randomBytes(32).toString("base64url");

// What each file is looked up by. The first record of a key wins, as a find over the list would give it.
const INDEXES = {
  "sessions.json": { secret: (s) => s?.secret },
  "members.json": { name: (m) => m?.name, secret: (m) => m?.secret },
};

function indexed(name, list) {
  const by = {};
  for (const [index, keyOf] of Object.entries(INDEXES[name] ?? {})) {
    const map = new Map();
    for (const record of list) {
      const key = keyOf(record);
      if (typeof key === "string" && key && !map.has(key)) map.set(key, record);
    }
    by[index] = map;
  }
  return { list, by };
}

/**
 * The record files in `team`, the server's `<data>/team/` folder. `read`
 * gives a copy of a file's list to change and `write`; `find` gives the kept
 * record an index names, shared with every caller, so it is read, never
 * changed. A write keeps a copy of what it wrote, so a record once found
 * stays as it was: what a caller holds across a wait is that moment's.
 */
export function keptRecords(team) {
  mkdirSync(team, { recursive: true, mode: 0o700 });
  const file = (name) => join(team, name);
  const kept = new Map();
  const load = (name, key) => {
    if (!kept.has(name)) {
      let list = [];
      try {
        const value = JSON.parse(readFileSync(file(name), "utf8"));
        if (Array.isArray(value?.[key])) list = value[key];
      } catch {
        // None yet.
      }
      kept.set(name, indexed(name, list));
    }
    return kept.get(name);
  };
  return {
    file,
    read: (name, key) => structuredClone(load(name, key).list),
    find: (name, key, index, value) => load(name, key).by[index]?.get(value) ?? null,
    write(name, key, list) {
      writeWhole(file(name), `${JSON.stringify({ [key]: list }, null, 2)}\n`);
      kept.set(name, indexed(name, structuredClone(list)));
    },
  };
}

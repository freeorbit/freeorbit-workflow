// Each team member's own settings on the team server: the look, what they
// show, their inbox's filters, and what they are told of, one file each.

import { createHash } from "node:crypto";
import { join } from "node:path";

import { readSettings, writeSettings } from "../../../ask/lib/view/settings.mjs";
import { NAME } from "../store.mjs";

/**
 * Each member's own settings, one file each in the team's folder, read once
 * and kept in memory, as the server keeps the rest: the look, what they
 * show, their inbox's filters, and what they are told of. Nothing for a
 * caller with no name.
 */
export function memberSettings(folder) {
  const cache = new Map();
  // Named for the person in lower case with a digest of their exact name, so two names that differ by case never share a
  // file on a disk that does not tell case apart, and a name such as CON is never a device's.
  const file = (name) => join(folder, `${name.toLowerCase()}-${createHash("sha256").update(name).digest("hex").slice(0, 8)}.json`);
  const known = (name) => typeof name === "string" && NAME.test(name);
  return {
    read(name) {
      if (!known(name)) return {};
      if (!cache.has(name)) cache.set(name, readSettings(file(name)));
      return cache.get(name);
    },
    write(name, changed) {
      if (!known(name)) return changed;
      const next = writeSettings(changed, file(name), this.read(name));
      cache.set(name, next);
      return next;
    },
  };
}

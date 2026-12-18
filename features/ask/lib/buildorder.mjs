// The chunks of the build order a question left for later may be asked again at: Later's "Ask again" offers them, and
// wf ask record takes one only when the build order still lists it.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { chunkRows } from "../../docs/lib/shape.mjs";
import { CHUNK_ID } from "../../docs/lib/lanes.mjs";

/** The most chunks "Ask again" offers: the build order's next ones, enough to pick from. */
const LATER_CHUNKS = 40;

/**
 * The chunks a question left for later may be asked again at, for the
 * page's "Ask again": each { id, title } of the build order not yet done,
 * in its order, the first 40 for the picker, or `all` of them; none when
 * there is no build order.
 */
export function laterChunks(root, config, { all = false } = {}) {
  const file = config?.buildOrder?.file;
  if (!root || !file || !existsSync(join(root, file))) return [];
  const rows = chunkRows(readFileSync(join(root, file), "utf8")).filter((row) => CHUNK_ID.test(row.chunk) && !/^done\b/i.test(row.status));
  return (all ? rows : rows.slice(0, LATER_CHUNKS)).map((row) => ({ id: row.chunk, title: String(row.title).slice(0, 120) }));
}

/** Whether a chunk is one the build order still has to do, any of them, not only those the picker offers. */
export const stillToDo = (root, config, id) => laterChunks(root, config, { all: true }).some((c) => c.id === id);


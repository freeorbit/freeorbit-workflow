// Run an async step over a list a few at a time, so a run over many pages
// never opens a request for each at once to the team server.

/** How many requests to the team server a run has open at once. */
export const POOL = 6;

/**
 * `step(item, i)` for each item, at most `size` at once, in the list's
 * order; resolves to the results in that order, or rejects with the first
 * error, as Promise.all does. After an error no step starts: no one waits
 * for its result.
 */
export async function inPool(items, step, size = POOL) {
  const results = new Array(items.length);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try {
        results[i] = await step(items[i], i);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return results;
}

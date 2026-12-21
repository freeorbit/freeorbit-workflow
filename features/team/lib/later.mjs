// The questions left for later on a team server: the page of them (features/ask/lib/life/later.mjs), published for the
// roles they need, the team's on one page and a client's on another, and a page's state there.

import { buildPage } from "../../ask/lib/page.mjs";
import { laterPage } from "../../ask/lib/life/later.mjs";
import { asker } from "../../ask/lib/view/hub.mjs";
import { pageAddress, pageState, publishPage } from "./client.mjs";
import { prFor } from "./origin.mjs";

export { answerWords, laterPage, laterPageId, plainAnswer } from "../../ask/lib/life/later.mjs";

/** A page's state there, or null when it is not there; a server that does not answer still throws. */
export const stateOf = (team, id, opts = {}) => pageState(team, id, opts).catch((err) => {
  if (err.status === 404) return null;
  throw err;
});

/**
 * Publish the questions left for later on one source page as their pages:
 * the team's on one, a client's on another, so a client sees no team
 * answer. A page already there as it is now is left alone. `memo` keeps who
 * asks, the pull request, and the pages' states read already across one
 * run. Gives, for each page, { id, address, unchanged, hash, items }, or
 * { items, error } for one that could not be sent.
 */
export async function publishLater({ root, view, config, kinds, team }, { source, items, date }, memo = {}) {
  memo.asker ??= asker(root);
  memo.states ??= new Map();
  // The team's questions on one page; any other's, the client's or a name's, on another.
  const roles = new Set((config.roles ?? []).filter((role) => role !== "client"));
  // A role with a specialty, such as developer:frontend, is its role's.
  const isTeam = (needs) => roles.has(needs) || roles.has(String(needs).split(":")[0]);
  const groups = [items.filter((it) => isTeam(it.needs)), items.filter((it) => !isTeam(it.needs))].filter((g) => g.length);
  const out = [];
  for (const group of groups) {
    try {
      const link = source?.onServer && source.spec ? pageAddress(team, source.spec.id) : null;
      const { raw, carried, later } = laterPage({ source, items: group, branch: memo.asker.branch, link, date, isTeam });
      const { spec } = buildPage(root, view, raw, kinds, {}, { asker: memo.asker, ctx: { config }, carried, later });
      const there = memo.states.has(spec.id) ? memo.states.get(spec.id) : await stateOf(team, spec.id);
      // An archived page, out of everyone's inbox, is sent again, which brings it back, though it is as it was.
      const unchanged = there?.hash === spec.hash && !there.archived;
      if (!unchanged && memo.origin === undefined) memo.origin = await prFor(root, memo.asker.branch);
      const address = unchanged ? pageAddress(team, spec.id) : await publishPage(team, view, spec, { kinds, config, name: config.project?.name || team.project, root, origin: memo.origin });
      out.push({ id: spec.id, address, unchanged, hash: spec.hash, items: group });
    } catch (err) {
      out.push({ items: group, error: err.message });
    }
  }
  return out;
}

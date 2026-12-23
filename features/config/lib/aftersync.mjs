// Brings a project in step with a config just written: its docs, its agent
// files, and its GitHub files, as `wf docs sync`, `wf ai:sync`, and `wf github
// sync` do; and says what no sync can do, such as the branch ruleset on GitHub.
// `wf config set` and `wf features --from` run it after they write.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { syncDocs } from "../../docs/lib/sync/sync.mjs";
import { ruleset, rulesetBlocked, syncGithub, unpinnedActions } from "../../git/lib/github.mjs";
import { reconcile } from "../../setup/lib/ai.mjs";
import { loadConfig, matcher } from "./config.mjs";
import { DEFAULTS } from "./defaults.mjs";
import { rolesBlock } from "./roles.mjs";
import { featuresOn } from "./switches.mjs";

const PATH = /\/|\.\w+$/;

/** Each text setting that names a path, a folder in it or an ending such as .md, with its value before and after, where the two differ. */
function movedPaths(was, now, known = DEFAULTS) {
  return Object.entries(known).flatMap(([key, normal]) => {
    const [from, to] = [was?.[key], now?.[key]];
    if (normal && typeof normal === "object" && !Array.isArray(normal)) return movedPaths(from, to, normal);
    return typeof from === "string" && typeof to === "string" && from !== to && to && PATH.test(from) ? [[from, to]] : [];
  });
}

/** What a change of config leaves for a person, a line each: the ruleset and labels on GitHub, files and areas whose setting now names another place or prefix, the Who decides block, and OpenCode's old files. */
export function byHand(root, was, now) {
  const lines = [];
  const rulesOf = (config) => ruleset(config, featuresOn(config, root));
  // The ruleset is on GitHub, out of a sync's reach: one applied before may require a check whose workflow went.
  if (!rulesetBlocked(now) && !isDeepStrictEqual(rulesOf(was), rulesOf(now))) lines.push("The branch ruleset now requires other checks or reviews: if this repository has one, apply it again from npx wf github ruleset.");
  const labels = ({ github }) => [github.labels, github.issueTemplates];
  if (!isDeepStrictEqual(labels(was), labels(now))) lines.push("The labels on GitHub are not changed: npx wf github labels compares them, and with --write makes them so.");
  const kept = now.areas.map((area) => [was.areas.find(({ id }) => id === area.id), area]).filter(([before]) => before);
  const folders = kept.filter(([before, area]) => before.docs && area.docs && before.docs !== area.docs).map(([before, area]) => [before.docs, area.docs]);
  for (const [before, area] of kept) if (before.prefix !== area.prefix) lines.push(`Area ${area.id}'s prefix is now ${area.prefix}: its IDs in the docs and the code still start with ${before.prefix}, and are changed by hand.`);
  for (const [, folder] of folders) if (!matcher(now.stories.files)(`${folder}/user-stories.md`)) lines.push(`stories.files does not name ${folder}/user-stories.md, so its stories are not read: add it with npx wf config set stories.files.`);
  for (const [from, to] of [...movedPaths(was, now), ...folders]) if (existsSync(join(root, from)) && !existsSync(join(root, to))) lines.push(`${from} is where it was, and the config now names ${to}: move it, and the links to it.`);
  // Sync writes the block into the AGENTS.md it writes; a project that takes no kit AGENTS.md has only its own.
  if (now.docs.synced && !now.docs.synced.includes("root/AGENTS") && rolesBlock(was) !== rolesBlock(now)) lines.push("Who decides what has changed: npx wf roles --write puts it in AGENTS.md.");
  if (was.ai.tools.includes("opencode") && !now.ai.tools.includes("opencode") && [".opencode", "opencode.json"].some((file) => existsSync(join(root, file)))) lines.push("OpenCode is no longer in ai.tools: delete .opencode/ and opencode.json.");
  return lines;
}

/**
 * Run each sync over the config as it now is, and print what each did, then what is left by hand since `was`, the config
 * before. One that fails is said, and the others still run. Returns the exit code: 1 with something a sync could not
 * bring in step.
 */
export async function syncAll(root, was, log = console.log) {
  const now = loadConfig(root);
  for (const line of byHand(root, was, now)) log(line);
  const left = [];
  const step = async (name, run) => {
    try {
      left.push(...((await run()) ?? []));
    } catch (error) {
      left.push(`wf ${name}: ${error.message}`);
    }
  };
  await step("docs sync", () => {
    const notes = [];
    for (const path of syncDocs(root, now, undefined, { note: (line) => notes.push(line) })) log(`${path}: written`);
    for (const line of notes) log(line);
  });
  await step("ai:sync", async () => (await reconcile(root, { write: true, tools: now.ai.tools })).problems);
  // An action the project's own workflows name by a tag is worth saying, and is not this change's doing.
  await step("github sync", () => {
    const own = unpinnedActions(root);
    // The config is read again, as ai:sync moves a project off the 1.x plugins by writing its switches there.
    const github = syncGithub(root, loadConfig(root), { write: true });
    if (github.changed) log(`.github: ${github.changed} updated`);
    for (const line of own) log(line);
    return github.problems.filter((line) => !own.includes(line));
  });
  for (const line of left) log(line);
  if (left.length) return 1;
  log("Docs, agent files, and GitHub files are in step. Run npx wf doc:check, which names any link of yours to a doc a switch took away, then commit .workflow/config.json and what sync changed.");
  return 0;
}

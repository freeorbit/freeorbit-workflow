// `wf features --ask`: an ask page with one choice per feature, auto, on, or
// off, each saying what it does now and what turning it off removes; and
// `wf features --from <ask id> [--write]`, which reads the page's answers,
// refuses a set that leaves a feature on without one it requires, or a switch
// the config changed too since the page was built, and writes the switches into
// .workflow/config.json, then the docs, the agent files, and the GitHub files.

import { FEATURES, featureLine, featureStates, requireProblems } from "../../index.mjs";

/** The page's id, unless the person names another. */
export const PAGE_ID = "features";

/** The grid question's id, whose rows are the features: this, or this and the time its page was asked for. */
const QUESTION = "switches";
const isGrid = (id) => id === QUESTION || String(id).startsWith(`${QUESTION}-`);

/**
 * The ask page's spec: one grid, a row per feature and a column per switch, each set as it is now, so Send changes
 * nothing unasked. A page built again starts from the answers given before to the questions it still asks; here those
 * would be sent as picks over a config changed by hand since, so `asked`, another each time, makes the grid a new
 * question, and each page starts from the config as it is.
 */
export function featuresSpec(states, id = PAGE_ID, asked = "") {
  const rows = FEATURES.map((feature) => {
    const state = states.find((each) => each.id === feature.id);
    // The why is the registry's line, which features/config/test/featurespage.test.mjs holds to the page's 160 characters.
    return { id: feature.id, label: `${feature.id}, ${state.on ? "on" : "off"} now`, why: featureLine(feature) };
  });
  return {
    id,
    title: "Which features this project uses",
    template: "batch",
    // Never published to a team server, where any member could answer it: the switches are the owner's, on this machine.
    local: true,
    // The grid is new each time, which is no change to tell the person of.
    off: ["changes"],
    intro: `Each feature's switch. Off removes its commands, skills, gates, and docs; no data goes. After Send: npx wf features --from ${id}, then again with --write.`,
    questions: [
      {
        id: asked ? `${QUESTION}-${asked}` : QUESTION,
        role: "owner",
        text: "Which features should this project use?",
        type: "grid",
        // A switch needs a pick: "You decide" and "Later" would leave it as it is without a word.
        defer: false,
        rows,
        options: [
          { id: "auto", label: "Auto", why: "On while the wf plugin is enabled, or for the board, team server, and screen check, while its setting is set." },
          { id: "on", label: "On", why: "On whatever is installed or set. A feature that needs another needs that one on too." },
          { id: "off", label: "Off", why: "Its commands refuse, its skills stop, and its gates, checks, and docs are left out; its data stays." },
        ],
        recommended: Object.fromEntries(states.map((state) => [state.id, state.value])),
        why: "Each switch as it is now, so sending the page changes nothing you did not pick.",
      },
    ],
  };
}

const WORDS = ["auto", "on", "off"];
const switchNow = (config, id) => config.features?.[id] ?? "auto";

/** The switches a page's answers pick, by feature, from its grid's rows; a feature left unanswered keeps its switch. */
export function chosenSwitches(answers, config) {
  const [, grid] = Object.entries(answers?.answers ?? answers ?? {}).find(([id]) => isGrid(id)) ?? [];
  const rows = grid?.rows ?? {};
  return Object.fromEntries(FEATURES.map(({ id }) => [id, WORDS.includes(rows[id]) ? rows[id] : switchNow(config, id)]));
}

/**
 * The picks held against a config that may have changed since the page was built: { built, switches, kept, clashes }. The page
 * was built with each switch as it was, its grid's `recommended`. One the page leaves as it was takes the config's
 * value now, and `kept` says so; one changed in both, to different words, is a clash, which stops the write.
 */
export function sincePageBuilt(spec, picked, config) {
  const built = spec?.questions?.find((question) => isGrid(question.id))?.recommended ?? {};
  const switches = { ...picked };
  const kept = [];
  const clashes = [];
  for (const { id } of FEATURES) {
    const [was, now, pick] = [built[id], switchNow(config, id), picked[id]];
    if (!WORDS.includes(was) || was === now || pick === now) continue;
    if (pick === was) {
      switches[id] = now;
      kept.push(`${id}: kept ${now}, as the config has it now; the page was built with ${was}`);
    } else clashes.push(`${id}: the page picks ${pick}, but the config changed from ${was} to ${now} after the page was built`);
  }
  return { built, switches, kept, clashes };
}

/**
 * What the picked switches would do: { switches, changes, problems }. `changes` names each feature whose switch or
 * state moves; `problems` each feature the picks leave on without one it requires, which stops the write.
 */
export function planSwitches(config, plugins, switches) {
  const before = featureStates(config, plugins);
  const after = featureStates({ ...config, features: switches }, plugins);
  const changes = after.flatMap((state, i) => {
    const was = before[i];
    if (state.value === was.value && state.on === was.on) return [];
    return [`${state.id}: ${was.value} to ${state.value}, ${was.on ? "on" : "off"} to ${state.on ? "on" : "off"}`];
  });
  return { switches, changes, problems: requireProblems(after) };
}

/** The switches that move, as the config writer's edits: auto is the default, so it is left out of the file. */
export const switchEdits = (config, switches) => FEATURES.filter(({ id }) => switches[id] !== switchNow(config, id)).map(({ id }) => ({ path: `features.${id}`, value: switches[id] }));

/**
 * `wf features --ask [id]` prints the page's spec, for `npx wf ask page -`; `wf features --from <id> [--write]` reads
 * its answers and says what they change, and with --write applies them: the config, then wf docs sync, wf ai:sync, and
 * wf github sync.
 * Returns the exit code, as `wf features check` does: 1 for picks that leave a requirement off, or, once the switches are
 * written, for a file a sync could not bring in step, which it names; and 2 when it cannot
 * say: a bad call, a page with no answers or answers to an older page, a switch changed in the config too since the page
 * was built, or a file it cannot read.
 */
export async function runFeaturesPage(root, args, log = console.log) {
  const { existsSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { loadConfig } = await import("./config.mjs");
  const { enabledPlugins } = await import("./switches.mjs");
  const { planEdits, writePlan } = await import("./write.mjs");
  const { syncAll } = await import("./aftersync.mjs");
  const { offerLines, startersFor } = await import("./set.mjs");
  const { answersPath, ID, readSpec } = await import("../../ask/lib/life/store.mjs");
  const { readJsonFile } = await import("../../../shared/json.mjs");
  const { VIEW_DIR } = await import("../../ask/lib/view/view.mjs");
  const [flag, id = PAGE_ID, ...rest] = args;
  // The id names a file under .cache/view, so it is a page id or nothing.
  if (!ID.test(id)) {
    log(`${id} is not an ask page's id: lowercase letters, digits, and dashes`);
    return 2;
  }
  const write = rest.includes("--write");
  if (flag !== "--ask" && (flag !== "--from" || rest.some((arg) => arg !== "--write"))) {
    log("Usage: wf features --ask [id] | npx wf ask page -    then    wf features --from <id> [--write]");
    return 2;
  }
  let config;
  let plugins;
  try {
    config = loadConfig(root);
    plugins = enabledPlugins(root);
  } catch (error) {
    log(`wf features: ${error.message}`);
    return 2;
  }
  if (flag === "--ask") {
    log(JSON.stringify(featuresSpec(featureStates(config, plugins), id, Date.now().toString(36)), null, 2));
    return 0;
  }
  const view = join(root, VIEW_DIR);
  if (!existsSync(answersPath(view, id))) {
    log(`No answers for ${id}; send the page first, and wait for it with npx wf ask wait ${id}.`);
    return 2;
  }
  let answers;
  try {
    answers = readJsonFile(answersPath(view, id), `.cache/view/answers/${id}.json`);
  } catch (error) {
    log(`wf features: ${error.message}; send the page again`);
    return 2;
  }
  // Only answers to the page as it is now: a page built again keeps its last round's answers until the next Send.
  const spec = readSpec(view, id);
  if (!spec || answers.hash !== spec.hash) {
    log(`The answers for ${id} are to an older page, or there is no page; answer the page as it is now, then run this again.`);
    return 2;
  }
  const { built, switches: picks, kept, clashes } = sincePageBuilt(spec, chosenSwitches(answers, config), config);
  for (const clash of clashes) log(`FAIL ${clash}`);
  if (clashes.length) {
    log(`Nothing written: build the page again with npx wf features --ask ${id} | npx wf ask page -, and pick on it as the config is now.`);
    return 2;
  }
  for (const line of kept) log(line);
  const { switches, changes, problems } = planSwitches(config, plugins, picks);
  for (const problem of problems) log(`FAIL ${problem}`);
  if (problems.length) {
    log("Nothing written: pick again on the page, or change the switches in .workflow/config.json.");
    return 1;
  }
  for (const line of changes) log(line);
  const edits = switchEdits(config, switches);
  let plan;
  try {
    plan = planEdits(root, edits, plugins);
  } catch (error) {
    log(`wf features: ${error.message}`);
    return 2;
  }
  for (const problem of plan.problems) log(`FAIL ${problem}`);
  if (plan.problems.length) {
    log("Nothing written.");
    return 1;
  }
  const command = `npx wf config set ${edits.map(({ path, value }) => `${path} ${value}`).join(" ")} --starters --write`;
  for (const line of offerLines(startersFor(root, plan, edits, plugins), command)) log(line);
  if (!write) {
    log(changes.length ? "A dry run; --write applies it, then runs wf docs sync, wf ai:sync, and wf github sync." : "The picks change nothing.");
    return 0;
  }
  try {
    writePlan(plan);
  } catch (error) {
    log(`wf features: ${error.message}`);
    return 2;
  }
  // Synced even when the switches were already written, so a run a failed sync stopped can be run again to finish.
  log(changes.length ? ".workflow/config.json: features written" : "The picks change nothing in the config; the docs, agent files, and GitHub files are synced to it anyway.");
  // Against the switches the page was built with, so one turned off by hand since counts, and so does a run again after a sync failed.
  return syncAll(root, { ...config, features: { ...config.features, ...built } }, log);
}

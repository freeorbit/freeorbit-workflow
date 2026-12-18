// `wf features --ask`: an ask page with one choice per feature, auto, on, or
// off, each saying what it does now and what turning it off removes; and
// `wf features --from <ask id> [--write]`, which reads the page's answers,
// refuses a set that leaves a feature on without one it requires, and writes
// the switches into .workflow/config.json, then the docs and the agent files.

import { FEATURES, featureLine, featureStates, requireProblems } from "./features.mjs";

/** The page's id, unless the person names another. */
export const PAGE_ID = "features";

/** The grid question's id, whose rows are the features. */
const QUESTION = "switches";

/** The ask page's spec: one grid, a row per feature and a column per switch, each set as it is now, so Send changes nothing unasked. */
export function featuresSpec(states, id = PAGE_ID) {
  const rows = FEATURES.map((feature) => {
    const state = states.find((each) => each.id === feature.id);
    // The why is the registry's line, which test/featurespage.test.mjs holds to the page's 160 characters.
    return { id: feature.id, label: `${feature.id}, ${state.on ? "on" : "off"} now`, why: featureLine(feature) };
  });
  return {
    id,
    title: "Which features this project uses",
    template: "batch",
    // Never published to a team server, where any member could answer it: the switches are the owner's, on this machine.
    local: true,
    intro: `Each feature's switch. Off removes its commands, skills, gates, and docs; no data goes. After Send: npx wf features --from ${id}, then again with --write.`,
    questions: [
      {
        id: QUESTION,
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

/** The switches a page's answers pick, by feature, from its grid's rows; a feature left unanswered keeps its switch. */
export function chosenSwitches(answers, config) {
  const rows = (answers?.answers ?? answers ?? {})[QUESTION]?.rows ?? {};
  return Object.fromEntries(FEATURES.map((feature) => {
    const choice = rows[feature.id];
    return [feature.id, ["auto", "on", "off"].includes(choice) ? choice : config.features?.[feature.id] ?? "auto"];
  }));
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

/** The project's config file text with `features` set to `switches`, auto ones left out; the key goes when all are auto. */
export function withSwitches(raw, switches) {
  const set = Object.fromEntries(Object.entries(switches).filter(([, value]) => value !== "auto"));
  const next = { ...raw };
  if (Object.keys(set).length) next.features = set;
  else delete next.features;
  return `${JSON.stringify(next, null, 2)}\n`;
}

/**
 * `wf features --ask [id]` prints the page's spec, for `npx wf ask page -`; `wf features --from <id> [--write]` reads
 * its answers and says what they change, and with --write applies them: the config, then wf docs sync and wf ai:sync.
 * Returns the exit code, as `wf features check` does: 1 for picks that leave a requirement off, and 2 when it cannot
 * say: a bad call, a page with no answers or answers to an older page, or a file it cannot read.
 */
export async function runFeaturesPage(root, args, log = console.log) {
  const { existsSync, mkdirSync, readFileSync, writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { loadConfig, parseJson } = await import("./config/config.mjs");
  const { reconcile } = await import("../features/setup/lib/ai.mjs");
  const { enabledPlugins } = await import("./switches.mjs");
  const { answersPath, ID, readSpec } = await import("../features/ask/lib/store.mjs");
  const { readJsonFile } = await import("../shared/process.mjs");
  const { VIEW_DIR } = await import("../features/ask/lib/view/view.mjs");
  const { syncDocs } = await import("../features/docs/lib/sync/sync.mjs");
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
    log(JSON.stringify(featuresSpec(featureStates(config, plugins), id), null, 2));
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
  const { switches, changes, problems } = planSwitches(config, plugins, chosenSwitches(answers, config));
  for (const problem of problems) log(`FAIL ${problem}`);
  if (problems.length) {
    log("Nothing written: pick again on the page, or change the switches in .workflow/config.json.");
    return 1;
  }
  for (const line of changes) log(line);
  if (!write) {
    log(changes.length ? "A dry run; --write applies it, then runs wf docs sync and wf ai:sync." : "The picks change nothing.");
    return 0;
  }
  if (changes.length) {
    const file = join(root, ".workflow", "config.json");
    const raw = existsSync(file) ? parseJson(readFileSync(file, "utf8")) : {};
    mkdirSync(join(root, ".workflow"), { recursive: true });
    writeFileSync(file, withSwitches(raw, switches));
    log(".workflow/config.json: features written");
  } else log("The picks change nothing in the config; the docs and agent files are synced to it anyway.");
  // Synced even when the switches were already written, so a run a failed sync stopped can be run again to finish.
  const next = loadConfig(root);
  const notes = [];
  for (const path of syncDocs(root, next, undefined, { note: (line) => notes.push(line) })) log(`${path}: written`);
  for (const line of notes) log(line);
  const { problems: left } = await reconcile(root, { write: true, tools: next.ai.tools });
  for (const line of left) log(line);
  if (left.length) return 1;
  log("Docs and agent files are in step. Commit .workflow/config.json and what sync changed.");
  return 0;
}

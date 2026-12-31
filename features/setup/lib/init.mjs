// `wf init <answers.json>`: set up a new project from the answers the
// workflow-init skill collects. It writes the config, the logs, each area's
// first docs, the docs index, the package scripts, and the Claude Code
// settings, then syncs the kit's docs, the agent settings, the hooks, and the
// GitHub files. A file that already exists is never overwritten; init says so
// and leaves it for the person to merge.
//
// The answers:
//
//   { "project": "Atlas NX", "team": "team",
//     "people": [{ "name": "Ana", "handle": "ana-gh", "email": "ana@example.com", "roles": ["owner"] }],
//     "scopes": ["app", "review", "workflow"],
//     "areas": [{ "id": "app", "prefix": "APP", "docs": "docs/app" }],
//     "plugins": ["core", "review", "testdata", "design"],
//     "kit": { "tag": "v0.21.0" },
//     "config": { "design": { "source": "png" }, "ai": { "tools": ["claude"] } } }

import { FEATURES, featureStates, hook, MARKETPLACE, OLD_PLUGINS, PLUGIN, requireProblems } from "../../index.mjs";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { merge, parseJson, soonRefused, unknownKeys, valueProblems } from "../../config/lib/config.mjs";
import { areaProblems } from "../../config/lib/areas.mjs";
import { SCHEMA_LINK } from "../../config/lib/doc.mjs";
import { decisionFiles, emptyFile } from "../../docs/lib/logs/decisions.mjs";
import { emptyOpen, emptyResolved } from "../../docs/lib/logs/questions.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { withViewServer } from "../../ask/lib/view/view.mjs";
import { roleProblems } from "../../config/lib/roles.mjs";
import { relativeInside } from "../../../shared/files.mjs";
import { gitProgram } from "../../../shared/shell.mjs";
import { remoteBase } from "./survey.mjs";

export const KIT_REPO = "freeorbit/freeorbit-workflow";
export const PLUGINS = OLD_PLUGINS;

const rel = (from, to) => path.posix.relative(path.posix.dirname(from), to);
const lines = (...parts) => `${parts.flat().join("\n")}\n`;
export { AI_TOOLS } from "./ai.mjs";
import { AI_TOOLS } from "./ai.mjs";

/**
 * The features on in a project init sets up, from its config: its switches, with the wf plugin on, as the
 * .claude/settings.json init writes turns it on. The registry's rule, as config/lib/switches.mjs reads it once the
 * settings are there.
 */
export const initFeatures = (config) => new Set(featureStates(config, [PLUGIN]).filter((state) => state.on).map((state) => state.id));

/** The problems with a set of answers, before anything is written. `kept`: the project has a config already, which init keeps, so the answers' features are not the ones it will have. */
export function answerProblems(answers, { kept = false } = {}) {
  const problems = [];
  for (const key of ["project", "people", "areas", "plugins"]) if (!answers[key]?.length) problems.push(`answers: ${key} is missing`);
  if (!answers.kit?.tag) problems.push("answers: kit.tag is missing, such as v0.21.0");
  for (const name of answers.plugins ?? []) if (!PLUGINS.includes(name)) problems.push(`answers: no kit plugin ${name}; one of ${PLUGINS.join(", ")}`);
  if (answers.plugins && !answers.plugins.includes("core")) problems.push("answers: plugins must include core");
  for (const area of answers.areas ?? []) {
    // init writes each area's first docs, so here its folder must be said.
    problems.push(...areaProblems([{ ...area, docs: area.docs ?? "" }]).map((problem) => `answers: ${problem}`));
  }
  const config = configFrom(answers);
  problems.push(...unknownKeys(config).map((key) => `answers: config has ${key}, which the kit does not know`));
  for (const tool of config.ai?.tools ?? []) if (!AI_TOOLS.includes(tool)) problems.push(`answers: ai.tools has ${tool}; one of ${AI_TOOLS.join(", ")}`);
  if (config.ai?.tools && !config.ai.tools.length) problems.push("answers: ai.tools is empty; name claude, opencode, codex, or several");
  const full = merge(DEFAULTS, config);
  for (const file of [...starterFiles(full, answers.plugins ?? []).keys()]) if (!relativeInside(file)) problems.push(`answers: ${file} is not a path inside the project`);
  // A bad value, such as a branch pattern that does not compile, stops init before it writes anything.
  // So does what a config that loads is only warned of: a new one has no reason to start with it.
  if (!problems.length) problems.push(...valueProblems(merge(DEFAULTS, config), config).map((problem) => `answers: ${problem}`));
  if (!problems.length) problems.push(...soonRefused(merge(DEFAULTS, config), config).map(({ text }) => `answers: ${text}`));
  if (!problems.length) problems.push(...roleProblems(merge(DEFAULTS, config)));
  // A feature on without one it needs, such as e2e with no stack picked, is a set-up wf doctor fails from its first run.
  if (!problems.length && !kept) problems.push(...requireProblems(featureStates(merge(DEFAULTS, config), [PLUGIN])).map((problem) => `answers: ${problem}`));
  return problems;
}

/** Where the review's own docs go, in the first area's folder: review.threatModel and review.hotPaths. */
export function reviewDocs(areas) {
  const docs = areas[0]?.docs ?? "docs";
  return { threatModel: `${docs}/threat-model.md`, hotPaths: `${docs}/hot-paths.md` };
}

/** The project's .workflow/config.json from the answers. */
export function configFrom(answers) {
  const areas = answers.areas ?? [];
  // The parts the owner picked, as switches: each feature whose 1.x plugin was not picked starts off. The answer keeps
  // the plugins' names, which the workflow-init skill asks by.
  const picked = answers.plugins ?? [];
  const off = FEATURES.filter((feature) => feature.auto.plugins && !feature.auto.plugins.some((name) => picked.includes(name)));
  // The threat model and the hot paths doc are the review's, so a project that starts without it names neither.
  const review = off.some((feature) => feature.id === "review") ? {} : { review: reviewDocs(areas) };
  // The release skill's prepare branch and commit are release/..., so a project with the release plugin has that scope.
  const scopes = [...new Set([...(answers.scopes ?? []), ...areas.map((area) => area.id), ...((answers.plugins ?? []).includes("release") ? ["release"] : []), "workflow"])];
  const base = {
    // An editor reads each setting's meaning, default, and reason from the schema wf docs sync writes.
    $schema: SCHEMA_LINK,
    project: answers.project,
    team: answers.team ?? (answers.people?.length > 1 ? "team" : "solo"),
    people: answers.people,
    scopes,
    areas,
    ...review,
    stories: { files: areas.map((area) => `${area.docs}/user-stories.md`) },
    // npx --no runs the project's own wf and never fetches one: the registry's wf is another project's.
    tracks: { check: "npx --no wf check", fullCheck: "npx --no wf check --all" },
    // The docs check is the one step every project has from the start; Step 3 adds the stack's.
    check: { steps: [{ name: "docs", command: "npx --no wf doc:check" }] },
  };
  if (off.length) base.features = Object.fromEntries(off.map((feature) => [feature.id, "off"]));
  const reviewers = (answers.people ?? []).filter((person) => (person.roles ?? []).includes("reviewer"));
  if (base.team === "team" && reviewers.length === 1) base.github = { adminBypass: true };
  // A repository whose base branch is not main, such as master or develop: the hooks keep it, and the checks, the
  // ID clashes, and the board's sync compare with it.
  const branch = String(answers.base ?? "").replace(/^origin\//, "");
  if (branch && branch !== "main" && branch !== "HEAD") {
    base.design = { base: branch };
    base.branches = { protected: [branch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "release/\\d+\\.\\d+"] };
    base.board = { branch };
  }
  return merge(base, answers.config ?? {});
}

/** A link from a file to one of the kit's workflow docs, `doc` without .md, with an optional #anchor. */
const workflowLink = (config) => (from, doc, anchor = "") => `${rel(from, `${config.docs.workflow}/${doc}.md`)}${anchor}`;

/** The build order, each area's chunk notes beside it, and the done list, as [path, text]. */
function buildOrderFiles(config) {
  const { buildOrder, areas } = config;
  const order = buildOrder.file;
  const areaFile = (area) => `${path.posix.dirname(order)}/build-order/${area.id}.md`;
  const workflow = workflowLink(config);
  const doneColumns = ["Chunk", "Title", "Who", "Stories", "Area", "What it builds", "Likely new libraries", "Status", "Detail", "For the client"];
  return [
    [
      order,
      lines(
        "# Build order",
        "",
        `The order every area's stories are built in, chunk by chunk. How it is made, and what each status means, are in [build-order.md](${workflow(order, "build-order")}). Finished chunks are in [the done list](${rel(order, buildOrder.done)}).`,
        "",
        "## Areas",
        "",
        "| Area | Stories | Frames | Architecture | Build |",
        "| --- | --- | --- | --- | --- |",
        areas.map((area) => `| [${area.id}](${rel(order, areaFile(area))}) | Not started | Not started | Not started | Not started |`),
        "",
        "## Chunks",
        "",
        buildOrder.groups.flatMap((group) => [`### ${group}`, "", "None.", ""]),
      ),
    ],
    ...areas.map((area) => [areaFile(area), lines(`# ${area.id} build order`, "", `The ${area.id} area's chunk notes: what a chunk row in the [build order](${rel(areaFile(area), order)}) holds that its row has no room for. A done chunk keeps a one-line note, and its Plan: and Runbook: lines.`, "", "## Chunk notes", "", "None yet.")]),
    [buildOrder.done, lines("# Finished chunks", "", "Every finished chunk, with what it delivered, newest last. Ids name a chunk and are not always the build sequence.", "", `| ${doneColumns.join(" | ")} |`, `|${" --- |".repeat(doneColumns.length)}`)],
  ];
}

/** The logs, empty: the questions, the review ledger and its closed list, troubleshooting, efficiency, the e2e runs with e2e picked, and the decisions, as [path, text]. */
function logFiles(config, plugins) {
  const { logs } = config;
  const workflow = workflowLink(config);
  const files = [];
  const add = (file, text) => files.push([file, text]);
  add(logs.openQuestions, emptyOpen({ decisions: rel(logs.openQuestions, logs.decisions), resolved: rel(logs.openQuestions, logs.questionsResolved) }));
  add(logs.questionsResolved, emptyResolved({ decisions: rel(logs.questionsResolved, logs.decisions), open: rel(logs.questionsResolved, logs.openQuestions) }));
  add(
    logs.ledger,
    lines(
      "# Review findings",
      "",
      "Last reviewed: none.",
      "Deep reviewed: none.",
      "Deferred: none.",
      "",
      `Rubric: [code-standards.md](${workflow(logs.ledger, "code-standards")}). Process: the \`code-review-ledger\` skill, which alone writes the ledger, and a finding keeps its ID for good. Each pull request's runs and findings are in a file of its own in \`${logs.ledgerReviews}/\`, so two pull requests do not conflict; \`npx wf ledger summary\` puts them all in one page.`,
      "",
      "## Light runs",
      "",
      "None.",
      "",
      "## Findings",
      "",
      "None.",
      "",
      "## About this file",
      "",
      "Part of the review ledger, which only `npx wf ledger` writes. A finding stays in the file that raised it and changes there, whatever its status, until `npx wf ledger prune` files it, or folds its file into its week's.",
    ),
  );
  add(logs.ledgerClosed, lines("# Closed review findings", "", "One row per finding closed over a week ago, filed here by `npx wf ledger prune`, newest first, each linking to its details in the closed folder, one file per week or month it closed in. Statuses rejected, accepted-risk, accepted-cost, and verified and superseded while logs.ledgerKeep archives them. Nothing reads this file in full: search it for a path or a few title words, then look a finding up by its ID.", "", "## Summary", "", "| ID | Severity | Status | Title | Where |", "| --- | --- | --- | --- | --- |"));
  add(logs.troubleshooting, lines("# Troubleshooting", "", "Issues we ran into, newest group first, so the next person or agent does not debug them again. Add an entry in the same change that fixes an issue that took real debugging, including one fixed by a workaround or left open.", "", "Each entry has a short title, the date, and a status (Fixed, Workaround, Open, Harmless, or Avoid), then the symptom with the exact error text, the cause, and the fix."));
  add(
    logs.efficiencyLog,
    lines(
      "# Efficiency log",
      "",
      `Real wasted effort and the change it led to, oldest row first. The hypothesis and its test are in [efficiency.md](${workflow(logs.efficiencyLog, "efficiency")}). No waste, no row.`,
      "",
      "Held? is `Not yet tested`, `Yes`, `No`, or `Dropped`.",
      "",
      "| Date | Area | What happened | Who corrected | Change | Held? |",
      "| --- | --- | --- | --- | --- | --- |",
    ),
  );
  if (plugins.includes("e2e")) {
    add(logs.e2eRuns, lines("# E2E runs", "", "One row per run of the `e2e-test` skill, oldest first, to judge whether it earns its cost.", "", "| Date | Area and journeys | Drafts | Kept after replay | Accepted | Also caught elsewhere | Tokens |", "| --- | --- | --- | --- | --- | --- | --- |"));
  }
  for (const file of decisionFiles(config)) add(file.path, `${emptyFile(file)}`);
  return files;
}

/** Each area's stories and flows, and its screen list with design picked, as [path, text]. */
function areaFiles(config, plugins) {
  const workflow = workflowLink(config);
  return config.areas.flatMap((area) => {
    const stories = `${area.docs}/user-stories.md`;
    const flows = `${area.docs}/user-flows.md`;
    const files = [
      [stories, lines(`# ${area.id} user stories`, "", `The ${area.id} area's stories, \`${area.prefix}-\`, in the shape [writing-docs.md](${workflow(stories, "writing-docs", "#story-shape")}) gives. Step 1 writes them; each one's acceptance lines are its test.`)],
      [flows, lines(`# ${area.id} user flows`, "", `How a person moves through the ${area.id} area's stories, in the shape [writing-docs.md](${workflow(flows, "writing-docs", "#flows")}) gives. Written in Step 1, beside the stories.`)],
    ];
    if (plugins.includes("design")) {
      const screens = `${area.docs}/${config.design.screens}`;
      const pictures = `${config.design.review}/${area.id}`;
      const how = config.design.source === "png" ? "exported from the design tool as PNG" : "drawn as HTML and rendered";
      files.push([screens, lines(`# ${area.id} screens`, "", `The ${area.id} area's frames, ${how}, under \`${pictures}/<section>/\`. One section per screen-list heading, and one row per frame. Step 2 writes them.`)]);
    }
    return files;
  });
}

/**
 * The threat model and the hot paths doc, while the review is on in the config init writes, as [path, { template }]:
 * writeStarter fills each from the review's starters, which its hook gives only while it is on. configFrom leaves out
 * their paths when the review is not picked, which turns it off.
 */
function reviewFiles(config) {
  if (!initFeatures(config).has("review")) return [];
  return [
    ...(config.review.threatModel ? [[config.review.threatModel, { template: "threat-model" }]] : []),
    ...(config.review.hotPaths ? [[config.review.hotPaths, { template: "hot-paths" }]] : []),
  ];
}

/** The files a new project starts with, by path, from its full config. */
export function starterFiles(config, plugins) {
  return new Map([...buildOrderFiles(config), ...logFiles(config, plugins), ...areaFiles(config, plugins), ...reviewFiles(config), [config.docs.index, indexFile(config, plugins)]]);
}

/** The docs index: the kit's tables between markers, and a table of each area's own docs. */
export function indexFile(config, plugins) {
  const index = config.docs.index;
  const link = (file) => `[${file.replace(/^docs\//, "")}](${rel(index, file)})`;
  const rows = config.areas.flatMap((area) => [
    `| ${link(`${area.docs}/user-stories.md`)} | The ${area.id} area's stories. |`,
    `| ${link(`${area.docs}/user-flows.md`)} | The ${area.id} area's flows. |`,
    ...(plugins.includes("design") ? [`| ${link(`${area.docs}/${config.design.screens}`)} | The ${area.id} area's screen list: each frame, its stories, and how the app reaches it. |`] : []),
  ]);
  const review = initFeatures(config).has("review");
  if (review && config.review.threatModel) rows.push(`| ${link(config.review.threatModel)} | What is protected, who could attack it, and where trust changes. Drafted at the first area's Step 3. |`);
  if (review && config.review.hotPaths) rows.push(`| ${link(config.review.hotPaths)} | Where the product spends its time, how large its data gets, and each hot path's budget. Drafted at the first area's Step 3. |`);
  return lines(
    `# ${config.project} docs`,
    "",
    "What the product is, in a paragraph, goes here.",
    "",
    "## Status",
    "",
    `Where each area stands is in ${link(config.buildOrder.file)}. \`npx wf doc:facts\` prints it.`,
    "",
    "## Words we use",
    "",
    "<!-- wf:index words -->",
    "<!-- /wf:index words -->",
    "",
    "## Workflow",
    "",
    "The workflow kit's docs, synced by `npx wf docs sync`:",
    "",
    "<!-- wf:index workflow -->",
    "<!-- /wf:index workflow -->",
    "",
    "## Logs",
    "",
    "Append-only records that grow every chunk. Never read one whole: `npx wf doc:find <ID, date, or heading>` prints just that entry.",
    "",
    "<!-- wf:index logs -->",
    "<!-- /wf:index logs -->",
    "",
    "## Areas",
    "",
    "| Doc | What it holds |",
    "| --- | --- |",
    rows,
    "",
    "## Adding something",
    "",
    "A new doc gets a row here. A new area gets an entry in `areas` in `.workflow/config.json`, its folder, a row in the build order's Areas table, and its own file beside the build order.",
  );
}

/** package.json with the kit as a dev dependency and its scripts, keeping the project's own. */
export function withPackage(text, config, tag) {
  const pkg = text ? parseJson(text) : { name: config.project.toLowerCase().replace(/[^a-z0-9]+/g, "-"), private: true };
  pkg.scripts = {
    prepare: "wf hooks install",
    check: "wf check",
    "check:tools": "wf tools",
    "doc:check": "wf doc:check",
    "doc:facts": "wf doc:facts",
    "doc:find": "wf doc:find",
    ...pkg.scripts,
  };
  // A prepare of the project's own, such as husky, which points git at its own hooks, runs first, then the kit's turns them on.
  const own = pkg.scripts.prepare;
  if (!/\bwf hooks install\b/.test(own)) pkg.scripts.prepare = `${own} && wf hooks install`;
  pkg.devDependencies = { ...pkg.devDependencies, "freeorbit-workflow": `git+https://github.com/${KIT_REPO}.git#${tag}` };
  return `${JSON.stringify(pkg, null, 2)}\n`;
}

/** .claude/settings.json with the kit's marketplace at the tag and its one plugin on, keeping the project's own. */
export function withSettings(text, tag) {
  const settings = text ? parseJson(text) : {};
  settings.enabledPlugins = { ...settings.enabledPlugins, [`${PLUGIN}@${MARKETPLACE}`]: true };
  settings.extraKnownMarketplaces = { ...settings.extraKnownMarketplaces, "freeorbit-workflow": { source: { source: "github", repo: KIT_REPO, ref: tag } } };
  return `${JSON.stringify(settings, null, 2)}\n`;
}

/** .gitignore with the kit's working folders, keeping the project's own lines. */
export function withIgnore(text) {
  // "/node_modules", "node_modules", and "node_modules/" all ignore the folder.
  const plain = (line) => line.trim().replace(/^\//, "").replace(/\/$/, "");
  const have = new Set((text ?? "").split("\n").map(plain));
  const add = ["node_modules/", ".cache/"].filter((line) => !have.has(plain(line)));
  if (!add.length) return text;
  return `${text ? `${text.replace(/\n*$/, "")}\n\n` : ""}# The workflow kit's working folders.\n${add.join("\n")}\n`;
}

/** git in the project, "" when it fails, as the survey reads it. */
const gitOrNothing = (root) => (args) => {
  try {
    return execFileSync(gitProgram(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
};

/**
 * What init writes into `root` from the answers `given`, with nothing written: the config, the starter files, and package.json,
 * .claude/settings.json, .claude/launch.json, and .gitignore merged with what the project has. A file init does not
 * merge is never overwritten, and everything is read and checked before the first write, so a bad file stops init with
 * nothing changed. `templates`, by name, fills the review's starters; by default the review's files.mjs gives them.
 * Returns { file, text, what } for each file: written, merged, kept, or, for one that is in step, null.
 */
export function starterPlan(root, given, { templates } = {}) {
  // With no base in the answers, the remote's default branch is the base, as the survey reads it.
  const answers = given.base ? given : { ...given, base: remoteBase(gitOrNothing(root)) };
  const read = (file) => (existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), "utf8") : null);
  // Everything is read and checked before the first write, so a bad file stops init with nothing changed.
  const parsed = (file) => {
    const text = read(file);
    try {
      return text === null ? null : (parseJson(text), text.replace(/^\uFEFF/, ""));
    } catch (error) {
      throw new Error(`${file} is not valid JSON (${error.message}); fix it, then run init again`, { cause: error });
    }
  };
  const kept = parsed(".workflow/config.json");
  // A config the project already has wins, so the starter files agree with it.
  const config = merge(DEFAULTS, kept ? JSON.parse(kept) : configFrom(answers));
  const plan = [[".workflow/config.json", `${JSON.stringify(configFrom(answers), null, 2)}\n`, false]];
  // Only while the review is on does starterFiles name a template, and only then is the review's hook file loaded.
  const starters = () => (templates ??= hook("review", "files", initFeatures(config)).starterTemplates());
  for (const [file, text] of starterFiles(config, answers.plugins)) plan.push([file, text?.template ? starters()[text.template] : text, false]);
  plan.push(["package.json", withPackage(parsed("package.json"), config, answers.kit.tag), true]);
  plan.push([".claude/settings.json", withSettings(parsed(".claude/settings.json"), answers.kit.tag), true]);
  // Ask pages and question sheets open in a browser pane from this server, and send their answers to it.
  plan.push([".claude/launch.json", withViewServer(parsed(".claude/launch.json")), true]);
  const ignore = withIgnore(read(".gitignore"));
  if (ignore !== read(".gitignore")) plan.push([".gitignore", ignore, true]);
  const outside = plan.map(([file]) => file).filter((file) => !relativeInside(file));
  if (outside.length) throw new Error(`refusing to write outside the project: ${outside.join(", ")}`);

  return plan.map(([file, text, merges]) => {
    const full = path.join(root, file);
    const there = existsSync(full);
    if (there && !merges) return { file, text, what: "kept, already there" };
    return { file, text, what: !there ? "written" : readFileSync(full, "utf8") === text ? null : "merged" };
  });
}

/** Write what starterPlan plans. Returns [path, what happened] for each file, those in step already left out. */
export function writeStarter(root, given, options = {}) {
  const plan = starterPlan(root, given, options).filter(({ what }) => what);
  for (const { file, text, what } of plan) {
    if (what.startsWith("kept")) continue;
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return plan.map(({ file, what }) => [file, what]);
}

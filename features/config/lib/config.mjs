// Loads a project's .workflow/config.json over the kit's defaults, and finds
// the project from where the agent or person runs, never from the kit's own
// location (K0: an installed kit lives elsewhere).

import { execFileSync } from "node:child_process";
import { closeSync, existsSync, lstatSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, posix } from "node:path";

import { DEFAULTS } from "./defaults.mjs";
import { readJsonFile } from "../../../shared/json.mjs";
import { git } from "../../../shared/process.mjs";
import { refProblems } from "./refs.mjs";
import { MAPS, typeProblems } from "./types.mjs";
import { FEATURE_IDS, SWITCH } from "../../index.mjs";
import { realWithin, realWithinOf, relativeInside } from "../../../shared/files.mjs";
import { gitProgram } from "../../../shared/shell.mjs";
import { KIT_ROOT } from "../../../shared/kit.mjs";

export const CONFIG_PATH = ".workflow/config.json";

/** Whether a value is a plain object, not null or a list. */
export const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

// Keys that name an object's own machinery: set from JSON, __proto__ would swap what every other key reads as.
const MACHINERY = new Set(["__proto__", "constructor", "prototype"]);

/** `override` laid over `base`: objects merge key by key, anything else replaces. A key in MACHINERY is never merged. */
export function merge(base, override) {
  if (!isObject(base) || !isObject(override)) return override === undefined ? base : override;
  const out = { ...base };
  for (const [key, value] of Object.entries(override)) if (!MACHINERY.has(key)) out[key] = merge(Object.hasOwn(base, key) ? base[key] : undefined, value);
  return out;
}

// Maps a project fills with its own names, so their keys are not checked; types.mjs lists them, with what each name holds.
export const OPEN = new Set(Object.keys(MAPS));

/** Keys a kit version took out. A project that still sets one keeps working; the key does nothing. */
export const RETIRED = new Set(["testdata.limits.checks", "screens.headless", "screens.jobsMax", "screens.display", "board.show.analysisSamples"]);

/** Where a screen run's apps show, each word and what it means. */
const SHOW = {
  screen: "one app, on the person's screen, to watch",
  virtual: "each app on its own KWin virtual display, off the person's screen",
  headless: "a web app's browser with no window",
  auto: "headless for a web app, virtual for any other",
};

/** Where an ask page opens, ask.open: auto picks by the harness; the others force one. The ask's harness reads them here. */
export const OPEN_CHOICES = {
  auto: "Orca's browser tab in Orca, the browser pane in Claude's desktop app, else the system's browser",
  pane: "the agent opens it in Claude's desktop app's browser pane",
  orca: "a tab in Orca's built-in browser, for this worktree",
  system: "the system's default browser",
  print: "nothing opens, not even the browser pane; the address is printed for the person",
};

/** The parts of a chunk's evidence page, each with what it shows. */
const EVIDENCE = {
  checks: "each acceptance line, and how it was checked",
  runs: "each time someone tried the real thing",
  review: "the code reviews, and each finding with what became of it; it takes review on",
  screens: "each design frame of the chunk's stories, and whether a check opens it; it takes screens on",
  plan: "the chunk's plans, and where each step stands",
  pullRequests: "the pull requests that built it",
  questions: "the questions asked while it was built, and their answers",
  feedback: "what the client and the team asked for on its stories; it takes board on",
};

/** The values a setting takes, where it is one of a few words, each with what it means. For a setting that is a list, the words its entries take. */
export const CHOICES = {
  team: {
    solo: "one person holds every role, and nothing is flagged for sign-off",
    team: "several people, and each question goes to who holds the role that owns it",
  },
  kind: {
    app: "a desktop or web app, whose rules come from its stories and flows",
    "domain-product": "a product whose rules come from a domain expert and source documents too",
    "data-pipeline": "an import or reporting job, whose rules come from its input contracts and outputs",
    integration: "a sync with another system, whose rules come from its API and limits",
    catalog: "guides or listings from public sources, checked by a reviewer",
  },
  "github.plan": {
    free: "rulesets and branch protection on a public repository only",
    pro: "rulesets on private repositories too, for one person",
    team: "rulesets on private repositories too, for an organization",
    enterprise: "as team, for an enterprise",
  },
  "ai.tools": {
    claude: "Claude Code",
    opencode: "OpenCode, whose agent and command files wf ai:sync writes",
    codex: "Codex, whose skill stubs in .agents/skills wf ai:sync writes",
  },
  "testdata.chunkChecks": {
    fail: "the chunk end fails",
    warn: "it is said, and the chunk end passes",
    off: "nothing is checked",
  },
  "testdata.chunkScope": {
    high: "the lines tagged Risk: high or in a story tagged high as a whole; an unproven low-risk line is only counted",
    all: "every line",
  },
  "board.provider": { monday: "monday.com, the only one" },
  "board.screenshots.rows": {
    all: "every screen-list row naming the story, Frame and Screen rows",
    framed: "Frame rows only",
  },
  "board.proof": {
    off: "not shown",
    summary: "each line marked checked by a test, walked and by whom, coming later, disputed, not checked, or with no separate check by choice, with the count",
    steps: "as summary, with a sentence on what each test tried, a dated try of the real thing, and a walk's note as well",
  },
  "board.proofLayout": {
    after: "the acceptance criteria first, alone, so they copy clean, then each again with how it was checked",
    list: "one list, each line in bold with how it was checked as its last point",
    quoted: "each line in bold, with how it was checked under it in a quote block, which monday shows grey",
  },
  "board.proofMarks": {
    color: "thin: a green ✓ checked, an amber … to come, a red ↻ being looked at again, – no separate check, and ○ not checked",
    plain: "as color, with no colour",
    none: "no mark; the words say it",
  },
  "screens.runs.review.show": SHOW,
  "screens.runs.build.show": SHOW,
  "ask.open": OPEN_CHOICES,
  "logs.ledgerKeep": {
    drop: "a verified or superseded finding is dropped, row and details; git history has it",
    archive: "a verified or superseded finding is filed in the closed files, as a rejected one is",
  },
  "logs.ledgerClosedPeriod": {
    week: "one file per ISO week a finding closed in, such as 2026-W46.md",
    month: "one file per month, such as 2026-11.md, for a project that closes few",
  },
  "app.kind": {
    tauri: "a Tauri app: the debug binary and Vite, through WebKit's inspector",
    web: "a web app: the project's servers, then Chromium",
  },
  "app.runner": {
    auto: "systemd user units where systemd-run --user works, else detached process groups, or process trees on Windows",
    systemd: "systemd user units",
    process: "detached process groups, or process trees on Windows",
  },
  "design.source": {
    html: "frames are HTML the kit renders and checks",
    png: "pictures exported from a design tool, such as Figma",
  },
  "release.notes": {
    changelog: "written under ## Unreleased in the prepare pull request",
    github: "published on the tag's GitHub Release after the tag",
  },
  "testdata.untagged": {
    warn: "a rule with no Type warns",
    fail: "a rule with no Type fails the check",
  },
  ...Object.fromEntries(FEATURE_IDS.map((id) => [`features.${id}`, SWITCH])),
  "tracks.plan": {
    off: "nothing is asked",
    suggest: "wf ready chunk asks for a plan to be offered where one may help, wf done chunk asks again when nothing was written, and skipping it holds nothing up",
    mandatory: "wf ready chunk and wf done chunk fail while the chunk has neither a plan nor a reason for none",
  },
  "tracks.proof": {
    off: "nothing is said",
    warn: "each line is named, and neither the chunk end nor doc:check fails for it",
    fail: "the chunk end and doc:check fail until a test or a person shows each line, or a row leaves it to a walk or a later open chunk",
  },
  "tracks.evidence.full": EVIDENCE,
  "tracks.evidence.leaveOut": EVIDENCE,
  "tracks.sentences": {
    off: "nothing is asked",
    warn: "each line with none is named, and neither the chunk end nor doc:check fails for it",
    fail: "the chunk end and doc:check fail until each line a test shows has its sentence",
  },
  "review.gates.commit": {
    off: "no review at a commit; the review stays at chunk end and, with review.gates.pr, at each pull request",
    light: "the commit skill reviews each code commit with a light run, and commits the ledger after it",
    deep: "the commit skill reviews each code commit with a deep run, and commits the ledger after it",
  },
  "review.gates.chunk": {
    choose: "the choice page offers every run, and a deferral passes the chunk end",
    light: "the chunk end needs a run, light or deeper; the choice page offers no deferral",
    deep: "the chunk end needs a deep or full run; the choice page offers only those",
  },
  "review.gates.pr": {
    off: "no check; the review stays at chunk end",
    light: "a pull request's head must be covered by a review run, light or deep, never a deferral",
    deep: "a pull request's head must be covered by a deep or full run",
  },
  "review.performance": {
    deep: "every deep run, and a light run whose changes touch a hot path's files",
    always: "every run, light or deep",
    off: "never; the security and structure passes only",
  },
};

/**
 * The settings whose words were not checked when the config loaded before v2.28.0. Another word there, as a value of
 * another kind anywhere, is only warned of, so an upgrade stops no project; the release after refuses both (soonRefused).
 */
export const NEW_CHOICES = new Set(["team", "kind", "github.plan", "ai.tools", "testdata.chunkChecks", "testdata.chunkScope", "board.provider", "board.screenshots.rows", "board.proof"]);

const at = (obj, path) => path.split(".").reduce((value, key) => value?.[key], obj);

/** The lists of words that may name none, where none is a value of its own and not the default. */
export const MAY_BE_EMPTY = new Set(["tracks.evidence.full", "tracks.evidence.leaveOut"]);

/** Each setting in `paths` whose value is not one of its words in CHOICES, or, for a list, that holds another, or is empty where it may not be. */
function wordProblems(config, paths) {
  return paths.flatMap((path) => {
    const words = Object.keys(CHOICES[path]);
    const value = at(config, path);
    if (!Array.isArray(at(DEFAULTS, path))) return words.includes(value) ? [] : [`${path} is ${words.join(", ")}, not ${JSON.stringify(value)}`];
    const some = MAY_BE_EMPTY.has(path) ? "any" : "one or more";
    return Array.isArray(value) && (value.length || MAY_BE_EMPTY.has(path)) && value.every((word) => words.includes(word)) ? [] : [`${path} is a list of ${some} of ${words.join(", ")}, not ${JSON.stringify(value)}`];
  });
}

/**
 * What a config that loads is warned of, and a later version refuses: a value of another kind than its setting takes,
 * as { path, text }, and then a word not among a setting's choices, where that was not checked before. `given` is the
 * project's own file. A value of the wrong kind is not judged for its word too.
 */
export function soonRefused(config, given) {
  const types = typeProblems(given);
  const mistyped = new Set(types.map(({ path }) => path.join(".")));
  const paths = [...NEW_CHOICES].filter((path) => at(given, path) !== undefined && !mistyped.has(path));
  return [...types, ...wordProblems(config, paths).map((text) => ({ text }))];
}

/**
 * Values the kit cannot use: a word not among a setting's choices, a window
 * shown headless, or jobs that are not a whole number from 1 to 16, or more
 * than one with "screen", which is always one. `given` is the project's own
 * file, so a default is never blamed.
 */
export function valueProblems(config, given = config) {
  const problems = wordProblems(config, Object.keys(CHOICES).filter((path) => !NEW_CHOICES.has(path)));
  // A language's files are a list of globs, so a review knows which rubric covers which file.
  for (const [name, globs] of Object.entries(config.review?.languages ?? {})) {
    if (!Array.isArray(globs) || !globs.length || globs.some((glob) => typeof glob !== "string" || !glob)) problems.push(`review.languages.${name} is a list of globs, such as ["**/*.rs"], not ${JSON.stringify(globs)}`);
  }
  // How long archived fixed findings are kept: no limit, or a number of days or weeks.
  if (typeof config.logs?.ledgerKeepFor !== "string" || !/^(?:[1-9]\d{0,3}[dw])?$/.test(config.logs.ledgerKeepFor)) problems.push(`logs.ledgerKeepFor is "" for no limit, or a number of days or weeks, such as "90d" or "12w", not ${JSON.stringify(config.logs?.ledgerKeepFor)}`);
  const reviews = config.logs?.ledgerReviews;
  // Every Markdown file in it is read as the ledger's, so it is a folder of its own.
  if (!relativeInside(reviews) || posix.normalize(reviews) !== reviews || reviews.endsWith("/") || [config.logs?.ledger, config.logs?.ledgerClosed].some((file) => dirname(String(file)) === dirname(`${reviews}/x`)) || dirname(`${reviews}/x`) === config.logs?.ledgerClosedDetails) problems.push(`logs.ledgerReviews is a folder of its own inside the project, such as "docs/log/review/reviews", not ${JSON.stringify(reviews)}`);
  if (config.logs?.ledgerKeepFor && config.logs?.ledgerKeep !== "archive") problems.push(`logs.ledgerKeepFor is "${config.logs.ledgerKeepFor}", but logs.ledgerKeep is "${config.logs?.ledgerKeep}", which keeps nothing to age; set it to "archive", or leave ledgerKeepFor out`);
  if (typeof config.ids?.shared !== "boolean") problems.push(`ids.shared is true or false, not ${JSON.stringify(config.ids?.shared)}`);
  for (const name of ["prComment", "summaryPage"]) if (typeof config.review?.[name] !== "boolean") problems.push(`review.${name} is true or false, not ${JSON.stringify(config.review?.[name])}`);
  // The scripts the e2e tester may eval in the page: the guard's rule (evalsOf), which blocks the tester on any other value.
  const evals = config.e2e?.evals;
  if (evals != null && (!Array.isArray(evals) || evals.some((script) => typeof script !== "string"))) problems.push(`e2e.evals is null, or a list of the scripts the tester may eval, such as ["document.title"], not ${JSON.stringify(evals)}`);
  // How a person is told an agent waits: on or off, and after how many whole minutes again.
  if (typeof config.ask?.notify !== "boolean") problems.push(`ask.notify is true or false, not ${JSON.stringify(config.ask?.notify)}`);
  if (!Number.isInteger(config.ask?.remind) || config.ask.remind < 0) problems.push(`ask.remind is a whole number of minutes, 0 or more, not ${JSON.stringify(config.ask?.remind)}`);
  const engines = config.review?.dataEngines;
  if (!Array.isArray(engines) || engines.some((name) => typeof name !== "string" || !name)) problems.push(`review.dataEngines is a list of names, such as ["postgres"], not ${JSON.stringify(engines)}`);
  problems.push(...githubProblems(config.github ?? {}));
  for (const kind of ["frames", "built"]) {
    for (const limit of ["hardMax", "softMax"]) {
      const value = config.design?.samePicture?.[kind]?.[limit];
      if (!Number.isInteger(value) || value < 0 || value > 1_000_000) problems.push(`design.samePicture.${kind}.${limit} is a whole number of blocks from 0 to 1000000, not ${JSON.stringify(value)}`);
    }
  }
  const sample = config.screens?.sample;
  if (!Number.isInteger(sample) || sample < 1 || sample > 200) problems.push(`screens.sample is a whole number from 1 to 200, not ${JSON.stringify(sample)}`);
  for (const kind of ["review", "build"]) {
    const run = config.screens?.runs?.[kind] ?? {};
    if (run.show === "headless" && config.app?.kind !== "web") problems.push(`screens.runs.${kind}.show is headless, which is for a web app's browser; an app's window is screen or virtual`);
    if (!Number.isInteger(run.jobs) || run.jobs < 1 || run.jobs > 16) problems.push(`screens.runs.${kind}.jobs is a whole number from 1 to 16, not ${JSON.stringify(run.jobs)}`);
    else if (run.show === "screen" && at(given, `screens.runs.${kind}.jobs`) > 1) problems.push(`screens.runs.${kind}.jobs is ${run.jobs}, but show is screen, which is always one app; leave jobs out`);
  }
  problems.push(...refProblems(config));
  return problems;
}

/**
 * The repository's name and the labels, which go into the issue forms' links
 * and gh's arguments: a name of GitHub's shape, and each label a name GitHub
 * takes that no command reads as an option, a hex colour, and a short
 * description.
 */
function githubProblems(github) {
  const problems = [];
  if (typeof github.repo !== "string" || (github.repo && !/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(github.repo))) problems.push(`github.repo is the repository as owner/name, such as "freeorbit/freeorbit", not ${JSON.stringify(github.repo)}`);
  if (!Array.isArray(github.labels)) return [...problems, `github.labels is a list of { name, color, description? }, not ${JSON.stringify(github.labels)}`];
  for (const label of github.labels) {
    const valid =
      isObject(label) &&
      typeof label.name === "string" &&
      /^[^\s-](?:.{0,48}\S)?$/.test(label.name) &&
      !/[\p{Cc},]/u.test(label.name) &&
      typeof label.color === "string" &&
      /^[0-9A-Fa-f]{6}$/.test(label.color) &&
      (label.description === undefined || (typeof label.description === "string" && label.description.length <= 100 && !/\p{Cc}/u.test(label.description)));
    if (!valid) problems.push(`github.labels: each is { name, color, description? }: a name of 1 to 50 characters that starts with neither a space nor -, a colour of six hex digits, and a description of at most 100 characters, with no control characters; not ${JSON.stringify(label)}`);
  }
  return problems;
}

/** Keys in `given` that the defaults do not know, as dotted paths, so a typo is not silently ignored. */
export function unknownKeys(given, known = DEFAULTS, prefix = "") {
  if (!isObject(given)) return [];
  return Object.entries(given).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    // The schema link an editor reads is not a setting.
    if (!prefix && key === "$schema") return [];
    if (MACHINERY.has(key)) return [path];
    if (!Object.hasOwn(known, key)) return OPEN.has(prefix) || RETIRED.has(path) ? [] : [path];
    return isObject(known[key]) ? unknownKeys(value, known[key], path) : [];
  });
}

/**
 * Text with Windows line endings as \n alone, and no byte-order mark. Git for
 * Windows checks text out with \r\n by default, every reader of the kit's
 * docs splits on \n, and an editor on Windows may start a file with a mark.
 */
export const lf = (text) => {
  const plain = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return plain.includes("\r\n") ? plain.replace(/\r\n/g, "\n") : plain;
};

/** JSON text as a value, a byte-order mark before it, as an editor on Windows may write, aside. */
export const parseJson = (text) => JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

/** A project file's text, with \r\n read as \n: every reader of a project's docs and logs reads through this. */
export const readText = (file) => lf(readFileSync(file, "utf8"));

/** A reader of the project's files by their path in it: a file's text, "" when there is none. */
export const projectReader = (root) => (path) => (existsSync(join(root, path)) ? readText(join(root, path)) : "");

/** projectReader, for a file a step also writes: one that a link leads out of the project to is not there, as `project` leaves it out. */
export const insideReader = (root) => {
  const read = projectReader(root);
  return (path) => (!path || (existsSync(join(root, path)) && realWithin(root, join(root, path)) === null) ? "" : read(path));
};

/** The top of the git work tree that holds `cwd`. */
export function projectRoot(cwd = process.cwd()) {
  // Once a process: the switch check before a command and the command itself both ask, and wf screens starts wf app often.
  // git's own error is kept in the thrown error, never printed: outside a git repository, such as a folder the kit
  // runs from without its .git, a command that only asks whether it is in a project prints nothing it did not mean to.
  if (!ROOTS.has(cwd)) ROOTS.set(cwd, execFileSync(gitProgram(), ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim());
  return ROOTS.get(cwd);
}
const ROOTS = new Map();

/**
 * The docs globs that name the logs, from where the config keeps them: the logs merged by union, the ones kept as
 * history, and where a date may not be after today. Each follows a log the project moved; the defaults give the
 * kit's own lists, as written in DEFAULTS.
 */
export function logGlobs(config) {
  const { logs, buildOrder, docs } = config;
  const union = [`${logs.decisions}/**`, logs.efficiencyLog, logs.troubleshooting, logs.e2eRuns, buildOrder.done, logs.questionsResolved];
  // A hand-written agent file sync kept is a record of then, like research.
  // The feedback log holds what a client named, an ID or a link that is not there included.
  const history = ["docs/research/**", logs.feedback, `${dirname(logs.ledger)}/**`, ...(logs.ledgerReviews.startsWith(`${dirname(logs.ledger)}/`) ? [] : [`${logs.ledgerReviews}/**`]), "docs/log/review-findings*", `${logs.decisionsClosed}/**`, `${logs.efficiencyLog.replace(/\.md$/, "")}*`, "docs/archive/agent-rules-*/**"];
  // A moved log is named itself, never its folder, so the docs beside it keep their own dates.
  const logged = [logs.openQuestions, logs.questionsResolved, logs.troubleshooting, logs.efficiencyLog, logs.e2eRuns, buildOrder.file, buildOrder.done, `${logs.decisions}/**`];
  const moved = [...new Set(logged.filter((path) => !path.startsWith("docs/log/")))];
  const written = ["docs/log/**", ...moved, `${docs.workflow}/**`];
  return { union, history, written };
}

/** The settings a person may set for themself, in their own config: how they are told an agent waits, and how pages open. */
export const PERSONAL = ["ask.notify", "ask.remind", "ask.open"];

/** A person's own config: $WF_USER_CONFIG, else freeorbit-workflow/config.json in $XDG_CONFIG_HOME, else in ~/.config. */
// A relative $XDG_CONFIG_HOME is ignored, as the XDG spec says, so a folder a cloned repository holds is never read as it.
export const userConfigPath = (env = process.env) => env.WF_USER_CONFIG || join(isAbsolute(env.XDG_CONFIG_HOME ?? "") ? env.XDG_CONFIG_HOME : join(homedir(), ".config"), "freeorbit-workflow", "config.json");

/** Each setting's dotted path in a config, down to its values: a list or a value is one setting. */
const leaves = (value, at = "") =>
  value && typeof value === "object" && !Array.isArray(value) ? Object.entries(value).flatMap(([key, v]) => leaves(v, at ? `${at}.${key}` : key)) : [at];

/**
 * A person's own settings, from their own config, or {} with none. Only the
 * keys in PERSONAL: any other is the project's, so a project behaves the
 * same whoever runs it, and one here fails, as an unknown key does.
 */
export function userConfig(env = process.env) {
  const path = userConfigPath(env);
  if (!existsSync(path)) return {};
  const given = readJsonFile(path, path);
  if (!given || typeof given !== "object" || Array.isArray(given)) throw new Error(`${path}: a person's own config is a JSON object, such as {"ask": {"open": "system"}}`);
  // $schema, as the project's file may carry, says only how an editor checks it.
  const { $schema: _, ...own } = given;
  const others = [...new Set([...unknownKeys(own), ...leaves(own).filter((key) => key && !PERSONAL.includes(key))])];
  if (others.length) throw new Error(`${path}: ${others.join(", ")} ${others.length === 1 ? "is" : "are"} not a person's to set; it takes only ${PERSONAL.join(", ")}, and the rest is the project's, in ${CONFIG_PATH}`);
  // Each value checked as the project's are, and said against this file.
  const problems = valueProblems(merge(DEFAULTS, own), own);
  if (problems.length) throw new Error(`${path}: ${problems.join("; ")}`);
  return own;
}

/** The project's own config file as written, {} with none: what it gives, before the defaults. */
export const projectGiven = (root) => (existsSync(join(root, CONFIG_PATH)) ? readJsonFile(join(root, CONFIG_PATH), CONFIG_PATH) : {});

/** How package.json pins the kit: its spec in devDependencies, else in dependencies, or null. */
export const kitSpec = (pkg) => {
  const spec = pkg?.devDependencies?.["freeorbit-workflow"] ?? pkg?.dependencies?.["freeorbit-workflow"];
  return typeof spec === "string" ? spec : null;
};

// A version in a pin: a tag (#v2.15.0), a git range (#semver:^2.15.0), or an npm range (^2.15.0, >=2.15.0), its lowest
// version, a pre-release (2.16.0-rc.1) among them.
const PINNED = /(?:^|#(?:semver:)?)[~^=<>v ]*(\d{1,6})\.(\d{1,6})\.(\d{1,6})(-[0-9A-Za-z.-]{1,64})?$/;
const RUNNING = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})(-[0-9A-Za-z.-]{1,64})?(?:\+.*)?$/;

/**
 * Whether version `a` is older than `b`, each [major, minor, patch, pre-release]: a pre-release is older than its
 * release; two pre-releases of one version are not judged, so null.
 */
const older = (a, b) => {
  const at = [0, 1, 2].find((i) => a[i] !== b[i]);
  if (at !== undefined) return a[at] < b[at];
  if (a[3] && b[3]) return a[3] === b[3] ? false : null;
  return Boolean(a[3]) && !b[3];
};
const parts = (match) => [...match.slice(1, 4).map(Number), match[4] ?? ""];

/**
 * Why a config this kit refuses may be fine: the project pins a newer kit than
 * the one running, which a worktree with its own stale node_modules runs. The
 * hint to add to the refusal, or "" when the pin is not newer or cannot be read.
 */
export function staleKitHint(root, running = () => readJsonFile(join(KIT_ROOT, "package.json"), "the kit's package.json").version) {
  try {
    const pin = kitSpec(readJsonFile(join(root, "package.json"), "package.json"))?.trim().match(PINNED);
    const version = String(running());
    const run = version.match(RUNNING);
    if (!pin || !run || !older(parts(run), parts(pin))) return "";
    const pinned = `${pin.slice(1, 4).join(".")}${pin[4] ?? ""}`;
    return `. The kit running here is ${version}, older than the ${pinned} package.json pins, so it may not know a newer kit's settings: run the package install, then try again`;
  } catch {
    return "";
  }
}

/** A project's settings over a person's own, over the defaults. A list of the logs the project does not set follows where its logs are, so a moved log keeps its merge and its checks. */
export function resolveConfig(given, own = {}) {
  const config = merge(merge(DEFAULTS, own), given);
  const globs = logGlobs(config);
  // merge keeps a default's own object where the project sets none, so docs is copied before it is written to.
  config.docs = { ...config.docs };
  for (const key of ["union", "history", "written"]) if (given.docs?.[key] === undefined) config.docs[key] = globs[key];
  return config;
}

// What was warned of already, as a command loads the config several times over.
const warned = new Set();

/**
 * The project's config over a person's own settings, over the defaults: a
 * setting the project gives wins, one it leaves out is the person's. Throws
 * on a key the kit does not know. What a later version will refuse goes to
 * `warn`, once a process, on stderr unless given; null leaves that check
 * out, for the git hooks, which every commit waits for.
 */
export function loadConfig(root, env = process.env, warn = console.error) {
  const path = join(root, CONFIG_PATH);
  const given = existsSync(path) ? readJsonFile(path, CONFIG_PATH) : {};
  const unknown = unknownKeys(given);
  if (unknown.length) throw new Error(`${CONFIG_PATH}: unknown key ${unknown.join(", ")}${staleKitHint(root)}`);
  const own = userConfig(env);
  let config;
  let problems;
  try {
    config = resolveConfig(given, own);
    problems = valueProblems(config, given);
  } catch (error) {
    // A value of the wrong kind, such as text where a group goes, stops the code that reads it: say which, not how.
    const types = typeProblems(given);
    throw types.length ? new Error(`${CONFIG_PATH}: ${types.map(({ text }) => text).join("; ")}${staleKitHint(root)}`, { cause: error }) : error;
  }
  if (problems.length) throw new Error(`${CONFIG_PATH}: ${problems.join("; ")}${staleKitHint(root)}`);
  if (warn) for (const { text } of soonRefused(config, given)) {
    const line = `${CONFIG_PATH}: ${text}. It loads for now; a later version of the kit refuses it`;
    if (!warned.has(line)) warn(line);
    warned.add(line);
  }
  return config;
}

/** A glob as a RegExp: `**` crosses folders, `*` and `?` do not. */
export function globRegex(glob) {
  let out = "";
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob[i];
    if (char === "*" && glob[i + 1] === "*") {
      out += glob[i + 2] === "/" ? "(?:.*/)?" : ".*";
      i += glob[i + 2] === "/" ? 2 : 1;
    } else if (char === "*") out += "[^/]*";
    else if (char === "?") out += "[^/]";
    else out += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

/** A test for whether a path matches any of the globs. */
export function matcher(globs) {
  const patterns = globs.map(globRegex);
  return (path) => patterns.some((pattern) => pattern.test(path));
}

/** The git command that lists the project's files, tracked or new, less what git ignores. -z: each path as it is, not quoted, as git quotes one with a space or a letter outside ASCII. */
export const LIST_FILES = ["ls-files", "-z", "--cached", "--others", "--exclude-standard"];

/**
 * Everything a script needs about the project: its root, config, files, and a
 * cached reader. A file deleted but not yet staged is left out, since git
 * still lists it, and so is a submodule. `start` gives a file's first 256
 * bytes, read each time, for a look at its first line, and `size` how many bytes it has in all. `links` holds the files that are symbolic links, which a
 * step that writes must leave alone: one can point outside the project.
 */
export function project(cwd = process.cwd()) {
  const root = projectRoot(cwd);
  return projectWith(root, loadConfig(root));
}

/** project, for a caller that has the root and the config already, such as the tracks. */
export function projectWith(root, config) {
  const links = new Set();
  // A link that leads out of the project is left out, so no reader takes text from outside it. The root is followed once.
  const inRoot = realWithinOf(root);
  const inside = (path) => inRoot(join(root, path)) !== null;
  const tracked = git(root, LIST_FILES)
    .split("\0")
    .filter((path) => {
      if (!path) return false;
      try {
        const stat = lstatSync(join(root, path));
        // Every link is named, so a step that writes leaves it alone; one that leads out is not listed to read.
        if (stat.isSymbolicLink()) {
          links.add(path);
          if (!inside(path)) return false;
        }
        // A submodule is listed as a folder, which holds no text of its own.
        return stat.isFile() || stat.isSymbolicLink();
      } catch {
        return false;
      }
    });
  const cache = new Map();
  // Read by the real path it was judged by, so a link made after the check is not followed; a file that is not there,
  // or a link to nothing, is missing, as the read would say.
  const realPath = (path) => {
    const full = join(root, path);
    const real = inRoot(full);
    if (real === null && existsSync(full)) throw new Error(`${path} leads out of the project, so the kit does not read it`);
    if (real === null) throw Object.assign(new Error(`ENOENT: no such file or directory, open '${full}'`), { code: "ENOENT", syscall: "open", path: full });
    return real;
  };
  const files = (path) => {
    if (!cache.has(path)) cache.set(path, lf(readFileSync(realPath(path), "utf8")));
    return cache.get(path);
  };
  const start = (path) => {
    const file = openSync(realPath(path), "r");
    try {
      const bytes = Buffer.alloc(256);
      return bytes.toString("utf8", 0, readSync(file, bytes, 0, bytes.length, 0));
    } finally {
      closeSync(file);
    }
  };
  const size = (path) => statSync(realPath(path)).size;
  return { root, config, tracked, files, start, size, links };
}

/** The screens.* keys before v0.87.0, which screens.runs replaced; a project still setting one is told what to write. */
export function retiredRuns(config) {
  const old = config.screens ?? {};
  if (old.headless === undefined && old.jobsMax === undefined && old.display === undefined) return null;
  const web = config.app?.kind === "web";
  const runs = {};
  for (const kind of ["review", "build"]) {
    const headless = old.headless?.[kind] ?? (web ? config.app.web.headless : null);
    // false always meant "on the person's screen"; true is headless for a browser, a virtual display for a window.
    let show = old.headless?.[kind] === false ? "screen" : web && headless ? "headless" : "virtual";
    if (show === "virtual" && old.display === "none") show = "screen";
    runs[kind] = show === "screen" ? { show } : { show, jobs: old.jobsMax ?? 8 };
  }
  return runs;
}

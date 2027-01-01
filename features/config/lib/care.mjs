// What a person should read before a setting is changed: one that runs
// commands, loosens a protection, deletes files, sends pages elsewhere, or
// makes a check less. The settings page says it in its last look, and at what
// the agent suggests.

/** The settings that hold a command, or name a program, a script, or a module, that the kit runs on the person's computer or in CI: features/config/test/suggest.test.mjs holds the list to every setting's description. */
const RUNS = ["check.steps", "tracks.check", "tracks.fullCheck", "lanes.contract", "release.commands", "testdata.commands", "review.scans", "app.build", "app.binary", "app.vite", "app.hooks", "app.web.servers", "app.try", "release.workflows", "github.check", "screens.build", "screens.scenarios", "screens.scope", "design.browser", "hooks.chain", "e2e.evals", "extensions"];
/** What else is read before it is taken: what loosens a protection, deletes files, or sends the project's pages elsewhere. */
const CARE = [
  [RUNS, "This runs commands or scripts on your computer or on GitHub."],
  [["hooks.blindness", "app.web.sandbox", "review.webDomains", "e2e.reads", "testdata.reads"], "This changes a safety limit: what an agent, or the browser it uses, can read or reach."],
  [["github.adminBypass", "branches.protected"], "This changes what protects your branches."],
  [["review.diffExclude", "review.depFiles"], "This changes which files must be reviewed. A file left out can be merged with no review."],
  [["disk.leftovers", "disk.incremental", "disk.stale"], "Files and folders listed here are deleted when the disk check runs."],
  [["ask.keep", "logs.ledgerKeep", "logs.ledgerKeepFor"], "This decides which old pages or records a clean-up deletes."],
  [["teamServer.url"], "Your question pages are sent to this address."],
  [["features.team"], "Your question pages are sent to the team server."],
  [["features.board", "board.boardId", "board.show", "board.proof", "board.proofLayout", "board.proofMarks", "board.workItems"], "This decides what your client is sent on their board."],
  [["teamServer.tokenEnv", "board.tokenEnv"], "The secret in this environment variable is sent to the service as your access key."],
];
/** The checks work goes through, each value from the least to the most: going down is read first, going up is not. */
const CHECKS = { "tracks.plan": ["off", "suggest", "mandatory"], "tracks.proof": ["off", "warn", "fail"], "tracks.sentences": ["off", "warn", "fail"], "review.gates.pr": ["off", "light", "deep"], "review.gates.commit": ["off", "light", "deep"], "review.gates.chunk": ["choose", "light", "deep"], "testdata.chunkChecks": ["off", "warn", "fail"], "testdata.chunkScope": ["high", "all"], "review.performance": ["off", "deep", "always"], "features.review": ["off", "on"], "features.testdata": ["off", "on"], "github.checkWorkflow": ["false", "true"], "github.prTemplate": ["false", "true"] };
const loose = "This turns some checking off: mistakes that are caught today could get through.";

/** What to read of a setting before it is changed, "" for most, and the order of a check's values, from the least to the most, for one that can be made less. */
export const warningOf = (path) => ({ warn: CARE.find(([list]) => list.some((each) => path === each || path.startsWith(`${each}.`)))?.[1] ?? "", order: CHECKS[path] ?? null });

/** What the page says of a setting the agent suggests, to read before it is taken, "" for most; with the value suggested and the one now, of a check made less too. */
export const care = (path, value = null, now = null) => {
  const { warn, order } = warningOf(path);
  // A feature turned off sends nothing more.
  const off = value === "off" && path.startsWith("features.");
  const said = (off ? "" : warn) || (order && order.indexOf(String(value)) < order.indexOf(String(now)) ? loose : "");
  return said ? `${said} Read the change before you accept it.` : "";
};

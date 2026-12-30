// `wf ledger own`: in the middle of a merge of the base, settles the ledger's conflicts: those of a branch that wrote in
// the shared ledger, as every branch did before v2.36.0, and those in the file of a branch this one was built on, which
// landed by a squash. Those files become the base's, what the branch raised and ran moves into its own file, and what
// it changed in an older finding is put back where that finding stands now, or named where the base says otherwise.

import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { realWithin } from "../../../shared/files.mjs";
import { git, gitRun, zPaths } from "../../../shared/process.mjs";
import { summaryRows } from "./ledger.mjs";
import { isLedgerFile, ledgerFiles, ownFiles } from "./ledgerfiles.mjs";

/** The shared ledger's files, as pathspecs. */
const shared = ({ logs }) => [logs.ledger, logs.ledgerClosed, logs.ledgerClosedDetails];

/** The branches' own files git left in conflict. */
const conflicted = (root, { logs }) => zPaths(git(root, ["diff", "-z", "--name-only", "--diff-filter=U", "--", logs.ledgerReviews]));

/** The files at `places` that are the ledger's, at a commit: a Map of path to text. */
function textsAt(root, commit, config, places) {
  // Plain files alone: a link committed there would be written through. With \n line ends, which are all ledger.py reads:
  // a file committed with \r\n would show it no finding, and what the branch wrote would be lost.
  const listed = zPaths(git(root, ["ls-tree", "-r", "-z", "--full-tree", commit, "--", ...places])).filter((entry) => entry.startsWith("100"));
  const paths = listed.map((entry) => entry.slice(entry.indexOf("\t") + 1));
  return new Map(paths.filter((file) => isLedgerFile(config, file)).map((file) => [file, git(root, ["show", `${commit}:${file}`]).replaceAll("\r\n", "\n")]));
}

/** Those files as ledger.py reads them: { ledger, closed, files, reviews }, the closed details and the branches' files each by name. */
function versionOf(texts, { logs }) {
  const named = (folder) => Object.fromEntries([...texts].filter(([file]) => path.posix.dirname(file) === folder).map(([file, text]) => [path.posix.basename(file, ".md"), text]));
  return { ledger: texts.get(logs.ledger) ?? "", closed: texts.get(logs.ledgerClosed) ?? "", files: named(logs.ledgerClosedDetails), reviews: named(logs.ledgerReviews) };
}

/** The IDs whose sections the branch's commits since `was` ever put in the shared ledger, whatever came of them after. */
const heldSince = (root, { logs }, was) => [...new Set([...git(root, ["log", "-p", "-U0", "--no-color", "--no-ext-diff", "--no-textconv", "--format=", `${was}..HEAD`, "--", logs.ledger]).matchAll(/^\+### ([A-Z][A-Z0-9]*-\d+)\r?$/gm)].map((found) => found[1]))];

/** Whether a file of the branch's own, one `theirs` does not hold, has a finding another file has too. */
function hasCopies(root, config, theirs) {
  const own = ownFiles(root, config, { base: theirs });
  const files = ledgerFiles(root, config);
  const others = new Set(files.filter((file) => !own(file.path)).flatMap((file) => [...summaryRows(file.text).keys()]));
  return files.filter((file) => own(file.path)).some((file) => [...summaryRows(file.text).keys()].some((id) => others.has(id)));
}

/** Make the shared files on disk those of `texts`, a file it does not hold gone; gives them as they were, to put back. */
function putFiles(root, config, texts) {
  const { logs } = config;
  const listed = zPaths(git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", logs.ledgerClosedDetails]));
  const paths = new Set([logs.ledger, logs.ledgerClosed, ...listed.filter((file) => isLedgerFile(config, file)), ...texts.keys()]);
  // A link to nothing is one too: writing through it would make the file it names, wherever that is.
  const outside = [...paths].find((file) => lstatSync(path.join(root, file), { throwIfNoEntry: false })?.isSymbolicLink() || realWithin(root, path.join(root, file), { below: true, missing: true }) === null);
  if (outside) throw new Error(`${outside} is a link, or leads out of the project, so nothing is written; make it a file`);
  const before = new Map();
  for (const file of paths) {
    const full = path.join(root, file);
    if (existsSync(full)) before.set(file, readFileSync(full, "utf8"));
    if (texts.has(file)) {
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, texts.get(file));
    } else rmSync(full, { force: true });
  }
  return before;
}

/**
 * Run the move: `run` runs ledger.py with its input, and gives its exit code, 3 when it wrote and left findings for a
 * person to settle. Any other failure wrote nothing, so the files are put back. Returns the command's exit code.
 */
export function ownLedger(root, config, run, log = console.log) {
  const theirs = git(root, ["rev-parse", "--verify", "--quiet", "MERGE_HEAD"], { quiet: true }).trim();
  if (!theirs) {
    log(`FAIL no merge is under way. On a branch from before v2.36.0, merge the base in first, git merge origin/${config.design.base}, and run this while its conflicts stand.`);
    return 1;
  }
  const was = git(root, ["merge-base", "HEAD", theirs]).trim();
  const reviews = conflicted(root, config);
  const changed = gitRun(root, ["diff", "--quiet", was, "HEAD", "--", ...shared(config)]).status === 1;
  if (!changed && !reviews.length && !hasCopies(root, config, theirs)) {
    log("This branch wrote nothing in the ledger that the base would not keep, so there is nothing to move.");
    return 0;
  }
  const places = [...shared(config), ...reviews];
  const base = textsAt(root, theirs, config, places);
  if (/^## Summary$/m.test(base.get(config.logs.ledger) ?? "")) {
    log(`FAIL the ledger being merged in has its summary tables still, from before v2.36.0: run npx wf ledger migrate on ${config.design.base} first, in a pull request of its own.`);
    return 1;
  }
  const [ours, old] = ["HEAD", was].map((commit) => versionOf(textsAt(root, commit, config, places), config));
  const before = putFiles(root, config, base);
  const code = run(JSON.stringify({ ours, was: old, theirs: versionOf(base, config), held: heldSince(root, config, was) }));
  if (code !== 0 && code !== 3) {
    putFiles(root, config, before);
    return code;
  }
  const add = [...shared(config), config.logs.ledgerReviews].filter((file) => existsSync(path.join(root, file)));
  log("The branch's findings and runs are in its own file, and the shared ledger is the one being merged in, with what this branch changed in it.");
  log(`Next: ${code === 3 ? "settle the findings named above, then " : ""}git add ${add.join(" ")}, and commit the merge.`);
  return code === 3 ? 1 : 0;
}

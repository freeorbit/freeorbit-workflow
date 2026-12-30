// `wf ledger own`: in the middle of a merge of the base, settles the ledger's conflicts: those of a branch that wrote in
// the shared ledger, as every branch did before v2.36.0, and those in the file of a branch this one was built on, which
// landed by a squash, or in one the base has folded into a week's since. Those files become the base's, what the branch raised and ran moves into its own file, and what
// it changed in an older finding is put back where that finding stands now, or named where the base says otherwise.

import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { localToday } from "../../../shared/dates.mjs";
import { realWithin } from "../../../shared/files.mjs";
import { git, gitRun, zPaths } from "../../../shared/process.mjs";
import { allDetails, summaryRows } from "./ledger.mjs";
import { baseCommit, closedFile, isLedgerFile, ledgerFiles, ledgerFilesAt, ledgerPathsAt, ownFile, ownFiles } from "./ledgerfiles.mjs";
import { foldedNames } from "./ledgerfold.mjs";

/** The shared ledger's files, as pathspecs. */
const shared = ({ logs }) => [logs.ledger, logs.ledgerClosed, logs.ledgerClosedDetails];

/** The branches' own files git left in conflict, and those this branch, at `mine`, changed since `was` that `theirs` has not, folded there since. */
function conflicted(root, config, { mine, was, theirs }) {
  const { ledgerReviews } = config.logs;
  const unmerged = zPaths(git(root, ["diff", "-z", "--name-only", "--diff-filter=U", "--", ledgerReviews]));
  const kept = new Set(ledgerPathsAt(root, theirs, config) ?? []);
  const changed = zPaths(git(root, ["diff", "-z", "--no-renames", "--name-only", "--diff-filter=M", was, mine, "--", ledgerReviews]));
  return [...new Set([...unmerged, ...changed.filter((file) => !kept.has(file))])];
}

/**
 * The files of branches this one was built on that the base has folded since they landed, as { path, text }, by the names
 * its week files at `commit` give: neither side of a merge conflicts over them, so they would come back, each finding
 * there twice. Never the branch's own, which it may have gone on in after its first work landed.
 */
function landedBelow(root, config, commit) {
  const folded = foldedNames(ledgerFilesAt(root, commit, config) ?? [], config);
  const mine = folded.size ? ownFile(root, config, localToday()).path : "";
  return ledgerFiles(root, config).filter((file) => path.posix.dirname(file.path) === config.logs.ledgerReviews && folded.has(path.posix.basename(file.path)) && file.path !== mine);
}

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
const heldSince = (root, { logs }, was, mine) => [...new Set([...git(root, ["log", "-p", "-U0", "--no-color", "--no-ext-diff", "--no-textconv", "--format=", `${was}..${mine}`, "--", logs.ledger]).matchAll(/^\+### ([A-Z][A-Z0-9]*-\d+)\r?$/gm)].map((found) => found[1]))];

/** Whether a file of the branch's own, one `theirs` does not hold, has a finding another file has too, or the closed files, but for a filed one's copy, which says so. */
function hasCopies(root, config, theirs) {
  const own = ownFiles(root, config, { base: theirs });
  const files = ledgerFiles(root, config);
  const others = new Set(files.filter((file) => !own(file.path)).flatMap((file) => [...summaryRows(file.text).keys()]));
  const filed = new Set(summaryRows(closedFile(root, config)?.text ?? "").keys());
  return files.filter((file) => own(file.path)).some((file) => [...allDetails(file.text)].some(([id, fields]) => others.has(id) || (filed.has(id) && !fields["Copied from"])));
}

/** Make the shared files, and those at `more`, on disk those of `texts`, a file it does not hold gone; gives them as they were, to put back. */
function putFiles(root, config, texts, more = []) {
  const { logs } = config;
  const listed = zPaths(git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", logs.ledgerClosedDetails]));
  const paths = new Set([logs.ledger, logs.ledgerClosed, ...listed.filter((file) => isLedgerFile(config, file)), ...more, ...texts.keys()]);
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
 * The merge of the base to settle, as { mine, theirs }, its two sides: the one under way; or, on a branch, HEAD itself
 * when it is one, as after a merge git saw no conflict in, while nothing in the ledger has changed since. {} for none.
 */
function mergeOf(root, config) {
  const at = (rev) => git(root, ["rev-parse", "--verify", "--quiet", rev], { quiet: true }).trim();
  const head = at("MERGE_HEAD");
  if (head) return { mine: "HEAD", theirs: head };
  const [first, second, more] = ["HEAD^1", "HEAD^2", "HEAD^3"].map(at);
  const tip = baseCommit(root, config);
  const held = (commit) => gitRun(root, ["merge-base", "--is-ancestor", commit, tip]).status === 0;
  if (!second || more || !tip || held("HEAD") || !held(second)) return {};
  const clean = gitRun(root, ["status", "--porcelain", "--", ...shared(config), config.logs.ledgerReviews]).stdout === "";
  return clean ? { mine: first, theirs: second } : {};
}

/** Files as ledger.py reads them, by name, with \n line ends. */
const textsOf = (files) => Object.fromEntries(files.map((file) => [path.posix.basename(file.path, ".md"), file.text.replaceAll("\r\n", "\n")]));

/** With the base merged in already: take out the `landed` files it has folded, naming what this branch says otherwise. Returns the exit code. */
function dropLanded(root, config, landed, run, log) {
  const none = { ledger: "", closed: "", files: {}, reviews: {} };
  for (const file of landed) rmSync(path.join(root, file.path));
  const code = run(JSON.stringify({ ours: none, was: none, theirs: none, held: [], landed: textsOf(landed) }));
  if (code !== 0 && code !== 3) for (const file of landed) writeFileSync(path.join(root, file.path), file.text);
  else log(`Took out ${landed.map((file) => file.path).join(", ")}, which the base has folded into its week's file. Next: ${code === 3 ? "settle the findings named above, then " : ""}commit the ledger.`);
  return code === 3 ? 1 : code;
}

/**
 * Run the move: `run` runs ledger.py with its input, and gives its exit code, 3 when it wrote and left findings for a
 * person to settle. Any other failure wrote nothing, so the files are put back. Returns the command's exit code.
 */
export function ownLedger(root, config, run, log = console.log) {
  const { mine, theirs } = mergeOf(root, config);
  if (!theirs) {
    const landed = landedBelow(root, config, "HEAD");
    if (landed.length) return dropLanded(root, config, landed, run, log);
    log(`FAIL no merge is under way. On a branch from before v2.36.0, merge the base in first, git merge origin/${config.design.base}, and run this while its conflicts stand.`);
    return 1;
  }
  const was = git(root, ["merge-base", mine, theirs]).trim();
  const reviews = conflicted(root, config, { mine, was, theirs });
  const folded = foldedNames(ledgerFilesAt(root, mine, config) ?? [], config);
  const [there, known] = [new Set(ledgerPathsAt(root, theirs, config) ?? []), foldedNames(ledgerFilesAt(root, theirs, config) ?? [], config)];
  const undone = reviews.filter((file) => folded.has(path.posix.basename(file)) && !known.has(path.posix.basename(file)) && there.has(file));
  if (undone.length) {
    log(`FAIL this branch's prune folded ${undone.join(", ")}, which the base has changed since, so nothing is written: undo the merge, git merge --abort, and run npx wf ledger prune again on a new branch from the base.`);
    return 1;
  }
  // One this branch changed since it parted from the base goes by both sides' words, as a conflict does.
  const landed = landedBelow(root, config, theirs).filter((file) => !reviews.includes(file.path));
  const changed = gitRun(root, ["diff", "--quiet", was, mine, "--", ...shared(config)]).status === 1;
  if (!changed && !reviews.length && !landed.length && !hasCopies(root, config, theirs)) {
    log("This branch wrote nothing in the ledger that the base would not keep, so there is nothing to move.");
    return 0;
  }
  const places = [...shared(config), ...reviews];
  const base = textsAt(root, theirs, config, places);
  if (/^## Summary$/m.test(base.get(config.logs.ledger) ?? "")) {
    log(`FAIL the ledger being merged in has its summary tables still, from before v2.36.0: run npx wf ledger migrate on ${config.design.base} first, in a pull request of its own.`);
    return 1;
  }
  const [ours, old] = [mine, was].map((commit) => versionOf(textsAt(root, commit, config, places), config));
  const gone = [...reviews, ...landed.map((file) => file.path)];
  const before = putFiles(root, config, base, gone);
  const code = run(JSON.stringify({ ours, was: old, theirs: versionOf(base, config), held: heldSince(root, config, was, mine), landed: textsOf(landed) }));
  if (code !== 0 && code !== 3) {
    putFiles(root, config, before, gone);
    return code;
  }
  const add = [...shared(config), config.logs.ledgerReviews].filter((file) => existsSync(path.join(root, file)));
  log("The branch's findings and runs are in its own file, and the shared ledger is the one being merged in, with what this branch changed in it.");
  log(`Next: ${code === 3 ? "settle the findings named above, then " : ""}git add ${add.join(" ")}, and commit ${git(root, ["rev-parse", "--verify", "--quiet", "MERGE_HEAD"], { quiet: true }) ? "the merge" : "them"}.`);
  return code === 3 ? 1 : 0;
}

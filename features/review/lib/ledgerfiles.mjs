// Which files hold the review ledger, and which of them is the branch's own: findings.md, which every branch shares,
// and one file per pull request in logs.ledgerReviews, which only its own branch adds to, so two pull requests do not
// conflict. The gates, the pages, the review comment, and `wf ledger` read them here, from disk or at a commit.

import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { realWithinOf } from "../../../shared/files.mjs";
import { git, gitRun, zPaths } from "../../../shared/process.mjs";
import { eventAt, stateLine } from "./ledger.mjs";

/** The branch the summary workflow puts the ledger's page on, as its README.md, which GitHub shows with the branch. */
export const SUMMARY_BRANCH = "wf/review-summary";

/** That page's address on GitHub. */
export const summaryAddress = (repo) => `https://github.com/${repo}/tree/${SUMMARY_BRANCH}`;

/** The paths a ledger's open files are at: the shared one, and the folder of the branches' own. */
const places = (config) => [config.logs.ledger, config.logs.ledgerReviews].filter(Boolean);

/** A branch's file as `wf ledger` names it, so a name with a line break or a quote in it is no ledger file. */
const NAME = /^[\w.-]+\.md$/;

/** Whether a path names one branch's file: a Markdown file right in the reviews folder. */
const isReview = (config, file) => path.posix.dirname(file) === config.logs.ledgerReviews && NAME.test(path.posix.basename(file));

/** A week's file: work on the base branch itself, and the older pull requests' files `wf ledger prune` folds. No branch's own. */
const WEEK = /^\d{4}-W\d{2}\.md$/;

/** Whether a path names a week's file in the reviews folder. */
export const isWeekFile = (config, file) => isReview(config, file) && WEEK.test(path.posix.basename(file));

/** A closed details file, named for the week or month it holds. */
const PERIOD = /^\d{4}-(?:W\d{2}|\d{2})\.md$/;

/**
 * Whether a path is one of the ledger's files, by the names `wf ledger` gives them: never anything else put in its
 * folders, such as a package.json or a script, which the gates hold as they do any other file.
 */
export function isLedgerFile(config, file) {
  const { ledger, ledgerClosed, ledgerClosedDetails } = config.logs;
  return file === ledger || file === ledgerClosed || isReview(config, file) || (path.posix.dirname(file) === ledgerClosedDetails && PERIOD.test(path.posix.basename(file)));
}

/** The file at `file` in the project, or null when it is not a plain file inside it, links followed. */
function readInside(within, root, file) {
  const real = within(path.join(root, file), { below: true });
  return real && statSync(real).isFile() ? { path: file, text: readFileSync(real, "utf8") } : null;
}

/** The ledger's open files on disk, each { path, text }, the shared one first, then each branch's own by name. */
export function ledgerFiles(root, config) {
  if (!existsSync(root)) return [];
  const within = realWithinOf(root);
  const dir = path.join(root, config.logs.ledgerReviews);
  const names = within(dir) && statSync(dir).isDirectory() ? readdirSync(dir).filter((name) => NAME.test(name)).sort() : [];
  return [config.logs.ledger, ...names.map((name) => `${config.logs.ledgerReviews}/${name}`)].map((file) => readInside(within, root, file)).filter(Boolean);
}

/** The closed summary on disk, { path, text }, or null. */
export const closedFile = (root, config) => (existsSync(root) ? readInside(realWithinOf(root), root, config.logs.ledgerClosed) : null);

/** The paths of the ledger's open files at a commit or tree, or null when git cannot list them; a link is none. */
export function ledgerPathsAt(root, tree, config, { timeout } = {}) {
  const listed = gitRun(root, ["ls-tree", "-r", "-z", "--full-tree", tree, "--", ...places(config)], { timeout });
  if (listed.status !== 0) return null;
  return zPaths(listed.stdout)
    .filter((entry) => entry.startsWith("100"))
    .map((entry) => entry.slice(entry.indexOf("\t") + 1))
    .filter((file) => file === config.logs.ledger || isReview(config, file));
}

/**
 * The ledger's open files at a commit or tree, as `ledgerFiles` gives them, in one git call however many there are, or
 * null when git fails; with `closed`, the closed summary after them, when it is there.
 */
export function ledgerFilesAt(root, tree, config, { timeout, closed = false } = {}) {
  const open = ledgerPathsAt(root, tree, config, { timeout });
  const summary = closed ? gitRun(root, ["ls-tree", "-z", "--full-tree", "--name-only", tree, "--", config.logs.ledgerClosed], { timeout }) : null;
  if (!open || (summary && summary.status !== 0)) return null;
  const paths = [...open, ...zPaths(summary?.stdout)];
  if (!paths.length) return paths;
  // Each file's text ends where the next one's header starts: a word no file can hold, since it is made here.
  const mark = randomBytes(16).toString("hex");
  const shown = gitRun(root, ["cat-file", `--batch=${mark}`], { timeout, input: `${paths.map((file) => `${tree}:${file}`).join("\n")}\n` });
  const texts = shown.status === 0 ? shown.stdout.split(`${mark}\n`).slice(1) : [];
  if (texts.length !== paths.length) return null;
  return paths.map((file, i) => ({ path: file, text: texts[i].replace(/\n$/, "") }));
}

/** The remote that has the base branch: origin, else the one the base branch tracks, else the only one; "" for none, or when it cannot be told. */
export function baseRemote(root, config) {
  const quiet = (...args) => git(root, args, { quiet: true }).trim();
  const remotes = quiet("remote").split("\n").filter(Boolean);
  const tracked = quiet("config", `branch.${config.design.base}.remote`);
  return ["origin", tracked].find((name) => remotes.includes(name)) ?? (remotes.length === 1 ? remotes[0] : "");
}

/**
 * The base branch as this clone has it, or null: the copy of the remote that has it (`baseRemote`), or of the only one
 * with a copy; else the local branch, but, `published`, only where there is no remote, since it can hold
 * commits never pushed, which no review of the base's saw.
 */
function baseRef(root, config, { published = false } = {}) {
  const { base } = config.design;
  const quiet = (...args) => git(root, args, { quiet: true }).trim();
  const copies = quiet("for-each-ref", "--format=%(refname)", `refs/remotes/*/${base}`).split("\n").filter(Boolean);
  const named = `refs/remotes/${baseRemote(root, config)}/${base}`;
  const remote = copies.includes(named) ? named : copies.length === 1 ? copies[0] : null;
  if (remote || (published && quiet("remote"))) return remote;
  return quiet("rev-parse", "--verify", "--quiet", `refs/heads/${base}^{commit}`) ? `refs/heads/${base}` : null;
}

/** The commit the base branch is at, as this clone last saw it published, or "". */
export function baseCommit(root, config) {
  const ref = baseRef(root, config, { published: true });
  return ref ? git(root, ["rev-parse", ref], { quiet: true }).trim() : "";
}

/**
 * Whether a file is this branch's own, by its path: one of the reviews folder that neither `base`, a commit, or else the
 * base branch, holds, nor the commit this branch parts from it at, whose files the base may have folded since; and never
 * a week's. On the base branch itself, and where no base can be read, none is.
 */
export function ownFiles(root, config, { base = null, timeout } = {}) {
  const at = base ?? baseRef(root, config);
  const held = at ? ledgerPathsAt(root, at, config, { timeout }) : null;
  if (!held) return () => false;
  const parted = git(root, ["merge-base", "HEAD", at], { quiet: true }).trim();
  const known = new Set([...held, ...((parted && ledgerPathsAt(root, parted, config, { timeout })) || [])]);
  return (file) => isReview(config, file) && !isWeekFile(config, file) && !known.has(file);
}

/** The ISO week of a day written 2026-12-30, such as 2026-W53. */
export function weekOf(day) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const year = date.getUTCFullYear();
  return `${year}-W${String(Math.ceil(((date - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7)).padStart(2, "0")}`;
}

/**
 * A branch's name as part of a file's, never two branches' alike: `/` as `--`, and where a name has anything else a
 * file's should not, or is long, cut to its plain characters with a short hash of the whole name.
 */
export function slugOf(branch) {
  const plain = branch.replaceAll("/", "--");
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*(?:--[a-z0-9]+(?:-[a-z0-9]+)*)*$/.test(plain) && plain.length <= 60 && !branch.includes("--")) return plain;
  const cut = branch.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50).replace(/-$/, "");
  return `${cut || "branch"}-${createHash("sha256").update(branch).digest("hex").slice(0, 8)}`;
}

/**
 * The file `wf ledger` writes this branch's runs and findings to, as { path, branch }: the one it already has, by its
 * Branch line, or a new name from the day and the branch. Work on the base branch itself, or with no base to compare
 * with, shares one file a week.
 */
export function ownFile(root, config, today) {
  const dir = config.logs.ledgerReviews;
  const current = git(root, ["branch", "--show-current"], { quiet: true }).trim();
  // The name goes into a Markdown line and a file's name, so only a branch's plain characters stay.
  const branch = (current || `detached-${git(root, ["rev-parse", "--short", "HEAD"], { quiet: true }).trim() || "head"}`).replace(/[^\w./-]/g, "-");
  const base = baseRef(root, config);
  if (!base || current === config.design.base) return { path: `${dir}/${weekOf(today)}.md`, branch };
  const own = ownFiles(root, config);
  const files = ledgerFiles(root, config);
  // With no branch, as in a detached worktree, whichever this work has: a name from HEAD would change with each commit.
  const mine = files.filter((file) => own(file.path) && (!current || stateLine(file.text, "Branch") === branch)).at(-1);
  if (mine) return { path: mine.path, branch };
  const held = new Set([...files.map((file) => file.path), ...(ledgerPathsAt(root, base, config) ?? [])]);
  const slug = slugOf(current || branch);
  // A branch's name used again once its first work has landed: that file is the base's now.
  const name = (count) => `${dir}/${today}-${slug}${count > 1 ? `-${count}` : ""}.md`;
  let count = 1;
  while (held.has(name(count))) count += 1;
  return { path: name(count), branch };
}

/**
 * Whether this branch changed a file, by its path, since it parts from the base: its own, or one the base has too, such
 * as the week's, that it wrote a run in; never one only the base changed since. `base` as `ownFiles` takes it.
 */
export function changedFiles(root, config, { base = null, timeout } = {}) {
  const at = base ?? baseRef(root, config);
  const diff = at ? gitRun(root, ["diff", "-z", "--no-renames", "--name-only", `${at}...HEAD`, "--", ...places(config)], { timeout }) : null;
  const changed = new Set(diff?.status === 0 ? zPaths(diff.stdout) : []);
  return (file) => changed.has(file);
}

/** The ledger's files in the order a gate asks them: those `changed` says hold this branch's words, the shared one, then the rest, the newest run or deferral first. */
export function inGateOrder(files, config, changed) {
  const rank = (file) => (file.path === config.logs.ledger ? 1 : changed(file.path) ? 0 : 2);
  return [...files].sort((a, b) => rank(a) - rank(b) || eventAt(b.text).localeCompare(eventAt(a.text)));
}

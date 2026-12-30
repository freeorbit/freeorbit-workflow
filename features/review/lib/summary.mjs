// The review ledger's summary page: every finding of every file in one page, with where the reviews stand. Nothing
// commits it, so no two branches conflict over it. `wf ledger` and `wf scan` write it to .cache for this checkout, and
// with review.summaryPage a workflow puts the base branch's on a branch of its own, where GitHub shows it.

import { mkdirSync } from "node:fs";
import path from "node:path";

import { localToday } from "../../../shared/dates.mjs";
import { realWithin, writeWhole } from "../../../shared/files.mjs";
import { git, gitRun } from "../../../shared/process.mjs";
import { spawnProgram } from "../../../shared/shell.mjs";
import { bySeverity, fileOf, heldAtHead, plain, whereCell } from "./comment.mjs";
import { allDetails, findingsOf, OPEN_STATUSES, stateLine, wholeState } from "./ledger.mjs";
import { daysBefore, foldPlan, stillOwn } from "./ledgerfold.mjs";
import { closedFile, ledgerFiles, ownFiles, SUMMARY_BRANCH, summaryAddress } from "./ledgerfiles.mjs";

/** Where a checkout's own page is, in the folder git ignores. */
export const SUMMARY_FILE = ".cache/review-summary.md";

/** How many days a finding stays where it closed, and a pull request's file as it is, before `wf ledger prune` files or folds them, so few open branches are still at work on either. */
export const FILED_AFTER = 7;

const DONE = new Set(["verified", "superseded"]);
// The most bytes of GitHub's page: GitHub cuts a README past 500 KiB, and would say nothing of what it left out.
const MOST = 480 * 1024;

/** Every finding of the ledger, as `findingsOf` gives them, with `at`, its section's path and anchor in the project. */
function findings(files, closed) {
  return findingsOf(files, closed).map((row) => {
    const [name, anchor = row.id.toLowerCase()] = row.link.split("#");
    return { ...row, at: `${name ? path.posix.join(path.posix.dirname(row.from), name) : row.from}#${anchor}` };
  });
}

/** How many findings of the open files closed over FILED_AFTER days ago, for `wf ledger prune` to file; an open one has no Closed day. */
function toFile(files) {
  const cutoff = daysBefore(localToday(), FILED_AFTER);
  return files.flatMap((file) => [...allDetails(file.text).values()]).filter(({ Closed }) => /^\d{4}-\d\d-\d\d/.test(Closed ?? "") && Closed.slice(0, 10) <= cutoff).length;
}

/** How many pull request files are old enough for `wf ledger prune` to fold. */
const toFold = (files, config, own) => Object.values(foldPlan(files, config, { today: localToday(), after: FILED_AFTER, own }).weeks).flat().length;

/**
 * The groups' tables, each [heading, rows], one under the other, the worst finding first and a group with none left
 * out. They take at most `most` bytes, given to the first groups first; a table cut short says how many more there are.
 */
function groupTables(groups, { id, cell, where }, most) {
  let left = most;
  return groups.filter(([, rows]) => rows.length).map(([heading, rows]) => {
    const lines = [];
    for (const row of [...rows].sort(bySeverity)) {
      const line = `| ${id(row)} | ${cell(row.severity)} | ${cell(row.status)} | ${cell(row.title)} | ${where(row)} |\n`;
      left -= Buffer.byteLength(line);
      if (left < 0) break;
      lines.push(line);
    }
    const more = rows.length > lines.length ? `\nAnd ${rows.length - lines.length} more, in the ledger.\n` : "";
    return `## ${heading} (${rows.length})\n\n| ID | Severity | Status | Title | Where |\n| --- | --- | --- | --- | --- |\n${lines.join("")}${more}\n`;
  }).join("");
}

/**
 * The page from the ledger's open `files` and its closed one. `show` writes the cells: `id` a finding's ID with its
 * link, `cell` a text, and `where` a finding's place. `built` says what the page was built from, `own` tells the
 * branch's own file by its path, `fold` is how many pull request files wait to be folded, and `most` is the most bytes its tables take.
 */
export function summaryPage(files, closed, { built, own, show, fold = 0, most = Infinity }) {
  const all = findings(files, closed);
  const state = wholeState(files, own);
  const of = (test) => all.filter(test);
  const open = of((row) => OPEN_STATUSES.has(row.status));
  const fixed = of((row) => row.status === "fixed");
  const done = of((row) => DONE.has(row.status));
  const decided = of((row) => !OPEN_STATUSES.has(row.status) && row.status !== "fixed" && !DONE.has(row.status));
  const count = new Map();
  for (const { id } of all) count.set(id, (count.get(id) ?? 0) + 1);
  const twice = [...count].filter(([, times]) => times > 1).map(([id]) => id);
  const line = (found, name) => (found ? show.cell(stateLine(found.text, name)) : "none.");
  const waiting = toFile(files);
  const run = state.last ? stateLine(state.last.text, "Last run") : "";
  return `${[
    "# Review ledger",
    `${built} Built from the ledger's files, so edit none of it here: \`npx wf ledger\` changes the ledger.`,
    `**${open.length} open**, ${fixed.length} fixed and waiting for the next run, ${decided.length} closed by a decision, ${done.length} verified or superseded and kept.`,
    twice.length ? `**One ID, two findings:** ${twice.join(", ")}. Give one of each a new ID.` : "",
    [
      `- **Last reviewed:** ${line(state.last, "Last reviewed")}`,
      run ? `- **Last run:** ${show.cell(run)}` : "",
      `- **Deep reviewed:** ${line(state.deep, "Deep reviewed")}`,
      `- **Light runs waiting for a deep one:** ${state.lightRuns}`,
      `- **Deferrals no run has covered:** ${state.deferred}`,
      waiting ? `- **Closed over ${FILED_AFTER} days ago:** ${waiting}, for \`npx wf ledger prune\` to file, on a branch of its own` : "",
      fold ? `- **Pull request files over ${FILED_AFTER} days old:** ${fold}, for \`npx wf ledger prune\` to fold into one a week, on a branch of its own` : "",
    ].filter(Boolean).join("\n"),
  ].filter(Boolean).join("\n\n")}\n\n${groupTables([["Open", open], ["Fixed, waiting for review", fixed], ["Closed by a decision", decided], ["Verified or superseded", done]], show, most)}`.trimEnd().concat("\n");
}

/** Write this checkout's page, its cells as the ledger has them, and give its counts, for `wf ledger summary` to print. */
export function writeSummary(root, config) {
  const files = ledgerFiles(root, config);
  if (!files.length) return null;
  const head = git(root, ["rev-parse", "--short", "HEAD"], { quiet: true }).trim();
  const own = ownFiles(root, config);
  const up = path.posix.relative(path.posix.dirname(SUMMARY_FILE), ".");
  const show = { id: (row) => `[${row.id}](${up}/${row.at})`, cell: (text) => text, where: (row) => row.where };
  const closed = closedFile(root, config);
  const page = summaryPage(files, closed, { built: `This checkout's, with what is not committed yet${head ? `, at \`${head}\`` : ""}.`, own, show, fold: toFold(files, config, stillOwn(root, config)) });
  const file = path.join(root, SUMMARY_FILE);
  // A branch can commit .cache, or the page itself, as a link: a folder that leads out is refused, and a linked page replaced.
  if (realWithin(root, path.dirname(file), { below: true, missing: true }) === null) throw new Error(`${path.posix.dirname(SUMMARY_FILE)} leads out of the project, so the summary is not written there`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeWhole(file, page);
  return page;
}

/** What `wf ledger summary` prints: the page's counts and state, without its tables. */
export const summaryHead = (page) => page.split(/^## /m)[0].replace(/\*\*/g, "").split("\n\n").slice(2).join("\n\n").trim();

/** GitHub's page: each cell made plain, as the review comment's, and each link to the base branch's own file. */
export function githubPage(root, config, { repo, head, branch }) {
  const files = ledgerFiles(root, config);
  const closed = closedFile(root, config);
  const named = findingsOf(files, closed).map((row) => fileOf(row.where));
  const held = heldAtHead(root)([...new Set(named.filter(Boolean))]);
  const at = (row) => {
    // A link the ledger's text made up goes nowhere: only a plain path to a Markdown file, inside the project.
    const link = /^([\w./-]+\.md)#([\w-]+)$/.exec(row.at);
    return link && !link[1].split("/").includes("..") ? `[${row.id}](https://github.com/${repo}/blob/${encodeURI(branch)}/${link[1]}#${link[2]})` : row.id;
  };
  const show = { id: at, cell: (text) => plain(text, 200), where: (row) => whereCell(row.where, { repo, head }, held) };
  return summaryPage(files, closed, { built: `\`${plain(branch, 80)}\` at [\`${head.slice(0, 7)}\`](https://github.com/${repo}/commit/${head}); a pull request's own findings are in its review comment.`, own: undefined, show, fold: toFold(files, config), most: MOST });
}

/**
 * Put the page on its branch of `repo`, as one commit with no history that takes the last one's place, by GitHub's API
 * through `gh`, which reads the job's token: the checkout keeps none. Throws on gh's error.
 */
export function publishPage(gh, repo, page, message) {
  const ask = (what, args, body) => {
    const done = gh(["api", ...args, ...(body ? ["--input", "-"] : [])], body ? JSON.stringify(body) : undefined);
    if (done.status !== 0) throw new Error(`gh could not ${what}: ${String(done.stderr || done.error?.message || "").trim()}`);
    return String(done.stdout ?? "").trim();
  };
  const made = (what, args, body) => {
    const sha = ask(what, [...args, "--jq", ".sha"], body);
    if (!/^[0-9a-f]{40,64}$/.test(sha)) throw new Error(`gh could not ${what}: GitHub gave no commit`);
    return sha;
  };
  const ref = `refs/heads/${SUMMARY_BRANCH}`;
  const tree = made("write the page", ["-X", "POST", `repos/${repo}/git/trees`], { tree: [{ path: "README.md", mode: "100644", type: "blob", content: page }] });
  const commit = made("commit the page", ["-X", "POST", `repos/${repo}/git/commits`], { message, tree, parents: [] });
  const there = ask("look for the page's branch", [`repos/${repo}/git/matching-refs/heads/${SUMMARY_BRANCH}`, "--jq", ".[].ref"]).split("\n").includes(ref);
  if (there) ask("move the page's branch", ["-X", "PATCH", `repos/${repo}/git/${ref}`], { sha: commit, force: true });
  else ask("make the page's branch", ["-X", "POST", `repos/${repo}/git/refs`], { ref, sha: commit });
  return there ? "updated" : "made";
}

/** `wf review summary [--post]`: GitHub's page for the commit checked out, printed, or put on its branch by the summary workflow. */
export function runReviewSummary(root, config, { post = false } = {}, { env = process.env, log = console.log, gh = (args, input) => spawnProgram("gh", args, { cwd: root, encoding: "utf8", input, timeout: 60000, maxBuffer: 16 * 1024 * 1024 }) } = {}) {
  const repo = env.GITHUB_REPOSITORY ?? "";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    log("FAIL GITHUB_REPOSITORY names no repository, such as acme/app; the page is written from the review summary workflow.");
    return 1;
  }
  const shown = gitRun(root, ["rev-parse", "HEAD"]);
  if (shown.status !== 0) {
    log("FAIL git could not read HEAD here, so the page cannot say what it shows.");
    return 1;
  }
  const head = shown.stdout.trim();
  const page = githubPage(root, config, { repo, head, branch: config.design.base });
  if (!post) {
    log(page.trimEnd());
    return 0;
  }
  try {
    log(`${publishPage(gh, repo, page, `review: the ledger's summary at ${head.slice(0, 7)}`)} ${summaryAddress(repo)}`);
    return 0;
  } catch (error) {
    log(`FAIL ${error.message}`);
    return 1;
  }
}

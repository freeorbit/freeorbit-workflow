// The pull requests of a story's chunks as the board shows them: the one that closed each, from git history
// (git/lib/prs.mjs), so `wf board plan` shows the same links locally as sync does in CI, every past chunk has one, and
// CI needs no GitHub permission beyond reading the code. A chunk merged by rebase has no number, so it has no link.
//
// For board.show.pullRequests, every one a Track: line names a chunk for; and one merged before that line existed is
// found, where gh can read GitHub, by its branch's name, in one bounded search for the pull requests merged up to the
// first Track: commit's day.

import { addPull, branchPattern, trackedPrs } from "../../git/lib/prs.mjs";
import { repoUrl } from "../../git/lib/remote.mjs";
import { chunkId } from "../../docs/lib/lanes.mjs";
import { chunkRows } from "../../docs/lib/shape.mjs";

/** A story's pull request: that of its lane finished last, once any lane is done, or null. */
export function storyPr(lanes, prs) {
  const done = lanes.filter((lane) => lane.state === "done" && prs.has(lane.chunk)).map((lane) => prs.get(lane.chunk));
  return done.sort((a, b) => b.at - a.at || b.number - a.number)[0] ?? null;
}

const SEARCH = "query($q: String!, $after: String) { search(query: $q, type: ISSUE, first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { ... on PullRequest { number headRefName } } } }";
// GitHub's search gives at most a thousand results; the whole search ends within a minute.
const PAGES = 10;
const SEARCH_MS = 60000;

/**
 * The pull requests merged up to the first Track: commit's day, oldest first, by their
 * branches' names, through gh: { byChunk } for the chunks given, or { problem } when
 * gh cannot say all of it, as with no gh, no sign-in, a repository not on github.com,
 * more than a thousand, or a search that runs past a minute.
 */
export function branchPrs(gh, repo, since, chunks, now = Date.now) {
  if (!chunks.length) return { byChunk: new Map() };
  const name = String(repo ?? "").match(/^https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)$/)?.[1];
  if (!name) return { problem: "the repository is not on github.com", lasting: true };
  // To the day, inclusive: one merged that day before the first Track: line is still found; the Sets keep each number once.
  const q = `repo:${name} is:pr is:merged sort:created-asc${since ? ` merged:<=${since.slice(0, 10)}` : ""}`;
  const patterns = chunks.map((chunk) => [chunk, branchPattern(chunk)]);
  const byChunk = new Map();
  const started = now();
  let after = null;
  for (let page = 0; ; page += 1) {
    if (page === PAGES) return { problem: "more than a thousand pull requests were merged before the Track: line, more than one search gives" };
    if (now() - started > SEARCH_MS) return { problem: "gh's search ran past a minute" };
    const run = gh(["api", "graphql", "-f", `query=${SEARCH}`, "-f", `q=${q}`, ...(after ? ["-f", `after=${after}`] : [])]);
    if (run.error || run.status !== 0) return { problem: run.error?.code === "ETIMEDOUT" ? "gh did not answer in time" : run.error ? "no gh" : "gh could not search the pull requests" };
    let result;
    try {
      result = JSON.parse(run.stdout).data.search;
      if (!result || !Array.isArray(result.nodes)) throw new Error("no search");
    } catch {
      return { problem: "gh's answer was not a search" };
    }
    for (const pr of result.nodes) {
      const branch = String(pr?.headRefName ?? "").toLowerCase();
      if (pr?.number) for (const [chunk, pattern] of patterns) if (pattern.test(branch)) addPull(byChunk, chunk, pr.number);
    }
    if (!result.pageInfo?.hasNextPage) return { byChunk };
    after = result.pageInfo.endCursor;
  }
}

/**
 * Every pull request of the done chunks, for board.show.pullRequests: { tracked,
 * older, problem, lasting }, older null with the problem when the ones from before
 * the Track: line could not be read; `lasting` when no run could read them, as under
 * branches.pattern, whose branches need not name a chunk, and not when gh failed this once.
 */
export function pullsOf({ config, tracked: inRepo, files }, { git, gh, env }) {
  const tracked = trackedPrs(git);
  if (config.branches?.pattern) return { tracked, older: null, problem: "branches.pattern is set, so a branch's name need not say its chunk", lasting: true };
  const done = inRepo.includes(config.buildOrder.done) ? chunkRows(files(config.buildOrder.done)).map((row) => chunkId(row.chunk)) : [];
  const older = branchPrs(gh, repoUrl(git, env), tracked.since, done);
  return { tracked, older: older.byChunk ?? null, problem: older.problem ?? null, lasting: Boolean(older.lasting) };
}

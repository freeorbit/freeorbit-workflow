// Each finished chunk's pull request, from git history: the squash commit
// that added the chunk's row to the done list ends its subject with "(#N)",
// as GitHub writes it, and a merge commit says "Merge pull request #N". So
// `wf board plan` shows the same links locally as sync does in CI, every past
// chunk has one, and CI needs no GitHub permission beyond reading the code.
// A chunk merged by rebase has no number, so it has no link.
//
// Every pull request of a chunk, for board.show.pullRequests, is read the same
// way: each squash commit whose body says `Track: chunk <id>` (track.mjs), in
// one pass. One merged before that line existed is found, where gh can read
// GitHub, by its branch's name, `chunk-<id>` or the id itself, in one bounded
// search for the pull requests merged before the first Track: commit.

import { execFileSync } from "node:child_process";
import { gitProgram } from "../../../shared/shell.mjs";
import { parseTrack, trackLine } from "../../git/lib/track.mjs";
import { repoUrl } from "../../git/lib/remote.mjs";
import { chunkId } from "../../docs/lib/lanes.mjs";
import { chunkRows } from "../../docs/lib/shape.mjs";

// A long history's log with its bodies runs past Node's default megabyte.
const GIT_OUTPUT = 64 * 1024 * 1024;

/** git in the project, resolving to its output, or "" when git fails. */
export const runGit = (root) => (args) => {
  try {
    return execFileSync(gitProgram(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: GIT_OUTPUT });
  } catch {
    return "";
  }
};

/** The pull request number in a commit subject, or null. */
export function prNumber(subject) {
  const match = String(subject).match(/\(#(\d+)\)\s*$/) ?? String(subject).match(/^Merge pull request #(\d+)\b/);
  return match ? Number(match[1]) : null;
}

/** Each chunk's pull request, as Map of chunk id to { number, at }: the first commit that added its done row. */
export function chunkPrs(git, doneFile, chunks) {
  const out = new Map();
  for (const chunk of chunks) {
    const line = git(["log", "--reverse", "--format=%ct %s", "-S", `| ${chunk} |`, "--", doneFile]).split("\n").find(Boolean);
    if (!line) continue;
    const [at, ...subject] = line.split(" ");
    const number = prNumber(subject.join(" "));
    if (number) out.set(chunk, { number, at: Number(at) });
  }
  return out;
}

/** A story's pull request: that of its lane finished last, once any lane is done, or null. */
export function storyPr(lanes, prs) {
  const done = lanes.filter((lane) => lane.state === "done" && prs.has(lane.chunk)).map((lane) => prs.get(lane.chunk));
  return done.sort((a, b) => b.at - a.at || b.number - a.number)[0] ?? null;
}

const add = (map, chunk, number) => {
  if (!map.has(chunk)) map.set(chunk, new Set());
  map.get(chunk).add(number);
};

/**
 * Every pull request a squash commit names a chunk for, from its Track: line, in
 * one log of HEAD's history: { byChunk: Map of chunk id to Set of numbers, since },
 * `since` the oldest Track: commit's date, or null while none has one.
 */
export function trackedPrs(git) {
  const byChunk = new Map();
  let since = null;
  // Newest first, so the last record read is the oldest.
  for (const record of git(["log", "-E", "--grep=^[ \t]*Track:", "--format=%x1e%cI%x1f%s%x1f%b"]).split("\x1e").slice(1)) {
    const [at, subject = "", body = ""] = record.split("\x1f");
    const words = trackLine(body);
    if (words === null) continue;
    since = at.trim();
    const track = parseTrack(words);
    const number = prNumber(subject.trim());
    if (number && track.kind === "chunk") for (const id of track.ids) add(byChunk, id, number);
  }
  return { byChunk, since };
}

const SEARCH = "query($q: String!, $after: String) { search(query: $q, type: ISSUE, first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { ... on PullRequest { number headRefName } } } }";
// GitHub's search gives at most a thousand results.
const PAGES = 10;

/** Whether a branch's name names a chunk: `chunk-<id>` or the id itself, in lowercase, at its start or after a slash, then a hyphen or its end. */
export function branchNames(branch, chunk) {
  const id = chunk.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const number = id.replace(/^[a-z]+-/, "");
  return new RegExp(`(?:^|/)(?:chunk-${number}|${id})(?:-|$)`).test(String(branch).toLowerCase());
}

/**
 * The pull requests merged before the first Track: commit, by their branches'
 * names, through gh: { byChunk } for the chunks given, or { problem } when gh
 * cannot say, as with no gh, no sign-in, or a repository not on github.com.
 */
export function branchPrs(gh, repo, since, chunks) {
  const name = String(repo ?? "").match(/^https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)$/)?.[1];
  if (!name) return { problem: "the repository is not on github.com" };
  const q = `repo:${name} is:pr is:merged${since ? ` merged:<${since.slice(0, 10)}` : ""}`;
  const byChunk = new Map();
  let after = null;
  for (let page = 0; page < PAGES; page += 1) {
    const run = gh(["api", "graphql", "-f", `query=${SEARCH}`, "-f", `q=${q}`, ...(after ? ["-f", `after=${after}`] : [])]);
    if (run.error || run.status !== 0) return { problem: run.error?.code === "ETIMEDOUT" ? "gh did not answer in time" : run.error ? "no gh" : "gh could not search the pull requests" };
    let result;
    try {
      result = JSON.parse(run.stdout).data.search;
    } catch {
      return { problem: "gh's answer was not a search" };
    }
    for (const pr of result.nodes ?? []) for (const chunk of chunks) if (pr?.number && branchNames(pr.headRefName ?? "", chunk)) add(byChunk, chunk, pr.number);
    if (!result.pageInfo?.hasNextPage) break;
    after = result.pageInfo.endCursor;
  }
  return { byChunk };
}

/**
 * Every pull request of the done chunks, for board.show.pullRequests: { tracked,
 * older, problem }, older null with the problem when the ones from before the
 * Track: line could not be read, as under branches.pattern, whose branches need
 * not name a chunk.
 */
export function pullsOf({ config, tracked: inRepo, files }, { git, gh, env }) {
  const tracked = trackedPrs(git);
  if (config.branches?.pattern) return { tracked, older: null, problem: "branches.pattern is set, so a branch's name need not say its chunk" };
  const done = inRepo.includes(config.buildOrder.done) ? chunkRows(files(config.buildOrder.done)).map((row) => chunkId(row.chunk)) : [];
  const older = branchPrs(gh, repoUrl(git, env), tracked.since, done);
  return { tracked, older: older.byChunk ?? null, problem: older.problem ?? null };
}

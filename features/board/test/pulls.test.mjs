import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { githubFiles } from "../../git/lib/github.mjs";
import { branchNames, branchPrs, pullsOf, runGit, trackedPrs } from "../lib/prs.mjs";
import { commentHtml, wanted } from "../lib/wanted.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(join(here, "fixtures", name), "utf8");
const DONE = "docs/log/chunks-done.md";
const config = (more = {}) => merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], stories: { files: ["docs/app/user-stories.md"] }, board: { boardId: "42", show: { pullRequests: true } }, ...more });

/**
 * A real repository: CH-01-fe closed by #8 before the Track: line, then a follow-up #11 with it;
 * CH-01-be's review fixes #10 and its close #12, each with its Track: line.
 */
function repo() {
  const root = mkdtempSync(join(tmpdir(), "wf-board-pulls-"));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  execFileSync("git", ["remote", "add", "origin", "git@github.com:acme/field-app.git"], { cwd: root });
  mkdirSync(join(root, "docs/log"), { recursive: true });
  const lines = fixture("chunks-done.md").trimEnd().split("\n");
  writeFileSync(join(root, DONE), `${lines.slice(0, 4).join("\n")}\n`);
  let date = 1_800_000_000;
  const commit = (message, row = null) => {
    if (row) writeFileSync(join(root, DONE), `${readFileSync(join(root, DONE), "utf8")}${row}\n`);
    else writeFileSync(join(root, "note.md"), `${date}\n`);
    execFileSync("git", ["add", "-A"], { cwd: root });
    date += 86400;
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "-F", "-"], { cwd: root, input: message, env: { ...process.env, GIT_COMMITTER_DATE: `${date} +0000`, GIT_AUTHOR_DATE: `${date} +0000` } });
  };
  commit("workflow: start the done list");
  commit("app: build the sign-in screen (#8)\n\nWhat changed.", lines[4]);
  commit("app: fix the sign-in screen's focus (#11)\n\nTrack: chunk CH-01-fe (follow-up)\n\n- APP-01: focus.");
  commit("app: the review's fixes to the service (#10)\n\nTrack: chunk CH-01-be\n");
  commit("app: build the sign-in service (#12)\n\nTrack: chunk CH-01-be\n", lines[5]);
  commit("docs: say how to sign in (#13)\n\nTrack: quick\n");
  return root;
}

const context = (root, more = {}) => {
  const all = { "docs/app/user-stories.md": fixture("user-stories.md"), "docs/log/build-order.md": fixture("build-order.md"), [DONE]: readFileSync(join(root, DONE), "utf8") };
  return { root, config: config(more), tracked: Object.keys(all), files: (path) => all[path] };
};

test("each squash commit's Track: line gives its chunks' pull requests, in one pass, and the first one's date", () => {
  const { byChunk, since } = trackedPrs(runGit(repo()));
  assert.deepEqual(Object.fromEntries([...byChunk].map(([chunk, numbers]) => [chunk, [...numbers].sort()])), { "CH-01-fe": [11], "CH-01-be": [10, 12] });
  assert.equal(since.slice(0, 10), "2027-01-18", "the follow-up's date, the oldest Track: commit");
});

test("a branch names a chunk as chunk-<id> or the id, then a hyphen or its end, never a longer one", () => {
  assert.ok(branchNames("app/chunk-21-scan", "CH-21"));
  assert.ok(branchNames("infra/ch-35-cutover", "CH-35"));
  assert.ok(branchNames("app/chunk-01-fe-sign-in", "CH-01-fe"));
  assert.ok(branchNames("x/chunk-36", "36"));
  assert.ok(!branchNames("app/chunk-21-scan", "CH-2"));
  assert.ok(!branchNames("app/chunk-2-scan", "CH-21"));
  assert.ok(!branchNames("app/rechunk-21", "CH-21"));
});

test("the older pull requests come from one bounded search by branch name, page by page, and gh's failure is said", () => {
  const calls = [];
  const pages = [
    { pageInfo: { hasNextPage: true, endCursor: "c1" }, nodes: [{ number: 7, headRefName: "app/chunk-01-fe-sign-in" }, { number: 6, headRefName: "app/other" }] },
    { pageInfo: { hasNextPage: false }, nodes: [{ number: 5, headRefName: "app/chunk-01-be" }, {}] },
  ];
  const gh = (args) => {
    calls.push(args);
    return { status: 0, stdout: JSON.stringify({ data: { search: pages[calls.length - 1] } }) };
  };
  const { byChunk } = branchPrs(gh, "https://github.com/acme/field-app", "2027-01-18T00:00:00Z", ["CH-01-fe", "CH-01-be"]);
  assert.deepEqual(Object.fromEntries([...byChunk].map(([chunk, numbers]) => [chunk, [...numbers]])), { "CH-01-fe": [7], "CH-01-be": [5] });
  assert.ok(calls[0].includes("q=repo:acme/field-app is:pr is:merged merged:<2027-01-18"));
  assert.ok(calls[1].includes("after=c1"));
  assert.match(branchPrs(gh, "https://gitlab.com/acme/field-app", null, []).problem, /not on github\.com/);
  assert.match(branchPrs(() => ({ error: { code: "ENOENT" } }), "https://github.com/acme/field-app", null, []).problem, /no gh/);
  assert.match(branchPrs(() => ({ status: 1 }), "https://github.com/acme/field-app", null, []).problem, /could not search/);
  const one = branchPrs(() => ({ status: 0, stdout: JSON.stringify({ data: { search: { pageInfo: { hasNextPage: true, endCursor: "x" }, nodes: [] } } }) }), "https://github.com/acme/field-app", null, []);
  assert.deepEqual([...one.byChunk], [], "ten pages at most, never a loop");
});

test("the pinned comment lists each chunk's pull requests, the closing one marked, and says when older ones could not be read", () => {
  const root = repo();
  const git = runGit(root);
  const read = (pulls) => wanted(context(root), { git, env: {}, pulls }).find((story) => story.id === "APP-01").comment;
  const unread = read({ tracked: trackedPrs(git), older: null });
  assert.match(unread, /<p><strong>Pull requests<\/strong><\/p><ul><li>CH-01-fe: <a href="https:\/\/github\.com\/acme\/field-app\/pull\/8">#8<\/a> \(closed it\), <a href="https:\/\/github\.com\/acme\/field-app\/pull\/11">#11<\/a><\/li><li>CH-01-be: <a [^>]+>#10<\/a>, <a [^>]+>#12<\/a> \(closed it\)<\/li><\/ul>/);
  assert.match(unread, /Older pull requests are listed only by the one that closed each chunk\./, "CH-01-fe closed before the first Track: line");
  const all = read({ tracked: trackedPrs(git), older: new Map([["CH-01-fe", new Set([7])]]) });
  assert.match(all, /CH-01-fe: <a [^>]+>#7<\/a>, <a [^>]+>#8<\/a> \(closed it\), <a [^>]+>#11<\/a>/);
  assert.doesNotMatch(all, /Older pull requests/);
  assert.doesNotMatch(wanted(context(root), { git, env: {} }).find((story) => story.id === "APP-01").comment, /Pull requests/, "with the switch off, no list");
  // A chunk with no pull request is left out, and the words are escaped.
  const story = { acceptance: [], as: "As a user" };
  assert.doesNotMatch(commentHtml(story, "Orbit", { lines: [], partial: true }), /Pull requests/);
  assert.match(commentHtml(story, "Orbit", { lines: [{ chunk: "CH-<1>", prs: [{ number: 1, url: "https://x/\"><b>", closing: false }] }], partial: false }), /CH-&lt;1&gt;: <a href="https:\/\/x\/&quot;&gt;&lt;b&gt;">/);
});

test("pullsOf reads the older ones by branch name unless branches.pattern is set, and says why when it cannot", () => {
  const root = repo();
  const gh = () => ({ status: 0, stdout: JSON.stringify({ data: { search: { pageInfo: { hasNextPage: false }, nodes: [{ number: 7, headRefName: "app/chunk-01-fe-x" }] } } }) });
  const found = pullsOf(context(root), { git: runGit(root), gh, env: {} });
  assert.deepEqual([...found.older.get("CH-01-fe")], [7]);
  assert.equal(found.problem, null);
  const named = pullsOf(context(root, { branches: { pattern: "^(?<user>[a-z]+)/(?<slug>[a-z0-9-]+)$" } }), { git: runGit(root), gh, env: {} });
  assert.equal(named.older, null);
  assert.match(named.problem, /branches\.pattern is set/);
});

test("the board-sync workflow may read pull requests, with the job's own token, only while the list is on", () => {
  const sync = (on) => githubFiles("/nowhere", merge(DEFAULTS, { board: { boardId: "42", show: { pullRequests: on } }, github: { check: { setup: ["npm ci"] } } })).find(([path]) => path.endsWith("board-sync.yml"))[2]();
  assert.match(sync(true), /permissions:\n  contents: read\n  # [^\n]+\n  pull-requests: read\n/);
  assert.match(sync(true), /MONDAY_API_TOKEN: \$\{\{ secrets\.MONDAY_API_TOKEN \}\}\n          GH_TOKEN: \$\{\{ github\.token \}\}\n        run:/);
  assert.doesNotMatch(sync(false), /pull-requests|GH_TOKEN/);
});

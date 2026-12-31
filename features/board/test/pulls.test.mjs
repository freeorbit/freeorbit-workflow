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
import { branchPrs, pullsOf } from "../lib/prs.mjs";
import { branchNames, runGit, trackedPrs } from "../../git/lib/prs.mjs";
import { commentHtml, wanted } from "../lib/wanted.mjs";
import { pinnedChange } from "../lib/items.mjs";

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
  commit("docs: say how to sign in (#13)\n\ttrack: quick\n");
  // A merged branch's own commit names a chunk; only the first-parent history counts.
  execFileSync("git", ["checkout", "-q", "-b", "side", "HEAD~1"], { cwd: root });
  writeFileSync(join(root, "side.md"), "tidy\n");
  execFileSync("git", ["add", "-A"], { cwd: root });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "-m", "tidy (#57)", "-m", "Track: chunk CH-01-be"], { cwd: root });
  execFileSync("git", ["checkout", "-q", "main"], { cwd: root });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "merge", "-q", "--no-ff", "-m", "Merge branch side", "side"], { cwd: root });
  return root;
}

const context = (root, more = {}) => {
  const all = { "docs/app/user-stories.md": fixture("user-stories.md"), "docs/log/build-order.md": fixture("build-order.md"), [DONE]: readFileSync(join(root, DONE), "utf8") };
  return { root, config: config(more), tracked: Object.keys(all), files: (path) => all[path] };
};

test("each first-parent squash commit's Track: line gives its chunks' pull requests, in one pass, and the first one's date", () => {
  const { byChunk, since } = trackedPrs(runGit(repo()));
  assert.deepEqual(Object.fromEntries([...byChunk].map(([chunk, numbers]) => [chunk, [...numbers].sort()])), { "CH-01-fe": [11], "CH-01-be": [10, 12] }, "#57, a merged branch's own commit, is not read");
  assert.equal(since, "2027-01-18T08:00:00.000Z", "the follow-up's date, the oldest Track: commit, in UTC");
  // A lowercase or tabbed line counts, as the track check reads it.
  const lowered = trackedPrs(() => `${"1".repeat(40)}\n2027-02-01T00:00:00Z\napp: x (#20)\n\ttrack: chunk CH-09\n\0${"2".repeat(40)}\n2027-03-01T00:00:00Z\napp: y (#21)\nTrack: chunk ##\n\0`);
  assert.deepEqual([...lowered.byChunk.get("CH-09")], [20]);
  assert.equal(lowered.since, "2027-02-01T00:00:00.000Z", "a malformed line moves no date");
});

test("a branch names a chunk as chunk-<id>, the id, or chunk-<number> for a CH- chunk, never a longer one or a bare number", () => {
  for (const [branch, chunk] of [["app/chunk-21-scan", "CH-21"], ["infra/ch-35-cutover", "CH-35"], ["app/chunk-01-fe-sign-in", "CH-01-fe"], ["x/chunk-36", "36"], ["x/chunk-01b", "CH-01b"], ["x/chunk-37d-a", "37d"], ["infra/inf-3-x", "INF-3"], ["chunk-38h2", "38h2"]]) assert.ok(branchNames(branch, chunk), `${branch} is ${chunk}`);
  for (const [branch, chunk] of [["app/chunk-21-scan", "CH-2"], ["app/chunk-2-scan", "CH-21"], ["app/rechunk-21", "CH-21"], ["x/chunk-01b", "CH-01"], ["release/2", "2"], ["hotfix/1-typo", "1"], ["infra/chunk-3", "INF-3"]]) assert.ok(!branchNames(branch, chunk), `${branch} is not ${chunk}`);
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
  assert.ok(calls[0].includes("q=repo:acme/field-app is:pr is:merged sort:created-asc merged:<=2027-01-18"), "to the first Track: commit's day, oldest first");
  assert.ok(calls[1].includes("after=c1"));
  assert.match(branchPrs(gh, "https://gitlab.com/acme/field-app", null, ["CH-01"]).problem, /not on github\.com/);
  assert.match(branchPrs(() => ({ error: { code: "ENOENT" } }), "https://github.com/acme/field-app", null, ["CH-01"]).problem, /no gh/);
  assert.match(branchPrs(() => ({ status: 1 }), "https://github.com/acme/field-app", null, ["CH-01"]).problem, /could not search/);
  let pagesAsked = 0;
  const endless = () => ((pagesAsked += 1), { status: 0, stdout: JSON.stringify({ data: { search: { pageInfo: { hasNextPage: true, endCursor: "x" }, nodes: [] } } }) });
  assert.match(branchPrs(endless, "https://github.com/acme/field-app", null, ["CH-01"]).problem, /more than a thousand/);
  assert.equal(pagesAsked, 10, "ten pages at most, then it says the rest could not be read");
  let clock = 0;
  assert.match(branchPrs(endless, "https://github.com/acme/field-app", null, ["CH-01"], () => (clock += 40000)).problem, /past a minute/);
  assert.match(branchPrs(() => ({ status: 0, stdout: '{"data":{"search":null}}' }), "https://github.com/acme/field-app", null, ["CH-01"]).problem, /not a search/);
  assert.deepEqual([...branchPrs(() => assert.fail("no search with no chunk done"), "https://github.com/acme/field-app", null, []).byChunk], []);
});

test("the pinned comment lists each chunk's pull requests, the closing one marked, and says when older ones could not be read", () => {
  const root = repo();
  const git = runGit(root);
  const read = (pulls) => wanted(context(root), { git, env: {}, pulls }).find((story) => story.id === "APP-01").comment;
  const unread = read({ tracked: trackedPrs(git), older: null });
  assert.match(unread, /<p><strong>Pull requests<\/strong><\/p><ul><li>CH-01-fe: <a href="https:\/\/github\.com\/acme\/field-app\/pull\/8">#8<\/a> \(closed it\), <a href="https:\/\/github\.com\/acme\/field-app\/pull\/11">#11<\/a><\/li><li>CH-01-be: <a [^>]+>#10<\/a>, <a [^>]+>#12<\/a> \(closed it\)<\/li><\/ul>/);
  assert.match(unread, /Older pull requests are listed only by the one that closed each chunk\./, "any chunk may have older ones");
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

test("while gh fails this once, a comment already on the board keeps its list; one no run can read carries the note", () => {
  const root = repo();
  const git = runGit(root);
  const tracked = trackedPrs(git);
  const story = (pulls) => wanted(context(root), { git, env: {}, pulls }).find((each) => each.id === "APP-01");
  assert.equal(story({ tracked, older: null, problem: "no gh", lasting: false }).holdComment, true);
  assert.equal(story({ tracked, older: null, problem: "branches.pattern is set", lasting: true }).holdComment, false, "no run could read them, so the note stays");
  assert.equal(story({ tracked, older: new Map(), problem: null, lasting: false }).holdComment, false);
  // The plan compares a held comment with itself: no edit, though the list it would write differs.
  const held = story({ tracked, older: null, problem: "no gh", lasting: false });
  const pinned = { id: "u1", body: "<p>Acceptance criteria</p><p>the list as it was</p>", text_body: "Acceptance criteria the list as it was", creator: { id: "me" }, pinned_to_top: [{ item_id: "1" }] };
  const item = { id: "1", updates: [pinned] };
  assert.equal(pinnedChange(item, pinned, held.holdComment ? pinned.body : held.comment, { kind: "comment", id: "APP-01", what: "acceptance" }), null);
  assert.notEqual(pinnedChange(item, pinned, held.comment, { kind: "comment", id: "APP-01", what: "acceptance" }), null, "unheld, it would be edited");
});

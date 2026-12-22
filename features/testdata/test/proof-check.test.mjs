import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { project } from "../../config/lib/config.mjs";
import { problems } from "../../docs/lib/check.mjs";
import { withPart, withWalks } from "../../docs/lib/logs/proof.mjs";
import { proofGaps } from "../lib/proofcheck.mjs";

// CI runs these tests on a pull request too, where the kit reads the base from the merge commit; each repository here is a computer's.
delete process.env.GITHUB_EVENT_NAME;

const DONE = "docs/log/chunks-done.md";
const HEAD = "| Chunk | Title | Who | Stories | Status |\n| --- | --- | --- | --- | --- |\n";
const row = (chunk, stories) => `| ${chunk} | A chunk | developer | ${stories} | Done |\n`;
const story = (id, lines) => `### ${id}. A story\n\nAs a user, I want it.\n\nAcceptance:\n\n${lines.map((line) => `- ${line}`).join("\n")}\n\n`;
const table = (ids) => `| Line | How it was proven | By |\n| --- | --- | --- |\n${ids.map((id) => `| ${id} | test | a test cites it |`).join("\n")}`;
const WALKED = withWalks("", "CH-02", new Map([["GM-02.1", { chunk: "CH-02", verdict: "done", who: "Sam, owner", date: "2026-12-20", note: "" }]]));

/** A project whose main has CH-01 done from before proof files, and a branch off it: { root, write, commit, found }. */
function repo({ testdata = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-proof-check-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const write = (files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
  };
  const commit = (message) => {
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "-m", message);
  };
  git("init", "-q", "-b", "main");
  write({
    ".workflow/config.json": JSON.stringify({ docs: { synced: [] }, areas: [{ id: "uplink", prefix: "GM", docs: "docs/uplink" }], stories: { files: ["docs/uplink/user-stories.md"] }, testdata }),
    "docs/uplink/user-stories.md": story("GM-01", ["Shown"]) + story("GM-02", ["Saved", "Kept on restart"]),
    "docs/uplink/test-data/README.md": "# Test data\n",
    [DONE]: `# Done\n\n${HEAD}${row("CH-01", "GM-01")}`,
  });
  commit("main");
  git("switch", "-q", "-c", "testdata/ch-02");
  // Only what doc:check says of the proof, not the small project's other gaps.
  const found = async () => (await problems(project(root), "2026-12-22")).filter((line) => /proof/i.test(line));
  return { root, git, write, commit, found };
}

test("doc:check fails a chunk the branch moves to the done list with only walks in its proof file, and leaves one already done on main", async () => {
  const { write, commit, found } = repo();
  assert.deepEqual(await found(), [], "CH-01 was done before the proof file was, and the branch did not add it");
  write({ [DONE]: `# Done\n\n${HEAD}${row("CH-01", "GM-01")}${row("CH-02", "GM-02")}`, "docs/log/proof/CH-02.md": WALKED });
  commit("CH-02 done by hand");
  const [said, ...rest] = await found();
  assert.match(said ?? "", /^docs\/log\/chunks-done\.md: CH-02 is done, and docs\/log\/proof\/CH-02\.md does not say how GM-02\.1 and GM-02\.2 were proven/);
  assert.deepEqual(rest, []);
  write({ "docs/log/proof/CH-02.md": withPart(WALKED, "CH-02", table(["GM-02.1"])) });
  assert.match((await found())[0] ?? "", /does not say how GM-02\.2 was proven/, "one line left out");
  write({ "docs/log/proof/CH-02.md": withPart(WALKED, "CH-02", table(["GM-02.1", "GM-02.2"])) });
  assert.deepEqual(await found(), []);
});

/** The branch with CH-02 in the done list and no proof file, committed. */
function closedByHand(options) {
  const made = repo(options);
  made.write({ [DONE]: `# Done\n\n${HEAD}${row("CH-01", "GM-01")}${row("CH-02", "GM-02")}` });
  made.commit("CH-02 done by hand");
  return { ...made, gaps: (env = {}) => proofGaps(project(made.root), { env }) };
}

test("inside wf done chunk nothing is held, so two chunks closed together never wait on each other, and the next check holds both", () => {
  const { write, gaps } = closedByHand();
  write({ [DONE]: `# Done\n\n${HEAD}${row("CH-01", "GM-01")}${row("CH-02", "GM-02")}${row("CH-03", "GM-02")}` });
  for (const chunk of ["CH-02", "CH-03"]) assert.deepEqual(gaps({ WF_CLOSING: chunk }), { problems: [], warnings: [] });
  assert.equal(gaps().problems.length, 2);
});

test("a new done row whose cell is not a chunk's ID alone is said, never skipped", () => {
  for (const cell of ["**CH-02**", "CH-02 (part 2)", "[CH-02](../uplink/user-stories.md)"]) {
    const { write, gaps } = closedByHand();
    write({ [DONE]: `# Done\n\n${HEAD}${row("CH-01", "GM-01")}${row(cell, "GM-02")}` });
    const { problems: [said, ...rest] } = gaps();
    assert.match(said ?? "", /the chunk cell ".*CH-02.*" is not a chunk's ID alone, such as CH-12, so no proof of its 2 acceptance lines can be found/, cell);
    assert.deepEqual(rest, []);
  }
});

test("testdata.chunkChecks eases the proof check as it does the chunk end: warn notes it, off says nothing", () => {
  const warned = closedByHand({ testdata: { chunkChecks: "warn" } }).gaps();
  assert.deepEqual(warned.problems, []);
  assert.match(warned.warnings[0], /CH-02 is done, and docs\/log\/proof\/CH-02\.md does not say/);
  assert.deepEqual(closedByHand({ testdata: { chunkChecks: "off" } }).gaps(), { problems: [], warnings: [] });
});

test("on a pull request in CI the base is the merge commit's first parent, and with no base it warns that it cannot tell", () => {
  const { git, gaps } = closedByHand();
  const pr = { GITHUB_EVENT_NAME: "pull_request" };
  // The branch's own head, with main merged in: a merge, and not GitHub's, so its first parent is no base.
  const commitAs = (...args) => git("-c", "user.name=t", "-c", "user.email=t@example.test", ...args);
  git("switch", "-q", "main");
  commitAs("commit", "-q", "--allow-empty", "-m", "main moved on");
  git("switch", "-q", "testdata/ch-02");
  commitAs("merge", "-q", "--no-ff", "-m", "main into the branch", "main");
  assert.match(gaps({ ...pr, GITHUB_SHA: "0".repeat(40) }).problems[0] ?? "", /: CH-02 is done/);
  // A clone of one commit: no parent, and no main.
  const { root: alone1, git: one } = closedByHand();
  one("switch", "-q", "--orphan", "alone");
  one("checkout", "-q", "testdata/ch-02", "--", ".");
  one("-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "-m", "one commit");
  one("branch", "-q", "-D", "main");
  const alone = proofGaps(project(alone1), { env: pr });
  assert.deepEqual(alone.problems, []);
  assert.match(alone.warnings[0], /CH-01 and CH-02 have acceptance lines with no proof, and whether this branch finished them cannot be told: there is no main here.*npx wf github sync/);
  git("switch", "-q", "main");
  commitAs("merge", "-q", "--no-ff", "-m", "merge", "testdata/ch-02");
  const merged = gaps({ ...pr, GITHUB_SHA: git("rev-parse", "HEAD") });
  assert.equal(merged.problems.length, 1);
  assert.match(merged.problems[0], /: CH-02 is done/, "CH-01, done on the base, is left alone");
  assert.deepEqual(gaps(), { problems: [], warnings: [] }, "on main itself nothing is newly done");
});

test("a done list the base does not hold yet, a project with no test-data spec, and a line taken out of a story hold no chunk", () => {
  const { git, write, commit, root } = repo();
  git("switch", "-q", "main");
  git("rm", "-q", DONE);
  commit("no done list on main");
  git("switch", "-q", "-c", "testdata/new-list");
  write({ [DONE]: `${HEAD}${row("CH-01", "GM-01")}` });
  const fresh = proofGaps(project(root), { env: {} });
  assert.deepEqual(fresh.problems, []);
  assert.match(fresh.warnings[0], /CH-01 has acceptance lines with no proof, .* docs\/log\/chunks-done\.md is not on main yet/);
  const bare = closedByHand();
  bare.git("rm", "-q", "docs/uplink/test-data/README.md");
  assert.deepEqual(bare.gaps(), { problems: [], warnings: [] }, "wf done chunk writes no proof there");
  const removed = closedByHand();
  removed.write({ "docs/uplink/user-stories.md": story("GM-02", ["Removed (2026-12-01).", "Kept on restart"]) });
  assert.match(removed.gaps().problems[0], /does not say how GM-02\.2 was proven/);
});

test("a chunk with many lines names five and counts the rest", () => {
  const { write, gaps } = closedByHand();
  write({ "docs/uplink/user-stories.md": story("GM-02", ["a", "b", "c", "d", "e", "f", "g"]) });
  assert.match(gaps().problems[0], /how GM-02\.1, GM-02\.2, GM-02\.3, GM-02\.4, GM-02\.5, and 2 more were proven/);
});

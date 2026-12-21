import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { ledgerOnlyAfter, runCovers, runReviewCheck } from "../lib/review.mjs";

const LEDGER = "docs/log/review/findings.md";
const ledger = (last, deep, deferred = "none.") => `# Review findings\n\nLast reviewed: ${last}\nDeep reviewed: ${deep}\nDeferred: ${deferred}\n\n## Summary\n`;

/** A repository with one code commit, and a way to commit more: { root, commit(files, message), head() }. */
function repo() {
  const root = mkdtempSync(join(tmpdir(), "wf-review-gate-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  const commit = (files, message) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "-m", message);
    return git("rev-parse", "--short", "HEAD");
  };
  commit({ "src/a.js": "1\n" }, "code");
  return { root, commit };
}

const gate = (pr) => merge(DEFAULTS, { review: { gates: { pr } } });
const run = (root, pr, options = {}) => {
  const out = [];
  return { code: runReviewCheck(root, gate(pr), (line) => out.push(line), options), out: out.join("\n") };
};

test("a light gate passes on a run at the head, or one followed only by ledger edits, and never on a deferral", () => {
  const { root, commit } = repo();
  assert.deepEqual(run(root, "off"), { code: 0, out: "review.gates.pr is off: no review is checked here." });
  assert.match(run(root, "light").out, /^FAIL .*findings\.md is not here/);
  const reviewed = commit({ "src/a.js": "2\n" }, "more code");
  commit({ [LEDGER]: ledger(`${reviewed} on 2026-12-21, diff.`, "none.") }, "the ledger");
  const passed = run(root, "light");
  assert.equal(passed.code, 0, passed.out);
  assert.match(passed.out, new RegExp(`^ok   a review run at ${reviewed} covers .*, and the commits after it change only the ledger and what the review leaves out\\.$`));
  commit({ "src/a.js": "3\n" }, "a push after the review");
  const failed = run(root, "light");
  assert.equal(failed.code, 1);
  assert.match(failed.out, new RegExp(`the ledger's Last reviewed is ${reviewed}, and a commit after it changes code`));
  const head = commit({ [LEDGER]: ledger(`${reviewed} on 2026-12-21, diff.`, "none.", `1 times, last at ${reviewed} on 2026-12-21.`) }, "a deferral");
  assert.equal(run(root, "light").code, 1, "a deferral does not pass");
  commit({ [LEDGER]: ledger(`${head} on 2026-12-22, diff.`, "none.") }, "a light run");
  assert.equal(run(root, "light").code, 0);
});

test("a deep gate asks for Deep reviewed, which only a deep or full run moves", () => {
  const { root, commit } = repo();
  const light = commit({ "src/a.js": "2\n" }, "code");
  commit({ [LEDGER]: ledger(`${light} on 2026-12-21, diff.`, "none.") }, "a light run");
  const failed = run(root, "deep");
  assert.equal(failed.code, 1);
  assert.match(failed.out, /no deep run covers .*: the ledger's Deep reviewed names no commit\. Commit the code, run the code-review-ledger skill, a deep or full run,/);
  commit({ [LEDGER]: ledger(`${light} on 2026-12-21, full.`, `${light} on 2026-12-21.`) }, "a deep run");
  assert.equal(run(root, "deep").code, 0);
});

test("docs and the chunk's records after the run pass, as what the review leaves out", () => {
  const { root, commit } = repo();
  const reviewed = commit({ "src/a.js": "2\n" }, "the chunk's code");
  commit({ [LEDGER]: ledger(`${reviewed} on 2026-12-21, diff.`, "none."), "docs/log/chunks-done.md": "| CH-01 |\n", "docs/log/proof/CH-01.md": "# Proof\n" }, "the ledger, the done row, and the proof");
  assert.equal(run(root, "light").code, 0);
});

test("with the base given, its config sets the gate, and its commits merged in are not counted", () => {
  const { root, commit } = repo();
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  commit({ ".workflow/config.json": JSON.stringify({ review: { gates: { pr: "light" } } }) }, "the gate, on main");
  git("switch", "-q", "-c", "branch");
  const reviewed = commit({ "src/a.js": "2\n" }, "the branch's code");
  commit({ [LEDGER]: ledger(`${reviewed} on 2026-12-21, diff.`, "none.") }, "its ledger");
  git("switch", "-q", "main");
  const base = commit({ "src/b.js": "main's own\n" }, "another pull request, merged");
  git("switch", "-q", "branch");
  commit({ ".workflow/config.json": JSON.stringify({ review: { gates: { pr: "off" } } }) }, "the branch turns its own gate off");
  git("-c", "user.name=t", "-c", "user.email=t@example.test", "merge", "-q", "--no-edit", "main");
  const checked = run(root, "off", { base });
  assert.equal(checked.code, 1, "the base's gate holds, whatever the branch's config says; the branch's config change is no ledger edit");
  git("reset", "-q", "--hard", "HEAD~1");
  git("reset", "-q", "--hard", "HEAD~1");
  git("-c", "user.name=t", "-c", "user.email=t@example.test", "merge", "-q", "--no-edit", "main");
  const merged = run(root, "off", { base });
  assert.equal(merged.code, 0, merged.out);
  assert.equal(run(root, "off").code, 0, "with no base, the branch's own config, off");
  assert.equal(run(root, "light").code, 1, "with no base, main's commits merged in count");
  assert.equal(run(root, "off", { depth: "deep", base }).code, 1, "a depth given stands");
});

test("runCovers reads a whole short commit only, and a commit that is no ancestor covers nothing", () => {
  assert.deepEqual(runCovers(ledger("abc1234 on 2026-12-21, diff.", "none."), "abc1234ff", "light"), { commit: "abc1234", covers: true });
  assert.deepEqual(runCovers(ledger("abc on 2026-12-21, diff.", "none."), "abc1234ff", "light"), { commit: "", covers: false }, "too short to name one commit");
  assert.deepEqual(runCovers(ledger("none.", "none."), "abc1234ff", "deep"), { commit: "", covers: false });
  assert.equal(runCovers(ledger("1234567 on 2026-12-21, diff.", "none."), "abc1234ff", "light", () => false).covers, false);
  assert.equal(runCovers(ledger("abc12345 on 2026-12-21, diff.", "none."), "abc1234", "light").covers, true, "a short head names the ledger's longer hash");
  assert.equal(runCovers(ledger("abc12345 on 2026-12-21, diff.", "none."), "abc12", "light").covers, false, "a head too short names nothing");
});

/**
 * A repository whose main holds the gate and squash-merged a reviewed branch: { root, git, commit, reviewed, squash },
 * where `reviewed` is the branch's reviewed commit, on no history of main's, and `squash` main's commit for it.
 */
function squashed() {
  const { root, commit } = repo();
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  commit({ ".workflow/config.json": JSON.stringify({ review: { gates: { pr: "light" } } }) }, "the gate, on main");
  git("switch", "-q", "-c", "feature");
  const reviewed = commit({ "src/a.js": "2\n" }, "the feature's code");
  commit({ [LEDGER]: ledger(`${reviewed} on 2026-12-21, diff.`, "none.") }, "its ledger");
  git("switch", "-q", "main");
  git("merge", "-q", "--squash", "feature");
  git("-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "-m", "the feature, squash-merged");
  git("branch", "-q", "-D", "feature");
  return { root, git, commit, reviewed, squash: git("rev-parse", "HEAD") };
}

test("after a squash merge, the reviewed commit off main's history still covers a head whose code is the same", () => {
  const { root, reviewed } = squashed();
  const local = run(root, "light");
  assert.equal(local.code, 0, local.out);
  assert.match(local.out, new RegExp(`^ok   a review run at ${reviewed} covers .*, which is not on this history, perhaps after a squash merge or a rebase, and the head differs from it only in the ledger and what the review leaves out\\.$`));
  assert.equal(ledgerOnlyAfter(root, [LEDGER])(reviewed), true, "the chunk gate's ledger-only rule takes it too");
});

test("after a squash merge, the next pull request passes when it changes no code, and fails when it does", () => {
  const { root, git, commit, reviewed, squash } = squashed();
  git("switch", "-q", "-c", "docs");
  commit({ "docs/guide.md": "# Guide\n" }, "a docs change");
  const docs = run(root, "off", { base: squash });
  assert.equal(docs.code, 0, docs.out);
  assert.equal(docs.out, `ok   the branch changes only the ledger and what the review leaves out since ${squash.slice(0, 7)}: no review is needed.`);
  git("switch", "-q", "-c", "code", "main");
  commit({ "src/a.js": "3\n", "docs/guide.md": "# Guide\n" }, "a code change, unreviewed");
  const code = run(root, "off", { base: squash });
  assert.equal(code.code, 1);
  assert.match(code.out, new RegExp(`the ledger's Last reviewed is ${reviewed}, which is not on this history, perhaps after a squash merge or a rebase, and the head's code differs from it\\. Commit the code, run the code-review-ledger skill`));
  assert.equal(ledgerOnlyAfter(root, [LEDGER])(reviewed), false, "nor does the chunk gate take a head whose code moved on");
});

test("a reviewed commit git does not hold fails, saying it may be gone after a squash merge or a rebase", () => {
  const { root } = squashed();
  const clone = mkdtempSync(join(tmpdir(), "wf-review-clone-"));
  execFileSync("git", ["clone", "-q", "--no-local", "--single-branch", "--branch", "main", root, clone]);
  const git = (...args) => execFileSync("git", args, { cwd: clone, encoding: "utf8" }).trim();
  const base = git("rev-parse", "HEAD");
  git("switch", "-q", "-c", "code");
  writeFileSync(join(clone, "src/a.js"), "3\n");
  git("-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "-am", "a code change");
  const failed = run(clone, "off", { base });
  assert.equal(failed.code, 1);
  assert.match(failed.out, /is [0-9a-f]{7,}, which is not on this history, perhaps after a squash merge or a rebase, and git here does not hold it, as in a clone made after its branch was deleted\. Commit the code, run the code-review-ledger skill at this head/);
  assert.equal(run(clone, "light").code, 1, "with no base, too");
});

test("a rebased reviewed branch passes while its base moved on only in what the review leaves out, and fails once the base's code moved", () => {
  const { root, commit } = repo();
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  commit({ ".workflow/config.json": JSON.stringify({ review: { gates: { pr: "light" } } }) }, "the gate, on main");
  git("switch", "-q", "-c", "feature");
  const reviewed = commit({ "src/a.js": "2\n" }, "the feature's code");
  commit({ [LEDGER]: ledger(`${reviewed} on 2026-12-21, diff.`, "none.") }, "its ledger");
  git("switch", "-q", "main");
  const docsBase = commit({ "docs/guide.md": "# Guide\n" }, "docs, on main");
  git("switch", "-q", "feature");
  git("-c", "user.name=t", "-c", "user.email=t@example.test", "rebase", "-q", "main");
  const rebased = run(root, "off", { base: docsBase });
  assert.equal(rebased.code, 0, rebased.out);
  assert.match(rebased.out, /which is not on this history, perhaps after a squash merge or a rebase/);
  git("switch", "-q", "main");
  const codeBase = commit({ "src/b.js": "main's own\n" }, "another pull request's code, on main");
  git("switch", "-q", "feature");
  git("-c", "user.name=t", "-c", "user.email=t@example.test", "rebase", "-q", "main");
  const moved = run(root, "off", { base: codeBase });
  assert.equal(moved.code, 1, "main's code shows in the tree's difference, so the run covers it no longer");
  assert.match(moved.out, /the head's code differs from it/);
});

test("a branch that changes no code passes by its net change: a clean merge of the base adds nothing, and a merge that keeps the branch's side over the base's newer code fails", () => {
  const { root, commit } = repo();
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8" }).trim();
  commit({ ".workflow/config.json": JSON.stringify({ review: { gates: { pr: "light" } } }) }, "the gate, on main");
  git("switch", "-q", "-c", "docs");
  commit({ "docs/café.md": "# Café\n" }, "a docs page with a name outside ASCII");
  git("switch", "-q", "main");
  const base = commit({ "src/a.js": "fixed\n" }, "a fix, on main");
  git("switch", "-q", "docs");
  git("merge", "-q", "--no-edit", "main");
  const clean = run(root, "off", { base });
  assert.equal(clean.code, 0, clean.out);
  assert.match(clean.out, /^ok   the branch changes only the ledger/);
  git("reset", "-q", "--hard", "HEAD~1");
  git("merge", "-q", "--no-edit", "-s", "ours", "main");
  const reverted = run(root, "off", { base });
  assert.equal(reverted.code, 1, "the merge puts back main's code from before its fix, which no review saw");
  assert.match(reverted.out, /^FAIL .*findings\.md is not here/);
});

test("with the base given, a base git does not hold, or whose config does not parse, fails, and one with no config has the defaults", () => {
  const { root, commit } = repo();
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const bare = git("rev-parse", "HEAD");
  const head = commit({ ".workflow/config.json": JSON.stringify({ review: { gates: { pr: "off" } } }) }, "the branch turns its own gate off");
  assert.match(run(root, "light", { base: bare }).out, /^review\.gates\.pr is off at the base/, "no config at the base: the defaults, off");
  const unread = run(root, "off", { base: "1234567" });
  assert.equal(unread.code, 1);
  assert.match(unread.out, /^FAIL the base's config at 1234567 cannot be read here, so the gate's settings are unknown/);
  commit({ ".workflow/config.json": "{ not json" }, "a config that does not parse");
  const broken = git("rev-parse", "HEAD");
  git("reset", "-q", "--hard", head);
  assert.equal(run(root, "off", { base: broken }).code, 1, "never the pull request's own config, off");
});

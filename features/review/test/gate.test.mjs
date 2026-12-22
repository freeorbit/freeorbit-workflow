import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { depsLine } from "../lib/scan.mjs";
import { linkedDeps, reviewCoversHead, reviewedAfter, runCovers, runReviewCheck } from "../lib/gate.mjs";
import { gates } from "../gates.mjs";

const WF = fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url));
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

test("every gate reads one rule after the run: a docs commit passes the commit's, the chunk's, and the screens' alike, and a lockfile or a linked one fails them all", () => {
  const { root, commit } = repo();
  const config = gate("light");
  const head = () => execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const all = () => {
    const chunk = gates.reviewed[1]({ config, root, io: {}, read: (file) => readFileSync(join(root, file), "utf8"), head }).status;
    return { check: run(root, "light").code === 0, chunk: chunk === "OK", screens: reviewCoversHead(root, config).covers };
  };
  const reviewed = commit({ "src/a.js": "2\n" }, "code");
  commit({ [LEDGER]: ledger(`${reviewed} on 2026-12-21, diff.`, "none.") }, "the ledger");
  commit({ "docs/guide.md": "# Guide\n" }, "a docs commit after the run");
  assert.deepEqual(all(), { check: true, chunk: true, screens: true });
  commit({ "docs/package-lock.json": "{}\n" }, "a lockfile under docs, which review.depFiles names");
  assert.deepEqual(all(), { check: false, chunk: false, screens: false });
  execFileSync("git", ["reset", "-q", "--hard", "HEAD~1"], { cwd: root });
  // A link made in git's index, as on Windows without symbolic links.
  const target = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: root, input: "docs/guide.md", encoding: "utf8" }).trim();
  execFileSync("git", ["update-index", "--add", "--cacheinfo", `120000,${target},package-lock.json`], { cwd: root });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "-m", "a lockfile linked to docs"], { cwd: root });
  assert.deepEqual(all(), { check: false, chunk: false, screens: false });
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
  assert.equal(reviewedAfter(root, DEFAULTS)(reviewed), true, "the chunk gate's rule takes it too");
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
  assert.equal(reviewedAfter(root, DEFAULTS)(reviewed), false, "nor does the chunk gate take a head whose code moved on");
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

test("a base whose config git lists but cannot read, as in a checkout with filter: blob:none, fails, and is never taken for one with no config", () => {
  const { root, commit } = repo();
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  commit({ ".workflow/config.json": JSON.stringify({ review: { gates: { pr: "light" } } }) }, "the base's gate is light");
  const base = git("rev-parse", "HEAD");
  commit({ ".workflow/config.json": JSON.stringify({ review: { gates: { pr: "off" } }, logs: { ledger: "mine.md" } }), "mine.md": ledger("abcdef1 on 2026-12-21, diff.", "none."), "src/a.js": "2\n" }, "the branch turns its own gate off, and names a ledger of its own");
  assert.match(run(root, "off", { base }).out, /^FAIL .*findings\.md is not here/, "read, the base's gate holds");
  // What the base's file holds is gone, and the remote that promised it cannot be reached, as in CI with no token kept.
  const blob = git("rev-parse", `${base}:.workflow/config.json`);
  rmSync(join(root, ".git", "objects", blob.slice(0, 2), blob.slice(2)));
  const unread = /^FAIL the base's config at [0-9a-f]{7} cannot be read here.*filter: blob:none.*npx wf github sync/;
  assert.match(run(root, "off", { base }).out, unread);
  git("remote", "add", "origin", "file:///nonexistent");
  for (const [key, value] of [["core.repositoryformatversion", "1"], ["extensions.partialClone", "origin"], ["remote.origin.promisor", "true"], ["remote.origin.partialclonefilter", "blob:none"]]) git("config", key, value);
  const partial = run(root, "off", { base });
  assert.equal(partial.code, 1);
  assert.match(partial.out, unread);
  const comment = spawnSync(process.execPath, [WF, "review", "comment", "--base", base], { cwd: root, encoding: "utf8" });
  assert.match(comment.stdout, /\*\*Review gate: fails\.\*\*/, comment.stderr);
  assert.doesNotMatch(comment.stdout, /abcdef1/, "never the ledger the pull request's own config names");
});

test("a base whose .workflow is a link fails, since the config behind it is not read, and one with other files there has the defaults", () => {
  const { root, commit } = repo();
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  commit({ ".workflow/notes.md": "notes\n" }, "a .workflow with no config");
  assert.match(run(root, "light", { base: git("rev-parse", "HEAD") }).out, /^review\.gates\.pr is off at the base/);
  // The link as git keeps it, with none on disk, which Windows may refuse to make.
  git("rm", "-rq", "--cached", ".workflow");
  const link = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: root, encoding: "utf8", input: "elsewhere" }).trim();
  git("update-index", "--add", "--cacheinfo", `120000,${link},.workflow`);
  git("-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "-m", "a linked .workflow");
  const linked = run(root, "off", { base: git("rev-parse", "HEAD") });
  assert.equal(linked.code, 1, linked.out);
  assert.match(linked.out, /^FAIL the base's config at .* cannot be read here/);
});

/**
 * A repository whose main holds the gate, and a reviewed branch: { root, git, commit, reviewed, review(commit) },
 * the branch checked out with `reviewed` its run and the ledger committed after it; `review` commits a ledger
 * naming another commit. The branch changes src/a.js, and its src/c.js, which main will delete.
 */
function reviewedBranch() {
  const { root, commit } = repo();
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8" }).trim();
  commit({ ".workflow/config.json": JSON.stringify({ review: { gates: { pr: "light" } } }), "src/c.js": "1\n" }, "the gate, on main");
  git("switch", "-q", "-c", "feature");
  const reviewed = commit({ "src/a.js": "2\n", "src/c.js": "2\n" }, "the feature's code");
  const review = (named) => commit({ [LEDGER]: ledger(`${named} on 2026-12-21, diff.`, "none.") }, "its ledger");
  review(reviewed);
  return { root, git, commit, reviewed, review };
}

test("after a run, a clean merge of the base passes, and a merge that keeps the branch's side over the base's newer code fails", () => {
  const { root, git, commit, reviewed } = reviewedBranch();
  git("switch", "-q", "main");
  const base = commit({ "src/b.js": "main's own\n" }, "another pull request's code, on main");
  git("switch", "-q", "feature");
  const ledgerHead = git("rev-parse", "HEAD");
  git("merge", "-q", "--no-edit", "main");
  const clean = run(root, "off", { base });
  assert.equal(clean.code, 0, clean.out);
  assert.match(clean.out, /^ok   a review run at [0-9a-f]+ covers [0-9a-f]+, and the commits after it change only the ledger/);
  git("reset", "-q", "--hard", ledgerHead);
  git("merge", "-q", "--no-edit", "-s", "ours", "main");
  const ours = run(root, "off", { base });
  assert.equal(ours.code, 1, "the merge leaves out main's src/b.js, which no review saw left out, though --cc lists no file for it");
  assert.match(ours.out, new RegExp(`^FAIL the review gate is light, and no run covers [0-9a-f]+: the ledger's Last reviewed is ${reviewed}, and a merge after it is not git's own merge of its parents: it resolves a conflict by hand, or keeps one side over the other, as \`git merge -s ours\` does\\. Commit the code`));
  assert.equal(run(root, "light").code, 1, "with no base, too");
});

test("after a run, a conflict with the base resolved by hand fails until a run at the merge", () => {
  const { root, git, commit, reviewed, review } = reviewedBranch();
  git("switch", "-q", "main");
  const base = commit({ "src/a.js": "main's\n" }, "main changes the branch's file");
  git("switch", "-q", "feature");
  assert.throws(() => git("merge", "-q", "--no-edit", "main"), "a conflict in src/a.js");
  writeFileSync(join(root, "src/a.js"), "both\n");
  git("commit", "-q", "-am", "the conflict, resolved by hand");
  const resolved = run(root, "off", { base });
  assert.equal(resolved.code, 1, resolved.out);
  assert.match(resolved.out, new RegExp(`Last reviewed is ${reviewed}, and a merge after it is not git's own merge of its parents`));
  const merge = git("rev-parse", "--short", "HEAD");
  review(merge);
  const covered = run(root, "off", { base });
  assert.equal(covered.code, 0, covered.out);
  assert.match(covered.out, new RegExp(`^ok   a review run at ${merge} covers`));
});

test("after a run, a merge that keeps the branch's change to a file the base deleted fails, though git's own merge reads the same", () => {
  const { root, git } = reviewedBranch();
  git("switch", "-q", "main");
  git("rm", "-q", "src/c.js");
  git("commit", "-q", "-m", "main deletes src/c.js");
  const base = git("rev-parse", "HEAD");
  git("switch", "-q", "feature");
  assert.throws(() => git("merge", "-q", "--no-edit", "main"), "src/c.js, changed here and deleted there, the only conflict");
  git("add", "src/c.js");
  git("commit", "-q", "--no-edit");
  // merge-tree exits 1 on a conflict, with the tree it wrote on its first line.
  const own = spawnSync("git", ["merge-tree", "--write-tree", "--name-only", "--no-messages", "HEAD^1", "HEAD^2"], { cwd: root, encoding: "utf8" }).stdout.split("\n")[0];
  assert.equal(git("diff", "--name-only", own, "HEAD"), "", "the conflict list alone shows it: git's own merge keeps the branch's src/c.js too");
  const kept = run(root, "off", { base });
  assert.equal(kept.code, 1, kept.out);
  assert.match(kept.out, /a merge after it is not git's own merge of its parents/);
});

test("after a run, a merge of more than two parents needs a run at or after it, as one that keeps one side does", () => {
  const { root, git, commit, review } = reviewedBranch();
  const ledgerHead = git("rev-parse", "HEAD");
  git("switch", "-q", "-c", "other", "main");
  commit({ "docs/other.md": "other's\n" }, "docs, on another branch");
  git("switch", "-q", "main");
  const base = commit({ "src/auth.js": "check = strict\n" }, "a fix, on main");
  git("switch", "-q", "feature");
  git("merge", "-q", "--no-edit", "main", "other");
  assert.equal(git("rev-list", "--parents", "-n", "1", "HEAD").split(" ").length, 4, "an octopus merge");
  const clean = run(root, "off", { base });
  assert.equal(clean.code, 1, "merge-tree merges two, so each parent's difference counts, and the branch's code differs from main's");
  assert.match(clean.out, /a merge after it is not git's own merge of its parents/);
  review(git("rev-parse", "--short", "HEAD"));
  assert.equal(run(root, "off", { base }).code, 0, "a run at the merge covers it");
  git("reset", "-q", "--hard", ledgerHead);
  git("merge", "-q", "--no-edit", "-s", "ours", "main", "other");
  const ours = run(root, "off", { base });
  assert.equal(ours.code, 1, "it keeps the branch's tree, without main's fix");
  assert.match(ours.out, /a merge after it is not git's own merge of its parents/);
});

test("a branch that changes no code by one merge base, but whose merge takes back the base's code by another, is code", () => {
  const { root, commit } = repo();
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8" }).trim();
  commit({ ".workflow/config.json": JSON.stringify({ review: { gates: { pr: "light" } } }), "src/auth.js": "check = loose\n" }, "the gate, on main");
  git("switch", "-q", "-c", "fix");
  const fix = commit({ "src/auth.js": "check = strict\n" }, "a fix");
  git("switch", "-q", "main");
  const docs = commit({ "docs/guide.md": "# Guide\n" }, "docs, on main");
  git("merge", "-q", "--no-ff", "--no-edit", "fix");
  const base = git("rev-parse", "HEAD");
  // Both of main's parents, with the docs commit's tree: from either merge base alone, it changes nothing.
  git("switch", "-q", "-c", "crossed", git("commit-tree", `${docs}^{tree}`, "-p", docs, "-p", fix, "-m", "no code, it says"));
  assert.equal(git("merge-base", "--all", "HEAD", base).split("\n").length, 2);
  const crossed = run(root, "off", { base });
  assert.equal(crossed.code, 1, "merged into main, it puts the loose check back");
  assert.match(crossed.out, /^FAIL .*findings\.md is not here/);
});

test("after a run, a merge with a conflict only in the ledger and what the review leaves out passes", () => {
  const { root, git, commit } = reviewedBranch();
  commit({ "docs/guide.md": "the branch's\n" }, "docs, on the branch");
  git("switch", "-q", "main");
  const base = commit({ "docs/guide.md": "main's\n", "src/b.js": "main's own\n" }, "docs and code, on main");
  git("switch", "-q", "feature");
  assert.throws(() => git("merge", "-q", "--no-edit", "main"), "a conflict in docs/guide.md");
  writeFileSync(join(root, "docs/guide.md"), "both\n");
  git("commit", "-q", "-am", "the docs conflict, resolved by hand");
  const docs = run(root, "off", { base });
  assert.equal(docs.code, 0, docs.out);
});

test("off the history, a head that keeps the reviewed tree over the base's newer code fails with the base given", () => {
  const { root, git, commit, reviewed } = reviewedBranch();
  git("switch", "-q", "main");
  const base = commit({ "src/b.js": "main's own\n" }, "another pull request's code, on main");
  // A rebase onto main that keeps the branch's tree whole: the reviewed code, without main's src/b.js.
  const forged = git("commit-tree", "feature^{tree}", "-p", base, "-m", "the feature, its tree on main");
  git("switch", "-q", "-c", "forged", forged);
  assert.equal(run(root, "light").code, 0, "with no base, the head's code is the code reviewed");
  const failed = run(root, "off", { base });
  assert.equal(failed.code, 1, failed.out);
  assert.match(failed.out, new RegExp(`Last reviewed is ${reviewed}, which is not on this history, perhaps after a squash merge or a rebase, and the head is not git's own merge of it with the base it holds, so it leaves out or changes the base's newer code\\. Commit the code`));
});

test("a branch that changes only a lockfile is code, though the review's diff leaves lockfiles out", () => {
  const { root, git, commit } = reviewedBranch();
  git("switch", "-q", "main");
  const base = git("rev-parse", "HEAD");
  for (const lockfile of ["package-lock.json", "web/package-lock.json", "pnpm-lock.yaml", "yarn.lock"]) {
    git("switch", "-q", "-C", "lock", base);
    commit({ [lockfile]: '{ "resolved": "https://registry.example.test/a.tgz", "integrity": "sha512-other" }\n' }, `only ${lockfile}`);
    const locked = run(root, "off", { base });
    assert.equal(locked.code, 1, `${lockfile}: ${locked.out}`);
    assert.doesNotMatch(locked.out, /no review is needed/);
  }
  git("switch", "-q", "-C", "docs", base);
  commit({ "docs/guide.md": "# Guide\n" }, "a docs change");
  assert.equal(run(root, "off", { base }).code, 0, "docs still need no review");
});

test("after a run, a commit or a merge conflict in a lockfile needs a new run, by the pull request's gate and the commit's", () => {
  const { root, git, commit, reviewed, review } = reviewedBranch();
  const ledgerHead = git("rev-parse", "HEAD");
  commit({ "package-lock.json": '{ "integrity": "sha512-other" }\n' }, "a lockfile edit after the review");
  const failed = run(root, "light");
  assert.equal(failed.code, 1, failed.out);
  assert.match(failed.out, new RegExp(`the ledger's Last reviewed is ${reviewed}, and a commit after it changes code`));
  review(git("rev-parse", "--short", "HEAD"));
  assert.equal(run(root, "light").code, 0, "a run after the edit covers it");
  git("reset", "-q", "--hard", ledgerHead);
  commit({ "package-lock.json": "the branch's\n" }, "the branch's lockfile");
  review(git("rev-parse", "--short", "HEAD"));
  git("switch", "-q", "main");
  const base = commit({ "package-lock.json": "main's\n" }, "main's lockfile");
  git("switch", "-q", "feature");
  assert.throws(() => git("merge", "-q", "--no-edit", "main"), "a conflict in package-lock.json");
  writeFileSync(join(root, "package-lock.json"), "both\n");
  git("commit", "-q", "-am", "the lockfile conflict, resolved by hand");
  assert.equal(run(root, "off", { base }).code, 1, "a lockfile resolved by hand is not git's own merge");
});

test("a project that takes a lockfile out of review.depFiles leaves it to review.diffExclude again", () => {
  const { root, commit } = reviewedBranch();
  const settings = merge(DEFAULTS, { review: { gates: { pr: "light" }, depFiles: ["package.json"] } });
  commit({ "package-lock.json": '{ "integrity": "sha512-other" }\n' }, "a lockfile edit after the review");
  const out = [];
  assert.equal(runReviewCheck(root, settings, (line) => out.push(line)), 0, out.join("\n"));
  commit({ "package.json": "{}\n" }, "a manifest edit, which no glob leaves out");
  assert.equal(runReviewCheck(root, settings, () => {}), 1);
});

test("a lockfile the kit names as a dependency file, npm's shrinkwrap or bun's, is code too, under docs as anywhere", () => {
  const { root, git, commit } = reviewedBranch();
  git("switch", "-q", "main");
  const base = git("rev-parse", "HEAD");
  for (const lockfile of ["npm-shrinkwrap.json", "bun.lock", "bun.lockb", "docs/site/package-lock.json", "docs/site/npm-shrinkwrap.json", "docs/site/bun.lock", "docs/site/bun.lockb", "docs/site/package.json"]) {
    git("switch", "-q", "-C", "lock", base);
    commit({ [lockfile]: "other\n" }, `only ${lockfile}`);
    assert.equal(run(root, "off", { base }).code, 1, lockfile);
  }
});

test("a dependency file committed as a symbolic link fails the gate, whatever it links to, so its target's edits cannot pass as docs", () => {
  const { root, git, commit, review } = reviewedBranch();
  commit({ "docs/lock.json": '{ "integrity": "sha512-one" }\n' }, "a lockfile's text under docs");
  // A link made in git's index; on Windows without symbolic links, git checks it out as a file and keeps the link's mode.
  const target = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: root, input: "docs/lock.json", encoding: "utf8" }).trim();
  git("update-index", "--add", "--cacheinfo", `120000,${target},web/package-lock.json`);
  git("commit", "-q", "-m", "a lockfile that links under docs");
  git("checkout", "--", "web/package-lock.json");
  review(git("rev-parse", "--short", "HEAD"));
  const linked = run(root, "light");
  assert.equal(linked.code, 1, linked.out);
  assert.match(linked.out, /^FAIL web\/package-lock\.json is a symbolic link, and review\.depFiles names it: .* Commit each as a file\.$/);
  git("switch", "-q", "main");
  const base = git("rev-parse", "HEAD");
  git("switch", "-q", "feature");
  assert.equal(run(root, "off", { base }).code, 1, "with the base given, too");
});

/** A repository whose main holds the gate, docs/lock.json, and web/package-lock.json as a link to it, made in git's index: { root, git, base }. */
function linkedOnMain() {
  const { root, commit } = repo();
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8" }).trim();
  commit({ ".workflow/config.json": JSON.stringify({ review: { gates: { pr: "light" } } }), "docs/lock.json": "one\n" }, "the gate, on main");
  const before = git("rev-parse", "HEAD");
  const target = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: root, input: "../docs/lock.json", encoding: "utf8" }).trim();
  git("update-index", "--add", "--cacheinfo", `120000,${target},web/package-lock.json`);
  git("commit", "-q", "-m", "a lockfile that links under docs");
  git("checkout", "--", "web/package-lock.json");
  return { root, git, commit, before, base: git("rev-parse", "HEAD") };
}

test("with the base given, a link the base holds fails a docs-only branch from before it, which the merge would bring together", () => {
  const { root, git, commit, before, base } = linkedOnMain();
  git("switch", "-q", "-c", "docs", before);
  commit({ "docs/lock.json": "two\n" }, "only the link's target, from before the link");
  const failed = run(root, "off", { base });
  assert.equal(failed.code, 1, failed.out);
  assert.match(failed.out, /^FAIL web\/package-lock\.json is a symbolic link/);
  git("switch", "-q", "-c", "unlink", base);
  git("rm", "-q", "web/package-lock.json");
  commit({ "web/package-lock.json": "a file again\n" }, "the lockfile as a file");
  assert.doesNotMatch(run(root, "off", { base }).out, /symbolic link/, "a branch that makes it a file again is judged as code, not failed for the base's link");
});

test("a docs-only branch with a linked lockfile fails before the no-code pass, and linkedDeps gives null where git cannot list", () => {
  const { root, git, commit, base } = linkedOnMain();
  git("switch", "-q", "-c", "link", base);
  commit({ "docs/lock.json": "two\n" }, "only the target");
  assert.match(run(root, "off", { base }).out, /^FAIL web\/package-lock\.json is a symbolic link/);
  assert.equal(linkedDeps(mkdtempSync(join(tmpdir(), "wf-no-git-")), ["package-lock.json"]), null);
});

test("wf scan diff says when a dependency file changed, whether a deps scan ran, and where deps.diff is", () => {
  const audit = [{ name: "audit", run: "npm audit" }];
  assert.equal(depsLine(false, [], false), "");
  assert.equal(depsLine(true, audit, false), " A dependency file changed, so the deps scans ran.");
  assert.match(depsLine(true, audit, true), /so the deps scans ran; the change to the ones the review's diff leaves out, such as a lockfile, is in \.cache\/review-scan\/deps\.diff, with what to look at first, for the security pass\.$/);
  assert.match(depsLine(true, [], true), /review\.scans\.deps lists no scan; the change .* is in \.cache\/review-scan\/deps\.diff, with what to look at first, for the security pass\.$/);
  assert.match(depsLine(true, [], false), /so the review's diff is all that checks it\.$/, "a package.json the diff shows");
});

test("the check's git calls end at its timeout, as the review comment's do, and the gate says git did not answer", { skip: process.platform === "win32" && "no named pipe to stall git on" }, () => {
  const { root } = repo();
  // git reads its global config at every start; a named pipe with no writer holds it there until the timeout.
  const stall = join(mkdtempSync(join(tmpdir(), "wf-review-stall-")), "config");
  execFileSync("mkfifo", [stall]);
  const was = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = stall;
  try {
    const out = [];
    assert.equal(runReviewCheck(root, gate("light"), (line) => out.push(line), { timeout: 300 }), 1);
    assert.deepEqual(out, ["FAIL git rev-parse did not answer within 300 ms here, so the gate could not decide: run the check again."]);
  } finally {
    if (was === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = was;
  }
});

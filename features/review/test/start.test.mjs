import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { KIT } from "../../../test/fixtures/kit.mjs";
import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { runReviewCheck } from "../lib/gate.mjs";
import { runStart } from "../lib/start.mjs";
import { unreadLine, unreadOnBase } from "../lib/unread.mjs";
import { reviewSpec } from "../choose.mjs";

const REVIEWS = "docs/log/review/reviews";
const lines = (mark) => Array.from({ length: 12 }, (_, i) => (i === 5 ? `${mark}\n` : `line ${i}\n`)).join("");
const run = (last, { deep = "none.", light = [], at = "2026-12-30T08:00:00Z", branch = "x" } = {}) =>
  `# x\n\nBranch: ${branch}\nLast reviewed: ${last} on 2026-12-30, diff.\nDeep reviewed: ${deep}\nDeferred: none.\nRecorded: ${at}\n\n## Light runs\n\n${light.length ? `| Range | Date | Mode |\n| --- | --- | --- |\n${light.map((range) => `| \`${range}\` | 2026-12-30 | diff |\n`).join("")}` : "None.\n"}\n## Findings\n\nNone.\n`;

/** A project on main whose first commit had a deep run, with the pull request gate at `pr`. */
function project(pr = "light") {
  const root = mkdtempSync(join(tmpdir(), "wf-start-"));
  // `env` is set for each wf the project runs.
  const p = { env: {} };
  const settings = { project: "P", areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], review: { gates: { pr } }, ids: { shared: false } };
  const config = merge(DEFAULTS, settings);
  const raw = (...args) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "core.autocrlf=false", ...args], { cwd: root, encoding: "utf8" });
  const git = (...args) => {
    const done = raw(...args);
    assert.equal(done.status, 0, `git ${args.join(" ")}: ${done.stdout}${done.stderr}`);
    return done.stdout.trim();
  };
  const commit = (files, message = "x") => {
    for (const [path, text] of Object.entries(files)) {
      if (text === null) rmSync(join(root, path));
      else {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), text);
      }
    }
    git("add", "-A");
    git("commit", "-q", "-m", message);
    return git("rev-parse", "--short", "HEAD");
  };
  git("init", "-q", "-b", "main");
  const first = commit({ "src/a.js": lines("start"), "src/b.js": "b\n", "package-lock.json": "{}\n", ".gitignore": ".cache/\n", ".workflow/config.json": JSON.stringify(settings) });
  commit({ [`${REVIEWS}/2026-W53.md`]: run(first, { deep: `${first} on 2026-12-30.` }) });
  const recorded = (name, at, more) => commit({ [`${REVIEWS}/2026-12-30-${name}.md`]: run(at, { branch: name, ...more }) }, "a review");
  const wf = (...args) => spawnSync(process.execPath, [join(KIT, "bin/wf.mjs"), ...args], { cwd: root, encoding: "utf8", env: { ...process.env, ...p.env } });
  /** What a light run reads: the files in scope and its diff. */
  const reads = (...args) => {
    const scanned = wf("scan", "diff", ...(args.length ? args : ["--light"]));
    assert.equal(scanned.status, 0, scanned.stdout + scanned.stderr);
    const diff = join(root, ".cache/review-scan/changes.diff");
    return { scope: readFileSync(join(root, ".cache/review-scan/scope.txt"), "utf8").trim().split("\n").filter(Boolean), diff: existsSync(diff) ? readFileSync(diff, "utf8").replaceAll("\r\n", "\n") : "", said: scanned.stdout.replaceAll("\r\n", "\n") };
  };
  const passes = () => runReviewCheck(root, config, () => {}, { base: git("rev-parse", "main") }) === 0;
  return Object.assign(p, { root, config, first, raw, git, commit, recorded, wf, reads, passes });
}

/** The project with a branch whose one run covers it: it changes src/a.js, and adds src/own.js. */
function reviewed(pr) {
  const p = project(pr);
  p.git("switch", "-q", "-c", "one");
  const at = p.commit({ "src/a.js": lines("the branch's"), "src/own.js": "own\n" });
  p.recorded("one", at);
  return Object.assign(p, { at });
}

test("a branch's first run reads that branch alone, not what others landed since the last recorded run", () => {
  const p = project();
  p.commit({ "src/other.js": "another pull request's\n", [`${REVIEWS}/2026-12-30-other.md`]: run("abcdef1", { at: "2026-12-30T12:00:00Z" }) });
  p.commit({ "src/bot.js": "a bot's\n" });
  p.git("switch", "-q", "-c", "new");
  p.commit({ "src/new.js": "new\n" });
  writeFileSync(join(p.root, "src/loose.js"), "not committed yet\n");
  const { scope, said } = p.reads();
  assert.deepEqual(scope, ["src/loose.js", "src/new.js"]);
  const parts = p.git("rev-parse", "--short", "main");
  assert.match(said, new RegExp(`^Start: where this branch parts from main, at ${parts}\\.\\nRange: \`${parts}\\.\\.${p.git("rev-parse", "--short", "HEAD")}\`\\n`));
});

test("after a merge of the base with no conflict the gate passes, and a run would read nothing; new code is read alone", () => {
  const p = reviewed();
  p.git("switch", "-q", "main");
  p.commit({ "src/main.js": "main's\n", "src/b.js": "main's b\n" });
  p.git("switch", "-q", "one");
  p.git("merge", "-q", "--no-edit", "main");
  assert.equal(p.passes(), true);
  const none = p.reads();
  assert.deepEqual([none.scope, none.diff], [[], ""]);
  p.commit({ "src/own.js": "own, again\n" });
  assert.equal(p.passes(), false);
  const { scope, said } = p.reads();
  assert.deepEqual(scope, ["src/own.js"]);
  assert.match(said, new RegExp(`^Start: this branch's run at ${p.at}, with main as this branch holds it merged in\\.\\nRange: \`${p.at}\\.\\.`));
});

test("after a rebase onto newer code only what is new is read", () => {
  const p = reviewed();
  p.git("switch", "-q", "main");
  p.commit({ "src/main.js": "main's\n" });
  p.git("switch", "-q", "one");
  p.git("rebase", "-q", "main");
  assert.deepEqual(p.reads().scope, []);
  p.commit({ "src/new.js": "new\n" });
  assert.deepEqual(p.reads().scope, ["src/new.js"]);
});

test("a conflict resolved by hand fails the gate, and the run it asks for reads the resolution, not what the base brought", () => {
  const p = reviewed();
  p.git("switch", "-q", "main");
  p.commit({ "src/a.js": lines("main's"), "src/main.js": "main's\n" });
  p.git("switch", "-q", "one");
  assert.notEqual(p.raw("merge", "-q", "--no-edit", "main").status, 0);
  p.commit({ "src/a.js": lines("both") });
  assert.equal(p.passes(), false);
  const { scope, diff, said } = p.reads();
  assert.deepEqual(scope, ["src/a.js"]);
  assert.match(diff, /^# A merge conflicted in this file since the last run, and a person chose what each holds\..*\n# - src\/a\.js\n/);
  assert.match(diff, /^-the branch's$[^]*^-main's$[^]*^\+both$/m);
  assert.match(said, /A merge conflicted in 1 file since the branch's last run: it is named at the top of changes\.diff/);
});

test("each merge the gate refuses gives its run something to read, even one whose result git's own merge gives too", () => {
  const p = reviewed();
  const reviewedHead = p.git("rev-parse", "HEAD");
  p.git("switch", "-q", "main");
  p.commit({ "src/main.js": "main's\n", "src/b.js": "main's b\n" });
  p.git("switch", "-q", "one");
  p.git("merge", "-q", "--no-edit", "-s", "ours", "main");
  assert.equal(p.passes(), false);
  const ours = p.reads();
  assert.deepEqual(ours.scope, ["src/b.js"], "a file left out of the merge is gone, so it is in the diff alone");
  assert.match(ours.said, /\nGone: 1 file the change takes out, which the scope leaves out; read its change in \.cache\/review-scan\/changes\.diff\.\n/);
  assert.match(ours.diff, /deleted file[^]*src\/main\.js/);
  // The base deletes a file the branch changed, and the merge keeps it: git's own merge keeps it too, in conflict.
  p.git("reset", "-q", "--hard", reviewedHead);
  const at = p.commit({ "src/b.js": "the branch's b\n" });
  p.recorded("one", at);
  p.git("switch", "-q", "main");
  p.commit({ "src/b.js": null });
  p.git("switch", "-q", "one");
  assert.notEqual(p.raw("merge", "-q", "--no-edit", "main").status, 0);
  p.git("add", "src/b.js");
  p.git("commit", "-q", "--no-edit");
  assert.equal(p.passes(), false);
  const kept = p.reads();
  assert.deepEqual(kept.scope, ["src/b.js"]);
  assert.match(kept.diff, /# - src\/b\.js\n$/, "named, with no change to show");
});

test("a lockfile a merge conflicted in is read from the base, whose text parses, never from git's conflict marks", () => {
  const p = project();
  const lock = (version) => `${JSON.stringify({ lockfileVersion: 3, packages: { "node_modules/x": { version, resolved: `https://registry.npmjs.org/x/-/x-${version}.tgz`, integrity: `sha512-${version}` } } }, null, 2)}\n`;
  p.commit({ "package-lock.json": lock("1.0.0") });
  p.git("switch", "-q", "-c", "one");
  p.recorded("one", p.commit({ "package-lock.json": lock("1.1.0") }));
  p.git("switch", "-q", "main");
  p.commit({ "package-lock.json": lock("1.2.0") });
  p.git("switch", "-q", "one");
  assert.notEqual(p.raw("merge", "-q", "--no-edit", "main").status, 0);
  p.commit({ "package-lock.json": lock("1.3.0") });
  p.reads();
  const deps = readFileSync(join(p.root, ".cache/review-scan/deps.diff"), "utf8");
  assert.doesNotMatch(deps, /<<<<<<<|>>>>>>>/);
  assert.match(deps, /1\.3\.0/);
});

test("of the branch's runs, the one that leaves the least to read is the start, a run lost to a clone passed over", () => {
  const p = reviewed();
  const second = p.commit({ "src/two.js": "two\n" });
  p.recorded("one", second, { light: [`${p.at}..${second}`, `${p.first}..${p.at}`] });
  p.commit({ "src/three.js": "three\n" });
  assert.deepEqual(p.reads().scope, ["src/three.js"]);
  p.recorded("one", "abcdef1", { light: [`${p.first}..${p.at}`] });
  assert.deepEqual(p.reads().scope, ["src/three.js", "src/two.js"], "from the earlier run, as git holds no abcdef1");
  p.recorded("one", "abcdef1", { deep: `${second} on 2026-12-30.` });
  assert.deepEqual(p.reads().scope, ["src/three.js"], "a deep run read all a light one would");
  // Gone back to where the first run was, the branch has nothing no run has read.
  p.commit({ "src/two.js": null, "src/three.js": null });
  assert.deepEqual(p.reads().scope, []);
});

test("with the pull request gate off, or on the base branch, a run starts from the newest run, as code there may be unread", () => {
  const off = reviewed("off");
  off.git("switch", "-q", "main");
  off.commit({ "src/unread.js": "no run read this\n" });
  off.git("switch", "-q", "-c", "new");
  off.commit({ "src/new.js": "new\n" });
  assert.deepEqual(off.reads().scope, ["src/new.js", "src/unread.js"]);
  assert.match(off.reads().said, new RegExp(`^Start: the last run, at ${off.first}\\.`));
  const on = project();
  on.commit({ "src/direct.js": "straight to main\n" });
  assert.deepEqual(on.reads().scope, ["src/direct.js"]);
});

test("a deep run reads whole files since the last deep one, what no light run read too, whatever the gate", () => {
  const p = project();
  p.commit({ "src/bot.js": "a bot's\n" });
  const later = p.commit({ "src/other.js": "x\n", [`${REVIEWS}/2026-12-30-other.md`]: run("abcdef1") });
  p.git("switch", "-q", "-c", "one");
  p.commit({ "src/one.js": "one\n" });
  assert.deepEqual(p.reads("--performance", "off").scope, ["src/bot.js", "src/one.js", "src/other.js"]);
  const bot = p.git("rev-parse", "--short", "main~1");
  assert.deepEqual(unreadOnBase(p.root, p.config, runStart(p.root, p.config)), { commits: [bot], all: true }, "one landed with its review, and docs need none");
  assert.match(p.reads().said, new RegExp(`Not read by any run: 1 commit on main since the last deep run changed code no recorded review read, ${bot}\\. Only a deep run reads it\\.`));
  assert.equal(unreadLine({ commits: Array.from({ length: 7 }, (_, i) => `c${i}`), all: true }, p.config).includes("c4 and 2 more"), true);
  assert.equal(later.length > 6, true);
  const deep = project("deep");
  deep.commit({ "src/bot.js": "a bot's\n" });
  deep.git("switch", "-q", "-c", "one");
  deep.commit({ "src/one.js": "one\n" });
  assert.deepEqual(deep.reads("--performance", "off").scope, ["src/bot.js", "src/one.js"], "so nothing on the base waits for good");
  assert.deepEqual(deep.reads().scope, ["src/one.js"], "a light one reads the branch alone there too");
});

test("a start is made the same each time, and nothing reviewed yet, or no commit held, gives none", () => {
  const p = reviewed();
  p.git("switch", "-q", "main");
  p.commit({ "src/main.js": "main's\n" });
  p.git("switch", "-q", "one");
  p.git("merge", "-q", "--no-edit", "main");
  const [one, two] = [runStart(p.root, p.config), runStart(p.root, p.config)];
  assert.deepEqual(one, two);
  assert.equal(p.git("status", "--porcelain"), "", "it touches no file");
  const bare = project();
  bare.commit({ [`${REVIEWS}/2026-W53.md`]: null });
  assert.equal(runStart(bare.root, bare.config), null);
});

test("a deep run on a branch reads what a light one would: what a merge took back, a file it dropped, and one it conflicted in", () => {
  const p = reviewed();
  const reviewedHead = p.git("rev-parse", "HEAD");
  p.git("switch", "-q", "main");
  p.commit({ "src/b.js": "main's newer b\n", "src/main.js": "main's\n" });
  p.git("switch", "-q", "one");
  p.git("merge", "-q", "--no-edit", "-s", "ours", "main");
  assert.equal(p.passes(), false);
  const { scope, diff, said } = p.reads("--performance", "off");
  assert.equal(scope.includes("src/b.js"), true, "though it reads as it did at the last deep run");
  assert.match(diff, /deleted file[^]*src\/main\.js/);
  assert.match(said, /Gone: 1 file/);
  // The branch deletes a file, its deep run reads that, the base changes the file, and the merge keeps it deleted.
  p.git("reset", "-q", "--hard", reviewedHead);
  const at = p.commit({ "src/b.js": null });
  p.recorded("one", at, { deep: `${at} on 2026-12-30.` });
  p.git("switch", "-q", "main");
  p.commit({ "src/b.js": "main's newest b\n" });
  p.git("switch", "-q", "one");
  assert.notEqual(p.raw("merge", "-q", "--no-edit", "main").status, 0);
  p.git("rm", "-q", "src/b.js");
  p.git("commit", "-q", "--no-edit");
  assert.equal(p.passes(), false);
  const kept = p.reads("--performance", "off");
  assert.deepEqual(kept.scope, ["src/main.js"], "the base's own, landed since");
  assert.match(kept.diff, /# - src\/b\.js\n[^]*-main's newest b/, "never without a word");
});

test("after a criss-cross merge, what a merge took back of either of the bases the head holds is read", () => {
  const p = project();
  p.git("switch", "-q", "-c", "lower");
  p.commit({ "src/lower.js": "lower\n" });
  p.git("switch", "-q", "-c", "one");
  p.recorded("one", p.commit({ "src/a.js": lines("the branch's") }));
  p.git("switch", "-q", "main");
  p.commit({ "src/a.js": lines("main's fix") });
  p.git("switch", "-q", "one");
  p.raw("merge", "-q", "--no-edit", "-X", "ours", "main");
  p.git("switch", "-q", "main");
  p.git("merge", "-q", "--no-ff", "--no-edit", "lower");
  p.git("switch", "-q", "one");
  assert.equal(p.git("merge-base", "--all", "HEAD", "main").split("\n").length, 2);
  assert.equal(p.passes(), false);
  const { scope, diff } = p.reads();
  assert.deepEqual(scope, ["src/a.js"]);
  assert.match(diff, /^-main's fix$/m);
});

test("a merge driver only this clone has hides nothing a merge dropped", () => {
  const p = project();
  p.commit({ ".gitattributes": "src/a.js merge=ours\n" });
  p.git("switch", "-q", "-c", "one");
  p.recorded("one", p.commit({ "src/a.js": lines("the branch's") }));
  p.git("switch", "-q", "main");
  p.commit({ "src/a.js": lines("start").replace("line 0", "main's fix") });
  p.git("switch", "-q", "one");
  p.git("config", "merge.ours.driver", "true");
  p.git("merge", "-q", "--no-edit", "main");
  assert.doesNotMatch(readFileSync(join(p.root, "src/a.js"), "utf8"), /main's fix/);
  assert.deepEqual(p.reads().scope, ["src/a.js"]);
});

test("a git that cannot merge in memory reads the whole branch, never less", { skip: process.platform === "win32" && "a stand-in for git is a shell script" }, () => {
  const p = reviewed();
  p.git("switch", "-q", "main");
  p.commit({ "src/a.js": lines("main's") });
  p.git("switch", "-q", "one");
  p.git("merge", "-q", "--no-edit", "-X", "ours", "main");
  const bin = mkdtempSync(join(tmpdir(), "wf-old-git-"));
  const real = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  writeFileSync(join(bin, "git"), `#!/bin/sh\ncase " $* " in *" merge-tree --write-tree "*) exit 129;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
  p.env = { PATH: `${bin}:${process.env.PATH}` };
  const { scope, diff } = p.reads();
  assert.deepEqual(scope, ["src/a.js", "src/own.js"]);
  assert.match(diff, /^-main's$/m);
});

test("with a remote, a branch is told from the base the remote has, whatever its name, and with none known the scan stops and says why", () => {
  const p = project();
  const hub = `${p.root}-hub.git`;
  p.git("clone", "-q", "--bare", p.root, hub);
  p.git("remote", "add", "hub", hub);
  p.git("fetch", "-q", "hub");
  p.commit({ "src/slip.js": "committed on local main, never pushed\n" });
  p.git("switch", "-q", "-c", "one");
  p.commit({ "src/one.js": "one\n" });
  assert.deepEqual(p.reads().scope, ["src/one.js", "src/slip.js"]);
  p.git("update-ref", "-d", "refs/remotes/hub/main");
  const stopped = p.wf("scan", "diff", "--light");
  assert.equal(stopped.status, 2);
  assert.match(stopped.stdout, /^Cannot start: no main from a remote is in this clone, so the scan cannot tell this branch's change from the base's\. Fetch it: git fetch hub \+refs\/heads\/main:refs\/remotes\/hub\/main\. Then run this again/);
  const spec = reviewSpec(p.root, p.config);
  assert.match(spec.why, /^A light run cannot start here: no main from a remote is in this clone.*Fetch it: git fetch hub/);
  assert.equal(spec.blocks[1].items.find((item) => item.label === "Backlog").value, "unknown");
  p.git("fetch", "-q", "hub", "+refs/heads/main:refs/remotes/hub/main");
  assert.equal(p.wf("scan", "diff", "--light").status, 0, "and that is all it needs");
});

test("in a clone that lacks the last deep run, a light run still starts, a deep one says it cannot, and the page offers what can run", () => {
  const p = project();
  p.commit({ [`${REVIEWS}/2026-12-30-other.md`]: run("abcdef1", { deep: "abcdef1 on 2026-12-30.", at: "2026-12-31T00:00:00Z" }), [`${REVIEWS}/2026-W53.md`]: run(p.first) });
  p.commit({ "src/bot.js": "a bot's\n" });
  p.git("switch", "-q", "-c", "one");
  p.recorded("one", p.commit({ "src/one.js": "one\n" }));
  p.commit({ "src/two.js": "two\n" });
  const light = p.reads();
  assert.deepEqual(light.scope, ["src/two.js"]);
  assert.match(light.said, /Whether main has code no run read cannot be told: no deep run is recorded, or git here does not hold its commit\./);
  const deep = p.wf("scan", "diff");
  assert.equal(deep.status, 2);
  assert.match(deep.stdout, /^Cannot start: git here holds none of the commits the ledger's Deep reviewed lines name, such as abcdef1/);
  const spec = reviewSpec(p.root, p.config);
  assert.deepEqual(spec.runs.map((each) => each.id), ["light", "full", "defer"]);
  assert.equal(spec.recommended, "light");
  assert.doesNotMatch(spec.why, /review\.gates\.chunk is deep/);
});

test("the scan names unread commits only for a run that skips them, and starts from the newest run git holds", () => {
  const p = project("off");
  p.commit({ [`${REVIEWS}/2026-12-29-a.md`]: run(p.first, { at: "2026-12-29T00:00:00Z" }) });
  const later = p.commit({ "src/later.js": "later\n" });
  p.commit({ [`${REVIEWS}/2026-12-30-b.md`]: run(later, { at: "2026-12-30T09:00:00Z" }), [`${REVIEWS}/2026-12-31-c.md`]: run("abcdef1", { at: "2026-12-31T09:00:00Z" }) });
  p.commit({ "src/new.js": "new\n" });
  const { scope, said } = p.reads();
  assert.deepEqual(scope, ["src/new.js"], "from b's run, not a's, as git holds no abcdef1");
  assert.doesNotMatch(said, /Not read by any run/);
  assert.equal(reviewSpec(p.root, p.config).runs.find((each) => each.id === "deep").why.includes("no run has"), false);
});

test("a run made while the config left a file out is no start once it is code, nor does a deletion not committed hide a file", () => {
  const p = project();
  const settings = JSON.parse(readFileSync(join(p.root, ".workflow/config.json"), "utf8"));
  const excluding = (diffExclude) => JSON.stringify({ ...settings, review: { ...settings.review, diffExclude } });
  p.commit({ ".workflow/config.json": excluding(["docs/**", "src/gen/**"]) });
  p.git("switch", "-q", "-c", "one");
  p.recorded("one", p.commit({ "src/gen/g.js": "made\n", "src/own.js": "own\n" }));
  p.git("switch", "-q", "main");
  p.commit({ ".workflow/config.json": excluding(["docs/**"]) });
  p.git("switch", "-q", "one");
  p.git("merge", "-q", "--no-edit", "main");
  p.commit({ "src/new.js": "new\n" });
  assert.deepEqual(p.reads().scope, ["src/gen/g.js", "src/new.js", "src/own.js"]);
  rmSync(join(p.root, "src/new.js"));
  const { scope, diff } = p.reads();
  assert.deepEqual(scope, ["src/gen/g.js", "src/own.js"]);
  assert.match(diff, /# Committed, but not in this work tree to read[^]*\+new$/m);
});

test("a submodule's new commit is code to the gate and the scan, whatever .gitmodules says to ignore", () => {
  const p = project();
  const [one, two] = [p.git("rev-parse", "HEAD"), p.git("rev-parse", "HEAD~1")];
  p.commit({ ".gitmodules": '[submodule "sub"]\n\tpath = sub\n\turl = ./sub\n\tignore = all\n' });
  p.git("update-index", "--add", "--cacheinfo", `160000,${one},sub`);
  p.git("commit", "-q", "-m", "a submodule");
  mkdirSync(join(p.root, "sub"));
  p.git("switch", "-q", "-c", "bump");
  p.git("update-index", "--cacheinfo", `160000,${two},sub`);
  p.git("commit", "-q", "-m", "its new commit");
  assert.equal(p.passes(), false);
  assert.deepEqual(p.reads().scope, ["sub"]);
});

const lock = (packages) => `${JSON.stringify({ lockfileVersion: 3, packages: Object.fromEntries(Object.entries(packages).map(([name, version]) => [`node_modules/${name}`, { version, resolved: `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`, integrity: `sha512-${name}${version}` }])) }, null, 2)}\n`;
const deps = (p) => readFileSync(join(p.root, ".cache/review-scan/deps.diff"), "utf8");

test("a deep run's lockfile changes are read from the last deep run and from the branch's own start, in conflict or not", () => {
  const p = project();
  p.commit({ "package-lock.json": lock({ x: "1.0.0", y: "1.0.0", z: "1.0.0" }), "app/package-lock.json": lock({ w: "1.0.0" }) });
  const deep = p.git("rev-parse", "--short", "HEAD");
  p.commit({ [`${REVIEWS}/2026-W53.md`]: run(deep, { deep: `${deep} on 2026-12-30.` }) });
  p.git("switch", "-q", "-c", "one");
  p.recorded("one", p.commit({ "package-lock.json": lock({ x: "1.1.0", y: "1.0.0", z: "1.0.0" }) }));
  p.git("switch", "-q", "main");
  p.commit({ "package-lock.json": lock({ x: "1.2.0", y: "1.0.0", z: "6.6.6" }), "app/package-lock.json": lock({ w: "7.7.7" }) }, "a bot's, with no review");
  p.git("switch", "-q", "one");
  assert.notEqual(p.raw("merge", "-q", "--no-edit", "main").status, 0);
  p.commit({ "package-lock.json": lock({ x: "1.3.0", y: "1.0.0", z: "6.6.6" }) });
  p.reads("--performance", "off");
  for (const version of ["1.3.0", "6.6.6", "7.7.7"]) assert.match(deps(p), new RegExp(version.replaceAll(".", "\\.")), `${version}, the bot's too`);
  assert.doesNotMatch(deps(p), /<<<<<<<|JSON\.parse cannot read/);
  // A merge that takes back the base's newer version of one package, beside the branch's own change to another.
  p.git("switch", "-q", "-C", "two", deep);
  p.git("switch", "-q", "main");
  p.commit({ "package-lock.json": lock({ x: "1.2.0", y: "2.2.2", z: "6.6.6" }) });
  p.git("switch", "-q", "two");
  p.git("merge", "-q", "--no-edit", "-s", "ours", "main");
  p.commit({ "package-lock.json": lock({ x: "9.9.9", y: "1.0.0", z: "1.0.0" }) });
  p.reads("--performance", "off");
  assert.match(deps(p), /^-.*2\.2\.2/m);
});

test("a deep run shows each file gone since the last deep run, whoever took it out, however many, and one moved where no review looks", () => {
  const p = project();
  const many = Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`src/legacy/${"a-long-folder-name-".repeat(4)}/file-${i}.js`, `${i}\n`]));
  p.commit({ ...many, "src/old.js": "old\n" });
  const deep = p.git("rev-parse", "--short", "HEAD");
  p.commit({ [`${REVIEWS}/2026-W53.md`]: run(deep, { deep: `${deep} on 2026-12-30.` }) });
  p.commit({ "src/old.js": null }, "an admin's, with no review");
  p.git("switch", "-q", "-c", "one");
  p.commit({ ...Object.fromEntries(Object.keys(many).map((file) => [file, null])), "src/a.js": null, "docs/a.js": lines("start") });
  const { diff, said } = p.reads("--performance", "off");
  assert.match(said, /Gone: 902 files the change takes out/);
  assert.match(diff, /--- a\/src\/old\.js/);
  assert.match(diff, /--- a\/src\/a\.js/);
  assert.match(diff, /file-899\.js/);
  const light = p.reads();
  assert.match(light.said, /Gone: 901 files/);
  assert.match(light.diff, /--- a\/src\/a\.js/);
});

test("a run on a branch leaves out only what the base's config does too, and one from before an exclusion went reads what it held", () => {
  const p = project();
  const settings = JSON.parse(readFileSync(join(p.root, ".workflow/config.json"), "utf8"));
  const excluding = (diffExclude) => JSON.stringify({ ...settings, review: { ...settings.review, diffExclude } });
  p.git("switch", "-q", "-c", "one");
  p.commit({ ".workflow/config.json": excluding(["docs/**", "src/gen/**"]), "src/gen/g.js": "made\n" });
  assert.equal(p.reads().scope.includes("src/gen/g.js"), true, "the branch's own exclusion hides nothing from its review");
  const q = project();
  q.commit({ ".workflow/config.json": excluding(["docs/**", "src/gen/**"]), "src/gen/g.js": "made\n" });
  const deep = q.git("rev-parse", "--short", "HEAD");
  q.commit({ [`${REVIEWS}/2026-W53.md`]: run(deep, { deep: `${deep} on 2026-12-30.` }) });
  q.commit({ ".workflow/config.json": excluding(["docs/**"]) });
  const { scope, said } = q.reads("--performance", "off");
  assert.equal(scope.includes("src/gen/g.js"), true);
  assert.match(said, /Read whole: 1 file the review left out at that run, and code now\./);
});

test("the unread commits on the base are those no run read: not one a later run on its line did, but one with a deferral or a verdict alone", () => {
  const p = project();
  // In an order of their own: commits of one second have none in git.
  const named = () => unreadOnBase(p.root, p.config, runStart(p.root, p.config)).commits.toSorted();
  const set = (...commits) => commits.toSorted();
  const bot = p.commit({ "src/bot.js": "a bot's\n" });
  const deferred = p.commit({ "src/deferred.js": "x\n", [`${REVIEWS}/2026-12-30-late.md`]: run("abc1234", {}).replace(/^Last reviewed: .*$/m, "Last reviewed: none.").replace("Deferred: none.", "Deferred: 1 times, last at abc1234 on 2026-12-30.") });
  p.git("switch", "-q", "-c", "one");
  p.commit({ "src/one.js": "one\n" });
  assert.deepEqual(named(), set(deferred, bot));
  // one lands by a fast-forward, its code and its review apart on the base's line.
  const from = p.git("rev-parse", "--short", "main");
  const at = p.git("rev-parse", "--short", "HEAD");
  p.recorded("one", at, { light: [`${from}..${at}`] });
  p.git("switch", "-q", "main");
  p.git("merge", "-q", "--ff-only", "one");
  const direct = p.commit({ "src/direct.js": "straight to main\n" });
  assert.deepEqual(named(), set(deferred, bot), `a run on main reads ${direct} itself, from one's run, and never the bot's`);
  p.git("switch", "-q", "-c", "next");
  const next = p.commit({ "src/next.js": "next\n" });
  assert.deepEqual(named(), set(direct, deferred, bot));
  // Stacked: the merge base with main is on the lower branch, not on main's own line.
  p.git("switch", "-q", "main");
  p.commit({ [`${REVIEWS}/2026-12-30-two.md`]: run("abcdef2"), "src/two.js": "two\n" });
  p.git("switch", "-q", "next");
  p.git("merge", "-q", "--no-edit", "main");
  p.git("switch", "-q", "-c", "above");
  p.git("switch", "-q", "main");
  p.git("merge", "-q", "--no-ff", "--no-edit", "next");
  p.git("switch", "-q", "above");
  assert.deepEqual(named(), set(next, direct, deferred, bot), "next landed with no run of its own");
});

test("a commit may be named among the flags, its range printed, and a stray word is refused", () => {
  const p = reviewed();
  p.commit({ "src/two.js": "two\n" });
  const before = p.git("rev-parse", "--short", "HEAD~1");
  const { scope, said } = p.reads("--light", "HEAD~1");
  assert.deepEqual(scope, ["src/two.js"]);
  assert.match(said, new RegExp(`^Range: \`${before}\\.\\.${p.git("rev-parse", "--short", "HEAD")}\`\\n`));
  assert.equal(p.wf("scan", "diff", "HEAD~1", "HEAD").status, 2);
  assert.equal(p.wf("scan", "full", "HEAD~1").status, 2);
});

test("a landing with code pushed after its run is named, one another deep run read is not, and neither is hidden behind a merge", () => {
  const p = project();
  const named = () => unreadOnBase(p.root, p.config, runStart(p.root, p.config)).commits.toSorted();
  p.git("switch", "-q", "-c", "old");
  const old = p.commit({ "src/old.js": "old\n" });
  p.git("switch", "-q", "main");
  const bot = p.commit({ "src/bot.js": "a bot's\n" });
  p.git("switch", "-q", "-c", "late");
  p.recorded("late", p.commit({ "src/late.js": "late\n" }));
  p.commit({ "src/later.js": "pushed after its run\n" });
  p.git("switch", "-q", "main");
  p.git("merge", "-q", "--squash", "late");
  p.git("commit", "-q", "-m", "an admin's merge past the gate");
  const landed = p.git("rev-parse", "--short", "HEAD");
  p.git("switch", "-q", "-c", "next");
  p.commit({ "src/next.js": "next\n" });
  assert.deepEqual(named(), [bot, landed].toSorted());
  // A deep run on main reads both. A branch that parted before them has a newer one, which does not undo that.
  p.git("switch", "-q", "main");
  const at = p.git("rev-parse", "--short", "HEAD");
  p.commit({ [`${REVIEWS}/2026-W53.md`]: run(at, { deep: `${at} on 2026-12-30.` }), [`${REVIEWS}/2026-12-31-old.md`]: run(old, { deep: `${old} on 2026-12-31.`, at: "2026-12-31T09:00:00Z" }), "src/old.js": "old\n" });
  p.git("switch", "-q", "-c", "after");
  p.commit({ "src/after.js": "after\n" });
  assert.deepEqual(named(), []);
});

test("with no deep run recorded a deep one asks for a full run, as light runs left the base's code unread, and the scan says it cannot tell", () => {
  const p = project();
  p.commit({ [`${REVIEWS}/2026-W53.md`]: run(p.first) });
  p.commit({ "src/bot.js": "a bot's\n" });
  p.git("switch", "-q", "-c", "one");
  p.commit({ "src/one.js": "one\n" });
  assert.match(p.reads().said, /Whether main has code no run read cannot be told: no deep run is recorded/);
  const deep = p.wf("scan", "diff");
  assert.equal(deep.status, 2);
  assert.match(deep.stdout, /^Cannot start: no deep run is recorded yet, .*only a full run reads it all: npx wf scan full\./);
  assert.deepEqual(reviewSpec(p.root, p.config).runs.map((each) => each.id), ["light", "full", "defer"]);
});

test("a branch's first run is its own though it edits a file others' runs are in, and its own exclusion does not start it over", () => {
  const p = project();
  const other = p.git("rev-parse", "--short", "HEAD");
  p.commit({ [`${REVIEWS}/2026-12-29-other.md`]: run(other, { light: [`${p.first}..${other}`] }) });
  p.git("switch", "-q", "-c", "one");
  p.commit({ [`${REVIEWS}/2026-12-29-other.md`]: `${run(other, { light: [`${p.first}..${other}`] })}\nA verdict.\n`, "src/one.js": "one\n" });
  const parts = p.git("rev-parse", "--short", "main");
  assert.match(p.reads().said, new RegExp(`^Start: where this branch parts from main, at ${parts}\\.\nRange: \`${parts}\\.\\.`));
  const settings = JSON.parse(readFileSync(join(p.root, ".workflow/config.json"), "utf8"));
  const at = p.commit({ ".workflow/config.json": JSON.stringify({ ...settings, review: { ...settings.review, diffExclude: ["docs/**", "gen/**"] } }), "gen/g.js": "made\n" });
  assert.equal(p.reads().scope.includes("gen/g.js"), true);
  p.recorded("one", at);
  p.commit({ "src/two.js": "two\n" });
  assert.deepEqual(p.reads().scope, ["src/two.js"], "that run read gen/g.js, as the base's config does not leave it out");
});

test("the scan points to where a lockfile's conflict is shown, and names a huge deletion rather than fail on it", () => {
  const p = project();
  p.commit({ "package-lock.json": lock({ x: "1.0.0" }), "data/big.json": `${"0123456789abcdef\n".repeat(40000)}` });
  const deep = p.git("rev-parse", "--short", "HEAD");
  p.commit({ [`${REVIEWS}/2026-W53.md`]: run(deep, { deep: `${deep} on 2026-12-30.` }) });
  p.git("switch", "-q", "-c", "one");
  p.recorded("one", p.commit({ "package-lock.json": lock({ x: "1.1.0" }), "src/one.js": "one\n", "src/more.js": "more\n" }));
  p.git("switch", "-q", "main");
  p.commit({ "package-lock.json": lock({ x: "1.2.0" }) });
  p.git("switch", "-q", "one");
  assert.notEqual(p.raw("merge", "-q", "--no-edit", "main").status, 0);
  p.commit({ "package-lock.json": lock({ x: "1.3.0" }), "data/big.json": null });
  const light = p.reads();
  assert.match(light.said, /^Start: [^\n]* One conflicted in 1 lockfile too, whose change from each side is in deps\.diff\.\n/);
  assert.doesNotMatch(light.said, /named at the top of changes\.diff/);
  const { diff } = p.reads("--performance", "off");
  assert.match(diff, /^diff --git a\/data\/big\.json b\/data\/big\.json\n# \d+ KiB of change, too long to show here: read it with git\.\n/m);
  assert.ok(diff.length < 10_000);
});

test("a link to nothing is not called gone, and is shown once", { skip: process.platform === "win32" && "no symbolic links to make" }, () => {
  const p = project();
  p.git("switch", "-q", "-c", "one");
  symlinkSync("nowhere", join(p.root, "src/link"));
  p.commit({});
  const light = p.reads();
  assert.doesNotMatch(light.said, /Gone:/);
  assert.equal(light.diff.match(/^diff --git a\/src\/link/gm).length, 1);
  const deep = p.reads("--performance", "off");
  assert.match(deep.diff, /# Committed, but not in this work tree to read[^]*src\/link/);
});

test("a merge someone wrote code in is named when it lands with no run, a clean one is not, and one a run read is not", () => {
  const p = project();
  const named = () => unreadOnBase(p.root, p.config, runStart(p.root, p.config)).commits;
  p.git("switch", "-q", "-c", "one");
  const at = p.commit({ "src/a.js": lines("one's") });
  const from = p.git("rev-parse", "--short", "main");
  p.recorded("one", at, { light: [`${from}..${at}`] });
  p.git("switch", "-q", "main");
  p.commit({ "src/a.js": lines("main's"), [`${REVIEWS}/2026-12-30-other.md`]: run("abcdef1") });
  p.git("switch", "-q", "one");
  assert.notEqual(p.raw("merge", "-q", "--no-edit", "main").status, 0);
  const merge = p.commit({ "src/a.js": lines("neither's") });
  const land = () => {
    p.git("switch", "-q", "main");
    p.git("merge", "-q", "--no-ff", "--no-edit", "one");
    p.git("switch", "-q", "-c", "next");
    p.commit({ "src/next.js": "next\n" });
  };
  const before = p.git("rev-parse", "main");
  land();
  assert.deepEqual(named(), [merge], "not the landing, which is git's own merge");
  p.git("switch", "-q", "main");
  p.git("reset", "-q", "--hard", before);
  p.git("branch", "-q", "-D", "next");
  p.git("switch", "-q", "one");
  p.recorded("one", merge, { light: [`${from}..${at}`, `${at}..${merge}`] });
  land();
  assert.deepEqual(named(), []);
});

test("a landing that brings two runs is read when either read it all, whichever file comes first", () => {
  const p = project();
  p.git("switch", "-q", "-c", "a-lower");
  p.recorded("a-lower", p.commit({ "src/lower.js": "lower\n" }));
  p.git("switch", "-q", "-c", "z-upper");
  p.recorded("z-upper", p.commit({ "src/upper.js": "upper\n" }));
  p.git("switch", "-q", "main");
  p.git("merge", "-q", "--squash", "z-upper");
  p.git("commit", "-q", "-m", "both");
  p.git("switch", "-q", "-c", "next");
  assert.deepEqual(unreadOnBase(p.root, p.config, runStart(p.root, p.config)), { commits: [], all: true });
});

test("the scan says when it did not look at every commit on the base", () => {
  const p = project();
  assert.equal(unreadLine({ commits: [], all: true }, p.config), "");
  assert.match(unreadLine({ commits: [], all: false }, p.config), /^Not every commit on main since the last deep run could be checked/);
  assert.match(unreadLine({ commits: ["c1"], all: false }, p.config), /^Not read by any run: 1 commit .* Only a deep run reads it\. Not every commit/);
});

test("a run from a commit named by hand reads what only the branch's config leaves out, as the scan's own start does", () => {
  const p = project();
  const settings = JSON.parse(readFileSync(join(p.root, ".workflow/config.json"), "utf8"));
  p.git("switch", "-q", "-c", "one");
  p.commit({ ".workflow/config.json": JSON.stringify({ ...settings, review: { ...settings.review, diffExclude: ["docs/**", "gen/**"] } }), "gen/evil.js": "evil\n" });
  const { scope, diff } = p.reads("main", "--light");
  assert.equal(scope.includes("gen/evil.js"), true);
  assert.match(diff, /^\+evil$/m);
});

test("a deep run shows the lines of a deleted file an attribute calls binary, and a file a folder replaced", () => {
  const p = project();
  p.commit({ ".gitattributes": "*.gen.js -diff\n", "src/g.gen.js": "taken out\n" });
  const deep = p.git("rev-parse", "--short", "HEAD");
  p.commit({ [`${REVIEWS}/2026-W53.md`]: run(deep, { deep: `${deep} on 2026-12-30.` }) });
  p.git("switch", "-q", "-c", "one");
  rmSync(join(p.root, "src/b.js"));
  p.commit({ "src/b.js/c.js": "c\n", "src/g.gen.js": null });
  const { scope, diff, said } = p.reads("--performance", "off");
  assert.deepEqual(scope, ["src/b.js/c.js"]);
  assert.match(said, /Gone: 2 files/);
  assert.match(diff, /^-taken out$/m);
  assert.match(diff, /^-b$/m);
});

test("a file staged, then deleted, and never committed is not called gone", () => {
  const p = project();
  p.git("switch", "-q", "-c", "one");
  p.commit({ "src/one.js": "one\n" });
  writeFileSync(join(p.root, "src/brief.js"), "brief\n");
  p.git("add", "src/brief.js");
  rmSync(join(p.root, "src/brief.js"));
  assert.doesNotMatch(p.reads().said, /Gone:/);
});

test("a git that cannot show what a merge changed still names the other commits, and the scan says some were not checked", { skip: process.platform === "win32" && "the stand-in git is a shell script" }, () => {
  const p = project();
  const bot = p.commit({ "src/bot.js": "a bot's\n" });
  p.git("switch", "-q", "-c", "one");
  p.commit({ "src/one.js": "one\n" });
  const real = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  const bin = join(p.root, ".cache/bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "git"), `#!/bin/sh\ncase "$*" in *remerge*) exit 128 ;; esac\nexec "${real}" "$@"\n`);
  chmodSync(join(bin, "git"), 0o755);
  p.env.PATH = `${bin}:${process.env.PATH}`;
  assert.match(p.reads().said, new RegExp(`Not read by any run: 1 commit on main .*${bot}\\. Only a deep run reads it\\. Not every commit on main`));
});

test("a merge one clone's own merge driver settles is named, and one of three branches with only docs is not", () => {
  const p = project();
  const named = () => unreadOnBase(p.root, p.config, runStart(p.root, p.config)).commits;
  p.commit({ ".gitattributes": "src/a.js merge=mine\n", [`${REVIEWS}/2026-12-30-attributes.md`]: run("abcdef1") });
  p.git("switch", "-q", "-c", "side");
  const side = p.commit({ "src/a.js": lines("side's") });
  p.git("switch", "-q", "main");
  const ours = p.commit({ "src/a.js": lines("main's") });
  assert.notEqual(p.raw("merge", "-q", "--no-edit", "side").status, 0);
  const merge = p.commit({ "src/a.js": lines("main's") });
  p.git("config", "merge.mine.driver", "true");
  const start = p.git("rev-parse", "HEAD");
  for (const name of ["x", "y"]) {
    p.git("switch", "-q", "-c", name, start);
    p.commit({ [`docs/${name}.md`]: "x\n" });
  }
  p.git("switch", "-q", "main");
  p.commit({ "docs/z.md": "z\n" });
  p.git("merge", "-q", "--no-edit", "x", "y");
  p.git("switch", "-q", "-c", "one");
  assert.deepEqual(named().toSorted(), [side, ours, merge].toSorted());
});

test("a landing with code after its run is named though another run it brought is not in this clone", () => {
  const p = project();
  p.git("switch", "-q", "-c", "late");
  p.recorded("late", p.commit({ "src/late.js": "late\n" }));
  p.recorded("z-other", "abcdef1");
  p.commit({ "src/later.js": "later\n" });
  p.git("switch", "-q", "main");
  p.git("merge", "-q", "--squash", "late");
  p.git("commit", "-q", "-m", "landed");
  const landed = p.git("rev-parse", "--short", "HEAD");
  p.git("switch", "-q", "-c", "next");
  assert.deepEqual(unreadOnBase(p.root, p.config, runStart(p.root, p.config)).commits, [landed]);
});

test("a committed file a folder took the place of, not committed, is shown, and a repository inside this one stays in scope", () => {
  const p = project();
  p.git("switch", "-q", "-c", "one");
  p.commit({ "src/new.js": "committed\n" });
  rmSync(join(p.root, "src/new.js"));
  mkdirSync(join(p.root, "src/new.js"));
  writeFileSync(join(p.root, "src/new.js/x.js"), "x\n");
  mkdirSync(join(p.root, "vendor"));
  p.git("-C", "vendor", "init", "-q");
  writeFileSync(join(p.root, "vendor/v.js"), "v\n");
  p.git("-C", "vendor", "add", "-A");
  p.git("-C", "vendor", "commit", "-q", "-m", "x");
  const { scope, diff, said } = p.reads();
  assert.deepEqual(scope, ["src/new.js/x.js", "vendor/"]);
  assert.match(said, /Gone: 1 file /);
  assert.match(diff, /# Committed, but not in this work tree to read[^]*^\+committed$/m);
});

test("a file taken out for a folder that holds a submodule is shown as gone", () => {
  const p = project();
  p.git("switch", "-q", "-c", "one");
  const at = p.git("rev-parse", "HEAD");
  rmSync(join(p.root, "src/b.js"));
  mkdirSync(join(p.root, "src/b.js/core"), { recursive: true });
  p.git("rm", "-q", "--cached", "src/b.js");
  p.git("update-index", "--add", "--cacheinfo", `160000,${at},src/b.js/core`);
  p.git("commit", "-q", "-m", "x");
  const { scope, diff } = p.reads("--performance", "off");
  assert.equal(scope.includes("src/b.js"), false);
  assert.match(diff, /^-b$/m);
});

test("on a deep run each hidden file taken out is shown once, and a huge one hides no other", () => {
  const p = project();
  const some = Object.fromEntries([1, 2, 3].map((n) => [`src/f${n}.gen.js`, `f${n} ${"x".repeat(50_000)}\n`]));
  p.commit({ ".gitattributes": "*.gen.js -diff\n", ...some });
  const deep = p.git("rev-parse", "--short", "HEAD");
  p.commit({ [`${REVIEWS}/2026-W53.md`]: run(deep, { deep: `${deep} on 2026-12-30.` }) });
  p.git("switch", "-q", "-c", "one");
  p.commit({ ...Object.fromEntries(Object.keys(some).map((file) => [file, null])), "src/k.gen.js": "a small one\n", "src/huge.gen.js": "0123456789\n".repeat(300_000) });
  rmSync(join(p.root, "src/k.gen.js"));
  rmSync(join(p.root, "src/huge.gen.js"));
  const { diff } = p.reads("--performance", "off");
  for (const n of [1, 2, 3]) assert.equal(diff.match(new RegExp(`^diff --git a/src/f${n}\\.gen\\.js`, "gm")).length, 1);
  assert.match(diff, /^\+a small one$/m);
  assert.match(diff, /^# - a\/src\/huge\.gen\.js/m);
  assert.doesNotMatch(diff, /^# - a\/src\/(f\d|k)\.gen\.js/m);
});

test("a run from a named commit says so when it cannot read the base's settings", () => {
  const p = project();
  p.git("remote", "add", "hub", "https://example.test/x.git");
  p.git("switch", "-q", "-c", "one");
  p.commit({ "src/one.js": "one\n" });
  assert.match(p.reads("HEAD~1", "--light").said, /Read by this branch's own review\.diffExclude, as no main from a remote is in this clone/);
  assert.doesNotMatch(reviewed().reads("HEAD~1", "--light").said, /Read by this branch's own/);
});

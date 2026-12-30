import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { KIT } from "../../../test/fixtures/kit.mjs";
import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { reviewComment, pullRequest } from "../lib/comment.mjs";
import { runCovers, runReviewCheck } from "../lib/gate.mjs";
import { findingsOf, runCommits, wholeState } from "../lib/ledger.mjs";
import { ledgerFiles, ownFiles, weekOf } from "../lib/ledgerfiles.mjs";
import { daysBefore, foldPlan } from "../lib/ledgerfold.mjs";
import { runStart } from "../lib/start.mjs";
import { localToday } from "../../../shared/dates.mjs";

const R = "docs/log/review/reviews";
const CONFIG = { project: "P", areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], review: { gates: { pr: "light" } }, ids: { shared: false } };
const config = merge(DEFAULTS, CONFIG);
const TODAY = localToday();
// Two days of one week, both over a week old, whatever day the tests run on.
const monday = daysBefore(TODAY, 14 + ((new Date(`${TODAY}T00:00:00Z`).getUTCDay() + 6) % 7));
const tuesday = daysBefore(monday, -1);
const WEEK = `${weekOf(monday)}.md`;
const section = (id, { status = "accepted", more = "" } = {}) => `### ${id}\n\n**About ${id}**\n\n| Field | Value |\n| --- | --- |\n| Status | ${status} |\n| Severity | Low |\n| Where | \`src/a.js:1\` |\n| Found | ${monday} |\n${more}| Evidence | E \\| ${id}. |\n| Decision |  |\n\n`;
const file = (branch, { last = "none.", deep = "none.", deferred = "none.", at = "", light = [], lines = "", findings = "None.\n\n" } = {}) =>
  `# Review findings of ${branch}\n\nBranch: ${branch}\nLast reviewed: ${last}\nDeep reviewed: ${deep}\nDeferred: ${deferred}\n${at ? `Recorded: ${at}\n` : ""}${lines}\n## Light runs\n\n${light.length ? `| Range | Date | Mode |\n| --- | --- | --- |\n${light.map((range) => `| \`${range}\` | ${monday} | diff |\n`).join("")}` : "None.\n"}\n## Findings\n\n${findings}## About this file\n\nPart of the review ledger, which only \`npx wf ledger\` writes. A finding stays in the file that raised it.\n`;

/** A project on main with a ledger, and `files` of it in the reviews folder. */
function project(files = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-fold-"));
  const run = (...args) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8" });
  const git = (...args) => {
    const done = run(...args);
    assert.equal(done.status, 0, `git ${args.join(" ")}: ${done.stdout}${done.stderr}`);
    return done.stdout.trim();
  };
  const commit = (texts = {}, message = "x") => {
    for (const [path, text] of Object.entries(texts)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    git("add", "-A");
    git("commit", "-q", "-m", message);
    return git("rev-parse", "--short", "HEAD");
  };
  const wf = (...args) => {
    const done = spawnSync(process.execPath, [join(KIT, "bin/wf.mjs"), ...args], { cwd: root, encoding: "utf8" });
    return { status: done.status, said: `${done.stdout}${done.stderr}`.replaceAll("\r\n", "\n") };
  };
  const ledger = (...args) => {
    const done = wf("ledger", ...args);
    assert.equal(done.status, 0, `wf ledger ${args.join(" ")}: ${done.said}`);
    return done.said;
  };
  const names = () => readdirSync(join(root, R)).sort();
  const read = (name) => readFileSync(join(root, R, name), "utf8").replaceAll("\r\n", "\n");
  git("init", "-q", "-b", "main");
  const first = commit({
    "src/a.js": "1\n", ".gitignore": ".cache/\n", ".workflow/config.json": JSON.stringify(CONFIG),
    "docs/log/review/findings.md": file("everyone").replace(/^Branch: .*\n/m, ""), "docs/log/review/closed.md": "# Closed review findings\n\nIntro.\n\n## Summary\n\nNone.\n",
    ...Object.fromEntries(Object.entries(files).map(([name, text]) => [`${R}/${name}`, text])),
  });
  const check = () => {
    const said = [];
    const code = runReviewCheck(root, config, (line) => said.push(line), { base: git("rev-parse", "main") });
    return { code, said: said.join("\n") };
  };
  return { root, run, git, commit, wf, ledger, names, read, first, check, files: () => ledgerFiles(root, config) };
}

/** Two pull requests' files of one week, each with a run and an open finding. */
const two = () => ({
  [`${monday}-one.md`]: file("one", { last: `aaaaaa1 on ${monday}, diff.`, deep: `aaaaaa1 on ${monday}.`, at: `${monday}T08:00:00Z`, light: ["base000..aaaaaa0"], lines: `Last run: deep at aaaaaa1 on ${monday}: security on opus; verify off.\nLight runs covered: \`base000..ccccccc\`\n`, findings: section("SEC-001") }),
  [`${tuesday}-two.md`]: file("two", { last: `bbbbbb2 on ${tuesday}, diff.`, at: `${tuesday}T08:00:00Z`, light: ["base000..bbbbbb2"], lines: `Last run: light at bbbbbb2 on ${tuesday}: security on sonnet; verify off.\n`, findings: section("SEC-002", { status: "fixed" }) }),
});

test("prune folds the pull request files of a week over 7 days old into one, and keeps each finding, run, and light run", () => {
  const recent = `${TODAY}-new.md`;
  const p = project({ ...two(), [recent]: file("new", { last: `ddddddd on ${TODAY}, diff.`, at: `${TODAY}T08:00:00Z`, findings: section("SEC-003") }) });
  const was = { found: findingsOf(p.files(), null), state: wholeState(p.files()) };
  assert.match(p.ledger("summary"), /- Pull request files over 7 days old: 2, for `npx wf ledger prune` to fold into one a week, on a branch of its own/);
  p.git("switch", "-q", "-c", "prune");
  assert.match(p.ledger("prune"), new RegExp(`Folded 2 pull request files into ${WEEK}, one a week\\.`));
  assert.deepEqual(p.names(), [recent, WEEK].sort());
  const text = p.read(WEEK);
  assert.match(text, new RegExp(`^# Review findings of ${WEEK.slice(0, -3)}\n\nBranch: several, folded by week\nLast reviewed: bbbbbb2 on ${tuesday}, diff\\.\nDeep reviewed: aaaaaa1 on ${monday}\\.\nDeferred: none\\.\nLast run: light at bbbbbb2 [^\n]*\nRecorded: ${tuesday}T08:00:00Z\nEarlier reviewed: \`aaaaaa1\`\\.\nLight runs covered: \`base000\\.\\.ccccccc\`\nFolded here: \`${monday}-one\\.md\`, \`${tuesday}-two\\.md\`\\.\n\n## Light runs\n`));
  assert.ok(text.includes(section("SEC-001")) && text.includes(section("SEC-002", { status: "fixed" })), "word for word");
  const sorted = (rows) => rows.map(({ from, ...row }) => row).sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(sorted(findingsOf(p.files(), null)), sorted(was.found));
  const now = wholeState(p.files());
  assert.deepEqual([now.last.commit, now.deep.commit, now.deferred, now.lightRuns], [was.state.last.commit, was.state.deep.commit, was.state.deferred, was.state.lightRuns]);
  assert.match(p.ledger("check"), /in step/);
  assert.doesNotMatch(p.ledger("summary"), /Pull request files over/);
  assert.equal(p.wf("doc:check").said.includes("ENOENT"), false, "the files are gone before git is told");
  p.commit();
  assert.equal(p.check().code, 0, p.check().said);
  assert.doesNotMatch(p.ledger("prune"), /Folded/, "once is enough");
});

test("a later prune folds a file that landed late into its week's, whose earlier runs stay named, and the gate and the scan know them", () => {
  const p = project(two());
  p.ledger("prune");
  p.commit();
  p.commit({ [`${R}/${monday}-late.md`]: file("late", { last: `${p.first} on ${monday}, diff.`, deep: `${p.first} on ${monday}.`, at: `${monday}T06:00:00Z`, findings: section("SEC-004") }) });
  assert.match(p.ledger("prune"), /Folded 1 pull request file into/);
  assert.deepEqual(p.names(), [WEEK]);
  assert.deepEqual(runCommits(p.read(WEEK), "Last reviewed"), ["bbbbbb2", "aaaaaa1", p.first]);
  assert.deepEqual(runCommits(p.read(WEEK), "Deep reviewed"), ["aaaaaa1", p.first]);
  assert.equal(runCovers([p.read(WEEK)], p.first, "deep").covers, true);
  p.commit();
  // Only the oldest run's commit is in this clone.
  assert.equal(runStart(p.root, merge(config, { review: { gates: { pr: "off" } } }), { light: true }).from.startsWith(p.first), true);
  assert.equal(runStart(p.root, config, { light: false }).from.startsWith(p.first), true);
});

test("a week's only file, a branch's own, one of this week, and one with words no ledger file has are left as they are", () => {
  const lone = daysBefore(monday, 7);
  const p = project({ [`${lone}-lone.md`]: file("lone", { last: `aaaaaaa on ${lone}, diff.` }), ...two(), [`${monday}-odd.md`]: file("odd", { last: `eeeeeee on ${monday}, diff.` }).replace("## Light runs", "A person's own note.\n\n## Light runs") });
  p.git("switch", "-q", "-c", "mine");
  p.commit({ [`${R}/${monday}-mine.md`]: file("mine", { last: `fffffff on ${monday}, diff.` }) });
  const said = p.ledger("prune");
  assert.match(said, /Folded 2 pull request files into/);
  assert.match(said, new RegExp(`Left .*${monday}-odd\\.md as it is, not folded: "A person's own note\\." is in no finding, and would be lost`));
  assert.deepEqual(p.names(), [`${lone}-lone.md`, `${monday}-mine.md`, `${monday}-odd.md`, WEEK].sort());
  assert.equal(ownFiles(p.root, config)(`${R}/${WEEK}`), false, "a week's file is no branch's own");
});

test("what closed is filed first, a deferral no run has covered is counted still, and one a run has is not", () => {
  const p = project({
    [`${monday}-one.md`]: file("one", { deferred: `2 times, last at aaaaaaa on ${monday}.`, findings: section("SEC-001", { status: "rejected", more: `| Closed | ${monday} |\n` }) }),
    [`${tuesday}-two.md`]: file("two", { last: `bbbbbbb on ${tuesday}, diff.`, deferred: `1 times, last at bbbbbbb on ${tuesday}.` }),
    [`${tuesday}-three.md`]: file("three", { deferred: `2 times, last at ccccccc on ${tuesday}.` }),
  });
  const before = wholeState(p.files()).deferred;
  assert.equal(before, 3);
  p.ledger("prune");
  assert.match(p.read(WEEK), new RegExp(`Deferred: 3 times, last at ccccccc on ${tuesday}\\.`));
  assert.match(p.read(WEEK), /## Findings\n\nNone\.\n\n## About this file/);
  assert.equal(wholeState(p.files()).deferred, before);
  assert.match(readFileSync(join(p.root, "docs/log/review/closed.md"), "utf8"), /\[SEC-001\]/);
});

test("two findings with one ID stop the prune before a file is folded, and a wrong number of days is refused", () => {
  const files = two();
  files[`${tuesday}-two.md`] = files[`${tuesday}-two.md`].replaceAll("SEC-002", "SEC-001");
  const p = project(files);
  const refused = p.wf("ledger", "prune");
  assert.notEqual(refused.status, 0);
  assert.match(refused.said, /SEC-001: two findings have this ID/);
  assert.equal(p.names().length, 2);
  assert.notEqual(p.wf("ledger", "prune", "--after", "soon").status, 0);
});

test("a branch that changed a finding in a file the base folded settles it with wf ledger own, and one that did not merges clean", () => {
  const p = project(two());
  for (const name of ["changes", "leaves"]) {
    p.git("switch", "-q", "-c", name, "main");
    p.commit({ [`src/${name}.js`]: "1\n" });
    if (name === "changes") p.ledger("set", "SEC-001", "--status", "deferred", "--decision", "Defer, by this branch.");
    p.ledger("state", "--last", `${p.git("rev-parse", "--short", "HEAD")} on ${TODAY}, diff.`);
    p.commit({}, "its run");
  }
  p.git("switch", "-q", "main");
  p.ledger("prune");
  p.commit({}, "folded");
  p.git("switch", "-q", "leaves");
  // Not merged in yet: the files the base folded are no one's here.
  assert.deepEqual(p.files().filter((each) => ownFiles(p.root, config)(each.path)).map((each) => each.path), [`${R}/${TODAY}-leaves.md`]);
  const body = reviewComment(config, (path) => (existsSync(join(p.root, path)) ? readFileSync(join(p.root, path), "utf8") : ""), () => "", pullRequest(p.root, config, p.git("rev-parse", "main"), "acme/app"));
  assert.match(body, /\*\*This pull request:\*\* 0 open from it, 0 fixed, 0 closed by a decision\./);
  p.git("merge", "-q", "--no-edit", "main");
  assert.equal(p.check().code, 0, p.check().said);
  p.git("switch", "-q", "changes");
  p.run("merge", "-q", "--no-commit", "main");
  p.ledger("own");
  p.commit({}, "main, merged in");
  assert.deepEqual(p.names(), [`${TODAY}-changes.md`, WEEK].sort());
  assert.match(p.read(WEEK), /### SEC-001[^#]*\| Status \| deferred \|[^#]*\| Decision \| Defer, by this branch\. \|/);
  assert.match(p.ledger("check"), /in step/);
  assert.equal(p.check().code, 0, p.check().said);
});

test("a branch built on one whose file the base has folded since drops its copy of the file, and names what the base has not", () => {
  const p = project({ [`${tuesday}-two.md`]: two()[`${tuesday}-two.md`] });
  p.git("switch", "-q", "-c", "lower");
  p.commit({ "src/lower.js": "1\n", [`${R}/${monday}-lower.md`]: file("lower", { last: `aaaaaa1 on ${monday}, diff.`, at: `${monday}T08:00:00Z`, findings: section("SEC-005") + section("SEC-006") }) });
  p.git("switch", "-q", "-c", "open-below", "main");
  p.commit({ [`${R}/${monday}-open.md`]: file("open-below", { last: `9999999 on ${monday}, diff.`, findings: section("SEC-008") }) });
  p.git("switch", "-q", "-c", "upper", "lower");
  p.git("merge", "-q", "--no-edit", "open-below");
  p.commit({ "src/upper.js": "1\n" });
  p.ledger("state", "--last", `${p.git("rev-parse", "--short", "HEAD")} on ${TODAY}, diff.`);
  p.commit({}, "its run");
  p.git("switch", "-q", "main");
  p.git("merge", "-q", "--squash", "lower");
  p.commit({}, "lower landed");
  p.ledger("set", "SEC-006", "--status", "verified");
  p.commit({ [`${R}/${monday}-lower.md`]: p.read(`${monday}-lower.md`).replace(/\| Closed \| [\d-]+ \|/, `| Closed | ${monday} |`) });
  p.ledger("prune");
  p.commit({}, "folded, and SEC-006 dropped");
  p.git("switch", "-q", "upper");
  const says = p.check();
  assert.equal(says.code, 1);
  assert.match(says.said, /SEC-005 is in .*, since the base has folded/);
  assert.equal(p.run("merge", "-q", "--no-commit", "--no-ff", "main").status, 0, "git sees nothing to settle");
  const own = p.wf("ledger", "own");
  assert.equal(own.status, 1, own.said);
  assert.match(own.said, /SEC-006: "About SEC-006", accepted here, is not on the base, which dropped it or gave it another ID/);
  p.commit({}, "main, merged in");
  assert.deepEqual(p.names(), [`${TODAY}-upper.md`, `${monday}-open.md`, WEEK].sort(), "the branch below that has not landed keeps its file");
  assert.equal(p.check().code, 0, p.check().said);
  // Merged with nothing said of it: own takes the file out after the merge too.
  p.git("reset", "-q", "--hard", "HEAD~1");
  p.git("merge", "-q", "--no-edit", "main");
  assert.match(p.check().said, /FAIL SEC-005 is in .*, since the base has folded the file of a branch this one was built on: merge the base in, run npx wf ledger own/);
  p.commit({ "src/upper.js": "2\n" }, "more, so the merge is not the head");
  assert.match(p.wf("ledger", "own").said, new RegExp(`^(?=[^]*SEC-006: "About SEC-006")[^]*Took out .*${monday}-lower\\.md, which the base has folded`));
  p.commit({}, "its copy, gone");
  assert.doesNotMatch(p.check().said, /SEC-/);
  assert.match(p.wf("ledger", "own").said, /no merge is under way/);
});

test("the plan goes by the last run or deferral, then the day in the name, and leaves a file with neither", () => {
  const files = [
    { path: `${R}/${monday}-a.md`, text: file("a", { deferred: `1 times, last at aaaaaaa on ${daysBefore(TODAY, 3)}.` }) },
    { path: `${R}/${monday}-b.md`, text: file("b") },
    { path: `${R}/${tuesday}-c.md`, text: file("c") },
    { path: `${R}/d.md`, text: file("d") },
    { path: `${R}/2026-99-99-e.md`, text: file("e") },
    { path: "docs/log/review/findings.md", text: file("shared", { last: `aaaaaaa on ${monday}, full.` }) },
  ];
  assert.deepEqual(foldPlan(files, config, { today: TODAY, after: 7 }).weeks, { [WEEK]: [`${monday}-b.md`, `${tuesday}-c.md`] });
  assert.deepEqual(foldPlan(files, config, { today: TODAY, after: 7, own: (path) => path.endsWith("-c.md") }).weeks, {});
});

test("wf ledger own takes out no file by a commit it shares with the base: a branch below still open, and one renamed, keep theirs", () => {
  const p = project(two());
  const at = p.git("rev-parse", "--short", "HEAD");
  const uncommitted = (branch, id) => file(branch, { last: `${at} on ${monday}, diff, plus uncommitted changes.`, deep: `${at} on ${monday}.`, lines: `Light runs covered: \`base000..bbbbbb2\`\n`, findings: section(id) });
  p.git("switch", "-q", "-c", "lower");
  p.commit({ [`${R}/${monday}-lower.md`]: uncommitted("lower", "SEC-011") });
  p.git("switch", "-q", "-c", "upper");
  p.ledger("set", "SEC-001", "--status", "deferred");
  p.commit({}, "a verdict");
  p.git("switch", "-q", "main");
  p.commit({ [`${R}/${monday}-other.md`]: uncommitted("other", "SEC-012") });
  p.ledger("prune");
  p.commit({}, "folded");
  p.git("switch", "-q", "upper");
  p.git("branch", "-m", "renamed");
  p.run("merge", "-q", "--no-commit", "main");
  assert.doesNotMatch(p.ledger("own"), /SEC-011/);
  assert.match(p.read(`${monday}-lower.md`), /### SEC-011/);
  assert.match(p.read(WEEK), /### SEC-001[^#]*\| Status \| deferred/);
});

test("a branch below that ran again before it landed is known by its file's name, not its runs", () => {
  const p = project(two());
  p.git("switch", "-q", "-c", "lower");
  p.commit({ [`${R}/${monday}-lower.md`]: file("lower", { last: `aaaaaaa on ${monday}, full.`, deep: `aaaaaaa on ${monday}.`, findings: section("SEC-011") }) });
  p.git("switch", "-q", "-c", "upper");
  p.commit({ "src/upper.js": "1\n" });
  p.git("switch", "-q", "main");
  p.commit({ [`${R}/${monday}-lower.md`]: file("lower", { last: `bbbbbbb on ${monday}, full.`, deep: `bbbbbbb on ${monday}.`, findings: section("SEC-011") }) });
  p.ledger("prune");
  p.commit({}, "folded");
  p.git("switch", "-q", "upper");
  p.git("merge", "-q", "--no-commit", "--no-ff", "main");
  p.ledger("own");
  assert.deepEqual(p.names(), [WEEK]);
  assert.match(p.ledger("check"), /in step/);
});

test("a branch that went on in its file after its first work landed and was folded keeps what it added, by a squash or a fast-forward", () => {
  for (const squash of [true, false]) {
    const p = project(two());
    p.git("switch", "-q", "-c", "goes-on");
    const mine = `${R}/${monday}-goes-on.md`;
    p.commit({ [mine]: file("goes-on", { last: `aaaaaaa on ${monday}, diff.`, findings: section("SEC-011") }) });
    p.git("switch", "-q", "main");
    if (squash) {
      p.git("merge", "-q", "--squash", "goes-on");
      p.commit({}, "landed by a squash");
    } else p.git("merge", "-q", "--ff-only", "goes-on");
    p.git("switch", "-q", "goes-on");
    p.commit({ [mine]: file("goes-on", { last: `ccccccc on ${TODAY}, diff.`, at: `${TODAY}T09:00:00Z`, findings: section("SEC-013") + section("SEC-011") }) });
    p.git("switch", "-q", "main");
    p.ledger("prune");
    p.commit({}, "folded");
    p.git("switch", "-q", "goes-on");
    p.run("merge", "-q", "--no-commit", "--no-ff", "main");
    p.ledger("own");
    // After a fast-forward the first file is the base's, so the rest goes in a new one.
    const kept = squash ? `${monday}-goes-on.md` : `${TODAY}-goes-on.md`;
    assert.deepEqual(p.names(), [kept, WEEK].sort());
    assert.match(p.read(kept), /Last reviewed: ccccccc[^]*### SEC-013/);
    assert.doesNotMatch(p.read(kept), /### SEC-011/);
    assert.match(p.ledger("check"), /in step/);
  }
});

test("every light run is kept, two on one range too, and an old copy of a file folded before adds none twice", () => {
  const light = (day) => `| \`base000..aaaaaa1\` and uncommitted | ${day} | diff |\n`;
  const with2 = file("one", { last: `aaaaaa1 on ${monday}, diff.`, light: ["x"] }).replace(/^\| `x`.*\n/m, light(monday) + light(tuesday));
  const p = project({ ...two(), [`${monday}-one.md`]: with2 });
  const waiting = wholeState(p.files()).lightRuns;
  assert.equal(waiting, 3);
  p.ledger("prune");
  assert.equal(wholeState(p.files()).lightRuns, waiting);
  p.commit({ [`${R}/${monday}-one.md`]: with2 }, "a branch built on one brings its copy back");
  p.ledger("prune");
  assert.equal(wholeState(p.files()).lightRuns, waiting);
  assert.deepEqual(p.names(), [WEEK]);
});

test("--after is read in either form, and the summary counts only what a prune would fold", () => {
  const p = project(two());
  assert.doesNotMatch(p.ledger("prune", "--after=60"), /Folded/);
  assert.doesNotMatch(p.ledger("prune", "--after", "60"), /Folded/);
  assert.notEqual(p.wf("ledger", "prune", "--aft", "60").status, 0);
  p.commit({ [`${R}/${monday}-one.md`]: two()[`${monday}-one.md`].replace("## Light runs\n\n", "").replace(/^\|.*(?:Range|---|base000).*\n/gm, "") });
  assert.match(p.ledger("prune"), new RegExp(`Left .*${monday}-one\\.md as it is, not folded: a heading is missing\\.`));
  assert.equal(p.names().length, 2);
  assert.doesNotMatch(p.ledger("summary"), /Pull request files over/);
});

test("a ledger git ignores folds too, but for this branch's own file", () => {
  const p = project();
  p.git("rm", "-r", "-q", "--cached", "docs/log/review");
  p.commit({ ".gitignore": ".cache/\ndocs/log/review/\n" });
  p.git("switch", "-q", "-c", "mine");
  for (const [name, text] of Object.entries({ ...two(), [`${monday}-mine.md`]: file("mine", { last: `fffffff on ${monday}, diff.` }) })) {
    mkdirSync(join(p.root, R), { recursive: true });
    writeFileSync(join(p.root, R, name), text);
  }
  assert.match(p.ledger("prune"), /Folded 2 pull request files/);
  assert.deepEqual(p.names(), [`${monday}-mine.md`, WEEK].sort());
});

test("the newest deep run is the one of the latest day, though an older one is in a file with a later light run", () => {
  const week = file("x", { last: `aaaaaaa on ${daysBefore(monday, -4)}, diff.`, deep: `bbbbbbb on ${monday}.`, at: `${daysBefore(monday, -4)}T08:00:00Z` });
  const late = file("late", { last: `ccccccc on ${tuesday}, full.`, deep: `ccccccc on ${tuesday}.`, at: `${tuesday}T08:00:00Z` });
  const state = wholeState([{ path: `${R}/${WEEK}`, text: week }, { path: `${R}/${tuesday}-late.md`, text: late }]);
  assert.deepEqual([state.last.commit, state.deep.commit], ["aaaaaaa", "ccccccc"]);
});

test("a verdict git carries into the closed files, as if the folded file were renamed there, fails the gate, and own puts it right", () => {
  const closed = section("SEC-021", { status: "rejected", more: `| Closed | ${monday} |\n` }).replace("E \\|", `${"A long line of evidence that makes most of the file.\\| ".repeat(12)}`);
  const p = project({ ...two(), [`${monday}-filed.md`]: file("filed", { last: `eeeeeee on ${monday}, diff.`, findings: closed }) });
  p.git("switch", "-q", "-c", "verdict");
  p.ledger("set", "SEC-021", "--status", "accepted", "--decision", "Accept after all.");
  p.commit({}, "a verdict");
  p.git("switch", "-q", "main");
  p.ledger("prune");
  p.commit({}, "filed and folded");
  p.git("switch", "-q", "verdict");
  assert.match(p.check().said, /^FAIL SEC-021 would be rejected in the closed files' summary and accepted in its details, since git carried this branch's change there/);
  p.git("merge", "-q", "--no-edit", "main");
  assert.equal(p.check().code, 1);
  assert.match(p.ledger("own"), /git add [^\n]*, and commit them\./);
  p.commit({}, "settled");
  assert.equal(p.check().code, 0, p.check().said);
  assert.match(p.ledger("check"), /in step/);
  assert.equal(findingsOf(p.files(), null).find((each) => each.id === "SEC-021").status, "accepted");
  assert.match(readFileSync(join(p.root, "docs/log/review/closed.md"), "utf8"), /SEC-021[^\n]*\| rejected \|/);
});

test("own on a prune's branch the base has moved on from says to prune again, and on the base's own merge commit it does nothing", () => {
  const p = project(two());
  p.git("switch", "-q", "-c", "prune");
  p.ledger("prune");
  p.commit({}, "folded");
  p.git("switch", "-q", "-c", "work", "main");
  p.ledger("set", "SEC-001", "--status", "deferred");
  p.commit({}, "a verdict");
  p.git("switch", "-q", "main");
  p.git("merge", "-q", "--no-ff", "--no-edit", "work");
  assert.match(p.wf("ledger", "own").said, /FAIL no merge is under way/);
  p.git("switch", "-q", "prune");
  p.run("merge", "-q", "--no-commit", "main");
  const said = p.wf("ledger", "own");
  assert.equal(said.status, 1);
  assert.match(said.said, new RegExp(`FAIL this branch's prune folded .*${monday}-one\\.md, which the base has changed since, so nothing is written: undo the merge`));
});

test("a branch whose findings landed by one built on it, and were filed since, gives them up with own, and keeps a filed one's copy", () => {
  const p = project({ ...two(), [`${monday}-filed.md`]: file("filed", { last: `eeeeeee on ${monday}, diff.`, findings: section("SEC-030", { status: "rejected", more: `| Closed | ${monday} |\n` }) }) });
  p.ledger("prune");
  p.commit({}, "filed");
  p.git("switch", "-q", "-c", "lower");
  const mine = `${R}/${monday}-lower.md`;
  p.commit({ [mine]: file("lower", { last: `aaaaaaa on ${monday}, diff.`, findings: section("SEC-031") }) });
  p.ledger("set", "SEC-030", "--status", "accepted");
  p.commit({}, "a filed one is back");
  p.git("switch", "-q", "main");
  p.commit({ [mine]: file("lower", { last: `aaaaaaa on ${monday}, diff.`, findings: section("SEC-031", { status: "rejected", more: `| Closed | ${monday} |\n` }) }) }, "landed by the branch above");
  p.ledger("prune");
  p.commit({}, "filed and folded");
  p.git("switch", "-q", "lower");
  p.git("merge", "-q", "--no-edit", "main");
  const said = p.wf("ledger", "own");
  assert.match(said.said, /SEC-031: Status is "rejected" on the base and "accepted" here/);
  assert.doesNotMatch(said.said, /SEC-030/);
  p.commit({}, "settled");
  assert.match(p.ledger("check"), /in step/);
  assert.match(p.read(`${monday}-lower.md`), /### SEC-030/);
  assert.doesNotMatch(p.read(`${monday}-lower.md`), /### SEC-031/);
});

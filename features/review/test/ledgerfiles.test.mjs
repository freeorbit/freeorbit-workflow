import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync as readRaw, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { KIT } from "../../../test/fixtures/kit.mjs";
import { merge, valueProblems } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { idClashes } from "../../docs/lib/ids/clash.mjs";
import { inGateOrder, ledgerFiles, ledgerFilesAt, ownFile, ownFiles, slugOf } from "../lib/ledgerfiles.mjs";
import { reviewCoversHead, reviewIgnored, runCovers, runReviewCheck } from "../lib/gate.mjs";
import { reviewComment, pullRequest } from "../lib/comment.mjs";

const LEDGER = "docs/log/review/findings.md";
const CLOSED = "docs/log/review/closed.md";
const REVIEWS = "docs/log/review/reviews";
const CONFIG = { project: "P", areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], review: { gates: { pr: "light" } }, logs: { ledgerKeep: "archive" }, ids: { shared: false } };
const config = merge(DEFAULTS, CONFIG);
/** A file's text with \n line ends: git checks files out with \r\n on Windows, where core.autocrlf is on. */
const readFileSync = (file, encoding) => readRaw(file, encoding).replaceAll("\r\n", "\n");
const finding = (prefix, title, where = "src/a.js:1") => ({ prefix, title, severity: "Low", confidence: "High", rule: "CS-MOD", where: `\`${where}\``, evidence: "E.", why: "W.", suggestion: "S." });

/** A project on main with the review gate on and three open findings in the shared ledger; `old`, as a kit before v2.36.0 left it; `asWritten`, with git changing no line end, whatever the computer sets. */
function project({ old = false, asWritten = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-ledger-files-"));
  const run = (args, options = {}) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8", ...options });
  const git = (...args) => {
    const done = run(args);
    assert.equal(done.status, 0, `git ${args.join(" ")}: ${done.stdout}${done.stderr}`);
    return done.stdout.trim();
  };
  const put = (files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
  };
  const commit = (files, message) => {
    put(files);
    git("add", "-A");
    git("commit", "-q", "-m", message);
    return git("rev-parse", "--short", "HEAD");
  };
  /** wf's result, its output with \n line ends, since Python prints \r\n on Windows. */
  const wf = (...args) => {
    const done = spawnSync(process.execPath, [join(KIT, "bin/wf.mjs"), ...args], { cwd: root, encoding: "utf8" });
    return { ...done, stdout: done.stdout.replaceAll("\r\n", "\n"), stderr: done.stderr.replaceAll("\r\n", "\n") };
  };
  const ledger = (...args) => {
    const done = wf("ledger", ...args);
    assert.equal(done.status, 0, `wf ledger ${args.join(" ")}: ${done.stdout}${done.stderr}`);
    return done.stdout;
  };
  const add = (...findings) => {
    writeFileSync(join(root, ".git/new.json"), JSON.stringify(findings));
    return ledger("add", ".git/new.json").trim().split("\n");
  };
  /** A light run at HEAD, recorded and committed, as the skill does. */
  const review = () => {
    const at = git("rev-parse", "--short", "HEAD");
    ledger("state", "--last", `${at} on 2026-12-30, diff.`, "--light", `| \`base..${at}\` | 2026-12-30 | diff |`, "--run", `light at ${at} on 2026-12-30: security on sonnet; verify off.`);
    commit({}, "the review");
    return at;
  };
  git("init", "-q", "-b", "main");
  if (asWritten) git("config", "core.autocrlf", "false");
  const rows = ["SEC-001", "MOD-001", "ERR-001"];
  const head = "| ID | Severity | Status | Title | Where |\n| --- | --- | --- | --- | --- |\n";
  const block = (id) => `### ${id}\n\n**Old ${id}**\n\n| Field | Value |\n| --- | --- |\n| Status | accepted |\n| Severity | Low |\n| Found | 2026-12-01 |\n| Evidence | E. |\n| Decision |  |\n\n`;
  const first = commit({ "src/a.js": "1\n", ".gitignore": ".cache/\n", ".workflow/config.json": JSON.stringify(CONFIG) }, "code");
  commit({
    [LEDGER]: `# Review findings\n\nLast reviewed: ${first} on 2026-12-01, full.\nDeep reviewed: ${first} on 2026-12-01.\nDeferred: none.\n\n## Light runs\n\nNone.\n\n## Summary\n\n### Open\n\n${head}${rows.map((id) => `| [${id}](#${id.toLowerCase()}) | Low | accepted | Old ${id} | \`src/a.js:1\` |\n`).join("")}\n### Fixed, waiting for review\n\nNone.\n\n## Open\n\n${rows.map(block).join("")}## Fixed, waiting for review\n\nNone.\n`,
    [CLOSED]: "# Closed review findings\n\nIntro.\n\n## Summary\n\nNone.\n",
  }, "the ledger");
  const migrate = () => {
    assert.match(ledger("migrate"), /has its findings as sections alone now[^]*Next: npx wf docs sync/);
    return commit({}, "the ledger, its tables gone");
  };
  if (!old) migrate();
  /** The files git leaves in conflict merging two commits, by the merge GitHub makes, which reads no merge driver. */
  const conflicts = (ours, theirs) => run(["merge-tree", "--write-tree", "--name-only", "--no-messages", ours, theirs]).stdout.trim().split("\n").slice(1);
  const check = (base = "main") => {
    const said = [];
    const code = runReviewCheck(root, config, (line) => said.push(line), { base: git("rev-parse", base) });
    return { code, said: said.join("\n") };
  };
  const branch = (name, from = "main") => {
    git("switch", "-q", "-c", name, from);
    return commit({ [`src/${name}.js`]: `${name}\n` }, `${name}'s code`);
  };
  const land = (name) => {
    git("switch", "-q", "main");
    git("merge", "-q", "--squash", name);
    git("commit", "-q", "-m", `${name}, squash-merged`);
  };
  return { root, run, git, put, commit, wf, ledger, add, review, conflicts, check, branch, land, migrate };
}

test("two branches that each run a review, add findings, and close neighbouring ones merge with no conflict, in either order", () => {
  const p = project();
  for (const [name, closes] of [["one", "SEC-001"], ["two", "MOD-001"]]) {
    p.branch(name);
    p.add(finding(name === "one" ? "DEAD" : "PERF", `${name}'s`), finding("CMT", "x"));
    p.ledger("set", closes, "--status", "rejected", "--decision", `Reject, by ${name}, 2026-12-30.`);
    p.review();
    if (name === "one") p.git("branch", "-q", "alone");
  }
  assert.deepEqual([p.conflicts("one", "two"), p.conflicts("two", "one")], [[], []]);
  assert.equal(p.git("diff", "--name-only", "main", "one", "--", "docs").split("\n").length, 2, "the branch's own file, and the shared one for the finding it closed");
  p.git("merge", "-q", "--no-edit", "one");
  const text = readFileSync(join(p.root, LEDGER), "utf8");
  assert.match(text, /### SEC-001[^#]*\| Status \| rejected[^]*### MOD-001[^#]*\| Status \| rejected[^]*### ERR-001[^#]*\| Status \| accepted/, "both land");
  assert.equal(ledgerFiles(p.root, config).length, 3);
});

test("after a clean merge of the base the branch's run covers it still, whatever runs the base's ledger brings, and new code needs another", () => {
  const p = project();
  p.branch("one");
  p.review();
  p.branch("two");
  const run = p.review();
  p.land("one");
  p.git("switch", "-q", "two");
  p.git("merge", "-q", "--no-edit", "main");
  const merged = p.check();
  assert.equal(merged.code, 0, merged.said);
  assert.match(merged.said, new RegExp(`^ok   a review run at ${run} covers`));
  p.commit({ "src/two.js": "more\n" }, "new code after the run");
  const more = p.check();
  assert.equal(more.code, 1);
  assert.match(more.said, new RegExp(`the ledger's Last reviewed is ${run}, and a commit after it changes code`), "the branch's own run is the one named");
  p.review();
  assert.equal(p.check().code, 0);
});

test("one branch's run does not cover another's code merged into it unreviewed, nor a merge that keeps one side", () => {
  const p = project();
  p.branch("one");
  p.branch("two");
  p.review();
  p.git("merge", "-q", "--no-edit", "one");
  assert.equal(p.check().code, 1, "one's code was never reviewed");
  p.git("switch", "-q", "main");
  p.commit({ "src/main.js": "main's\n" }, "main moves on");
  p.git("switch", "-q", "-c", "kept", "two~1");
  p.git("reset", "-q", "--hard", "two");
  p.git("reset", "-q", "--hard", "HEAD~1");
  p.git("merge", "-q", "--no-edit", "-s", "ours", "main");
  assert.match(p.check().said, /a merge after it is not git's own merge of its parents/);
});

test("one ID that two branches gave two findings merges with no conflict, so the check fails it before it lands", () => {
  const p = project();
  p.branch("one");
  assert.deepEqual(p.add(finding("SEC", "One thing")), ["SEC-002"]);
  p.review();
  p.branch("two");
  // By hand, or by a kit that could not reach the shared counter.
  p.add(finding("SEC", "Another thing"));
  const own = join(p.root, REVIEWS, readdirSync(join(p.root, REVIEWS))[0]);
  writeFileSync(own, readFileSync(own, "utf8").replaceAll("SEC-003", "SEC-002"));
  p.review();
  assert.deepEqual(p.conflicts("one", "two"), []);
  assert.equal(p.check().code, 0, "before one lands");
  p.land("one");
  p.git("switch", "-q", "two");
  const clash = p.check();
  assert.equal(clash.code, 1);
  assert.match(clash.said, /^FAIL SEC-002 is a finding in docs\/log\/review\/reviews\/\d{4}-\d\d-\d\d-one\.md and in docs\/log\/review\/reviews\/\d{4}-\d\d-\d\d-two\.md: merged, one ID would name two findings\. Run npx wf id renumber --write on this branch, before the base is merged in/);
  p.git("switch", "-q", "main");
  p.git("merge", "-q", "--squash", "two");
  p.git("commit", "-q", "-m", "two, landed all the same");
  const three = p.branch("three");
  // It is written, though the command says what was wrong before it.
  assert.match(p.wf("ledger", "state", "--last", `${three} on 2026-12-30, diff.`).stderr, /SEC-002: two findings have this ID/);
  p.commit({}, "three's review");
  assert.equal(p.check().code, 0, "one the base already has holds up no other branch");
  assert.match(p.wf("ledger", "check").stdout, /SEC-002: two findings have this ID, in [^ ]+-one\.md and [^ ]+-two\.md/);
  assert.match(p.wf("ledger", "summary").stdout, /One ID, two findings: SEC-002\. Give one of each a new ID\./);
});

test("wf id --clashes reads each branch's own file", () => {
  const p = project();
  const hub = `${p.root}-origin.git`;
  p.git("init", "-q", "--bare", hub);
  p.git("remote", "add", "origin", hub);
  p.git("push", "-q", "origin", "main");
  p.branch("one");
  p.add(finding("SEC", "One thing that is wrong in the code"));
  p.review();
  p.git("push", "-q", "origin", "one");
  p.git("fetch", "-q", "origin");
  p.branch("two");
  p.add(finding("SEC", "Another thing that is wrong in it"));
  const own = readdirSync(join(p.root, REVIEWS))[0];
  assert.match(readFileSync(join(p.root, REVIEWS, own), "utf8"), /### SEC-003/, "past the number in sight on one's branch");
  p.put({ [`${REVIEWS}/${own}`]: readFileSync(join(p.root, REVIEWS, own), "utf8").replaceAll("003", "002") });
  assert.deepEqual(idClashes(p.root, config, { fetch: false }).clashes, [{ id: "SEC-002", refs: ["origin/one"] }]);
});

test("a branch keeps one file, one used again once its work landed takes a new name, and the base branch has one a week", () => {
  const p = project();
  const at = (day) => ownFile(p.root, config, day);
  assert.deepEqual(at("2026-12-30"), { path: `${REVIEWS}/2026-W53.md`, branch: "main" });
  assert.equal(at("2027-01-04").path, `${REVIEWS}/2027-W01.md`);
  p.git("switch", "-q", "-c", "app/Ünï `x`|y".replace(/[ `|]/g, "_"));
  assert.match(at("2026-12-30").path, /^docs\/log\/review\/reviews\/2026-12-30-[a-z0-9-]+\.md$/);
  p.branch("app-one");
  p.review();
  const [first] = readdirSync(join(p.root, REVIEWS));
  assert.equal(at("2027-02-01").path, `${REVIEWS}/${first}`, "days later, the same file");
  assert.equal(ownFiles(p.root, config)(`${REVIEWS}/${first}`), true);
  p.git("switch", "-q", "-c", "stacked");
  assert.equal(at("2026-12-31").path, `${REVIEWS}/2026-12-31-stacked.md`, "a branch built on it has its own");
  p.land("app-one");
  p.git("branch", "-q", "-D", "app-one");
  p.git("switch", "-q", "-c", "app-one");
  const again = at(first.slice(0, 10)).path;
  assert.equal(again, `${REVIEWS}/${first.replace(".md", "-2.md")}`, "the landed file is the base's");
  assert.equal(ownFiles(p.root, config)(`${REVIEWS}/${first}`), false);
  p.git("switch", "-q", "--detach");
  assert.match(at("2026-12-30").path, /2026-12-30-detached-[0-9a-f]+\.md$/);
  p.add(finding("SEC", "Found with no branch"));
  const loose = at("2026-12-30").path;
  p.commit({ "src/x.js": "x\n" }, "a commit with no branch");
  assert.equal(at("2027-01-02").path, loose, "one file still, though HEAD moved");
});

test("the ledger's files read the same at a commit as on disk, whatever they hold, and only plain files named as the kit names them", () => {
  const p = project();
  p.branch("one");
  p.add(finding("SEC", "Ünïcode ✓ in a title"));
  p.review();
  p.put({ [`${REVIEWS}/odd name.md`]: "### SEC-900\n", [`${REVIEWS}/deep/er.md`]: "x\n", [`${REVIEWS}/notes.txt`]: "x\n" });
  p.commit({}, "files that are none of the ledger's");
  const disk = ledgerFiles(p.root, config);
  assert.equal(disk.length, 2);
  assert.deepEqual(ledgerFilesAt(p.root, "HEAD", config), disk);
  assert.equal(ledgerFilesAt(p.root, "nope", config), null);
  assert.deepEqual(inGateOrder([...disk].reverse(), config, () => false).map((file) => file.path)[0], LEDGER);
  assert.deepEqual(ledgerFiles(join(p.root, "gone"), config), []);
});

test("a project that keeps its ledger out of git is not given a file git would take", () => {
  const p = project();
  p.git("rm", "-q", "--cached", LEDGER, CLOSED);
  p.commit({ ".gitignore": `.cache/\n${LEDGER}\n${CLOSED}\n` }, "a public repository's findings, out of git");
  p.git("switch", "-q", "-c", "one");
  writeFileSync(join(p.root, ".git/new.json"), JSON.stringify([finding("SEC", "Secret")]));
  const refused = p.wf("ledger", "add", ".git/new.json");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /git ignores docs\/log\/review\/findings\.md, so this project keeps its findings out of git, but it would take docs\/log\/review\/reviews\/[^ ]+\.md: add docs\/log\/review\/reviews\/ to \.gitignore/);
  assert.equal(existsSync(join(p.root, REVIEWS)), false);
  p.put({ ".gitignore": ".cache/\ndocs/log/review/\n" });
  assert.deepEqual(p.add(finding("SEC", "Secret")), ["SEC-002"]);
  assert.equal(p.git("status", "--porcelain"), "M .gitignore");
});

test("logs.ledgerReviews is a folder of its own inside the project", () => {
  const of = (ledgerReviews) => valueProblems(merge(DEFAULTS, { logs: { ledgerReviews } })).filter((each) => each.startsWith("logs.ledgerReviews")).length;
  assert.deepEqual(["docs/reviews", "docs/log/review/reviews"].map(of), [0, 0]);
  assert.deepEqual(["", "../out", "/abs", "docs/log/review", "docs/log/review/closed", "docs/reviews/", "./docs/reviews", "docs//reviews"].map(of), [1, 1, 1, 1, 1, 1, 1, 1]);
});

/** The project with two branches as a kit before v2.36.0 left them: each wrote its run and a finding at the top of the shared ledger, and closed another. */
function oldBranches({ ends = "\n" } = {}) {
  const p = project({ old: true, asWritten: ends !== "\n" });
  const write = (name, id, closes) => {
    const at = p.branch(name);
    const text = readFileSync(join(p.root, LEDGER), "utf8");
    const block = text.match(/### SEC-001[^]*?(?=### )/)[0].replace("**Old SEC-001**", `**${name}'s**`).replaceAll("SEC-001", id);
    const closed = text.match(new RegExp(`### ${closes}[^]*?(?=^## |^### )`, "m"))[0];
    const files = {
      [LEDGER]: text
        .replace(/^Last reviewed: .*$/m, `Last reviewed: ${at} on 2026-12-29, diff.`)
        .replace("## Light runs\n\nNone.", `## Light runs\n\n| Range | Date | Mode |\n| --- | --- | --- |\n| \`base..${at}\` | 2026-12-29 | diff |`)
        .replace(new RegExp(`^\\| \\[${closes}\\].*\\n`, "m"), "")
        .replace(closed, "")
        .replace("| [", `| [${id}](#${id.toLowerCase()}) | Low | accepted | ${name}'s | \`src/${name}.js:1\` |\n| [`)
        .replace("\n## Open\n\n", `\n## Open\n\n${block}`),
      [CLOSED]: `# Closed review findings\n\nIntro.\n\n## Summary\n\n| ID | Severity | Status | Title | Where |\n| --- | --- | --- | --- | --- |\n| [${closes}](closed/2026-W53.md#${closes.toLowerCase()}) | Low | rejected | Old ${closes} | \`src/a.js:1\` |\n`,
      "docs/log/review/closed/2026-W53.md": `# Closed review findings, 2026-W53\n\nIntro.\n\n## Details\n\n${closed.replace("| accepted |", "| rejected |").replace("| Evidence", "| Closed | 2026-12-29 |\n| Evidence")}`,
    };
    p.commit(Object.fromEntries(Object.entries(files).map(([file, words]) => [file, words.replaceAll("\n", ends)])), `${name}'s review, the old way`);
    return at;
  };
  const one = write("one", "SEC-010", "MOD-001");
  const two = write("two", "SEC-011", "ERR-001");
  return { ...p, one, two };
}

/** Merge main into `name` with the ledger's conflicts settled by wf ledger own. */
function own(p, name) {
  p.git("switch", "-q", name);
  assert.notEqual(p.run(["merge", "-q", "--no-edit", "main"]).status, 0, "main took the tables out, so the ledger conflicts once more");
  const moved = p.wf("ledger", "own");
  assert.equal(moved.status, 0, moved.stdout + moved.stderr);
  assert.match(moved.stdout, /with what this branch changed in it\.\nNext: git add docs\/log\/review\/findings\.md .*docs\/log\/review\/reviews, and commit the merge\./);
  p.commit({}, "main, merged in");
  assert.match(p.ledger("check"), /in step/);
}

test("wf ledger own settles the merge of each branch open at the upgrade, whose run covers it still, and none conflicts after", () => {
  const p = oldBranches();
  p.git("switch", "-q", "main");
  p.migrate();
  own(p, "one");
  own(p, "two");
  assert.deepEqual([p.conflicts("one", "two"), p.conflicts("two", "one")], [[], []]);
  p.land("one");
  p.git("switch", "-q", "two");
  p.git("merge", "-q", "--no-edit", "main");
  const mine = readFileSync(join(p.root, REVIEWS, readdirSync(join(p.root, REVIEWS)).find((name) => name.endsWith("-two.md"))), "utf8");
  assert.match(mine, new RegExp(`Last reviewed: ${p.two} on 2026-12-29, diff\\.`));
  assert.match(mine, /### SEC-011[^]*\| Where \| `src\/two\.js:1` \|/);
  assert.doesNotMatch(mine, /SEC-010/);
  const shared = readFileSync(join(p.root, LEDGER), "utf8");
  assert.match(shared, /### MOD-001[^#]*\| Status \| rejected[^]*### ERR-001[^#]*\| Status \| rejected/, "each verdict, where the finding stands on main");
  const checked = p.check();
  assert.equal(checked.code, 0, checked.said);
});

test("wf ledger own takes a branch one more old-style merge on, when another landed before main was migrated", () => {
  const p = oldBranches();
  p.land("one");
  p.migrate();
  own(p, "two");
  assert.match(readFileSync(join(p.root, LEDGER), "utf8"), /### SEC-010/, "one's, from main");
  const checked = p.check();
  assert.equal(checked.code, 0, checked.said);
});

test("wf ledger own runs in a merge alone, of a base with its tables gone, and says what to do otherwise", () => {
  const p = oldBranches();
  p.git("switch", "-q", "two");
  assert.match(p.wf("ledger", "own").stdout, /^FAIL no merge is under way\./);
  assert.match(p.wf("ledger", "add", "x.json").stderr, /still has its summary tables, from before v2\.36\.0; run npx wf ledger migrate/, "nothing is added to the old layout");
  p.land("one");
  p.git("switch", "-q", "two");
  p.run(["merge", "-q", "--no-edit", "main"]);
  assert.match(p.wf("ledger", "own").stdout, /^FAIL the ledger being merged in has its summary tables still/);
  p.git("merge", "--abort");
  p.git("switch", "-q", "main");
  p.migrate();
  p.git("switch", "-q", "-c", "clean", "main~1");
  p.commit({ "src/clean.js": "x\n" }, "a branch that ran no review");
  p.git("merge", "-q", "--no-commit", "--no-ff", "main");
  assert.match(p.ledger("own"), /wrote nothing in the ledger/);
});

test("wf ledger own puts the files back when an ID it would move is another finding's by now", () => {
  const p = oldBranches();
  p.git("switch", "-q", "two");
  p.commit({ [LEDGER]: readFileSync(join(p.root, LEDGER), "utf8").replaceAll("SEC-011", "SEC-010").replaceAll("sec-011", "sec-010") }, "the same number as one's");
  p.land("one");
  p.migrate();
  p.git("switch", "-q", "two");
  p.run(["merge", "-q", "--no-edit", "main"]);
  const before = readFileSync(join(p.root, LEDGER), "utf8");
  const refused = p.wf("ledger", "own");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /Nothing written: SEC-010 is another finding on the base now/);
  assert.equal(readFileSync(join(p.root, LEDGER), "utf8"), before, "conflict marks and all");
  execFileSync("git", ["merge", "--abort"], { cwd: p.root });
});

test("only the ledger's own files are left out of a review, not whatever a branch puts in their folders", () => {
  const p = project();
  p.git("switch", "-q", "-c", "one");
  const plain = merge(config, { review: { diffExclude: [] } });
  const ignored = reviewIgnored(plain);
  for (const file of [LEDGER, CLOSED, `${REVIEWS}/2026-W53.md`, `${REVIEWS}/2026-12-30-one.md`, "docs/log/review/closed/2026-W53.md"]) assert.equal(ignored(file), true, file);
  for (const file of [`${REVIEWS}/x.test.mjs`, `${REVIEWS}/package.json`, `${REVIEWS}/deep/x.md`, "docs/log/review/closed/run.sh", "docs/log/review/closed/notes.md"]) assert.equal(ignored(file), false, file);
  assert.equal(reviewIgnored(config)(`${REVIEWS}/package.json`), false, "a dependency file is code wherever it is");
  p.commit({ [`${REVIEWS}/package.json`]: "{}\n" }, "a dependency file among the reviews");
  assert.equal(p.check().code, 1);
});

test("an ID the base has filed as closed is another finding's too", () => {
  const p = project();
  p.git("switch", "-q", "-c", "one");
  p.add(finding("SEC", "The branch's own"));
  p.review();
  p.git("switch", "-q", "main");
  p.commit({ [CLOSED]: "# Closed review findings\n\nIntro.\n\n## Summary\n\n| ID | Severity | Status | Title | Where |\n| --- | --- | --- | --- | --- |\n| [SEC-002](closed/2026-W52.md#sec-002) | Low | rejected | Another | `src/a.js:1` |\n" }, "another SEC-002, filed");
  p.git("switch", "-q", "one");
  assert.match(p.check().said, /^FAIL SEC-002 is a finding in docs\/log\/review\/reviews\/[^ ]+-one\.md and in docs\/log\/review\/closed\.md/);
});

test("no two branches' names make one file's name", () => {
  const names = ["app/sign-in", "app-sign/in", "app--sign-in", "App/sign-in", "app/sign_in", `feature/${"a-very-long-name-".repeat(5)}one`, `feature/${"a-very-long-name-".repeat(5)}two`, "ünï", "日本"];
  const slugs = names.map(slugOf);
  assert.equal(new Set(slugs).size, names.length, slugs.join(" "));
  assert.equal(slugs[0], "app--sign-in");
  for (const slug of slugs) assert.match(slug, /^[a-z0-9-]{1,60}$/);
});

test("wf ledger own settles a branch built on another that landed by a squash, and names a verdict the base does not have", () => {
  const p = project();
  p.branch("below");
  const [id] = p.add(finding("SEC", "Raised below"));
  p.review();
  p.branch("above", "below");
  p.ledger("set", id, "--status", "accepted", "--decision", "Accept, 2026-12-30.");
  p.review();
  p.land("below");
  p.git("switch", "-q", "above");
  assert.notEqual(p.run(["merge", "-q", "--no-edit", "main"]).status, 0, "git sees one new file on each side");
  const marked = p.wf("ledger", "check");
  assert.equal(marked.status, 1);
  assert.match(marked.stderr, /-below\.md has git's conflict marks/);
  const moved = p.wf("ledger", "own");
  assert.equal(moved.status, 1);
  assert.match(moved.stderr, new RegExp(`${id}: Status is "proposed" on the base and "accepted" here; the base's is kept\\. Settle it with npx wf ledger set ${id}\\.\\n${id}: Decision is "" on the base and "Accept, 2026-12-30\\." here`));
  p.ledger("set", id, "--status", "accepted", "--decision", "Accept, 2026-12-30.");
  p.commit({}, "main, merged in");
  assert.match(p.ledger("check"), /in step/);
  assert.equal(p.check().code, 0, p.check().said);
  assert.equal(p.git("diff", "--name-only", "main", "HEAD", "--", REVIEWS).split("\n").length, 2, "the branch's own file, and the finding it decided");
});

test("a closed finding two branches each brought back is one finding, not an ID to renumber", () => {
  const p = project();
  p.git("switch", "-q", "main");
  p.ledger("set", "SEC-001", "--status", "rejected");
  p.put({ [LEDGER]: readFileSync(join(p.root, LEDGER), "utf8").replace(/\| Closed \| [\d-]+ \|/, "| Closed | 2026-01-05 |") });
  p.ledger("prune");
  p.commit({}, "SEC-001, filed");
  for (const name of ["one", "two"]) {
    p.branch(name);
    p.ledger("set", "SEC-001", "--status", "accepted");
    p.review();
  }
  assert.equal(p.check().code, 0);
  p.land("one");
  p.git("switch", "-q", "two");
  assert.match(p.check().said, /^FAIL SEC-001 is one finding in [^ ]+-one\.md and in [^ ]+-two\.md: merge the base in, run npx wf ledger uncopy SEC-001, make this branch's change/);
  p.git("merge", "-q", "--no-edit", "main");
  assert.match(p.ledger("uncopy", "SEC-001"), /Took SEC-001 out of .*-two\.md\. It said: Status: accepted/);
  p.commit({}, "its copy, gone");
  assert.equal(p.check().code, 0, p.check().said);
});

test("a gate asks git about 12 commits at most, the first ones in the ledger's order", () => {
  const texts = Array.from({ length: 20 }, (_, i) => `Last reviewed: ${String(i).padStart(7, "0")} on 2026-12-30, diff.\n`);
  const asked = [];
  assert.deepEqual(runCovers(texts, "fffffff", "light", (commit) => (asked.push(commit), false)), { commit: "0000000", covers: false });
  assert.deepEqual([asked.length, asked.at(-1)], [12, "0000011"]);
  assert.equal(runCovers(texts, "0000019", "light").covers, true, "the head itself needs no asking");
});

test("any two findings that two branches change merge clean: filed ones, one beside another a prune takes out, and the last in a file", () => {
  const p = project();
  p.branch("base");
  p.add(finding("CMT", "First, so last in its file"), finding("CMT", "Second"), finding("CMT", "Third"));
  p.review();
  p.land("base");
  const old = (id) => {
    p.ledger("set", id, "--status", "rejected");
    for (const file of ledgerFiles(p.root, config)) p.put({ [file.path]: file.text.replace(/\| Closed \| 20(?!26-01-05)[\d-]+ \|/, "| Closed | 2026-01-05 |") });
  };
  old("SEC-001");
  old("MOD-001");
  p.ledger("prune");
  p.commit({}, "two findings, filed");
  for (const [name, id] of [["back-one", "SEC-001"], ["back-two", "MOD-001"]]) {
    p.git("switch", "-q", "-c", name, "main");
    p.ledger("set", id, "--status", "accepted", "--decision", "Back, 2026-12-30.");
    p.commit({}, name);
    assert.match(p.ledger("check"), /in step/);
    assert.equal(p.check().code, 0, p.check().said);
  }
  assert.deepEqual([p.conflicts("back-one", "back-two"), p.conflicts("back-two", "back-one")], [[], []], "neighbours in the closed files");
  p.git("switch", "-q", "-c", "decides", "main");
  p.ledger("set", "CMT-002", "--status", "accepted", "--decision", "Accept, 2026-12-30.");
  p.commit({}, "a decision, the last row of its finding");
  p.git("switch", "-q", "-c", "prunes", "main");
  old("CMT-001");
  p.commit({}, "closed a year ago");
  p.ledger("prune");
  p.commit({}, "the last finding of the file, filed");
  assert.deepEqual([p.conflicts("decides", "prunes"), p.conflicts("prunes", "decides")], [[], []]);
  p.git("merge", "-q", "--no-edit", "decides");
  p.git("merge", "-q", "--no-edit", "back-one");
  assert.match(p.ledger("check"), /in step/);
  assert.match(p.ledger("summary"), /4 open, 0 fixed and waiting for the next run, 2 closed by a decision/, "a filed finding's copy counts once, as it is now");
});

test("a run in a file the base has too is the branch's still, however many others landed since, and so is a deferral in the week's file", () => {
  const p = project();
  const many = (from, count) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`${REVIEWS}/2026-12-31-other-${from + i}.md`, `# x\n\nBranch: other-${from + i}\nLast reviewed: ${String(i).padStart(7, "a")} on 2026-12-31, diff.\nDeep reviewed: none.\nDeferred: none.\nRecorded: 2027-01-01T0${i % 10}:00:00Z\n\n## Light runs\n\nNone.\n\n## Findings\n\nNone.\n`]));
  p.branch("long");
  p.review();
  p.git("switch", "-q", "main");
  p.git("merge", "-q", "--no-ff", "--no-edit", "long");
  p.git("switch", "-q", "long");
  p.commit({ "src/long.js": "more\n" }, "more, before the merge was fetched");
  const at = p.git("rev-parse", "--short", "HEAD");
  const [own] = readdirSync(join(p.root, REVIEWS));
  p.commit({ [`${REVIEWS}/${own}`]: readFileSync(join(p.root, REVIEWS, own), "utf8").replace(/^Last reviewed: .*$/m, `Last reviewed: ${at} on 2026-12-30, diff.`) }, "its run, in the same file");
  p.git("switch", "-q", "main");
  p.commit(many(0, 20), "twenty others landed");
  p.git("switch", "-q", "long");
  p.git("merge", "-q", "--no-edit", "main");
  assert.equal(p.check().code, 0, p.check().said);
  p.git("switch", "-q", "main");
  const head = p.commit({ "src/main.js": "x\n" }, "code on main itself");
  p.ledger("defer", "--at", head);
  p.commit({}, "deferred");
  const [week] = readdirSync(join(p.root, REVIEWS)).filter((name) => /^\d{4}-W/.test(name));
  p.put({ [`${REVIEWS}/${week}`]: readFileSync(join(p.root, REVIEWS, week), "utf8").replace(/^Deferred: .*$/m, `Deferred: 1 times, last at ${head} on 2027-01-02.\nRecorded: 2026-12-28T00:00:00Z`) });
  assert.equal(reviewCoversHead(p.root, config).covers, true, "though its last run is older than every other file's");
});

test("wf ledger own moves a branch's run when the merge has no conflict, carries a run in a file it conflicts in, and is safe to run twice", () => {
  const p = project({ old: true });
  for (const name of ["one", "two"]) {
    const at = p.branch(name);
    p.commit({ [LEDGER]: readFileSync(join(p.root, LEDGER), "utf8").replace(/^Last reviewed: .*$/m, `Last reviewed: ${at} on 2026-12-29, diff.`) }, `${name}'s run, which found nothing`);
  }
  p.git("switch", "-q", "main");
  p.migrate();
  for (const name of ["one", "two"]) {
    p.git("switch", "-q", name);
    p.git("merge", "-q", "--no-commit", "--no-ff", "main");
    p.ledger("own");
    p.commit({}, "main, merged in");
    assert.equal(p.check().code, 0, p.check().said);
  }
  assert.deepEqual([p.conflicts("one", "two"), p.conflicts("two", "one")], [[], []]);
  // The branch goes on in its file after its first work landed by a squash, before the base was fetched.
  p.land("one");
  p.git("switch", "-q", "one");
  p.commit({ "src/more.js": "more\n" }, "more");
  const at = p.git("rev-parse", "--short", "HEAD");
  const [own] = readdirSync(join(p.root, REVIEWS));
  p.commit({ [`${REVIEWS}/${own}`]: readFileSync(join(p.root, REVIEWS, own), "utf8").replace(/^Last reviewed: .*$/m, `Last reviewed: ${at} on 2026-12-30, diff.`) }, "its second run");
  p.git("switch", "-q", "main");
  p.commit({ [`${REVIEWS}/${own}`]: readFileSync(join(p.root, REVIEWS, own), "utf8").replace(/^Deferred: none\.$/m, "Deferred: 1 times, last at abc1234 on 2026-12-30.") }, "main's copy moves on");
  p.git("switch", "-q", "one");
  assert.notEqual(p.run(["merge", "-q", "--no-edit", "main"]).status, 0);
  p.ledger("own");
  const files = () => ledgerFiles(p.root, config);
  const once = files();
  assert.ok(once.some((file) => file.text.includes(`Last reviewed: ${at} on 2026-12-30`)), "the run is in the branch's new file");
  p.ledger("own");
  assert.deepEqual(files(), once);
  p.commit({}, "main, merged in again");
  assert.equal(p.check().code, 0, p.check().said);
});

test("wf ledger own writes through no link, not even one to nothing", { skip: process.platform === "win32" && "no symbolic links to make" }, () => {
  const p = oldBranches();
  p.git("switch", "-q", "main");
  p.migrate();
  p.git("switch", "-q", "two");
  const out = join(mkdtempSync(join(tmpdir(), "wf-own-out-")), "made");
  p.run(["merge", "-q", "--no-edit", "main"]);
  rmSync(join(p.root, CLOSED));
  symlinkSync(out, join(p.root, CLOSED));
  const refused = p.wf("ledger", "own");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stdout + refused.stderr, /closed\.md is a link, or leads out of the project/);
  assert.equal(existsSync(out), false);
});

test("the review comment does not call a finding the base has pruned since this pull request's, nor an old deferral waiting", () => {
  const p = project();
  p.git("switch", "-q", "-c", "early");
  p.ledger("defer", "--at", p.git("rev-parse", "--short", "HEAD"));
  p.put({ [ledgerFiles(p.root, config).at(-1).path]: ledgerFiles(p.root, config).at(-1).text.replace(/^(Deferred: .* on ).*$/m, "$12026-11-02.") });
  p.ledger("set", "SEC-001", "--status", "verified");
  p.put({ [LEDGER]: readFileSync(join(p.root, LEDGER), "utf8").replace(/\| Closed \| [\d-]+ \|/, "| Closed | 2026-01-05 |") });
  p.commit({}, "a deferral, and a finding verified");
  p.land("early");
  p.branch("two");
  p.review();
  p.git("switch", "-q", "main");
  const dropping = merge(config, { logs: { ledgerKeep: "drop" } });
  p.put({ ".workflow/config.json": JSON.stringify({ ...CONFIG, logs: { ledgerKeep: "drop" } }) });
  assert.match(p.ledger("prune"), /Dropped 1/);
  p.commit({}, "pruned");
  p.git("switch", "-q", "two");
  const body = reviewComment(dropping, (file) => (existsSync(join(p.root, file)) ? readFileSync(join(p.root, file), "utf8") : ""), () => "", pullRequest(p.root, dropping, p.git("rev-parse", "main"), "acme/app"));
  assert.match(body, /\*\*This pull request:\*\* 0 open from it, 0 fixed, 0 closed by a decision\./);
  assert.doesNotMatch(body, /SEC-001/);
  assert.match(body, /- \*\*Review deferred at a chunk end:\*\* none\.\n/);
});

test("a copy the base has filed newer words for fails the gate, though git merges it", () => {
  const p = project();
  const back = (text) => text.replace(/\| Closed \| [\d-]+ \|/, "| Closed | 2026-01-05 |");
  const file = () => ledgerFiles(p.root, config).at(-1);
  p.ledger("set", "SEC-001", "--status", "rejected");
  p.put({ [LEDGER]: back(readFileSync(join(p.root, LEDGER), "utf8")) });
  p.ledger("prune");
  p.commit({}, "SEC-001, filed");
  p.branch("notes");
  p.ledger("set", "SEC-001", "--note", "Seen again.");
  p.review();
  assert.equal(p.check().code, 0, p.check().said);
  p.git("switch", "-q", "main");
  p.ledger("set", "SEC-001", "--status", "accepted-risk", "--decision", "Accept risk.");
  p.put({ [file().path]: back(file().text) });
  p.ledger("prune");
  p.commit({}, "another verdict, filed");
  p.git("switch", "-q", "notes");
  assert.deepEqual(p.conflicts("notes", "main"), []);
  assert.match(p.check().said, /^FAIL SEC-001 has changed in the closed files since this branch copied it: merge the base in, run npx wf ledger uncopy SEC-001/);
  p.git("merge", "-q", "--no-edit", "main");
  p.ledger("uncopy", "SEC-001");
  p.commit({}, "its copy, gone");
  assert.equal(p.check().code, 0, p.check().said);
  assert.match(p.ledger("summary"), /2 open, 0 fixed and waiting for the next run, 1 closed by a decision/);
});

test("files only the base changed since do not stand before the branch's own run", () => {
  const p = project();
  const other = (i, note) => ({ [`${REVIEWS}/2026-12-31-other-${i}.md`]: `# x\n\nBranch: other-${i}\nLast reviewed: ${String(i).padStart(7, "a")} on 2026-12-31, diff.\nDeep reviewed: none.\nDeferred: none.\nRecorded: 2027-01-01T00:00:0${i % 10}Z\n${note}\n## Light runs\n\nNone.\n\n## Findings\n\nNone.\n` });
  const all = (note) => Object.assign({}, ...Array.from({ length: 15 }, (_, i) => other(i, note)));
  p.commit(all(""), "fifteen others landed");
  p.branch("mine");
  p.review();
  assert.equal(p.check().code, 0);
  p.git("switch", "-q", "main");
  p.commit(all("\nEdited since.\n"), "main edits them all");
  p.git("switch", "-q", "mine");
  assert.equal(p.check().code, 0, p.check().said);
});

test("two stacked branches upgraded apart end with one copy of each finding, once the lower one lands", () => {
  const p = project({ old: true });
  const raise = (id, status) => {
    const text = readFileSync(join(p.root, LEDGER), "utf8");
    const block = text.match(/### SEC-001[^]*?(?=### )/)[0].replace("**Old SEC-001**", `**The ${id}**`).replaceAll("SEC-001", id).replace("| Status | accepted |", `| Status | ${status} |`);
    return text.replace("| [", `| [${id}](#${id.toLowerCase()}) | Low | ${status} | The ${id} | \`src/a.js:1\` |\n| [`).replace("\n## Open\n\n", `\n## Open\n\n${block}`);
  };
  p.branch("below");
  p.commit({ [LEDGER]: raise("CMT-001", "proposed") }, "raised below");
  p.branch("above", "below");
  p.commit({ [LEDGER]: raise("CMT-002", "accepted") }, "raised above");
  p.git("switch", "-q", "main");
  p.migrate();
  for (const name of ["below", "above"]) own(p, name);
  p.land("below");
  p.git("switch", "-q", "above");
  p.git("merge", "-q", "--no-commit", "--no-ff", "main");
  p.ledger("own");
  p.commit({}, "main, merged in, below landed");
  const holding = (id) => ledgerFiles(p.root, config).filter((file) => file.text.includes(`### ${id}`)).length;
  assert.deepEqual([holding("CMT-001"), holding("CMT-002")], [1, 1]);
  assert.match(p.ledger("check"), /in step/);
});

test("a branch that committed its ledger with Windows line ends loses nothing in wf ledger own", () => {
  const p = oldBranches({ ends: "\r\n" });
  assert.match(p.run(["show", `two:${LEDGER}`]).stdout, /\r\n/, "committed as they are");
  p.git("switch", "-q", "main");
  p.migrate();
  own(p, "two");
  const mine = readFileSync(join(p.root, REVIEWS, readdirSync(join(p.root, REVIEWS))[0]), "utf8");
  assert.match(mine, /### SEC-011[^]*\| Where \| `src\/two\.js:1` \|/);
  assert.match(mine, new RegExp(`Last reviewed: ${p.two} on`));
  assert.match(mine, new RegExp(`\\| \`base\\.\\.${p.two}\` \\|`), "its light run too");
  assert.match(readFileSync(join(p.root, LEDGER), "utf8"), /### ERR-001[^#]*\| Status \| rejected/);
  assert.equal(p.check().code, 0, p.check().said);
});

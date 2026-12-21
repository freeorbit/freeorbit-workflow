import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { COMMENT_MARK, fileOf, heldAtHead, plain, postComment, reviewComment, runReviewComment, whereOf } from "../lib/comment.mjs";

const config = merge(DEFAULTS, {});
const L = "docs/log/review/findings.md";
const C = "docs/log/review/closed.md";
const D = "docs/log/review/closed";
const HEAD = "| ID | Severity | Status | Title | Where |\n| --- | --- | --- | --- | --- |\n";
const row = (id, severity, status, title, link = `#${id.toLowerCase()}`, where = "a.js:1") => `| [${id}](${link}) | ${severity} | ${status} | ${title} | \`${where}\` |\n`;
const detail = (id, fields) => `### ${id}\n\n**T**\n\n| Field | Value |\n| --- | --- |\n${Object.entries(fields).map(([name, value]) => `| ${name} | ${value} |`).join("\n")}\n\n`;
const ledger = (open, fixed, details, state = "Last run: light at abc1234 on 2026-12-21: security and structure on sonnet; verify off.") =>
  `# Review findings\n\nLast reviewed: abc1234 on 2026-12-21, diff.\nDeep reviewed: none.\nDeferred: none.\n${state}\n\n## Light runs\n\n| Range | Date | Mode |\n| --- | --- | --- |\n| \`a..b\` | 2026-12-21 | diff |\n\n## Summary\n\n### Open\n\n${open ? HEAD + open : "None.\n"}\n### Fixed, waiting for review\n\n${fixed ? HEAD + fixed : "None.\n"}\n## Open\n\n${details}`;

const base = {
  [L]: ledger(row("SEC-001", "High", "accepted", "Old one") + row("MOD-002", "Low", "proposed", "Will go") + row("MOD-003", "Low", "proposed", "Will be rejected") + row("MOD-004", "Low", "accepted", "Still open"), "", ""),
  [C]: `# Closed\n\n## Summary\n\n${HEAD}${row("ARCH-001", "Low", "rejected", "Long decided", "closed/2026-W40.md#arch-001")}`,
};
const head = {
  [L]: ledger(row("MOD-004", "Low", "accepted", "Still open") + row("PERF-001", "High", "proposed", "New \\| slow <b>loop</b> by @someone, see [here](https://x.test) and www.y.test"), row("MOD-005", "Low", "fixed", "Found and fixed here"), detail("MOD-004", { Status: "accepted", Decision: "Accept, fix next chunk, 2026-12-21." }) + detail("MOD-005", { Status: "fixed", "Fixed in": "def5678", Note: "Split it." })),
  [C]: `# Closed\n\n## Summary\n\n${HEAD}${row("SEC-001", "High", "verified", "Old one", "closed/2026-W52.md#sec-001")}${row("MOD-003", "Low", "rejected", "Will be rejected", "closed/2026-W52.md#mod-003")}${row("ARCH-001", "Low", "rejected", "Long decided", "closed/2026-W40.md#arch-001")}${row("SEC-009", "High", "rejected", "Reads outside", "../../../secret.md#sec-009")}`,
  [`${D}/2026-W52.md`]: `# Closed, 2026-W52\n\n## Details\n\n${detail("SEC-001", { Status: "verified", "Fixed in": "abc1234 plus uncommitted changes", Note: "Checked the input." })}${detail("MOD-003", { Status: "rejected", Decision: "Reject: not a risk here, 2026-12-21." })}`,
  "secret.md": detail("SEC-009", { Status: "rejected", Decision: "LEAKED" }),
};
const read = (files) => (path) => files[path] ?? "";

test("the comment says the last run, then what was fixed, decided, dropped, and still open since the base", () => {
  const body = reviewComment(config, read(head), read(base));
  assert.ok(body.startsWith(`${COMMENT_MARK}\n## Code review\n`));
  assert.match(body, /- \*\*Last review run:\*\* light at abc1234 on 2026-12-21: security and structure on sonnet; verify off\.\n/);
  assert.match(body, /- \*\*Light reviews since the last deep one:\*\* 1\n/);
  assert.match(body, /### Raised and fixed in this pull request \(1\)\n\n\| ID \| Severity \| Status \| Title \| Where \| What was done \|\n\| --- \|.*\n\| MOD-005 \| Low \| fixed \| Found and fixed here \| `a\.js:1` \| def5678: Split it\. \|\n/);
  assert.match(body, /### Older findings fixed in this pull request \(1\)\n\n.*\n.*\n\| SEC-001 \| High \| verified \| Old one \| `a\.js:1` \| abc1234 plus uncommitted changes: Checked the input\. \|\n/, "an archived verified finding's details from its period file");
  assert.match(body, /Verified or superseded in this pull request, and not kept, as `logs\.ledgerKeep` is "drop": MOD-002\.\n/);
  assert.match(body, /### Closed by a decision in this pull request \(2\)\n\n.*\n.*\n\| SEC-009 \| High \| rejected \| Reads outside \| `a\.js:1` \|  \|\n\| MOD-003 \| Low \| rejected \| Will be rejected \| `a\.js:1` \| Reject: not a risk here, 2026-12-21\. \|\n/, "the worst first, and a link out of the details folder is never read");
  assert.doesNotMatch(body, /ARCH-001|LEAKED/, "a decision from before the base is not this pull request's");
  // With the changed files unknown, a finding this pull request raised is its own, and the rest are folded.
  assert.match(body, /### Open, from this pull request \(1\)\n\n.*\n.*\n\| PERF-001 \| High \| proposed \| /);
  assert.match(body, /<details><summary>Already open before this pull request \(1\)<\/summary>\n\n.*\n.*\n\| MOD-004 \| Low \| accepted \| Still open \| `a\.js:1` \| Accept, fix next chunk, 2026-12-21\. \|\n/);
  assert.match(body, /\*\*This pull request:\*\* 1 open from it \(1 High\), 2 fixed, 2 closed by a decision\. Already open before it: 1; the files it changes could not be read, so these are not split\./);
  assert.match(body, /In the whole ledger: 2 open, 1 fixed and waiting for the next run, 3 closed by a decision\.\n$/);
});

test("each open finding is this pull request's, raised during it elsewhere, already open in a file it changes, or folded", () => {
  const was = { [L]: ledger(row("SEC-001", "High", "accepted", "Old elsewhere", "#sec-001", "src/x.js:4") + row("MOD-004", "Low", "accepted", "Old in a changed file", "#mod-004", "src/a.js:9"), "", "") };
  const now = {
    [L]: ledger(
      row("SEC-001", "High", "accepted", "Old elsewhere", "#sec-001", "src/x.js:4") + row("MOD-004", "Low", "accepted", "Old in a changed file", "#mod-004", "src/a.js:9") + row("PERF-001", "Medium", "proposed", "New in a changed file", "#perf-001", "src/a.js:12-14") + row("DEP-001", "High", "proposed", "An advisory", "#dep-001", "GHSA-1234") + row("MOD-010", "Low", "proposed", "New outside", "#mod-010", "lib/q.py:1"),
      "",
      detail("PERF-001", { Status: "proposed", Evidence: "Reads each row.", "Why it matters": "Slow at scale.", Suggestion: "Batch it." }),
    ),
  };
  const pr = { base: "1".repeat(40), head: "2".repeat(40), changed: ["src/a.js"], files: new Set(["src/a.js"]), repo: "acme/app", gate: { status: "passes", depth: "light", why: "a review run at abc1234 covers 2222222." } };
  const body = reviewComment(config, read(now), read(was), pr);
  assert.match(body, /^<!-- wf:review-comment -->\n## Code review\n\n\*\*Review gate \(light\): passes\.\*\* A review run at abc1234 covers 2222222\.\n/);
  assert.match(body, /\*\*This pull request:\*\* 2 open from it \(1 High, 1 Medium\), 0 fixed, 0 closed by a decision\. 1 more raised during it, outside the files it changes\. Already open before it: 1 in files it changes, 1 elsewhere\./);
  assert.match(body, /Base `1111111` → head `2222222`/);
  assert.match(body, /### Open, from this pull request \(2\)\n\n.*\n.*\n\| DEP-001 \| High \| proposed \| An advisory \| `GHSA-1234` \|  \|\n\| PERF-001 \| Medium \| proposed \| New in a changed file \| \[`src\/a\.js:12-14`\]\(https:\/\/github\.com\/acme\/app\/blob\/2{40}\/src\/a\.js#L12-L14\) \|  \|\n/, "the worst first, a file linked at the head");
  assert.match(body, /<details><summary>Details of the findings from this pull request<\/summary>\n\n\*\*PERF-001\*\*: New in a changed file\n\n- \*\*Evidence:\*\* Reads each row\.\n- \*\*Why it matters:\*\* Slow at scale\.\n- \*\*Suggestion:\*\* Batch it\.\n\n<\/details>/);
  assert.doesNotMatch(body, /\*\*DEP-001\*\*/, "a finding with no details in the ledger has none shown");
  assert.match(body, /### Open, raised during this pull request outside the files it changes \(1\)\n\n.*\n.*\n\| MOD-010 \| Low \| proposed \| New outside \| `lib\/q\.py:1` \|/, "a file the head does not hold is not linked");
  assert.match(body, /### Already open, in files this pull request changes \(1\)\n\n.*\n.*\n\| MOD-004 \|/);
  assert.match(body, /<details><summary>Already open elsewhere \(1\)<\/summary>\n\n\| ID .*\n.*\n\| SEC-001 \|/);
  assert.match(reviewComment(config, read(now), read(was), { ...pr, gate: { status: "off", depth: "off", why: "" } }), /\*\*Review gate:\*\* off, as `review\.gates\.pr` is at the base\./);
  assert.match(reviewComment(config, read(now), read(was), { ...pr, gate: { status: "fails", depth: "off", why: "the base's config <b>cannot</b> be read" } }), /\*\*Review gate: fails\.\*\* The base's config &lt;b&gt;cannot&lt;\/b&gt; be read\n/, "made plain");
});

test("a finding's Where names a file inside the project, or none", () => {
  assert.deepEqual(whereOf("`src/a.js:12-14`"), { file: "src/a.js", from: 12, to: 14 });
  assert.deepEqual(whereOf("`package.json`"), { file: "package.json", from: null, to: null });
  assert.deepEqual(whereOf("`./src/a.js:3`"), { file: "src/a.js", from: 3, to: null }, "a leading ./ is the same file");
  assert.deepEqual(whereOf("`Makefile:3`"), { file: "Makefile", from: 3, to: null }, "linked only when the head holds it, so an advisory's ID never is");
  for (const cell of ["`../secret.md:1`", "`/etc/passwd`", "`a//b.js`", "`a/./b.js`", "`a.js:1`)](https://evil.test", "`a b.js:1`", "`a.js`:1 [x](y)", "`src/a.js:12, 40`"]) assert.equal(whereOf(cell), null, cell);
  // Read loosely for which part a finding goes in: the first word, whatever follows it.
  for (const [cell, file] of [["`Makefile:3`", "Makefile"], ["`src/a.js:12, 40`", "src/a.js"], ["`src/a.js:12:5`", "src/a.js"], ["`./src/a.js:3`", "src/a.js"], ["`GHSA-1234`", "GHSA-1234"], ["`../x.js:1`", null], ["", null]]) assert.equal(fileOf(cell), file, cell);
});

test("a Where the kit does not link still puts its finding in the right part", () => {
  const was = { [L]: ledger(row("MOD-001", "Low", "accepted", "Old, in the Makefile", "#mod-001", "Makefile:12"), "", "") };
  const now = { [L]: ledger(row("MOD-001", "Low", "accepted", "Old, in the Makefile", "#mod-001", "Makefile:12") + row("MOD-002", "Low", "proposed", "Two places", "#mod-002", "lib/q.py:4, 90") + row("MOD-003", "Low", "proposed", "Dotted", "#mod-003", "./src/a.js:3") + row("GH-1", "Low", "proposed", "An ID that reads as an issue", "#gh-1", "src/a.js:1"), "", "") };
  const pr = { base: "1".repeat(40), head: "2".repeat(40), changed: ["Makefile", "src/a.js"], files: (names) => new Set(names.filter((name) => ["Makefile", "src/a.js", "lib/q.py"].includes(name))), repo: "acme/app", gate: { status: "fails", depth: "light", why: "" } };
  const body = reviewComment(config, read(now), read(was), pr);
  assert.match(body, /\*\*Review gate \(light\): fails\.\*\*\n/, "no reason, no trailing space");
  assert.match(body, /### Already open, in files this pull request changes \(1\)\n\n.*\n.*\n\| MOD-001 \| Low \| accepted \| Old, in the Makefile \| \[`Makefile:12`\]/, "a path with no dot is a file the pull request changes");
  assert.match(body, /### Open, raised during this pull request outside the files it changes \(1\)\n\n.*\n.*\n\| MOD-002 \|/, "a Where with two lines is not this pull request's when its file is not");
  assert.match(body, /### Open, from this pull request \(2\)\n\n.*\n.*\n\| GH&#8203;-1 \| .*\n\| MOD-003 \| Low \| proposed \| Dotted \| \[`src\/a\.js:3`\]/, "an ID never reads as an issue reference; ./ is the same file");
  assert.doesNotMatch(body, /\| GH-1 /);
  const none = reviewComment(config, read(now), read(was), { ...pr, changed: [] });
  assert.match(none, /\*\*This pull request:\*\* 0 open from it, 0 fixed, 0 closed by a decision\. 3 more raised during it, outside the files it changes\. Already open before it: 0 in files it changes, 1 elsewhere\./, "a pull request that changes no file");
});

test("the details have their own budget, and a part that would pass GitHub's limit is named, never cut open", () => {
  const long = "x".repeat(700);
  const many = Array.from({ length: 50 }, (_, i) => `MOD-${String(i + 1).padStart(3, "0")}`);
  const now = { [L]: ledger(many.map((id) => row(id, "Low", "proposed", "y".repeat(150), `#${id.toLowerCase()}`, "src/a.js:1")).join(""), "", many.map((id) => detail(id, { Evidence: long, "Why it matters": long, Suggestion: long, Decision: long })).join("")) };
  const was = { [L]: ledger(Array.from({ length: 50 }, (_, i) => row(`SEC-${String(i + 1).padStart(3, "0")}`, "Low", "accepted", "z".repeat(150), `#sec-${i + 1}`, "src/a.js:2")).join(""), "", "") };
  now[L] = now[L].replace("## Summary\n\n### Open\n\n" + HEAD, "## Summary\n\n### Open\n\n" + HEAD + was[L].split(HEAD)[1].split("\n\n")[0] + "\n");
  const body = reviewComment(config, read(now), read(was), { base: "1".repeat(40), head: "2".repeat(40), changed: ["src/a.js"], files: new Set(["src/a.js"]), repo: "acme/app", gate: { status: "passes", depth: "light", why: "ok." } });
  assert.ok(body.length < 65536, `${body.length}`);
  assert.equal((body.match(/<details>/g) ?? []).length, (body.match(/<\/details>/g) ?? []).length, "every fold is closed");
  assert.match(body, /And \d+ more, in the ledger\.\n\n<\/details>/, "the details stop at their budget");
  assert.match(body, /### Review state\n/, "the state is always there");
});

test("the head is asked only for the files the findings name", async () => {
  const { execFileSync } = await import("node:child_process");
  const root = mkdtempSync(join(tmpdir(), "wf-comment-held-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/a.js"), "a\n");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "-m", "one");
  assert.deepEqual([...heldAtHead(root)(["src/a.js", "nope.js", "src"])], ["src/a.js"], "a folder is not a file");
  assert.deepEqual([...heldAtHead(root)([])], []);
  assert.deepEqual([...heldAtHead(join(root, "none"))(["src/a.js"])], [], "git failing links nothing");
});

test("a cell is plain: no tag, link, or mention renders, and a pipe stays inside its cell", () => {
  const body = reviewComment(config, read(head), read(base));
  const cell = body.split("\n").find((line) => line.startsWith("| PERF-001"));
  assert.match(cell, /New \\\| slow &lt;b&gt;loop&lt;\/b&gt; by @&#8203;someone, see \\\[here\\\]\(https:&#8203;\/\/x\.test\) and www&#8203;\.y\.test/, "nor a bare address GitHub would link");
  assert.equal(plain("a\nb   c"), "a b c");
  assert.equal(plain("x".repeat(200), 10).length, 10);
  assert.equal(plain("a\\| b"), "a\\| b", "an escaped pipe is not escaped again");
  assert.equal(plain("\\[click\\](//evil.example/x)"), "\\\\\\[click\\\\\\](//evil.example/x)", "a backslash cannot undo the bracket's escape");
  assert.equal(plain("_www.evil.example_"), "_www&#8203;.evil.example_");
  assert.equal(plain("a\\"), "a\\\\");
  assert.ok(!/(?<!\\)(?:\\\\)*\\$/.test(plain("x".repeat(20) + "\\".repeat(30), 25).slice(0, -1)), "a cut never leaves a lone backslash before the ellipsis");
});

test("a long list is cut, and the whole comment stays under GitHub's limit", () => {
  const many = Array.from({ length: 60 }, (_, i) => row(`MOD-${String(i + 1).padStart(3, "0")}`, "Low", "proposed", "x".repeat(150))).join("");
  const body = reviewComment(config, read({ [L]: ledger(many, "", "") }), read({}));
  assert.match(body, /### Open, from this pull request \(60\)/);
  assert.equal(body.split("\n").filter((line) => line.startsWith("| MOD-")).length, 50);
  assert.match(body, /And 10 more, in the ledger\./);
  assert.ok(body.length < 65536);
  assert.match(reviewComment(config, read({}), read({})), /### Open, from this pull request \(0\)\n\nNone\.[\s\S]*- \*\*Last review run:\*\* not recorded\n/);
});

test("posting edits the job's own comment, leaves one that is the same, and posts a first", () => {
  const calls = [];
  const gh = (listed) => (args, input) => {
    calls.push({ args, input });
    return args.includes("--paginate") ? { status: 0, stdout: listed } : { status: 0, stdout: "{}" };
  };
  assert.equal(postComment(gh(""), "acme/app", "12", "body"), "posted");
  assert.deepEqual(calls.at(-1).args, ["api", "-X", "POST", "repos/acme/app/issues/12/comments", "--input", "-"]);
  assert.deepEqual(JSON.parse(calls.at(-1).input), { body: "body" });
  assert.match(calls[0].args.join(" "), /select\(\.user\.login == "github-actions\[bot\]" and \(\.body \| startswith\("<!-- wf:review-comment -->"\)\)\)/, "only a bot's comment with the mark");
  assert.equal(postComment(gh(`${JSON.stringify({ id: 77, body: "old" })}\n`), "acme/app", "12", "new"), "edited");
  assert.deepEqual(calls.at(-1).args, ["api", "-X", "PATCH", "repos/acme/app/issues/comments/77", "--input", "-"]);
  const before = calls.length;
  assert.equal(postComment(gh(`${JSON.stringify({ id: 77, body: "same" })}\n`), "acme/app", "12", "same"), "unchanged");
  assert.equal(calls.length, before + 1, "nothing written");
  assert.throws(() => postComment(() => ({ status: 1, stderr: "HTTP 403" }), "acme/app", "12", "b"), /could not list the pull request's comments: HTTP 403/);
});

test("--post needs the repository from GITHUB_REPOSITORY", () => {
  const out = [];
  const code = runReviewComment(process.cwd(), config, { base: "0".repeat(40), post: true, pr: "1" }, { env: { GITHUB_REPOSITORY: "a b/c" }, log: (line) => out.push(line), gh: () => assert.fail("no gh call") });
  assert.equal(code, 1);
  assert.match(out.join("\n"), /GITHUB_REPOSITORY names no repository/);
});

test("a ledger file that links out of the project is not read", { skip: process.platform === "win32" && "a symbolic link needs a privilege on Windows" }, () => {
  const root = mkdtempSync(join(tmpdir(), "wf-comment-link-"));
  const outside = mkdtempSync(join(tmpdir(), "wf-comment-out-"));
  writeFileSync(join(outside, "secret.md"), `# Review findings\n\n## Summary\n\n${HEAD}${row("SEC-001", "High", "proposed", "LEAKED")}`);
  mkdirSync(join(root, "docs/log/review"), { recursive: true });
  symlinkSync(join(outside, "secret.md"), join(root, L));
  const out = [];
  runReviewComment(root, config, { base: "0".repeat(40) }, { env: {}, log: (line) => out.push(line) });
  assert.doesNotMatch(out.join("\n"), /LEAKED/);
  assert.match(out.join("\n"), /### Open, from this pull request \(0\)/);
});

test("a superseded finding is named, one pruned before is not this pull request's, and the reason follows the keep setting", () => {
  const archive = merge(DEFAULTS, { logs: { ledgerKeep: "archive", ledgerKeepFor: "90d" } });
  const was = { [L]: ledger(row("MOD-001", "Low", "proposed", "Replaced") + row("MOD-002", "Low", "proposed", "Fixed and pruned"), "", ""), [C]: `# Closed\n\n## Summary\n\n${HEAD}${row("SEC-001", "High", "verified", "Old", "closed/2026-W01.md#sec-001")}` };
  const now = { [L]: ledger("", "", ""), [C]: `# Closed\n\n## Summary\n\n${HEAD}${row("MOD-001", "Low", "superseded", "Replaced", "closed/2026-W52.md#mod-001")}` };
  const body = reviewComment(archive, read(now), read(was));
  assert.match(body, /Superseded in this pull request, each replaced by another finding: MOD-001\.\n/);
  assert.match(body, /Verified or superseded in this pull request, and not kept: MOD-002\.\n/, "archive's own words");
  assert.doesNotMatch(body, /SEC-001/, "pruned by age before this pull request");
});

test("an issue reference and a code span stay text", () => {
  assert.equal(plain("see #12 and GH-3, `Map<K>`"), "see #&#8203;12 and GH&#8203;-3, 'Map&lt;K&gt;'");
});

test("wf review comment reads the base through git, and posting finds the job's comment among several", async () => {
  const { execFileSync } = await import("node:child_process");
  const root = mkdtempSync(join(tmpdir(), "wf-comment-git-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  mkdirSync(join(root, "docs/log/review"), { recursive: true });
  writeFileSync(join(root, L), ledger(row("MOD-001", "Low", "proposed", "Was open"), "", ""));
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "-m", "base");
  const baseCommit = git("rev-parse", "HEAD");
  writeFileSync(join(root, L), ledger(row("MOD-002", "Low", "proposed", "New one") + row("MOD-003", "Low", "proposed", "New, outside", "#mod-003", "b.js:2"), row("MOD-001", "Low", "fixed", "Was open"), detail("MOD-001", { Status: "fixed", "Fixed in": "abc1234", Note: "Done." })));
  writeFileSync(join(root, "a.js"), "changed\n");
  writeFileSync(join(root, "b.js"), "not changed here\n");
  git("add", "a.js", L);
  git("-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "-m", "head");
  const out = [];
  assert.equal(runReviewComment(root, config, { base: baseCommit }, { env: {}, log: (line) => out.push(line) }), 0);
  const said = out.join("\n");
  assert.match(said, /\*\*Review gate:\*\* off, as `review\.gates\.pr` is at the base\./);
  assert.match(said, new RegExp(`Base \`${baseCommit.slice(0, 7)}\` → head \`${git("rev-parse", "--short=7", "HEAD")}\``));
  assert.match(said, /### Older findings fixed in this pull request \(1\)\n\n.*\n.*\n\| MOD-001 \| Low \| fixed \| Was open \| `a\.js:1` \| abc1234: Done\. \|/);
  assert.match(said, /### Open, from this pull request \(1\)\n\n.*\n.*\n\| MOD-002 \|/, "in a file the pull request changes");
  assert.match(said, /### Open, raised during this pull request outside the files it changes \(1\)\n\n.*\n.*\n\| MOD-003 \| Low \| proposed \| New, outside \| `b\.js:2` \|/, "no link without GITHUB_REPOSITORY");
  const calls = [];
  const gh = (args, input) => {
    calls.push(args);
    return args.includes("--paginate") ? { status: 0, stdout: `${JSON.stringify({ id: 5, body: "a" })}\n${JSON.stringify({ id: 9, body: "b" })}\n` } : { status: 0, stdout: "{}" };
  };
  assert.equal(runReviewComment(root, config, { base: baseCommit, post: true, pr: "4" }, { env: { GITHUB_REPOSITORY: "acme/app" }, log: () => {}, gh }), 0);
  assert.deepEqual(calls.at(-1), ["api", "-X", "PATCH", "repos/acme/app/issues/comments/5", "--input", "-"], "the first the job posted");
});

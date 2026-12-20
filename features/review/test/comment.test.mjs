import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { COMMENT_MARK, plain, postComment, reviewComment, runReviewComment } from "../lib/comment.mjs";

const config = merge(DEFAULTS, {});
const L = "docs/log/review/findings.md";
const C = "docs/log/review/closed.md";
const D = "docs/log/review/closed";
const HEAD = "| ID | Severity | Status | Title | Where |\n| --- | --- | --- | --- | --- |\n";
const row = (id, severity, status, title, link = `#${id.toLowerCase()}`) => `| [${id}](${link}) | ${severity} | ${status} | ${title} | \`a.js:1\` |\n`;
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
  assert.match(body, /- \*\*Last run:\*\* light at abc1234 on 2026-12-21: security and structure on sonnet; verify off\.\n/);
  assert.match(body, /- \*\*Light runs waiting for a deep run:\*\* 1\n/);
  assert.match(body, /### Fixed in this pull request \(2\)\n\n\| ID \| Severity \| Status \| Title \| Fixed in \| What was done \|\n\| --- \|.*\n\| MOD-005 \| Low \| fixed \| Found and fixed here \| def5678 \| Split it\. \|\n\| SEC-001 \| High \| verified \| Old one \| abc1234 plus uncommitted changes \| Checked the input\. \|\n/, "an archived verified finding's details from its period file");
  assert.match(body, /Verified or superseded in this pull request, and not kept, as `logs\.ledgerKeep` is "drop": MOD-002\.\n/);
  assert.match(body, /### Closed by a decision in this pull request \(2\)\n\n.*\n.*\n\| MOD-003 \| Low \| rejected \| Will be rejected \| Reject: not a risk here, 2026-12-21\. \|\n\| SEC-009 \| High \| rejected \| Reads outside \|  \|\n/, "a link out of the details folder is never read");
  assert.doesNotMatch(body, /ARCH-001|LEAKED/, "a decision from before the base is not this pull request's");
  assert.match(body, /### Open \(2\)\n\n.*\n.*\n\| MOD-004 \| Low \| accepted \| Still open \| Accept, fix next chunk, 2026-12-21\. \|\n\| PERF-001 \(new\) \| High \| proposed \| /);
  assert.match(body, /2 open, 1 fixed and waiting for the next run, 3 closed by a decision\.\n$/);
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
  assert.match(body, /### Open \(60\)/);
  assert.equal(body.split("\n").filter((line) => line.startsWith("| MOD-")).length, 50);
  assert.match(body, /And 10 more, in the ledger\./);
  assert.ok(body.length < 65536);
  assert.match(reviewComment(config, read({}), read({})), /- \*\*Last run:\*\* not recorded\n[\s\S]*### Open \(0\)\n\nNone\./);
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
  runReviewComment(root, config, { base: "0".repeat(40) }, { log: (line) => out.push(line) });
  assert.doesNotMatch(out.join("\n"), /LEAKED/);
  assert.match(out.join("\n"), /### Open \(0\)/);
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
  writeFileSync(join(root, L), ledger(row("MOD-002", "Low", "proposed", "New one"), row("MOD-001", "Low", "fixed", "Was open"), detail("MOD-001", { Status: "fixed", "Fixed in": "abc1234", Note: "Done." })));
  const out = [];
  assert.equal(runReviewComment(root, config, { base: baseCommit }, { log: (line) => out.push(line) }), 0);
  assert.match(out.join("\n"), /\| MOD-001 \| Low \| fixed \| Was open \| abc1234 \| Done\. \|/);
  assert.match(out.join("\n"), /\| MOD-002 \(new\) \|/);
  const calls = [];
  const gh = (args, input) => {
    calls.push(args);
    return args.includes("--paginate") ? { status: 0, stdout: `${JSON.stringify({ id: 5, body: "a" })}\n${JSON.stringify({ id: 9, body: "b" })}\n` } : { status: 0, stdout: "{}" };
  };
  assert.equal(runReviewComment(root, config, { base: baseCommit, post: true, pr: "4" }, { env: { GITHUB_REPOSITORY: "acme/app" }, log: () => {}, gh }), 0);
  assert.deepEqual(calls.at(-1), ["api", "-X", "PATCH", "repos/acme/app/issues/comments/5", "--input", "-"], "the first the job posted");
});

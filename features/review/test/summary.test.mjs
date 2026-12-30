import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { scratchProject } from "../../../test/fixtures/kit.mjs";
import { merge, valueProblems } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { reviewComment } from "../lib/comment.mjs";
import { githubPage, publishPage, runReviewSummary } from "../lib/summary.mjs";

const config = merge(DEFAULTS, { review: { summaryPage: true } });
const L = "docs/log/review/findings.md";
const R = "docs/log/review/reviews";
const section = (id, status, title, where, more = "") => `### ${id}\n\n**${title}**\n\n| Field | Value |\n| --- | --- |\n| Status | ${status} |\n| Severity | ${id.startsWith("SEC") ? "High" : "Low"} |\n| Where | \`${where}\` |\n${more}| Evidence | E. |\n\n`;
const file = (last, sections, more = "") => `# Review findings\n\nLast reviewed: ${last}\nDeep reviewed: none.\nDeferred: none.\n${more}\n## Light runs\n\nNone.\n\n## Findings\n\n${sections}`;
const FILES = {
  "src/a.js": "1\n",
  [L]: file("aaaaaaa on 2026-12-01, full.", section("MOD-001", "accepted", "An old one", "src/a.js:1") + section("CMT-001", "rejected", "No <b>harm</b> | @someone", "src/gone.js:2") + section("ERR-009", "<img src=x> [in](https://x.test)", "Odd", "src/a.js:1")),
  [`${R}/2026-12-30-one.md`]: file("bbbbbbb on 2026-12-30, diff.", section("SEC-002", "proposed", "A new one", "src/a.js:1"), "Last run: light at bbbbbbb on 2026-12-30: security on sonnet; verify off.\nRecorded: 2026-12-30T08:00:00Z\n"),
  "docs/log/review/closed.md": "# Closed\n\n## Summary\n\n| ID | Severity | Status | Title | Where |\n| --- | --- | --- | --- | --- |\n| [SEC-001](closed/2026-W40.md#sec-001) | High | verified | Fixed long ago | `src/a.js:1` |\n| [SEC-000](../../../../x.md#y) | High | verified | A link out | `src/a.js:1` |\n",
};

function project() {
  const { root, wf } = scratchProject();
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8" }).trim();
  for (const [path, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  git("add", "-A");
  git("commit", "-q", "-m", "all");
  return { root, wf, head: git("rev-parse", "HEAD") };
}

test("wf ledger summary writes one page of every file's findings, the worst first, each linked to its section, and prints the counts", () => {
  const { root, wf } = project();
  const said = wf("ledger", "summary");
  assert.equal(said.status, 0, said.stderr);
  assert.match(said.stdout, /^2 open, 0 fixed and waiting for the next run, 2 closed by a decision, 2 verified or superseded and kept\.\n\n- Last reviewed: bbbbbbb on 2026-12-30, diff\.\n- Last run: light at bbbbbbb/);
  assert.match(said.stdout, /Every finding is in \.cache\/review-summary\.md\.\n$/);
  const page = readFileSync(join(root, ".cache/review-summary.md"), "utf8");
  assert.match(page, /## Open \(2\)\n\n.*\n.*\n\| \[SEC-002\]\(\.\.\/docs\/log\/review\/reviews\/2026-12-30-one\.md#sec-002\) \| High \| proposed \| A new one \| `src\/a\.js:1` \|\n\| \[MOD-001\]\(\.\.\/docs\/log\/review\/findings\.md#mod-001\)/);
  assert.match(page, /## Verified or superseded \(2\)[^]*\[SEC-001\]\(\.\.\/docs\/log\/review\/closed\/2026-W40\.md#sec-001\)/);
  assert.doesNotMatch(page, /One ID, two findings|Closed over/);
  writeFileSync(join(root, L), FILES[L].replace("| Status | rejected |", "| Status | rejected |\n| Closed | 2026-01-02 |"));
  assert.match(wf("ledger", "summary").stdout, /- Closed over 7 days ago: 1, for `npx wf ledger prune` to file, on a branch of its own/);
});

test("GitHub's page makes each cell plain and links only to the base branch's own files, and goes up as one commit in its branch's place", () => {
  const { root, head } = project();
  const asked = [];
  const gh = (there) => (args, input) => {
    asked.push([args.filter((arg) => /^(POST|PATCH|repos)/.test(arg)).join(" "), input && JSON.parse(input)]);
    const stdout = args.join(" ").includes("matching-refs") ? (there ? "refs/heads/wf/review-summary\nrefs/heads/wf/review-summary-old\n" : "refs/heads/wf/review-summary-old\n") : `${"c".repeat(40)}\n`;
    return { status: 0, stdout, stderr: "" };
  };
  const run = (there) => {
    const said = [];
    return { code: runReviewSummary(root, config, { post: true }, { env: { GITHUB_REPOSITORY: "acme/app" }, log: (line) => said.push(line), gh: gh(there) }), said: said.join("\n") };
  };
  assert.deepEqual(run(false), { code: 0, said: "made https://github.com/acme/app/tree/wf/review-summary" });
  const page = asked[0][1].tree[0].content;
  assert.match(page, new RegExp(`\`main\` at \\[\`${head.slice(0, 7)}\`\\]\\(https://github\\.com/acme/app/commit/${head}\\)`));
  assert.match(page, /\[SEC-002\]\(https:\/\/github\.com\/acme\/app\/blob\/main\/docs\/log\/review\/reviews\/2026-12-30-one\.md#sec-002\)/);
  assert.match(page, new RegExp(`\\[\`src/a\\.js:1\`\\]\\(https://github\\.com/acme/app/blob/${head}/src/a\\.js#L1\\)`));
  assert.match(page, /No &lt;b&gt;harm&lt;\/b&gt; \\\| @&#8203;someone \| `src\/gone\.js:2` \|/, "plain, and no link to a file that is gone");
  assert.match(page, /\| SEC-000 \| High/, "a link that leads out is none");
  assert.match(page, /ERR-009\][^|]* \| Low \| &lt;img src=x&gt; \\\[in\\\]\(https:&#8203;\/\/x\.test\) \|/, "a status no kit wrote is plain too");
  assert.deepEqual(asked.map(([what]) => what), ["POST repos/acme/app/git/trees", "POST repos/acme/app/git/commits", "repos/acme/app/git/matching-refs/heads/wf/review-summary", "POST repos/acme/app/git/refs"]);
  assert.deepEqual(asked[1][1].parents, [], "no history to pile up");
  asked.length = 0;
  assert.equal(run(true).said, "updated https://github.com/acme/app/tree/wf/review-summary");
  assert.deepEqual(asked.at(-1), ["PATCH repos/acme/app/git/refs/heads/wf/review-summary", { sha: "c".repeat(40), force: true }]);
  assert.throws(() => publishPage(() => ({ status: 1, stderr: "HTTP 403" }), "acme/app", "x", "m"), /gh could not write the page: HTTP 403/);
  const said = [];
  assert.equal(runReviewSummary(root, config, {}, { env: {}, log: (line) => said.push(line) }), 1);
  assert.match(said[0], /^FAIL GITHUB_REPOSITORY names no repository/);
  assert.match(valueProblems(merge(DEFAULTS, { review: { summaryPage: "yes" } })).join("\n"), /review\.summaryPage is true or false/);
});

test("the review comment reads each side's files: this pull request's findings are its own file's, with their details, and its run is the one shown", () => {
  const one = `${R}/2026-12-30-one.md`;
  const other = { path: `${R}/2026-12-29-other.md`, text: file("ccccccc on 2026-12-30, diff.", section("ERR-001", "accepted", "Another's", "src/x.js:1"), "Recorded: 2026-12-30T23:00:00Z\n") };
  const shared = { path: L, text: FILES[L] };
  const fixed = { path: L, text: FILES[L].replace("| Status | accepted |", "| Status | fixed |").replace("| Evidence | E. |", "| Fixed in | bbbbbbb |\n| Evidence | E. |") };
  const pr = { base: "1".repeat(40), head: "2".repeat(40), changed: ["src/a.js"], files: new Set(["src/a.js"]), repo: "acme/app", ledger: { head: [fixed, other, { path: one, text: FILES[one] }], base: [shared, other] }, gate: { status: "passes", depth: "light", why: "" } };
  const body = reviewComment(config, () => "", () => "", pr);
  assert.match(body, /\*\*This pull request:\*\* 1 open from it \(1 High\), 1 fixed, 0 closed by a decision\. Already open before it: 0 in files it changes, 1 elsewhere\./);
  assert.match(body, /\*\*SEC-002\*\*: A new one\n\n- \*\*Evidence:\*\* E\./, "from the file that raised it");
  assert.match(body, /### Older findings fixed in this pull request \(1\)[^]*\| MOD-001 \| Low \| fixed \| An old one \| .* \| bbbbbbb \|/);
  assert.match(body, /- \*\*Last reviewed commit:\*\* bbbbbbb on 2026-12-30, diff\.\n/, "not another's newer run, merged in");
  assert.match(body, /\[Every finding on the base branch\]\(https:\/\/github\.com\/acme\/app\/tree\/wf\/review-summary\)\.\n$/);
  assert.doesNotMatch(reviewComment(DEFAULTS, () => "", () => "", pr), /Every finding on the base branch/);
});

test("the page is never written through a link a branch committed", { skip: process.platform === "win32" && "no symbolic links to make" }, () => {
  const { root, wf } = project();
  const out = mkdtempSync(join(tmpdir(), "wf-summary-out-"));
  writeFileSync(join(out, "mine"), "mine\n");
  mkdirSync(join(root, ".cache"), { recursive: true });
  symlinkSync(join(out, "mine"), join(root, ".cache/review-summary.md"));
  assert.equal(wf("ledger", "summary").status, 0);
  assert.equal(readFileSync(join(out, "mine"), "utf8"), "mine\n");
  assert.equal(lstatSync(join(root, ".cache/review-summary.md")).isSymbolicLink(), false);
  rmSync(join(root, ".cache"), { recursive: true });
  symlinkSync(out, join(root, ".cache"));
  const refused = wf("ledger", "summary");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stdout + refused.stderr, /\.cache leads out of the project/);
});

test("GitHub's page stays under the size GitHub cuts a README at, the open findings first, and says how many it left out", () => {
  const { root, head } = project();
  const many = Array.from({ length: 2500 }, (_, i) => section(`MOD-${100 + i}`, i % 2 ? "accepted" : "rejected", `${"A long title, ".repeat(12)}${i}`, "src/a.js:1")).join("");
  writeFileSync(join(root, L), file("aaaaaaa on 2026-12-01, full.", many));
  const page = githubPage(root, config, { repo: "acme/app", head, branch: "main" });
  assert.ok(Buffer.byteLength(page) < 500 * 1024, `${Buffer.byteLength(page)} bytes`);
  assert.equal(page.slice(page.indexOf("## Open"), page.indexOf("## Closed")).match(/^\| \[/gm).length, 1251, "every open one");
  assert.match(page, /\nAnd \d+ more, in the ledger\.\n/);
});

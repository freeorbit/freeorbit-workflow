import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { project } from "../../config/lib/config.mjs";
import { problems, warnings } from "../../docs/lib/check.mjs";
import { withPart, withWalks } from "../../docs/lib/logs/proof.mjs";
import { plainGaps } from "../lib/gaps.mjs";

// CI runs these tests on a pull request too, where the kit reads the base from the merge commit; each repository here is a computer's.
delete process.env.GITHUB_EVENT_NAME;

const ORDER = "docs/log/build-order.md";
const DONE = "docs/log/chunks-done.md";
const PROOF = "docs/log/proof/CH-02.md";
const HEAD = "| Chunk | Title | Who | Stories | Status |\n| --- | --- | --- | --- | --- |\n";
const list = (...rows) => `# List\n\n${HEAD}${rows.map(([chunk, stories = "GM-01"]) => `| ${chunk} | Sign in | developer | ${stories} | Done |\n`).join("")}`;
const STORIES = "### GM-01. Sign in\n\nAs a user, I want it.\n\nAcceptance:\n\n- A code works once\n- Kept on restart\n- Looks right\n\n### GM-02. Sign out\n\nAs a user, I want it.\n";
const part = (rows, chunk = "CH-02", text = "") => withPart(text, chunk, `### Story GM-01\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n${rows.map(([id, how, by = "x"]) => `| GM-01.${id} | ${how} | ${by} |`).join("\n")}`);
const signed = (text, chunk, id, verdict, date) => withWalks(text, chunk, new Map([[`GM-01.${id}`, { chunk, verdict, who: "Sam, owner", date, note: "" }]]));
const SHOWN = [[1, "test"], [2, "test"], [3, "walk", "on the sign-off page"]];

/** A project with no test-data spec, whose main has CH-01 done with no proof file, and a branch off it that moved CH-02, of the same story, to the done list; `files` are the branch's. */
function repo({ proof, testdata = "off", spec = false, files = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-gaps-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const write = (texts) => {
    for (const [path, text] of Object.entries(texts)) {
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
    ".workflow/config.json": JSON.stringify({ docs: { synced: [] }, features: { testdata, board: "off" }, tracks: proof ? { proof } : {}, areas: [{ id: "uplink", prefix: "GM", docs: "docs/uplink" }], stories: { files: ["docs/uplink/user-stories.md"] } }),
    "docs/uplink/user-stories.md": STORIES,
    ...(spec ? { "docs/uplink/test-data/README.md": "# Test data\n" } : {}),
    [ORDER]: list(["CH-02"], ["CH-03", "GM-02"]),
    [DONE]: list(["CH-01"]),
  });
  commit("main");
  git("switch", "-q", "-c", "uplink/ch-02");
  write({ [ORDER]: list(["CH-03", "GM-02"]), [DONE]: list(["CH-01"], ["CH-02"]), ...files });
  commit("CH-02 done");
  return { root, git, write, commit, gaps: (env = {}) => plainGaps(project(root), { env }) };
}
const NEVER = `${DONE}: CH-02 is done, and ${PROOF} does not say how GM-01.1, GM-01.2, and GM-01.3 were proven; run npx wf done chunk CH-02, which writes it once every gate passes, and commit it`;

test("tracks.proof says what doc:check does with a chunk this branch closed and wrote no proof of: warn warns, fail fails, off says nothing", () => {
  assert.deepEqual(repo().gaps(), { problems: [], warnings: [NEVER] }, "and CH-01, done on main, is not named");
  assert.deepEqual(repo({ proof: "fail" }).gaps(), { problems: [NEVER], warnings: [] });
  assert.deepEqual(repo({ proof: "off" }).gaps(), { problems: [], warnings: [] });
  const { gaps, git, commit, write } = repo({ proof: "fail" });
  assert.deepEqual(gaps({ WF_CLOSING: "CH-02" }), { problems: [], warnings: [] }, "wf done chunk has a gate for it");
  write({ [PROOF]: part(SHOWN) });
  commit("written");
  assert.deepEqual(gaps(), { problems: [], warnings: [] });
  git("switch", "-q", "main");
  assert.deepEqual(gaps(), { problems: [], warnings: [] }, "on main itself nothing is newly done");
});

test("a row that shows nothing is a gap as at wf done chunk, so one written at warn does not pass once the project asks for fail", () => {
  const rows = [[1, "test"], [2, "not proven", "nothing cites it"], [3, "objected", "Sam, owner"]];
  const { gaps, write } = repo({ proof: "fail", files: { [PROOF]: part(rows) } });
  const { problems: [said, ...rest] } = gaps();
  assert.match(said, /: CH-02 is done, and nothing shows GM-01\.2: write its ID whole in the name of the test that shows it, .*; someone objected to GM-01\.3 on the sign-off page: settle it, .*; then run npx wf done chunk CH-02 again, and commit docs\/log\/proof\/CH-02\.md$/);
  assert.deepEqual(rest, []);
  // The latest sign-off counts over the row, in whichever chunk of the story it was given.
  write({ [PROOF]: signed(part(rows), "CH-02", 3, "done", "2026-12-21"), "docs/log/proof/CH-01.md": signed("", "CH-01", 2, "done", "2026-12-21") });
  assert.deepEqual(gaps().problems, []);
  write({ "docs/log/proof/CH-01.md": signed("", "CH-01", 1, "object", "2026-12-22") });
  assert.match(gaps().problems[0], /nothing shows GM-01\.2: .*someone objected to GM-01\.1 on/, "an objection stands over a test");
});

test("a row typed by hand proves only what it may: an open chunk's line is left alone, a closed one's is written again, and a word of its own shows nothing", () => {
  const { gaps, write } = repo({ proof: "fail", files: { [PROOF]: part([[1, "later", "CH-03"], [2, "walk"], [3, "test of R-GM-01"]]) } });
  assert.deepEqual(gaps().problems, []);
  write({ [PROOF]: part([[1, "later", "CH-01"], [2, "walked", "walked CH-01"], [3, "checked by me"]]) });
  const said = gaps().problems;
  assert.equal(said.length, 2);
  assert.match(said[0], /nothing shows GM-01\.3: /, "walked is taken at its word, as test is: the page and the board count it too");
  assert.equal(said[1], `${DONE}: CH-02 is done, and ${PROOF} leaves GM-01.1 to a chunk that is not open now; run npx wf done chunk CH-02 again, and commit ${PROOF}`);
});

test("a line another chunk left to one this branch closes is looked for in its file, whichever story it builds", () => {
  const { gaps, git, write } = repo({ proof: "fail", files: { [PROOF]: part([[1, "test"], [2, "test"], [3, "later", "CH-03"]]) } });
  assert.deepEqual(gaps().problems, [], "while CH-03 is open");
  git("switch", "-q", "main");
  git("merge", "-q", "uplink/ch-02");
  git("switch", "-q", "-c", "uplink/ch-03");
  const closed = "docs/log/proof/CH-03.md";
  write({ [ORDER]: list(), [DONE]: list(["CH-01"], ["CH-02"], ["CH-03", "GM-02"]) });
  assert.deepEqual(gaps().problems, [`${DONE}: CH-03 is done, and ${closed} does not say how GM-01.3 (left to this chunk by CH-02) was proven; run npx wf done chunk CH-03, which writes it once every gate passes, and commit it`]);
  write({ [closed]: part([[3, "not proven", "left to this chunk by CH-02"]], "CH-03") });
  assert.match(gaps().problems[0], /: CH-03 is done, and nothing shows GM-01\.3 \(left to this chunk by CH-02\): write its ID whole/);
  write({ [closed]: signed(part([[3, "not proven", "left to this chunk by CH-02"]], "CH-03"), "CH-03", 3, "done", "2026-12-22") });
  assert.deepEqual(gaps().problems, [], "signed off on that chunk's page");
  write({ [closed]: signed("", "CH-03", 3, "object", "2026-12-22"), [PROOF]: signed(part([[1, "test"], [2, "test"], [3, "later", "CH-03"]]), "CH-02", 3, "done", "2026-12-22") });
  assert.equal(gaps().problems.length, 1, "its row is missing, and the objection, kept with no row, is the chunk end's to say");
});

test("the sign-offs of a whole chunk built in lanes count for each lane this branch closes", () => {
  const rows = [[1, "test"], [2, "not proven", "nothing cites it"], [3, "test"]];
  const { gaps, write } = repo({ proof: "fail", files: { [DONE]: list(["CH-01"], ["CH-02-fe"]), "docs/log/proof/CH-02-fe.md": part(rows, "CH-02-fe"), [PROOF]: signed("", "CH-02", 2, "done", "2026-12-22") } });
  assert.deepEqual(gaps().problems, []);
  write({ [PROOF]: signed("", "CH-02", 2, "object", "2026-12-22") });
  assert.match(gaps().problems[0], /: CH-02-fe is done, and someone objected to GM-01\.2 on CH-02's sign-off page: /);
});

test("of two lanes one branch closes, the first is not asked about a line the last passed on to an open chunk", () => {
  const closed = (chunk, by) => ({ [`docs/log/proof/${chunk}.md`]: part([[3, ...by]], chunk) });
  const files = { [ORDER]: list(["CH-09", "None"]), [DONE]: list(["CH-01"], ["CH-02"], ["CH-03-fe", "None"], ["CH-03-be", "None"]), [PROOF]: part([[1, "test"], [2, "test"], [3, "later", "CH-03"]]) };
  assert.equal(repo({ proof: "fail", files }).gaps().problems.length, 2 + 1, "with no answer, both are asked, and CH-02's row names a chunk no longer open");
  const said = repo({ proof: "fail", files: { ...files, ...closed("CH-03-be", ["later", "CH-09"]) } }).gaps().problems;
  assert.ok(!said.some((each) => each.includes("CH-03-fe is done")), said.join("\n"));
});

test("with no base to compare with, warn says nothing, and fail only warns that it cannot tell, naming no chunk", () => {
  for (const proof of ["warn", "fail"]) {
    const { git, gaps } = repo({ proof });
    git("switch", "-q", "--orphan", "alone");
    git("checkout", "-q", "uplink/ch-02", "--", ".");
    git("-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "-m", "one commit");
    git("branch", "-q", "-D", "main");
    const said = gaps();
    assert.deepEqual(said.problems, []);
    assert.equal(said.warnings.length, proof === "fail" ? 1 : 0);
    if (proof === "fail") {
      assert.match(said.warnings[0], /cannot be told: there is no main here.*npx wf github sync/);
      assert.doesNotMatch(said.warnings[0], /CH-0/);
    }
  }
});

test("doc:check asks the plain rules only where no spec decides: with testdata off, a spec left over or not, and with it on and none", async () => {
  const about = (lines) => lines.filter((line) => /proven/.test(line));
  for (const [options, plain] of [[{}, true], [{ spec: true }, true], [{ testdata: "on" }, true], [{ testdata: "on", spec: true }, false]]) {
    const { root } = repo({ proof: "warn", ...options });
    const context = project(root);
    const [failed, warned] = [about(await problems(context, "2026-12-22")), about(warnings(context))];
    assert.deepEqual([failed.length, warned.length], plain ? [0, 1] : [1, 0], JSON.stringify(options));
    assert.equal(/npx wf proof/.test([...failed, ...warned][0]), !plain, "only a spec names the command that writes it alone");
  }
});

test("a sign-off that cannot be read is a gap over a test's row, and an objection is one in any case", () => {
  const { gaps, write } = repo({ proof: "fail", files: { [PROOF]: signed(part(SHOWN), "CH-02", 1, "refused", "2026-12-22") } });
  assert.match(gaps().problems[0], /: CH-02 is done, and put right the sign-off of GM-01\.1 in CH-02's file, which has Verdict "refused", not done or object: /);
  write({ [PROOF]: signed(part(SHOWN), "CH-02", 1, "Objected", "2026-12-22") });
  assert.match(gaps().problems[0], /: CH-02 is done, and someone objected to GM-01\.1 on CH-02's sign-off page: /);
});

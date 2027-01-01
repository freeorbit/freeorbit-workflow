// How a chunk's acceptance lines were shown, where no test-data spec says more: what wf done says and writes at the chunk
// end, and what the evidence page then reads, from the code while the chunk is the branch's and from its file once it is not.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { readProof, readWalks, withBypass, withPart, withWalks } from "../../docs/lib/logs/proof.mjs";
import { wanted } from "../../board/lib/wanted.mjs";
import { merge } from "../../config/lib/config.mjs";
import { runEvidence } from "../lib/evidence.mjs";
import { DONE, ORDER, done, order, repo, row } from "./fixture.mjs";

const WF = fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url));
const fileOf = (chunk) => `docs/log/proof/${chunk}.md`;
const PROOF = fileOf("CH-02");
const TEST = "tests/sign-in.sh";
const TRACK = { check: "", fullCheck: "true", sentences: "off" };
const INDEX = `# Docs\n\n| Doc | What |\n| --- | --- |\n${["log/build-order.md", "log/chunks-done.md", "log/build-order/uplink.md", "uplink/user-stories.md"].map((path) => `| [${path}](${path}) | A doc |\n`).join("")}`;
/** The one line a test shows, in a shell script, so two are left. */
const ONE = { [TEST]: "# GM-01.1\n" };
const closed = { [ORDER]: order(row("CH-03", { stories: "None" })), [DONE]: done(row("CH-01", { status: "Done" }), row("CH-02", { status: "Done" })) };
const walk = (chunk, verdict, date, note = "") => ({ chunk, verdict, who: "Sam, owner", date, note });
const signed = (chunk, ...list) => withWalks("", chunk, new Map(list.map(([id, ...rest]) => [id, walk(chunk, ...rest)])));
const rowsOf = (project, chunk = "CH-02") => [...readProof(project.read(fileOf(chunk)), chunk)].map(([id, { how }]) => `${id} ${how}`);

/** A project whose docs pass doc:check, with testdata `testdata` and tracks.proof `proof`, and wf run in it. */
function chunkEnd({ files = {}, testdata = "off", proof } = {}) {
  const project = repo({ files: { "docs/README.md": INDEX, [ORDER]: order(row("CH-02"), row("CH-03", { stories: "None" })), ...files }, config: { features: { board: "off", testdata, review: "off", screens: "off" }, tracks: { ...TRACK, ...(proof ? { proof } : {}) } } });
  // In CI, the run's own pull request and repository are not this project's.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GITHUB_")));
  const wf = (...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [WF, ...args], { cwd: project.root, encoding: "utf8", env });
    return { status, out: `${stdout}${stderr}` };
  };
  return { ...project, wf, done: (chunk = "CH-02", ...flags) => wf("done", "chunk", chunk, ...flags), has: (path) => existsSync(join(project.root, path)) };
}
/** What the evidence page says of the chunk's checks, and what it says is missing. */
function page(project, chunk = "CH-02") {
  const lines = [];
  assert.equal(runEvidence(project.project(), ["--chunk", chunk], { log: (line) => lines.push(line), env: {} }), 0);
  return { said: lines.find((line) => line.startsWith("Checks: ")).slice(8), missing: lines.filter((line) => line.startsWith("- ")), text: project.read(`.cache/evidence/${chunk}.md`) };
}
const NEVER = "- Write down how its lines were checked: npx wf done chunk CH-02, and commit docs/log/proof/CH-02.md";
const PROVE = (...ids) => `- Prove ${ids.join(", ")}, which nothing shows yet: a test that names it, a walk by hand, or a row that leaves it to a later open chunk`;
/** A line another chunk left to this one, as the page names it while nothing shows it. */
const LEFT = (chunk) => `GM-01.3 (left to this chunk by ${chunk})`;
const SETTLE = (chunk = "CH-02") => `- Settle GM-01.2, which someone objected to on ${chunk}'s sign-off page, then have it signed off again there, or on a later day`;
const LOST = (...ids) => `- Prove ${ids.join(", ")}, which nothing shows any more, though ${PROOF} says what did when the chunk closed`;
const again = (...ids) => `- Write down how ${ids.join(", ")} ${ids.length === 1 ? "is" : "are"} checked now: npx wf done chunk CH-02 again, and commit docs/log/proof/CH-02.md`;

for (const testdata of ["off", "on"]) test(`with test data ${testdata} and no spec, the chunk end names each line nothing shows, holds nothing, and writes how each was shown`, () => {
  const project = chunkEnd({ files: ONE, testdata });
  const first = project.done();
  assert.equal(first.status, 0, first.out);
  assert.match(first.out, /^WARN each acceptance line of its stories is shown [^:]*: nothing shows GM-01\.2, GM-01\.3: write each ID whole in the name of the test that shows it, or in a comment there/m);
  assert.match(first.out, /^WROTE docs\/log\/proof\/CH-02\.md: wrote CH-02's proof; commit it with the chunk\.$/m);
  assert.doesNotMatch(first.out, /walk checks/, "with no line left to a walk, there is none to ask about");
  assert.doesNotMatch(first.out, /wf testdata (trace|proof)|testdata is off|no test-data spec/);
  assert.deepEqual(rowsOf(project), ["GM-01.1 test", "GM-01.2 not proven", "GM-01.3 not proven"]);
  const text = project.read(PROOF);
  // The row is usually moved to the done list before the last run.
  project.write(closed);
  const second = project.done();
  assert.equal(second.status, 0, second.out);
  assert.match(second.out, /^OK {3}docs\/log\/proof\/CH-02\.md: CH-02's proof is as written\.$/m);
  assert.equal(project.read(PROOF), text, "a rerun changes nothing");
});

test("with tracks.proof at fail a gap holds the chunk and nothing is written, until each line is shown or left to someone; at off nothing is said, and it is written", () => {
  const held = chunkEnd({ files: ONE, proof: "fail" });
  const first = held.done();
  assert.equal(first.status, 1);
  assert.match(first.out, /^FAIL each acceptance line [^:]*: nothing shows GM-01\.2, GM-01\.3: /m);
  assert.equal(held.has(PROOF), false);
  held.write({ [PROOF]: `${signed("CH-02", ["GM-01.2", "done", "2026-12-30"])}\n## Lines no test shows\n\n| Line | By |\n| --- | --- |\n| GM-01.3 | CH-03 |\n` });
  const second = held.done();
  assert.equal(second.status, 0, second.out);
  assert.match(second.out, /^OK {3}each acceptance line/m);
  assert.deepEqual(rowsOf(held), ["GM-01.1 test", "GM-01.2 walked", "GM-01.3 later"]);
  assert.match(held.read(PROOF), /## Lines no test shows\n\n\| Line \| By \|/, "the row typed by hand stays");

  const off = chunkEnd({ files: ONE, proof: "off" });
  const { status, out } = off.done();
  assert.equal(status, 0, out);
  assert.match(out, /^SKIP each acceptance line [^:]*: tracks\.proof is off$/m);
  assert.deepEqual(rowsOf(off), ["GM-01.1 test", "GM-01.2 not proven", "GM-01.3 not proven"]);
});

test("a chunk with no acceptance line, and a follow-up to one closed before this was kept, are skipped and write nothing", () => {
  const project = chunkEnd({ files: { ...ONE, [DONE]: done(row("CH-01", { status: "Done" })) }, proof: "fail" });
  const none = project.done("CH-03");
  assert.match(none.out, /^SKIP each acceptance line [^:]*: its stories have no acceptance line$/m);
  const later = project.done("CH-01", "--follow-up");
  assert.equal(later.status, 0, later.out);
  assert.match(later.out, /^SKIP each acceptance line [^:]*: it closed before its proof was written down$/m);
  assert.deepEqual([project.has(fileOf("CH-03")), project.has(fileOf("CH-01"))], [false, false]);
});

test("the proof goes in beside the sign-offs and a bypass, and one that passes now is taken out without it", () => {
  const before = withBypass(signed("CH-02", ["GM-01.3", "done", "2026-12-30", "fine"]), "CH-02", { who: "sam", date: "2026-12-30", reason: "CI only" });
  const project = chunkEnd({ files: { ...ONE, [PROOF]: before } });
  const { status, out } = project.done();
  assert.equal(status, 0, out);
  assert.match(out, /its earlier bypass is taken out/);
  const text = project.read(PROOF);
  assert.deepEqual(text.match(/^## .+$/gm), ["## CH-02", "## Walks"]);
  assert.equal(readWalks(text).get("GM-01.3").note, "fine");
  assert.deepEqual(rowsOf(project), ["GM-01.1 test", "GM-01.2 not proven", "GM-01.3 walked"]);
});

test("the page reads an open chunk from the code, names each line nothing shows once, and links no file there is not", () => {
  const project = repo({ files: ONE });
  const open = page(project);
  assert.equal(open.said, "1 of 3 promises checked: 1 by a test.");
  assert.deepEqual(open.missing, [PROVE("GM-01.2", "GM-01.3")]);
  assert.match(open.text, /\| GM-01\.1 \| A code works once \| test \| the test file tests\/sign-in\.sh \|/);
  assert.match(open.text, /\| GM-01\.2 \| Kept on restart \| not proven \| nothing cites it \|/);
  assert.doesNotMatch(open.text, /docs\/log\/proof/);
  project.write({ [PROOF]: `${signed("CH-02", ["GM-01.2", "object", "2026-12-30", "It signed me out"])}\n## Lines no test shows\n\n| Line | By |\n| --- | --- |\n| GM-01.3 | walk |\n` });
  assert.deepEqual(page(project).missing, [SETTLE(), "- Ask the owner to try GM-01.3 by hand and sign off"]);
});

test("a chunk this branch closed is read from the code too, and asks for its file where it was not written or says otherwise", () => {
  const project = chunkEnd();
  project.git("switch", "-q", "-c", "uplink/tidy");
  project.write(closed);
  const never = page(project);
  assert.deepEqual([never.said, never.missing], ["3 of 3 promises checked: 3 by a test.", [NEVER]]);
  assert.equal(project.done().status, 0);
  assert.deepEqual(page(project).missing, []);
  project.commit("closed");
  // A test that moved, or another beside it, is no reason to ask; one taken out, and a line added, are.
  project.write({ "tests/more.sh": "\n\n# GM-01.1\n" });
  assert.deepEqual(page(project).missing, []);
  project.write({ [TEST]: "# GM-01.1 GM-01.2\n", "docs/uplink/user-stories.md": `${project.read("docs/uplink/user-stories.md")}- Says who signed in\n` });
  const changed = page(project);
  assert.equal(changed.said, "2 of 4 promises checked: 2 by a test.");
  assert.deepEqual(changed.missing, [PROVE("GM-01.3", "GM-01.4"), again("GM-01.3", "GM-01.4")]);
  assert.equal(project.done().status, 0);
  assert.deepEqual(page(project).missing, [PROVE("GM-01.3", "GM-01.4")], "once written again, only the proof itself is missing");
});

test("a line left to another chunk than its file says is written down again", () => {
  const typed = (chunk) => `## Lines no test shows\n\n| Line | By |\n| --- | --- |\n| GM-01.3 | ${chunk} |\n`;
  const project = chunkEnd({ files: { [TEST]: "# GM-01.1 GM-01.2\n", [ORDER]: order(row("CH-02"), row("CH-03", { stories: "None" }), row("CH-04", { stories: "None" })), [PROOF]: typed("CH-03") } });
  project.done();
  assert.deepEqual(page(project).missing, []);
  project.write({ [PROOF]: project.read(PROOF).replace("| GM-01.3 | CH-03 |", "| GM-01.3 | CH-04 |") });
  assert.deepEqual(page(project).missing, [again("GM-01.3")]);
});

test("a chunk closed before is not known, with nothing missing, on a branch named after it too, and what was signed off is said", () => {
  const NOT_KNOWN = "Not known: how its lines were checked was not written down when it was closed. To write it from the code as it is now: npx wf proof --chunk CH-02";
  const old = repo({ files: { ...closed, ...ONE } });
  for (const go of [() => {}, () => old.git("switch", "-q", "main")]) {
    go();
    const { said, missing, text } = page(old);
    assert.deepEqual([said, missing], [NOT_KNOWN, []]);
    assert.match(text, /\| GM-01\.2 \| Kept on restart \| not in the record \| {2}\|/);
  }
  const walked = page(repo({ files: { ...closed, [PROOF]: signed("CH-02", ["GM-01.2", "done", "2026-12-30", "kept"]) } }));
  assert.deepEqual([walked.said, walked.missing], [`1 of 3 promises checked: 1 by a person. ${NOT_KNOWN}`, []]);
  assert.match(walked.text, /\| GM-01\.2 \| Kept on restart \| not in the record \| done, Sam, owner, 2026-12-30, in CH-02, kept \|/);
});

test("once closed, a chunk's file is read as it was written, and a line signed off since counts, over an objection too, in whichever chunk it was", () => {
  const PART = "Stories: GM-01.\n\n### Story GM-01\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n| GM-01.1 | test | t |\n| GM-01.2 | objected | Sam, owner, 2026-12-20, in CH-02 |\n| GM-01.3 | not proven | nothing cites it |";
  const before = withPart(signed("CH-02", ["GM-01.2", "object", "2026-12-20"]), "CH-02", PART);
  const project = repo({ files: { ...closed, ...ONE, [PROOF]: before } });
  assert.deepEqual(page(project).missing, [SETTLE(), PROVE("GM-01.3")]);
  const here = withWalks(before, "CH-02", new Map([["GM-01.2", walk("CH-02", "done", "2026-12-21")]]));
  project.write({ [PROOF]: here, [fileOf("CH-01")]: signed("CH-01", ["GM-01.3", "done", "2026-12-22"]) });
  const settled = page(project);
  assert.deepEqual([settled.said, settled.missing], ["3 of 3 promises checked: 1 by a test and 2 by a person.", []]);
  project.write({ [fileOf("CH-01")]: signed("CH-01", ["GM-01.2", "object", "2026-12-23"], ["GM-01.3", "done", "2026-12-22"]) });
  assert.deepEqual(page(project).missing, [SETTLE("CH-01")], "an objection after the sign-off stands");
  rmSync(join(project.root, TEST));
  const gone = page(project);
  assert.match(gone.said, /^2 of 3 promises checked: 1 by a test /, "the file is its record, whatever the code is now");
  assert.deepEqual(gone.missing, [SETTLE("CH-01"), LOST("GM-01.1")], "and what it says was shown, and nothing shows now, is named, as the follow-up's end holds it");
});

/** The proof file of a chunk whose rows are [line's number, how, by]. */
const filed = (chunk, rows, text = "") => withPart(text, chunk, `### Story GM-01\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n${rows.map(([id, how, by = "x"]) => `| GM-01.${id} | ${how} | ${by} |`).join("\n")}`);
/** How many of GM-01's lines the client's board says were checked. */
function onBoard(project) {
  const context = project.project();
  const story = wanted({ ...context, config: merge(context.config, { board: { boardId: "42", proof: "steps" } }) }).find(({ id }) => id === "GM-01");
  return { checked: story.comment.match(/Checked by an automated test|checked this by hand/g)?.length ?? 0, text: story.comment };
}

test("the page of a lane merged first counts what the other lane's test shows since, as the board does", () => {
  const lanes = (fe, be, more = {}) => repo({ files: { [ORDER]: order(row("CH-03", { stories: "None" })), [DONE]: done(row("CH-02-fe", { status: "Done" }), row("CH-02-be", { status: "Done" })), [fileOf("CH-02-fe")]: filed("CH-02-fe", fe), [fileOf("CH-02-be")]: filed("CH-02-be", be), ...more } });
  const gap = [[1, "test"], [2, "not proven", "nothing cites it"], [3, "not proven", "nothing cites it"]];
  const shown = [[1, "test"], [2, "test"], [3, "test"]];
  const merged = lanes(gap, shown);
  const fe = page(merged, "CH-02-fe");
  assert.deepEqual([fe.said, fe.missing], ["3 of 3 promises checked: 3 by a test.", []]);
  assert.match(fe.text, /\| GM-01\.2 \| Kept on restart \| test \| the test file tests\/sign-in\.sh \|/);
  assert.equal(onBoard(merged).checked, 3);
  // Whichever lane the done list has last, and with the file of neither naming the test.
  for (const project of [lanes(shown, gap), lanes(gap, gap)]) assert.deepEqual([page(project, "CH-02-fe").said, page(project, "CH-02-be").said, onBoard(project).checked], ["3 of 3 promises checked: 3 by a test.", "3 of 3 promises checked: 3 by a test.", 3]);
  // No test names the last line now: what the other lane's file says of it stands.
  const gone = lanes(gap, [[1, "test"], [2, "test", "t"], [3, "walk", "on the sign-off page"]], { [TEST]: "# GM-01.1\n" });
  const kept = page(gone, "CH-02-fe");
  assert.deepEqual([kept.said, kept.missing], ["2 of 3 promises checked: 2 by a test.", ["- Ask the owner to try GM-01.3 by hand and sign off"]]);
  assert.match(kept.text, /\| GM-01\.2 \| Kept on restart \| test \| t, as CH-02-be's file says \|/);
  const nothing = lanes(gap, gap, { [TEST]: "# GM-01.1\n" });
  assert.deepEqual(page(nothing, "CH-02-fe").missing, [PROVE("GM-01.2", "GM-01.3")]);
  assert.equal(onBoard(nothing).checked, 1);
});

test("a sign-off page for a whole chunk built in lanes is on each lane's page, open or closed, and on the board", () => {
  const gap = [[1, "test"], [2, "not proven", "nothing cites it"], [3, "not proven", "nothing cites it"]];
  const project = repo({ files: { ...ONE, [ORDER]: order(row("CH-02-be")), [DONE]: done(row("CH-02-fe", { status: "Done" })), [fileOf("CH-02-fe")]: filed("CH-02-fe", gap), [PROOF]: signed("CH-02", ["GM-01.2", "object", "2026-12-30"], ["GM-01.3", "done", "2026-12-30"]) } });
  for (const lane of ["CH-02-fe", "CH-02-be"]) {
    const { said, missing } = page(project, lane);
    assert.deepEqual([said, missing], ["2 of 3 promises checked: 1 by a test and 1 by a person.", [SETTLE()]], lane);
  }
  assert.equal(onBoard(project).checked, 2);
  assert.match(onBoard(project).text, /objected on 30 Dec/);
});

/** GM-01 as it is, and a second story with no acceptance line, for a chunk that builds another one. */
const SECOND = { "docs/uplink/user-stories.md": "### GM-01. Sign in\n\nAs a user, I want it.\n\nAcceptance:\n\n- A code works once\n- Kept on restart\n- Looks right\n\n### GM-02. Sign out\n\nAs a user, I want it.\n" };

test("a line left to a later chunk is on that one's page, and once it closed the first chunk's page and the board follow what its file says", () => {
  const two = (...chunks) => chunks.map(([chunk, stories]) => row(chunk, { stories, status: "Done" }));
  const left = filed("CH-02", [[1, "test"], [2, "test"], [3, "later", "CH-05"]]);
  const files = { ...SECOND, [TEST]: "# GM-01.1 GM-01.2\n", [ORDER]: order(row("CH-05", { stories: "GM-02" }), row("CH-07", { stories: "None" })), [DONE]: done(...two(["CH-02", "GM-01"])), [PROOF]: left };
  const project = chunkEnd({ files, proof: "fail" });
  project.git("switch", "-q", "main");
  project.git("merge", "-q", "uplink/ch-02-sign-in");
  project.git("switch", "-q", "-c", "uplink/ch-05");
  assert.equal(page(project).said, "2 of 3 promises checked: 2 by a test. 1 left to a later chunk.");
  assert.deepEqual(page(project, "CH-05").missing, [PROVE(LEFT("CH-02"))]);
  const held = project.done("CH-05");
  assert.equal(held.status, 1);
  assert.match(held.out, /^FAIL each acceptance line [^:]*: nothing shows GM-01\.3 \(left to this chunk by CH-02\): /m);
  // Closed by hand, with no file: the first chunk's page no longer counts on it.
  project.write({ [ORDER]: order(row("CH-07", { stories: "None" })), [DONE]: done(...two(["CH-02", "GM-01"], ["CH-05", "GM-02"])) });
  assert.match(project.wf("doc:check").out, /CH-05 is done, and docs\/log\/proof\/CH-05\.md does not say how GM-01\.3 \(left to this chunk by CH-02\) was proven/);
  assert.deepEqual(page(project).missing, ["- Say how GM-01.3 was checked: it was left to a chunk that is not open now"]);
  // Passed on to the next, then signed off on the page of the one it was left to.
  project.write({ [fileOf("CH-05")]: "# Proof of CH-05\n\n## Lines no test shows\n\n| Line | By |\n| --- | --- |\n| GM-01.3 | CH-07 |\n" });
  assert.equal(project.done("CH-05").status, 0);
  assert.deepEqual([page(project).missing, page(project, "CH-05").said], [[], "0 of 1 promise checked. 1 left to a later chunk."]);
  assert.match(onBoard(project).text, /planned for a later part of the work/);
  project.write({ [fileOf("CH-05")]: withWalks(project.read(fileOf("CH-05")), "CH-05", new Map([["GM-01.3", walk("CH-05", "done", "2026-12-30")]])) });
  assert.equal(page(project).said, "3 of 3 promises checked: 2 by a test and 1 by a person.");
  assert.equal(onBoard(project).checked, 3);
  // Once it is merged its page still has the line, from its file.
  assert.equal(project.done("CH-05").status, 0);
  project.commit("CH-05 done");
  project.git("switch", "-q", "main");
  project.git("merge", "-q", "uplink/ch-05");
  assert.equal(page(project, "CH-05").said, "1 of 1 promise checked: 1 by a person.");
});

test("a line a lane left to its whole chunk is asked about in the last lane to close, and overdue once every lane is done", () => {
  const lanes = { [ORDER]: order(row("CH-02-be", { stories: "GM-02" })), [DONE]: done(row("CH-02-fe", { status: "Done" })) };
  const project = chunkEnd({ files: { ...SECOND, ...lanes, [TEST]: "# GM-01.1 GM-01.2\n", [fileOf("CH-02-fe")]: filed("CH-02-fe", [[1, "test"], [2, "test"], [3, "later", "CH-02"]]) } });
  assert.deepEqual([page(project, "CH-02-fe").missing, page(project, "CH-02-be").missing], [[], [PROVE(LEFT("CH-02-fe"))]]);
  assert.match(project.done("CH-02-be").out, /^WARN each acceptance line [^:]*: nothing shows GM-01\.3 \(left to this chunk by CH-02-fe\): /m);
  rmSync(join(project.root, fileOf("CH-02-be")));
  project.write({ [ORDER]: order(), [DONE]: done(row("CH-02-fe", { status: "Done" }), row("CH-02-be", { status: "Done", stories: "GM-02" })) });
  assert.deepEqual(page(project, "CH-02-fe").missing, ["- Say how GM-01.3 was checked: it was left to a chunk that is not open now"]);
});

test("a proof file, or its folder, that is a link out of the project is neither read nor written by the chunk end", { skip: process.platform === "win32" && "Windows lets only some users make a link" }, () => {
  for (const [what, link] of [["a linked file", "CH-02.md"], ["a linked folder", ""]]) for (const spec of [{}, { "docs/uplink/test-data/README.md": "# Test data\n" }]) {
    const project = chunkEnd({ files: { ...spec, ...(Object.keys(spec).length ? { "docs/README.md": `${INDEX}| [spec](uplink/test-data/README.md) | A doc |\n` } : {}) }, testdata: Object.keys(spec).length ? "on" : "off" });
    const away = mkdtempSync(join(tmpdir(), "wf-away-"));
    writeFileSync(join(away, "CH-02.md"), "my own settings\n");
    mkdirSync(join(project.root, link ? "docs/log/proof" : "docs/log"), { recursive: true });
    symlinkSync(link ? join(away, link) : away, join(project.root, "docs/log/proof", link));
    project.commit("linked");
    const { status, out } = project.done();
    assert.equal(status, 1, `${what}: ${out}`);
    assert.match(out, /^FAIL [^\n]*docs\/log\/proof\/CH-02\.md leads out of the project, or to nothing, by a link, so it is neither read nor written/m, what);
    assert.deepEqual([readdirSync(away), readFileSync(join(away, "CH-02.md"), "utf8")], [["CH-02.md"], "my own settings\n"], what);
  }
});

test("the walk checks are asked about only while a line waits for one", () => {
  const typed = `# Proof of CH-02\n\n## Lines no test shows\n\n| Line | By |\n| --- | --- |\n| GM-01.3 | walk |\n`;
  const project = chunkEnd({ files: { [TEST]: "# GM-01.1 GM-01.2\n", [PROOF]: typed } });
  assert.match(project.done().out, /^ASK {2}Are the chunk's walk checks, which `wf evidence --chunk` lists, /m);
  project.write({ [TEST]: "# GM-01.1 GM-01.2 GM-01.3\n" });
  assert.doesNotMatch(project.done().out, /walk checks/);
});

test("the page says why a row does not leave its line to a later chunk, names a line whose sign-off cannot be read, and lists every line", () => {
  const typed = (by) => `## Lines no test shows\n\n| Line | By |\n| --- | --- |\n| GM-01.3 | ${by} |\n`;
  const project = repo({ files: { ...ONE, [PROOF]: typed("CH-99") } });
  assert.deepEqual(page(project).missing, [PROVE("GM-01.2", "GM-01.3 (By names CH-99, which is not an open chunk)")]);
  const misread = signed("CH-02", ["GM-01.1", "refused", "2026-12-30"]);
  const RIGHT = `- Put right the sign-off of GM-01.1 in CH-02's file, which has Verdict "refused", not done or object`;
  project.write({ [PROOF]: misread });
  assert.deepEqual(page(project).missing, [PROVE("GM-01.2", "GM-01.3"), RIGHT]);
  // The same once it is closed on the base, where its file is the record, and on the board.
  const merged = repo({ files: { ...closed, ...ONE, [PROOF]: withWalks(filed("CH-02", [[1, "test"], [2, "walk"], [3, "walk"]]), "CH-02", readWalks(misread)) } });
  const shut = page(merged);
  assert.deepEqual([shut.said, shut.missing], ["0 of 3 promises checked.", ["- Ask the owner to try GM-01.2, GM-01.3 by hand and sign off", RIGHT]]);
  assert.match(shut.text, /\| its sign-off in CH-02's file has Verdict "refused", not done or object \|/);
  assert.equal(onBoard(merged).checked, 0);
  const many = repo({ files: { ...ONE, "docs/uplink/user-stories.md": `### GM-01. Sign in\n\nAs a user, I want it.\n\nAcceptance:\n\n${"- A line\n".repeat(80)}` } });
  const { missing, text } = page(many);
  const last = Array.from({ length: 79 }, (_, i) => `GM-01.${i + 2}`);
  assert.deepEqual(missing, [PROVE(...last)]);
  assert.ok(text.includes(`\n${PROVE(...last)}\n`), "the page cuts none of them off either");
});

for (const testdata of ["off", "on"]) test(`with test data ${testdata} and no spec, doc:check passes the file the chunk end wrote, whatever a test it quotes is named`, () => {
  const project = chunkEnd({ testdata, files: { "src/card.test.js": '// GM-01.1\nit("refuses a card that expires 2999-06-30 | GM-77", () => {});\n' } });
  const first = project.done();
  assert.equal(first.status, 0, first.out);
  assert.match(project.read(PROOF), /2999-06-30 .*GM-77/, "the name is in the file");
  const check = project.wf("doc:check");
  assert.equal(check.status, 0, check.out);
  assert.equal(project.done().status, 0, "and a second run passes too");
  // What a person writes in the file is still held.
  project.write({ [PROOF]: `${project.read(PROOF)}\n## Notes\n\nSeen on 2999-06-30 for GM-77.\n` });
  const held = project.wf("doc:check");
  assert.equal(held.status, 1);
  assert.match(held.out, /2999-06-30 is after today/);
  assert.match(held.out, /no story GM-77/);
});

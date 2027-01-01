import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { proofReader, storyProof } from "../../board/lib/proof.mjs";
import { projectStories } from "../../docs/lib/stories.mjs";
import { readByHand, readProof, readWalks, withBypass, withPart, withWalks } from "../../docs/lib/logs/proof.mjs";
import { closedRows, gate, liveRows, plainLines, walksLeft, writeProof } from "../lib/plain.mjs";
import { latestWalks, proofFiles, rowKind, standsAs } from "../lib/files.mjs";
import { hasSpec, plainProof } from "../lib/rule.mjs";
import { chunkTrace } from "../lib/trace.mjs";

const ORDER = "docs/log/build-order.md";
const DONE = "docs/log/chunks-done.md";
const proofOf = (chunk) => `docs/log/proof/${chunk}.md`;
const HEAD = "| Chunk | Title | Who | Stories | Status |\n| --- | --- | --- | --- | --- |\n";
const rows = (...chunks) => `# List\n\n${HEAD}${chunks.map((each) => { const [chunk, stories = "GM-01"] = [each].flat(); return `| ${chunk} | Sign in | developer | ${stories} | In progress |\n`; }).join("")}`;
const STORY = "### GM-01. Sign in\n\nAs a user, I want it.\n\nAcceptance:\n\n- A code works once\n- Kept on restart\n- Looks right\n- Money is safe. Risk: high (money)\n- Removed (2026-11-14).\n\n### GM-02. Sign out\n\nAs a user, I want it.\n";
const walked = (chunk, ...signed) => withWalks("", chunk, new Map(signed.map(([id, verdict, date, note = ""]) => [id, { chunk, verdict, who: "Sam, owner", date, note }])));
const byHand = (text, ...typed) => `${text}\n## Lines no test shows\n\n| Line | By |\n| --- | --- |\n${typed.map(([id, by]) => `| ${id} | ${by} |\n`).join("")}`;

/** A chunk's proof as its rows, each [line's number, how, by], with `more` under them. */
const part = (chunk, ...list) => withPart("", chunk, `### Story GM-01\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n${list.map(([id, how, by = "x"]) => `| GM-01.${id} | ${how} | ${by} |`).join("\n")}`);

/** A project on disk with CH-02 and CH-03 open and no docs folder for its area, as the plain rules see it: its context, and the three things asked of a chunk. */
function repo(files = {}, settings = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-plain-"));
  const config = merge(DEFAULTS, { areas: [{ id: "uplink", prefix: "GM" }], stories: { files: ["stories.md"] }, ...settings });
  const texts = { "stories.md": STORY, [ORDER]: rows("CH-02", "CH-03"), [DONE]: rows("CH-01"), "tests/sign-in.sh": "# GM-01.1\n", ...files };
  const write = (more) => {
    for (const [path, text] of Object.entries(more)) {
      texts[path] = text;
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
  };
  write(texts);
  const read = (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : "");
  const ctx = () => ({ root, config, tracked: Object.keys(texts), files: read });
  return {
    config, read, write, ctx,
    trace: (chunk = "CH-02") => chunkTrace(ctx(), chunk, read).found,
    gate: (chunk = "CH-02", options = {}) => gate(ctx(), chunk, { read, ...options }),
    done: (chunk = "CH-02", options = {}) => writeProof(ctx(), chunk, { read, ...options }),
    row: (id, chunk = "CH-02") => { const { how, by } = readProof(read(proofOf(chunk)), chunk).get(id); return `${how}: ${by}`; },
  };
}
const ids = (list) => list.map((each) => each.id);

test("the one rule: plain unless testdata is on and some area with a docs folder has a spec", () => {
  const config = { areas: [{ id: "a", prefix: "AA" }, { id: "b", prefix: "BB", docs: "docs/b" }] };
  const read = (there) => (path) => (path === there ? "# Test data\n" : "");
  const on = new Set(["testdata"]);
  const [spec, none] = [read("docs/b/test-data/README.md"), read("docs/a/test-data/README.md")];
  assert.deepEqual([hasSpec(config, spec), hasSpec(config, none)], [true, false]);
  assert.deepEqual([plainProof(config, on, spec), plainProof(config, on, none)], [false, true]);
  assert.equal(plainProof(config, new Set(), spec), true, "a spec left from before is not read once testdata is off");
});

test("every line nothing shows is named, whatever its risk, in an area with no docs folder too", () => {
  const { trace, gate: asked } = repo();
  const found = trace();
  assert.deepEqual([ids(found.proven), ids(found.unproven), ids(found.low)], [["GM-01.1"], ["GM-01.2", "GM-01.3", "GM-01.4"], []], "the removed line is no line");
  assert.deepEqual(asked(), { status: "WARN", note: "nothing shows GM-01.2, GM-01.3, GM-01.4: write each ID whole in the name of the test that shows it, or in a comment there (of \"GM-01.2 to 4\" only GM-01.2 is read), have the owner sign it off, or give it a row under \"## Lines no test shows\" in docs/log/proof/CH-02.md, with walk or a later open chunk" });
});

test("tracks.proof says what the gate does with a gap: warn names it, fail holds, off says nothing; the file is written in each", () => {
  for (const [proof, status] of [[undefined, "WARN"], ["warn", "WARN"], ["fail", "FAIL"], ["off", "SKIP"]]) {
    const made = repo({}, { tracks: { proof } });
    assert.equal(made.gate().status, status, String(proof));
    assert.deepEqual(made.done(), { status: "OK", note: "docs/log/proof/CH-02.md: wrote CH-02's proof; commit it with the chunk.", wrote: true });
    assert.equal(made.row("GM-01.4"), "not proven: nothing cites it");
    assert.equal(made.row("GM-01.1"), "test: the test file tests/sign-in.sh");
    assert.deepEqual(made.done(), { status: "OK", note: "docs/log/proof/CH-02.md: CH-02's proof is as written.", wrote: false }, "a rerun changes nothing");
  }
});

test("a signed-off walk proves its line, and an objection stands over a test until the line is signed off again", () => {
  const made = repo({ [proofOf("CH-02")]: walked("CH-02", ["GM-01.1", "object", "2026-12-20", "it let me in twice"], ["GM-01.2", "done", "2026-12-20", "kept"]) });
  assert.deepEqual([ids(made.trace().proven), ids(made.trace().unproven)], [["GM-01.2"], ["GM-01.1", "GM-01.3", "GM-01.4"]]);
  const { note } = made.gate();
  assert.match(note, /^nothing shows GM-01\.3, GM-01\.4: [^;]*; someone objected to GM-01\.1 on CH-02's sign-off page: settle it, then have it signed off again there, or for any chunk of its story on a later day$/, "an objection is named once, as one");
  made.done();
  assert.equal(made.row("GM-01.1"), 'objected: Sam, owner, 2026-12-20, in CH-02: "it let me in twice"');
  assert.equal(made.row("GM-01.2"), 'walked: Sam, owner, 2026-12-20, in CH-02: "kept"');
  assert.equal(readWalks(made.read(proofOf("CH-02"))).size, 2, "the sign-offs are kept beside the rows");
  made.write({ [proofOf("CH-02")]: withWalks(made.read(proofOf("CH-02")), "CH-02", new Map([["GM-01.1", { chunk: "CH-02", verdict: "done", who: "Sam, owner", date: "2026-12-21", note: "" }]])) });
  assert.match(made.gate().note, /^(?!.*objected)/);
  made.done();
  assert.equal(made.row("GM-01.1"), "test: the test file tests/sign-in.sh");
});

test("a walk signed off in another chunk of the same story counts, and the client still reads who checked it once the later file is written", () => {
  const made = repo({ [ORDER]: rows("CH-02", ["CH-05", "GM-02"]), [proofOf("CH-01")]: walked("CH-01", ["GM-01.3", "done", "2026-12-30", "looks fine"]), [proofOf("CH-05")]: walked("CH-05", ["GM-01.4", "done", "2026-12-30"]) }, { tracks: { proof: "fail" }, board: { proof: "steps" } });
  assert.match(made.gate().note, /^nothing shows GM-01\.2, GM-01\.4: /, "a chunk that builds another story signs nothing off for this one");
  made.done("CH-01");
  made.done("CH-02");
  assert.equal(made.row("GM-01.3"), 'walked: Sam, owner, 2026-12-30, in CH-01: "looks fine"');
  const board = storyProof(proofReader(made.config, made.read, { plain: true }), projectStories(made.ctx())[0], [{ chunk: "CH-01", state: "done" }, { chunk: "CH-02", state: "done" }], "steps");
  const { mark, said } = board.lines.find((line) => line.id === "GM-01.3");
  assert.equal(mark, "checked");
  assert.match(said, /by hand on 30 Dec/);
});

test("across lanes and chunks the latest sign-off of a line counts, an objection too, and of two on a day an objection", () => {
  const made = (fe, be) => repo({ [ORDER]: rows("CH-02-fe", "CH-02-be"), [proofOf("CH-02-fe")]: walked("CH-02-fe", ["GM-01.3", ...fe]), [proofOf("CH-02-be")]: be ? walked("CH-02-be", ["GM-01.3", ...be]) : "" });
  for (const [what, fe, be, how] of [
    ["signed off in one lane, for both", ["done", "2026-12-21"], null, /^walked: Sam, owner, 2026-12-21, in CH-02-fe/],
    ["objected to after it was signed off", ["done", "2026-12-20"], ["object", "2026-12-21"], /^objected: Sam, owner, 2026-12-21, in CH-02-be/],
    ["settled in the other lane", ["done", "2026-12-22"], ["object", "2026-12-21"], /^walked: Sam, owner, 2026-12-22, in CH-02-fe/],
    ["both on one day", ["object", "2026-12-21"], ["done", "2026-12-21"], /^objected: Sam, owner, 2026-12-21, in CH-02-fe/],
    ["both on one day, the other way round", ["done", "2026-12-21"], ["object", "2026-12-21"], /^objected: Sam, owner, 2026-12-21, in CH-02-be/],
  ]) for (const lane of ["CH-02-fe", "CH-02-be"]) {
    const project = made(fe, be);
    project.done(lane);
    assert.match(project.row("GM-01.3", lane), how, `${what}, from ${lane}`);
  }
});

test("a sign-off page for a whole chunk built in lanes counts in each lane, an objection too, and on the board", () => {
  const made = repo({ [ORDER]: rows("CH-03", "CH-02-fe", "CH-02-be"), "tests/sign-in.sh": "# GM-01.1 GM-01.3 GM-01.4\n", [proofOf("CH-02")]: walked("CH-02", ["GM-01.2", "done", "2026-12-30"], ["GM-01.3", "object", "2026-12-30", "it flickers"]) }, { tracks: { proof: "fail" } });
  const board = () => storyProof(proofReader(made.config, made.read, { plain: true }), projectStories(made.ctx())[0], [{ chunk: "CH-02-fe", state: "todo" }, { chunk: "CH-02-be", state: "todo" }], "steps").lines.map(({ mark }) => mark);
  for (const lane of ["CH-02-fe", "CH-02-be"]) {
    assert.deepEqual(made.gate(lane), { status: "FAIL", note: "someone objected to GM-01.3 on CH-02's sign-off page: settle it, then have it signed off again there, or for any chunk of its story on a later day" });
    made.done(lane);
    assert.match(made.row("GM-01.2", lane), /^walked: Sam, owner, 2026-12-30, in CH-02$/);
  }
  assert.deepEqual(board(), ["checked", "checked", "disputed", "checked"]);
  // Settled on the same page, on the same day.
  made.write({ [proofOf("CH-02")]: withWalks(made.read(proofOf("CH-02")), "CH-02", new Map([["GM-01.3", { chunk: "CH-02", verdict: "done", who: "Sam, owner", date: "2026-12-30", note: "" }]])) });
  assert.equal(made.gate("CH-02-fe").status, "OK");
  assert.deepEqual(board(), ["checked", "checked", "checked", "checked"]);
  const other = repo({ [ORDER]: rows(["CH-02-fe", "GM-02"]), [proofOf("CH-02")]: walked("CH-02", ["GM-01.2", "done", "2026-12-30"]) });
  assert.equal(other.trace("CH-02-fe").proven.length, 0, "one for lanes of another story signs nothing off for this one");
});

test("an objection and a sign-off on one day in two chunks leaves the objection standing, and signing off where it is, or later, settles it", () => {
  const made = (one, two) => repo({ "tests/sign-in.sh": "# GM-01.1 GM-01.2 GM-01.4\n", [proofOf("CH-01")]: walked("CH-01", ["GM-01.3", ...one]), [proofOf("CH-02")]: walked("CH-02", ["GM-01.3", ...two]) }, { tracks: { proof: "fail" } }).gate();
  const [object, done] = [["object", "2026-12-20"], ["done", "2026-12-20"]];
  assert.match(made(object, done).note, /^someone objected to GM-01\.3 on CH-01's sign-off page: /);
  assert.match(made(done, object).note, /^someone objected to GM-01\.3 on CH-02's sign-off page: /);
  assert.equal(made(done, done).status, "OK", "signed off again in the chunk that holds the objection");
  assert.equal(made(object, ["done", "2026-12-21"]).status, "OK", "or in any chunk on a later day");
  const two = repo({ "tests/sign-in.sh": "", [proofOf("CH-01")]: walked("CH-01", ["GM-01.1", "object", "2026-12-20"]), [proofOf("CH-02")]: walked("CH-02", ["GM-01.2", "object", "2026-12-20"]) });
  assert.match(two.gate().note, /; someone objected to GM-01\.1 on CH-01's sign-off page, and to GM-01\.2 on CH-02's sign-off page: settle it, /);
});

test("a line left to a later chunk is asked about when that one closes, whichever story it builds, and may be shown, signed off, or passed on there", () => {
  const made = repo({ [ORDER]: rows("CH-02", ["CH-05", "GM-02"], ["CH-06", "None"]), "tests/sign-in.sh": "# GM-01.1 GM-01.2\n", [proofOf("CH-02")]: byHand("", ["GM-01.3", "CH-05"], ["GM-01.4", "CH-05"]) }, { tracks: { proof: "fail" } });
  assert.equal(made.gate("CH-02").status, "OK");
  assert.match(made.gate("CH-05").note, /^nothing shows GM-01\.3 \(left to this chunk by CH-02\), GM-01\.4 \(left to this chunk by CH-02\): write each ID whole/, "while CH-02 is open");
  made.done("CH-02");
  made.write({ [ORDER]: rows(["CH-05", "GM-02"], ["CH-06", "None"]), [DONE]: rows("CH-01", "CH-02"), [proofOf("CH-02")]: made.read(proofOf("CH-02")).replace(/\n## Lines no test shows[^]*/, "\n") });
  assert.match(made.gate("CH-05").note, /^nothing shows GM-01\.3 \(left /, "and once it is done, from its proof, its typed row gone");
  assert.match(plainLines(made.trace("CH-05"), "x").join("\n"), /^CH-05: 2 acceptance lines for its stories \(GM-02\) and those left to it by another chunk \(GM-01\.3, GM-01\.4\)\./);
  assert.equal(made.gate("CH-06").status, "SKIP");
  made.write({ "tests/sign-in.sh": "# GM-01.1 GM-01.2 GM-01.3\n", [proofOf("CH-05")]: walked("CH-05", ["GM-01.4", "done", "2026-12-30"]) });
  assert.equal(made.gate("CH-05").status, "OK");
  made.done("CH-05");
  assert.match(made.read(proofOf("CH-05")), /^Stories: GM-02\. Left to it by another chunk: GM-01\.3, GM-01\.4\.$/m);
  assert.deepEqual([made.row("GM-01.3", "CH-05"), made.row("GM-01.4", "CH-05")], ["test: the test file tests/sign-in.sh", "walked: Sam, owner, 2026-12-30, in CH-05"]);
  made.write({ [proofOf("CH-05")]: byHand("", ["GM-01.4", "CH-06"]) });
  assert.equal(made.gate("CH-05").status, "OK", "passed on");
  assert.match(made.gate("CH-06").note, /^nothing shows GM-01\.4 \(left to this chunk by CH-05\)/, "and asked about there, though it builds no story");
});

test("a line left to a chunk built in lanes is asked about in the last lane to close, and not again once that one answered", () => {
  const texts = { [ORDER]: rows("CH-02-fe", ["CH-02-be", "GM-02"]), "tests/sign-in.sh": "# GM-01.1 GM-01.2 GM-01.4\n", [proofOf("CH-02-fe")]: byHand("", ["GM-01.3", "CH-02"]) };
  const made = repo(texts, { tracks: { proof: "fail" } });
  assert.deepEqual([made.gate("CH-02-fe").status, made.gate("CH-02-be").status], ["OK", "SKIP"], "the other lane is open, whichever closes first");
  made.done("CH-02-fe");
  made.write({ [ORDER]: rows(["CH-02-be", "GM-02"]), [DONE]: rows("CH-01", "CH-02-fe") });
  assert.match(made.gate("CH-02-be").note, /^nothing shows GM-01\.3 \(left to this chunk by CH-02-fe\): /);
  const three = repo({ ...texts, [ORDER]: rows(["CH-02-app", "None"]), [DONE]: rows("CH-02-fe", ["CH-02-be", "GM-02"]), [proofOf("CH-02-be")]: withPart("", "CH-02-be", "### Story GM-01\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n| GM-01.3 | walk | on the sign-off page |") }, { tracks: { proof: "fail" } });
  assert.equal(three.gate("CH-02-app").status, "SKIP", "another lane's file has it");
  // Only a row that shows the line, or hands it to a person, answers for it; else the last lane closes with nobody asked.
  const answered = (how) => repo({ ...texts, [ORDER]: rows(["CH-02-app", "None"]), [DONE]: rows("CH-02-fe", "CH-02-be"), [proofOf("CH-02-be")]: part("CH-02-be", [3, how]) }, { tracks: { proof: "fail" } }).gate("CH-02-app");
  for (const how of ["test", "test of R-GM-01", "walked", "walk"]) assert.equal(answered(how).status, "SKIP", how);
  for (const how of ["not proven", "objected", "disputed", "not checked"]) assert.match(answered(how).note, /^nothing shows GM-01\.3 \(left to this chunk by CH-02-fe\): /, how);
  const later = (by) => repo({ ...texts, [ORDER]: rows(["CH-02-app", "None"], ["CH-09", "None"]), [DONE]: rows("CH-02-fe", "CH-02-be"), [proofOf("CH-02-be")]: byHand("", ["GM-01.3", by]) }, { tracks: { proof: "fail" } }).gate("CH-02-app");
  assert.equal(later("CH-09").status, "SKIP", "another lane passed it on to a chunk still open");
  for (const by of ["CH-02", "CH-02-fe", "CH-01"]) assert.match(later(by).note, /^nothing shows GM-01\.3 /, `${by} is not open, so nobody is left to ask`);
});

test("a row typed under Lines no test shows leaves its line to a later open chunk or a walk, and one that proves nothing says why", () => {
  const made = repo({ [proofOf("CH-02")]: byHand("# Proof of CH-02\n", ["GM-01.2", "`CH-03`"], ["GM-01.3", "walk"], ["GM-01.4", "CH-99"]) }, { tracks: { proof: "fail" } });
  const found = made.trace();
  assert.deepEqual([ids(found.later), ids(found.walk), ids(found.unproven)], [["GM-01.2"], ["GM-01.3"], ["GM-01.4"]]);
  assert.match(made.gate().note, /^nothing shows GM-01\.4 \(By names CH-99, which is not an open chunk\): write its ID whole in the name of the test/);
  const why = (by) => repo({ [proofOf("CH-02")]: byHand("", ["GM-01.4", by]) }).trace().unproven.find((each) => each.id === "GM-01.4")?.bad;
  assert.equal(why("CH-02"), 'By says "CH-02", which is neither walk nor another open chunk');
  assert.equal(why("the team"), 'By says "the team", which is neither walk nor another open chunk');
  assert.equal(why("walked CH-01"), "By says walked CH-01, and no sign-off is kept for it", "the sign-offs are read, so a word for one is not one");
  assert.equal(repo({ [ORDER]: rows("CH-02", "CH-03-fe"), [proofOf("CH-02")]: byHand("", ["GM-01.4", "CH-03"]) }).trace().later.length, 1, "a chunk is open while one of its lanes is");
  assert.equal(repo({ [ORDER]: rows("CH-02-fe"), [proofOf("CH-02-fe")]: byHand("", ["GM-01.4", "CH-02"]) }).trace("CH-02-fe").later.length, 0, "a chunk with no lane open but this one is not");
});

test("the rows typed by hand survive the chunk end, a sign-off kept, and a bypass, and are read with care", () => {
  const made = repo({ [proofOf("CH-02")]: byHand("# Proof of CH-02\n", ["GM-01.2", "CH-03"]) });
  made.done();
  assert.equal(made.row("GM-01.2"), "later: CH-03");
  const signed = withWalks(made.read(proofOf("CH-02")), "CH-02", new Map([["GM-01.3", { chunk: "CH-02", verdict: "done", who: "Sam", date: "2026-12-20", note: "" }]]));
  const text = withPart(withBypass(signed, "CH-02", { who: "sam", date: "2026-12-20", reason: "CI" }), "CH-02", "again");
  assert.deepEqual([...readByHand(text)], [["GM-01.2", "CH-03"]]);
  assert.deepEqual(text.match(/^## .+$/gm), ["## CH-02", "## Lines no test shows", "## Bypassed", "## Walks"]);
  assert.equal(withPart(text, "CH-02", "again"), text);
  assert.deepEqual([...readByHand(byHand("", ["GM-01.2", "CH-03"], ["GM-01.2", ""], ["the code", "CH-03"]).replace("| GM-01.2 | CH-03", "  | `GM-01.2` | CH-03").replace(/\n/g, "\r\n"))], [["GM-01.2", "CH-03"]]);
});

test("a chunk with no acceptance line, or one no row names, is skipped and writes nothing", () => {
  const made = repo({ [ORDER]: rows(["CH-02", "GM-02"], ["CH-03", "None"]) });
  for (const chunk of ["CH-02", "CH-03"]) {
    assert.deepEqual([made.gate(chunk), made.done(chunk)], [{ status: "SKIP", note: "its stories have no acceptance line" }, { status: "SKIP", note: "its stories have no acceptance line" }]);
    assert.equal(made.read(proofOf(chunk)), "");
  }
  assert.match(made.gate("CH-77").note, /^no row in the build order or the done list names CH-77/);
  assert.deepEqual([made.gate("CH-77").status, made.done("CH-77").status, liveRows(made.ctx(), "CH-77", made.read)], ["SKIP", "SKIP", null]);
  assert.equal(repo({}, { tracks: { proof: "fail" } }).gate("CH-77").status, "FAIL", "what cannot be told never passes a gate that holds");
});

test("a follow-up is held only for a line its file says was shown and nothing shows any more, names the others, and is not asked with no rows", () => {
  const made = repo({ [ORDER]: rows("CH-03"), [DONE]: rows("CH-02") }, { tracks: { proof: "fail" } });
  const followUp = { followUp: true };
  assert.deepEqual([made.gate("CH-02", followUp).status, made.done("CH-02", followUp).status, made.read(proofOf("CH-02"))], ["SKIP", "SKIP", ""], "it closed before this was kept");
  made.done();
  const before = made.gate("CH-02", followUp);
  assert.equal(before.status, "WARN", "a line never shown is not this fix's to hold, and never said to be shown");
  assert.match(before.note, /^holding nothing up in a follow-up, nothing shows GM-01\.2, GM-01\.3, GM-01\.4: write each ID whole /);
  made.write({ "tests/sign-in.sh": "# GM-01.2\n" });
  const after = made.gate("CH-02", followUp);
  assert.equal(after.status, "FAIL");
  assert.match(after.note, /^nothing shows GM-01\.1 any more: write its ID whole [^;]*; holding nothing up in a follow-up, nothing shows GM-01\.3, GM-01\.4: /);
  assert.equal(made.done("CH-02", followUp).wrote, true);
  assert.match(made.row("GM-01.2"), /^test: /);
  made.write({ "tests/sign-in.sh": "# GM-01.2 GM-01.3 GM-01.4\n", [proofOf("CH-02")]: withWalks(made.read(proofOf("CH-02")), "CH-02", new Map([["GM-01.1", { chunk: "CH-02", verdict: "object", who: "Sam", date: "2026-12-30", note: "" }]])) });
  assert.deepEqual(made.gate("CH-02", followUp), { status: "WARN", note: "holding nothing up in a follow-up, someone objected to GM-01.1 on CH-02's sign-off page: settle it, then have it signed off again there, or for any chunk of its story on a later day" });
  made.write({ "tests/sign-in.sh": "# GM-01.1 GM-01.2 GM-01.3 GM-01.4\n", [proofOf("CH-02")]: withPart("", "CH-02", "### Story GM-01\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n| GM-01.1 | not proven | x |") });
  assert.deepEqual(made.gate("CH-02", followUp), { status: "OK", note: "" });
});

test("the rows as the code is now read as the file would have them, so the two can be compared", () => {
  const made = repo({ [proofOf("CH-01")]: walked("CH-01", ["GM-01.3", "done", "2026-12-30", "a | pipe and <b>"]) });
  const before = liveRows(made.ctx(), "CH-02", made.read);
  made.done();
  assert.deepEqual(before.rows, readProof(made.read(proofOf("CH-02")), "CH-02"));
  assert.deepEqual(ids(before.found.unproven), ["GM-01.2", "GM-01.4"]);
});

test("the printed trace lists each line once, by what shows it, and says what each gap needs", () => {
  const made = repo({ [proofOf("CH-01")]: walked("CH-01", ["GM-01.2", "done", "2026-12-20"], ["GM-01.4", "object", "2026-12-20"]) });
  assert.deepEqual(plainLines(made.trace(), proofOf("CH-02")), [
    "CH-02: 4 acceptance lines for its stories (GM-01). No area has a test-data spec, so each counts the same, whatever its risk.",
    "  shown by a test: 1",
    "  signed off by hand: GM-01.2 (in CH-01)",
    "  objected to on the sign-off page, to settle and sign off again: GM-01.4 (in CH-01)",
    "  shown by nothing: 1",
    "    GM-01.3  Looks right",
    '  For each: write its ID whole in the name of the test that shows it, or in a comment there (of "GM-01.3 to 5" only GM-01.3 is read); a new test only where none does, never one just to name it (CS-TEST).',
    '  Else have the owner sign it off, or give it a row under "## Lines no test shows" in docs/log/proof/CH-02.md, | Line | By |, with walk or a later open chunk.',
  ]);
});

test("a sign-off is read whatever its case, and one that cannot be read leaves its line open over a test, and never replaces an objection", () => {
  const made = (one, two) => repo({ "tests/sign-in.sh": "# GM-01.1 GM-01.2 GM-01.3 GM-01.4\n", [DONE]: rows("CH-01"), [proofOf("CH-02")]: walked("CH-02", ["GM-01.2", ...one]), ...(two ? { [proofOf("CH-01")]: walked("CH-01", ["GM-01.2", ...two]) } : {}) }, { tracks: { proof: "fail" } });
  for (const verdict of ["object", "Object", "objected", "OBJECTED"]) assert.match(made([verdict, "2026-12-01"]).gate().note, /^someone objected to GM-01\.2 on CH-02's sign-off page: /, verdict);
  for (const [one, why] of [
    [["refused", "2026-12-01"], 'has Verdict "refused", not done or object'],
    [["", "2026-12-01"], 'has Verdict "", not done or object'],
    [["done", "9999"], 'has Date "9999", not a day such as 2026-12-31'],
    [["done", "2026-02-30"], 'has Date "2026-02-30", not a day such as 2026-12-31'],
    [["done", "9999-12-31"], "is dated 9999-12-31, a day to come"],
  ]) {
    const project = made(one);
    assert.deepEqual(project.gate(), { status: "FAIL", note: `put right the sign-off of GM-01.2 in CH-02's file, which ${why}: it may be an objection, so the line is not shown until then` });
    assert.match(plainLines(project.trace(), "x").join("\n"), /\n {2}to put right: the sign-off of GM-01\.2 in CH-02's file, which /);
    project.done();
    assert.equal(project.row("GM-01.2"), `not proven: its sign-off in CH-02's file ${why}`);
    assert.match(made(one, ["object", "2026-12-20"]).gate().note, /^someone objected to GM-01\.2 on CH-01's sign-off page: /, "an objection that can be read is not hidden by one that cannot");
    assert.match(made(one, ["done", "2026-12-30"]).gate().note, /^put right /, "nor does a sign-off hide it");
  }
  assert.equal(made(["Done", "2026-12-01"]).gate().status, "OK");
});

test("a follow-up after the spec is gone keeps what a person or a rule's test showed then, and holds the line once that rule's test is gone", () => {
  const RULES = "### Rules\n\n| Rule | How it was proven | By |\n| --- | --- | --- |\n| R-GM-01 | test | a test cites it |";
  const closed = withPart("", "CH-02", `Stories: GM-01.\n\n### Story GM-01\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n| GM-01.1 | test | t |\n| GM-01.2 | test of R-GM-01 | "state is kept" in tests/test_k.py:2 |\n| GM-01.3 | walked | walked CH-01 |\n| GM-01.4 | test | t |\n\n${RULES}`);
  const made = repo({ [ORDER]: rows("CH-03"), [DONE]: rows("CH-01", "CH-02"), "tests/sign-in.sh": "# GM-01.1 GM-01.4\n", "tests/test_k.py": "# R-GM-01\ndef test_state_is_kept():\n    pass\n", [proofOf("CH-02")]: closed }, { tracks: { proof: "fail" } });
  const followUp = { followUp: true };
  assert.deepEqual(made.gate("CH-02", followUp), { status: "OK", note: "" });
  made.done("CH-02", followUp);
  assert.deepEqual([made.row("GM-01.2"), made.row("GM-01.3")], ['test of R-GM-01: "state is kept" in tests/test_k.py:2', "walked: walked CH-01"]);
  assert.ok(made.read(proofOf("CH-02")).includes(RULES), "the rules, which only a spec lists, stay");
  const text = made.read(proofOf("CH-02"));
  made.done("CH-02", followUp);
  assert.equal(made.read(proofOf("CH-02")), text, "a rerun changes nothing");
  assert.match(made.gate("CH-02").note, /^nothing shows GM-01\.2, GM-01\.3: /, "a chunk end goes by what the code and the sign-offs show, not by what its file says already");
  made.write({ "tests/test_k.py": "def test_state_is_kept():\n    pass\n" });
  assert.match(made.gate("CH-02", followUp).note, /^nothing shows GM-01\.2 \(its file says a test of R-GM-01, which no test cites now\) any more: /);
  // An objection since is a person's later word.
  made.write({ [proofOf("CH-01")]: walked("CH-01", ["GM-01.3", "object", "2026-12-30"]) });
  assert.match(made.gate("CH-02", followUp).note, /; someone objected to GM-01\.3 on CH-01's sign-off page: /);
});

test("a closed chunk's line that waits for a walk, or for the chunk it was left to, is not taken back by a file that shows nothing", () => {
  const closedRow = (files, chunk = "CH-01") => {
    const made = repo({ "tests/sign-in.sh": "", [ORDER]: rows("CH-09"), [DONE]: rows("CH-01", "CH-02", ["CH-05", "GM-02"], "CH-07"), ...files });
    const all = proofFiles(made.config, [made.read(DONE), made.read(ORDER)], made.read);
    const { how, by } = closedRows(made.ctx(), chunk, { files: all, walks: latestWalks(all), ids: ["GM-01.1"] }).get("GM-01.1");
    return `${how}: ${by}`;
  };
  const file = (chunk, how, by) => ({ [proofOf(chunk)]: part(chunk, [1, how, by]) });
  const nothing = file("CH-07", "not proven", "nothing cites it");
  assert.equal(closedRow({ ...file("CH-01", "walk", "on the sign-off page"), ...nothing }), "walk: on the sign-off page");
  assert.equal(closedRow({ ...file("CH-01", "walk", "on the sign-off page"), ...file("CH-02", "test", "t"), ...nothing }), "walk: on the sign-off page", "nor once the test that showed it since is gone");
  assert.equal(closedRow({ ...file("CH-01", "walk", "on the sign-off page"), ...file("CH-02", "test", "t") }), "test: t, as CH-02's file says");
  assert.equal(closedRow({ ...file("CH-01", "later", "CH-09"), ...nothing }), "later: CH-09");
  assert.equal(closedRow({ ...file("CH-01", "later", "CH-05"), ...file("CH-05", "not proven", "nothing cites it") }), "not proven: nothing cites it, as CH-05's file says", "the chunk it was left to has the say");
  assert.equal(closedRow({ ...file("CH-01", "not proven", "nothing cites it"), ...file("CH-02", "walk", "on the sign-off page") }), "walk: on the sign-off page, as CH-02's file says");
});

test("what a row says is one word, whatever its case, and a sign-off is weighed against it in one place", () => {
  assert.deepEqual(["test", "Test of R-GM-01", "walked", "walk", "later", "objected", "disputed", "not checked", "not proven", "tested by me", ""].map((how) => rowKind({ how })), ["test", "test", "person", "walk", "later", "objected", "disputed", "low", "nothing", "nothing", "nothing"]);
  const [done, object, bad] = [{ verdict: "done" }, { verdict: "object" }, { verdict: "", bad: "has no day" }];
  assert.deepEqual([["test", done], ["not proven", done], ["objected", done], ["test", object], ["test", bad], ["walked", undefined]].map(([how, walk]) => standsAs({ how }, walk)), ["test", "person", "person", "objected", "misread", "person"]);
  assert.deepEqual([standsAs(undefined, undefined), standsAs(undefined, done)], ["nothing", "person"]);
});

test("each line nothing shows is named, however many there are, and the message fits a test in any language", () => {
  const many = `### GM-01. Sign in\n\nAs a user, I want it.\n\nAcceptance:\n\n${Array.from({ length: 30 }, (_, i) => `- Line ${i + 1}\n`).join("")}`;
  const { note } = repo({ "stories.md": many, "tests/sign-in.sh": "" }).gate();
  for (let i = 1; i <= 30; i++) assert.match(note, new RegExp(`GM-01\\.${i}[,:]`));
  assert.doesNotMatch(note, /more|\/\/ GM|# GM/);
});

test("a range or a list that shortens its IDs names the first alone, and the message says so", () => {
  const made = repo({ "tests/sign-in.sh": "# GM-01.1 to 3: each works\n" });
  assert.deepEqual(ids(made.trace().unproven), ["GM-01.2", "GM-01.3", "GM-01.4"]);
  assert.match(made.gate().note, /\(of "GM-01\.2 to 4" only GM-01\.2 is read\)/);
});

test("a walk is left only while a line waits for one: not with none typed, nor once a test or the owner showed it, nor in a follow-up with no rows", () => {
  const typed = byHand("", ["GM-01.3", "walk"]);
  const left = (files, options = {}) => { const made = repo(files); return walksLeft(made.ctx(), "CH-02", { read: made.read, ...options }); };
  assert.equal(left({}), false);
  assert.equal(left({ [proofOf("CH-02")]: typed }), true);
  assert.equal(left({ [proofOf("CH-02")]: typed, "tests/sign-in.sh": "# GM-01.3\n" }), false);
  assert.equal(left({ [proofOf("CH-02")]: typed, [proofOf("CH-01")]: walked("CH-01", ["GM-01.3", "done", "2026-12-30"]) }), false);
  assert.equal(left({ [proofOf("CH-02")]: typed }, { followUp: true }), false);
});

test("the files looked in are worked out once for a project, however often one command asks", () => {
  const made = repo({ "tests/more.sh": "# GM-01.2\n", "src/app.js": "// GM-01.3\n" });
  const opened = [];
  const ctx = { ...made.ctx(), start: (path) => (opened.push(path), "") };
  liveRows(ctx, "CH-02", made.read);
  assert.deepEqual(opened.sort(), ["tests/more.sh", "tests/sign-in.sh"], "code is read whole anyway, so its first bytes are not asked for");
});

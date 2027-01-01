// The plain sentence for each acceptance line a test shows, and the proof of a chunk closed without one, in a project with
// neither a board nor test data: the chunk end, doc:check, `wf proof`, and the evidence page's words for every line.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { readProofFile, readSentences, withBypass, withPart, withWalks } from "../../docs/lib/logs/proof.mjs";
import { DONE, ORDER, done, order, repo, row } from "../../tracks/test/fixture.mjs";

const WF = fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url));
const fileOf = (chunk) => `docs/log/proof/${chunk}.md`;
const PROOF = fileOf("CH-02");
const TEST = "tests/sign-in.sh";
const INDEX = `# Docs\n\n| Doc | What |\n| --- | --- |\n${["log/build-order.md", "log/chunks-done.md", "log/build-order/uplink.md", "uplink/user-stories.md"].map((path) => `| [${path}](${path}) | A doc |\n`).join("")}`;
const FIRST = "We used a code twice. The second time, it was refused.";
const closed = { [ORDER]: order(row("CH-03", { stories: "None" })), [DONE]: done(row("CH-01", { status: "Done" }), row("CH-02", { status: "Done" })) };
const signed = (...list) => withWalks("", "CH-02", new Map(list.map(([id, verdict, note = ""]) => [id, { chunk: "CH-02", verdict, who: "Sam, owner", date: "2026-12-20", note }])));
const BY_HAND = "\n## Lines no test shows\n\n| Line | By |\n| --- | --- |\n| GM-01.3 | CH-03 |\n";
const WANTS = /WARN each acceptance line a test shows has a plain sentence of what the test tried: 1 of 1 still to write, or to read again: GM-01\.1; npx wf proof sentences --chunk CH-02 says what each needs/;

/** A project whose docs pass doc:check, one line shown by a test, and wf run in it; `sentences` is tracks.sentences. */
function made({ files = {}, sentences, features = {}, config = {} } = {}) {
  const project = repo({
    files: { "docs/README.md": INDEX, [ORDER]: order(row("CH-02"), row("CH-03", { stories: "None" })), [TEST]: "# GM-01.1\ntrue\n", ...files },
    config: { features: { board: "off", testdata: "off", review: "off", screens: "off", ...features }, people: [{ name: "Sam", handle: "sam", roles: ["owner"] }], tracks: { check: "", fullCheck: "true", ...(sentences ? { sentences } : {}) }, ...config },
  });
  // In CI, the run's own pull request and repository are not this project's.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GITHUB_")));
  const wf = (...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [WF, ...args], { cwd: project.root, encoding: "utf8", env });
    return { status, out: `${stdout}${stderr}` };
  };
  const fill = (words, chunk = "CH-02") => project.write({ [fileOf(chunk)]: project.read(fileOf(chunk)).replace(/(\| GM-01\.1 \|)[^|]*(\| [0-9a-f]{8}-[0-9a-f]{8} \|)/, (_, a, b) => `${a} ${words} ${b}`) });
  /** The last column of each line on the chunk's evidence page, and its heading, and what is missing. */
  const page = (chunk = "CH-02") => {
    const { out } = wf("evidence", "--chunk", chunk);
    const cells = project.read(`.cache/evidence/${chunk}.md`).split("\n").filter((line) => /^\| (Line \| What it promises|GM-01\.\d)/.test(line)).map((line) => line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim()));
    return { out, head: cells[0]?.at(-1), words: cells.slice(1).map((each) => each.at(-1)), missing: out.split("\n").filter((line) => line.startsWith("- ")) };
  };
  return { ...project, wf, fill, page, has: (path) => existsSync(join(project.root, path)) };
}

test("with no board and no test data, the chunk end asks for each sentence, and the evidence page has words for every line", () => {
  const project = made({ files: { [PROOF]: `${signed(["GM-01.2", "done", "It kept me signed in"])}${BY_HAND}` } });
  const first = project.wf("done", "chunk", "CH-02");
  assert.equal(first.status, 0, first.out);
  assert.match(first.out, WANTS);
  const before = project.page();
  assert.equal(before.head, "In plain words", "no client reads them here");
  assert.deepEqual(before.words, ["Checked by an automated test. What it tries is still to be written here.", 'Sam, the owner, checked this by hand on 20 Dec: "It kept me signed in."', "Not checked yet: planned for a later part of the work."]);
  assert.deepEqual(before.missing, ["- Write, in a plain sentence each, what the tests of GM-01.1 tried and what happened: npx wf proof sentences --chunk CH-02"]);

  const asked = project.wf("proof", "sentences", "--chunk", "CH-02");
  assert.equal(asked.status, 1);
  assert.match(asked.out, /^No client is shown these, .*they are on the chunk's page, npx wf evidence --chunk CH-02\.$/m);
  assert.match(asked.out, /0 of 1 sentence written; 1 to go/);
  assert.match(asked.out, /Use words a person who is no developer knows/);
  assert.match(asked.out, /npx wf done chunk CH-02 names any still to write, and waits on none\./);
  project.fill(FIRST);
  assert.equal(project.wf("proof", "sentences", "--chunk", "CH-02").status, 0);
  const second = project.wf("done", "chunk", "CH-02");
  assert.match(second.out, /^OK {3}each acceptance line a test shows has a plain sentence/m);
  assert.equal(readSentences(project.read(PROOF)).get("GM-01.1").sentence, FIRST, "the chunk end keeps it");
  const after = project.page();
  assert.equal(after.words[0], `Automated test: ${FIRST}`);
  assert.deepEqual(after.missing, []);
  project.write({ [TEST]: "# GM-01.1\nfalse\n" });
  const stale = project.page();
  assert.equal(stale.words[0], `Automated test: ${FIRST} Its test or its words changed since, so what it tries is to be read again.`);
  assert.deepEqual(stale.missing, ["- Read again the sentence for GM-01.1, since a test or the words of it changed: npx wf proof sentences --chunk CH-02"]);
  project.wf("proof", "sentences", "--chunk", "CH-02");
  assert.equal(project.page().words[0], "Checked by an automated test. Its test or its words changed since, so what it tries is to be read again.", "a marked one is not shown");
});

test("the page has words for a line nothing shows, one waiting to be tried, one objected to, and one whose sign-off cannot be read", () => {
  const walk = BY_HAND.replace("CH-03", "walk");
  const words = (files) => made({ files: { [TEST]: "true\n", ...files } }).page().words;
  assert.deepEqual(words({ [PROOF]: `${signed(["GM-01.2", "object", "It signed me out"])}${walk}` }), ["Not checked yet.", 'Sam, the owner, objected on 20 Dec, so it is being looked at again: "It signed me out."', "Waiting for someone to check it by hand."]);
  assert.equal(words({ [PROOF]: signed(["GM-01.2", "perhaps"]) })[1], "Not checked yet: the sign-off of it has to be put right first.");
  assert.deepEqual(words(closed), ["Not known: how it was checked was not written down.", "Not known: how it was checked was not written down.", "Not known: how it was checked was not written down."], "never that nothing checked it");
});

test("a chunk that closed with no proof has it written by wf proof, which says so, then its sentences, and a chunk end that passes takes the note out", () => {
  const project = made({ files: closed });
  assert.match(project.page().out, /To write it from the code as it is now: npx wf proof --chunk CH-02/);
  const wrote = project.wf("proof", "--chunk", "CH-02");
  assert.equal(wrote.status, 0, wrote.out);
  assert.match(wrote.out, /wrote CH-02's proof[^]*Nothing shows GM-01\.2, GM-01\.3, and the file says so\.[^]*npx wf proof sentences --chunk CH-02/);
  const text = project.read(PROOF);
  assert.match(text, /It was last written once the chunk was done, as below, and not by its chunk end/);
  assert.doesNotMatch(text, /once every gate/);
  assert.match(text, /## Written later\n\nOn \d{4}-\d{2}-\d{2}, by `wf proof`, .* No gate was run for it\./);
  project.wf("proof", "--chunk", "CH-02");
  assert.equal(project.read(PROOF), text, "a rerun changes nothing");
  assert.equal(project.wf("proof", "sentences", "--chunk", "CH-02").status, 1);
  project.fill(FIRST);
  assert.equal(project.wf("proof", "sentences", "--chunk", "CH-02").status, 0);
  const page = project.page();
  assert.equal(project.wf("proof", "--chunk", "CH-02").out.includes("Next,"), false, "with each written, there is none to ask for");
  assert.match(page.out, /Written down on \d{4}-\d{2}-\d{2}, once the chunk was done, with no gate run for it/);
  assert.equal(page.words[0], `Covered by an automated test. What it tries: ${FIRST}`, "no chunk end is known to have run it");
  assert.equal(project.wf("done", "chunk", "CH-02", "--follow-up").status, 0);
  const kept = readProofFile(project.read(PROOF), "CH-02");
  assert.equal(kept.later, "", "a chunk end passed every gate, so the note goes");
  assert.equal(kept.sentences.get("GM-01.1").sentence, FIRST);
  assert.equal(project.page().words[0], `Automated test: ${FIRST}`);
});

test("wf proof leaves an open chunk to its chunk end, and refuses a chunk no row names and words it does not take", () => {
  const project = made();
  const open = project.wf("proof", "--chunk", "CH-02");
  assert.equal(open.status, 1);
  assert.match(open.out, /^CH-02 is not done yet: npx wf done chunk CH-02 writes its proof/);
  assert.equal(project.has(PROOF), false);
  for (const args of [["--chunk", "CH-99"], ["sentences", "--chunk", "CH-99"], [], ["--chunk"], ["--chunk", "../x"], ["sentences"], ["CH-02"]]) assert.equal(project.wf("proof", ...args).status, 2, args.join(" "));
  const refused = project.wf("testdata", "sentences", "--chunk", "CH-02");
  assert.notEqual(refused.status, 0);
  assert.match(refused.out, /testdata is off .*npx wf proof sentences --chunk <id> does the same with it off\./);
});

test("tracks.sentences at fail holds the chunk end and doc:check, and at off nothing asks", () => {
  const held = made({ sentences: "fail" });
  const first = held.wf("done", "chunk", "CH-02");
  assert.equal(first.status, 1);
  assert.match(first.out, /^FAIL each acceptance line a test shows has a plain sentence/m);
  held.write(closed);
  const check = () => held.wf("doc:check").out.split("\n").filter((line) => /sentence/.test(line));
  assert.deepEqual(check(), [`${DONE}: CH-02 is done, and ${PROOF} does not say how its lines were proven, so whether a sentence is missing cannot be told; run npx wf done chunk CH-02`], "a chunk end skipped is no way round");
  held.wf("proof", "--chunk", "CH-02");
  assert.deepEqual(check(), [`${PROOF}: there is no sentence on how GM-01.1 was checked; npx wf proof sentences --chunk CH-02 says what each needs, and copies in any another chunk wrote`], "a problem, no warning");
  held.wf("proof", "sentences", "--chunk", "CH-02");
  held.fill(FIRST);
  assert.deepEqual(check(), []);
  assert.match(held.wf("done", "chunk", "CH-02").out, /^OK {3}each acceptance line a test shows has a plain sentence/m);
  held.write({ [PROOF]: `${held.read(PROOF)}\n## Live checks\n\n| Line | What happened | Where | Date | Source | Stamp |\n| --- | --- | --- | --- | --- | --- |\n| GM-01.1 | It ran | nowhere | soon | docs/none.md | |\n` });
  assert.match(held.wf("done", "chunk", "CH-02").out, /^FAIL each [^:]*: live checks to put right: GM-01\.1; npx wf proof sentences/m);
  assert.ok(held.page().missing.some((line) => line.startsWith("- Put right the live checks of GM-01.1:")));
  assert.match(held.wf("done", "chunk", "CH-99").out, /^FAIL each acceptance line a test shows[^:]*: no row in the build order or the done list names CH-99/m);
  const off = made({ sentences: "off" });
  assert.match(off.wf("done", "chunk", "CH-02").out, /^SKIP each acceptance line a test shows has a plain sentence[^:]*: tracks\.sentences is off$/m);
  off.write(closed);
  assert.doesNotMatch(off.wf("doc:check").out, /sentence/);
  const page = off.page();
  assert.equal(page.words[0], "Checked by an automated test.");
  assert.ok(!page.missing.some((line) => line.includes("sentence")));
});

test("doc:check names a sentence still to write in a chunk the branch closes, and one whose test a later branch changes", () => {
  const project = made();
  project.wf("done", "chunk", "CH-02");
  project.write({ ...closed, "docs/README.md": `${INDEX}| [log/proof/CH-02.md](log/proof/CH-02.md) | A doc |\n` });
  const check = () => project.wf("doc:check").out.split("\n").filter((line) => /sentence/.test(line));
  assert.deepEqual(check(), [`WARN ${PROOF}: there is no sentence on how GM-01.1 was checked; npx wf proof sentences --chunk CH-02 says what each needs, and copies in any another chunk wrote`]);
  project.wf("proof", "sentences", "--chunk", "CH-02");
  project.fill(FIRST);
  assert.deepEqual(check(), []);
  project.commit("CH-02 closed");
  project.git("switch", "-q", "main");
  project.git("merge", "-q", "--ff-only", "uplink/ch-02-sign-in");
  project.git("switch", "-q", "-c", "uplink/later");
  assert.deepEqual(check(), []);
  project.write({ [TEST]: "# GM-01.1\nfalse\n" });
  assert.deepEqual(check(), [`WARN ${PROOF}: the tests or the words of GM-01.1 changed since its sentence was written; run npx wf proof sentences --chunk CH-02, and read it again`]);
});

test("with test data on, a spec, and no board, the sentences are asked for by tracks.sentences, and the two commands do the same", () => {
  const files = { "docs/README.md": `${INDEX}| [uplink/test-data/README.md](uplink/test-data/README.md) | A doc |\n| [uplink/test-data/flow.md](uplink/test-data/flow.md) | A doc |\n`, "docs/uplink/test-data/README.md": "# Test data\n", "docs/uplink/test-data/flow.md": "| Line | By |\n| --- | --- |\n| GM-01.2 | walk |\n", "tests/test_a.py": "# GM-01.1\ndef test_a():\n    assert True\n", [TEST]: "true\n" };
  const project = made({ files, features: { testdata: "on" } });
  const ended = project.wf("done", "chunk", "CH-02").out;
  assert.match(ended, WANTS);
  const [mine, theirs] = [["proof", "sentences"], ["testdata", "sentences"]].map((args) => project.wf(...args, "--chunk", "CH-02"));
  assert.deepEqual(mine, theirs);
  assert.ok(project.page().missing.includes("- Write, in a plain sentence each, what the tests of GM-01.1 tried and what happened: npx wf proof sentences --chunk CH-02"));
  project.write(closed);
  project.wf("testdata", "proof", "--chunk", "CH-02");
  const byTestdata = project.read(PROOF);
  project.write({ [PROOF]: "" });
  project.wf("proof", "--chunk", "CH-02");
  assert.equal(readProofFile(project.read(PROOF), "CH-02").rows.get("GM-01.2").how, "walk", "by the spec's own table");
  assert.deepEqual(readProofFile(project.read(PROOF), "CH-02").rows, readProofFile(byTestdata, "CH-02").rows);
  assert.ok(readProofFile(project.read(PROOF), "CH-02").later);
  const again = project.wf("done", "chunk", "CH-02", "--follow-up");
  assert.equal(again.status, 0, again.out);
  assert.equal(readProofFile(project.read(PROOF), "CH-02").later, "", "a chunk end by a spec takes the note out too");
  const shown = made({ files, features: { testdata: "on", board: "on" }, config: { board: { boardId: "42", proof: "steps" } } });
  const held = shown.wf("done", "chunk", "CH-02").out;
  assert.doesNotMatch(held, /has a plain sentence of what the test tried/, "where the client reads them, test data's gate holds them alone");
  assert.match(held, /^FAIL .*`wf proof sentences --chunk CH-02` lists sentences for the client still to write/m);
  assert.equal(shown.page().head, undefined, "no table before the chunk end, as a spec has it");
});

test("rows wf proof changes in a file already there have the day they were written, and a rerun that changes none keeps it", () => {
  const project = made();
  project.wf("done", "chunk", "CH-02");
  project.write(closed);
  project.wf("proof", "--chunk", "CH-02");
  assert.equal(readProofFile(project.read(PROOF), "CH-02").later, "", "the chunk end wrote these rows");
  project.write({ "tests/b.sh": "# GM-01.2\nfalse\n" });
  project.wf("proof", "--chunk", "CH-02");
  const { later } = readProofFile(project.read(PROOF), "CH-02");
  assert.ok(later, "no gate ran the new test");
  project.write({ [PROOF]: project.read(PROOF).replace(later, "2026-11-01") });
  project.wf("proof", "--chunk", "CH-02");
  assert.equal(readProofFile(project.read(PROOF), "CH-02").later, "2026-11-01");
  project.write({ "tests/c.sh": "# GM-01.3\n" });
  project.wf("proof", "--chunk", "CH-02");
  assert.equal(readProofFile(project.read(PROOF), "CH-02").later, later, "the day of the rows as they are");
  project.write({ [PROOF]: project.read(PROOF).replace(/^On .*$/m, "Filled in by hand.") });
  assert.match(project.page().out, /Written down on a day it does not say, once the chunk was done, with no gate run for it/);
});

test("sentences written first for a chunk closed with no proof say what is still to run, and the file claims no chunk end", () => {
  const project = made({ files: closed, sentences: "fail" });
  assert.match(project.wf("done", "chunk", "CH-02", "--follow-up").out, /^SKIP each [^:]*: the chunk closed before it had any; npx wf proof --chunk CH-02 writes its proof, and then npx wf proof sentences --chunk CH-02 lists the 1 to write$/m);
  const first = project.wf("proof", "sentences", "--chunk", "CH-02");
  assert.match(first.out, /The chunk's page shows none of docs\/log\/proof\/CH-02\.md until it says how each line was proven: run npx wf proof --chunk CH-02\./);
  assert.match(project.read(PROOF), /was proven is not written here yet\./);
  project.wf("proof", "--chunk", "CH-02");
  assert.doesNotMatch(project.read(PROOF), /not written here yet/);
  assert.doesNotMatch(project.wf("proof", "sentences", "--chunk", "CH-02").out, /shows none of/);
});

test("the page never says that a test passed while no chunk end ran it, its full check was bypassed, or it is gone", () => {
  const project = made();
  project.wf("proof", "sentences", "--chunk", "CH-02");
  project.fill(FIRST);
  assert.equal(project.page().words[0], `Covered by an automated test. What it tries: ${FIRST}`, "the chunk end has not passed yet");
  project.wf("done", "chunk", "CH-02");
  assert.equal(project.page().words[0], `Automated test: ${FIRST}`);
  const ended = project.read(PROOF);
  project.write({ ...closed, [PROOF]: withBypass(ended, "CH-02", { who: "sam", date: "2026-12-20", reason: "Only CI has the device" }) });
  assert.equal(project.page().words[0], `Covered by an automated test. What it tries: ${FIRST}`, "bypassed");
  project.write({ [PROOF]: ended });
  project.commit("closed");
  project.git("switch", "-q", "main");
  project.git("merge", "-q", "--ff-only", "uplink/ch-02-sign-in");
  project.git("switch", "-q", "-c", "uplink/later");
  project.write({ [TEST]: "true\n" });
  assert.equal(project.page().words[0], "An automated test showed it before. Nothing in the code shows it now.");
});

test("a line left to a chunk whose full check was bypassed has that said on the page of the chunk that left it", () => {
  const rows = (...list) => `Stories: GM-01.\n\n### Story GM-01\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n${list.map(([id, how, by]) => `| ${id} | ${how} | ${by} |`).join("\n")}`;
  const bypass = { who: "sam", date: "2026-12-20", reason: "Only CI has the device" };
  const project = made({ sentences: "off", files: { [ORDER]: order(row("CH-04", { stories: "None" })), [DONE]: done(row("CH-02", { status: "Done" }), row("CH-03", { status: "Done" })), [PROOF]: withPart("", "CH-02", rows(["GM-01.1", "later", "CH-03"])), [fileOf("CH-03")]: withBypass(withPart("", "CH-03", rows(["GM-01.1", "test", "t"])), "CH-03", bypass) } });
  assert.match(project.page().words[0], /^Covered by an automated test\./);
  assert.match(project.page("CH-03").words[0], /^Covered by an automated test\./);
  project.write({ [fileOf("CH-03")]: withPart("", "CH-03", rows(["GM-01.1", "test", "t"])), [PROOF]: withBypass(project.read(PROOF), "CH-02", bypass) });
  assert.equal(project.page().words[0], "Checked by an automated test.", "the other chunk's own end ran it");
});

test("the page tells a test that is gone from a line another chunk's file answers for, and goes by a sign-off given since", () => {
  const project = made({ files: { [DONE]: done(row("CH-01", { status: "Done", stories: "None" }), row("CH-02", { status: "Done", stories: "None" })), [ORDER]: order(row("CH-03", { stories: "None" })) } });
  const part = (chunk) => withPart("", chunk, "Stories: GM-01.\n\n### Story GM-01\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n| GM-01.1 | test | the test file tests/sign-in.sh |");
  project.write({ [PROOF]: part("CH-02") });
  assert.equal(project.page().words[0], "Checked by an automated test.", "the line is no longer left to this chunk, and its test is there");
  project.write({ [DONE]: done(row("CH-02", { status: "Done" })), [TEST]: "true\n" });
  project.commit("closed");
  project.git("switch", "-q", "main");
  project.git("merge", "-q", "--ff-only", "uplink/ch-02-sign-in");
  project.git("switch", "-q", "-c", "uplink/later");
  assert.match(project.page().words[0], /Nothing in the code shows it now/);
  project.write({ [PROOF]: withWalks(project.read(PROOF), "CH-02", new Map([["GM-01.1", { chunk: "CH-02", verdict: "done", who: "Sam, owner", date: "2026-12-30", note: "" }]])) });
  assert.equal(project.page().words[0], "Sam, the owner, checked this by hand on 30 Dec.");
});

test("an objection leaves a line's sentence as it is, and it holds once the line is signed off again", () => {
  const project = made({ sentences: "fail" });
  project.wf("proof", "sentences", "--chunk", "CH-02");
  project.fill(FIRST);
  const signedAs = (verdict, date) => project.write({ [PROOF]: withWalks(project.read(PROOF), "CH-02", new Map([["GM-01.1", { chunk: "CH-02", verdict, who: "Sam, owner", date, note: "" }]])) });
  signedAs("object", "2026-12-20");
  const asked = project.wf("proof", "sentences", "--chunk", "CH-02");
  assert.match(asked.out, /The sentence for GM-01\.1 is left as it is: the sign-off of it has to be settled first/);
  assert.doesNotMatch(asked.out, /No test proves/);
  assert.equal(readSentences(project.read(PROOF)).get("GM-01.1").sentence, FIRST);
  signedAs("done", "2026-12-21");
  assert.match(project.wf("done", "chunk", "CH-02").out, /^OK {3}each acceptance line a test shows has a plain sentence/m);
  signedAs("perhaps", "2026-12-22");
  project.wf("proof", "sentences", "--chunk", "CH-02");
  assert.equal(readSentences(project.read(PROOF)).get("GM-01.1").sentence, FIRST, "nor does a sign-off nobody can read");
});

test("a sentence another chunk of the story wrote is shown, and asked for as one to copy in, not to write", () => {
  const project = made({ sentences: "fail", files: { [ORDER]: order(row("CH-02"), row("CH-03")) } });
  project.wf("proof", "sentences", "--chunk", "CH-02");
  project.fill(FIRST);
  project.write({ [ORDER]: order(row("CH-03")), [DONE]: done(row("CH-01", { status: "Done" }), row("CH-02", { status: "Done" })) });
  const page = project.page("CH-03");
  assert.ok(page.words[0].endsWith(FIRST));
  assert.deepEqual(page.missing.filter((line) => /sentence/.test(line)), ["- Copy in the sentence another chunk's file has for GM-01.1, with nothing to write: npx wf proof sentences --chunk CH-03"]);
  assert.match(project.wf("done", "chunk", "CH-03").out, /^FAIL each [^:]*: another chunk's file has the sentence for GM-01\.1, and npx wf proof sentences --chunk CH-03 copies it in$/m);
  assert.match(project.wf("proof", "sentences", "--chunk", "CH-03").out, /1 of 1 sentence written/);
  project.wf("proof", "--chunk", "CH-01");
  const older = project.page("CH-01");
  assert.ok(older.words[0].endsWith(FIRST));
  assert.ok(!older.missing.some((line) => /sentence/.test(line)), "the page of a chunk done before shows it, with nothing to do");
  project.write({ [TEST]: "# GM-01.1\nfalse\n" });
  project.wf("proof", "sentences", "--chunk", "CH-03");
  assert.ok(readSentences(project.read(fileOf("CH-03"))).get("GM-01.1").sentence.startsWith("REREAD:"));
  assert.ok(!project.page("CH-02").missing.some((line) => line.includes("Copy in")), "one marked to be read again is none to copy");
  project.fill("We used a code. It was refused.", "CH-03");
  assert.match(project.wf("proof", "sentences", "--chunk", "CH-02").out, /1 of 1 sentence written/, "one out of date gives way to another chunk's that holds");
  assert.equal(readSentences(project.read(PROOF)).get("GM-01.1").sentence, "We used a code. It was refused.");
});

test("where the client reads the sentences, the page of a done chunk has the board's own words", () => {
  const files = { "docs/uplink/test-data/README.md": "# Test data\n", "tests/test_a.py": "# GM-01.1\ndef test_a():\n    assert True\n", [TEST]: "true\n" };
  const project = made({ files, features: { testdata: "on", board: "on" }, config: { board: { boardId: "42", proof: "steps" } } });
  project.write(closed);
  project.wf("proof", "sentences", "--chunk", "CH-02");
  project.fill(FIRST);
  project.wf("proof", "--chunk", "CH-02");
  project.write({ "tests/test_a.py": "# GM-01.1\ndef test_a():\n    assert 1 == 1\n" });
  const page = project.page();
  assert.equal(page.head, "What the client reads");
  assert.equal(page.words[0], `Automated test: ${FIRST}`, "the board cannot see that the test changed");
  assert.ok(page.missing.some((line) => line.includes("Write or put right the client's sentences")), "what is wrong with it is said above");
  const later = `${order()}${row("CH-03", { stories: "None" })}`;
  project.write({ [ORDER]: later, [DONE]: done(row("CH-02", { status: "Done" }), row("CH-04", { status: "Done" })), [fileOf("CH-04")]: project.read(PROOF).replaceAll("CH-02", "CH-04") });
  assert.equal(project.page().head, "In plain words", "the board goes by the later chunk's file");
  assert.equal(project.page("CH-04").head, "What the client reads");
  const open = made({ features: { board: "on" }, config: { board: { boardId: "42", proof: "steps" } } });
  assert.equal(open.page().head, "In plain words", "nothing of an open chunk is on the board yet");
});

test("a proof file with a merge conflict still in it is refused by each command that writes it", () => {
  const torn = `# Proof of CH-02\n\n## CH-02\n\n<<<<<<< HEAD\nA\n=======\nB\n>>>>>>> x\n`;
  const project = made({ files: { ...closed, [PROOF]: torn } });
  for (const args of [["proof", "--chunk", "CH-02"], ["proof", "sentences", "--chunk", "CH-02"]]) {
    const { status, out } = project.wf(...args);
    assert.equal(status, 1);
    assert.match(out, /has a merge conflict still in it\. Settle it, then run this again; nothing was written\./);
  }
  assert.equal(project.read(PROOF), torn);
});

test("wf proof says that nothing shows a line only when no other chunk's file answers for it", () => {
  const project = made({ files: { ...closed, [ORDER]: order(row("CH-03", { stories: "None" })) } });
  project.write({ [fileOf("CH-01")]: withPart("", "CH-01", "Stories: GM-01.\n\n### Story GM-01\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n| GM-01.1 | test | t |\n| GM-01.2 | later | CH-03 |\n| GM-01.3 | not proven | nothing cites it |") });
  assert.match(project.wf("proof", "--chunk", "CH-02").out, /^Nothing shows GM-01\.3, and the file says so\./m);
});

test("with no client, doc:check names each chunk whose sentence a change of its test left out of date, not the last alone", () => {
  const project = made({ files: { ...closed, "docs/README.md": `${INDEX}| [log/proof/CH-01.md](log/proof/CH-01.md) | A doc |\n| [log/proof/CH-02.md](log/proof/CH-02.md) | A doc |\n` } });
  for (const chunk of ["CH-01", "CH-02"]) project.wf("proof", "--chunk", chunk);
  project.wf("proof", "sentences", "--chunk", "CH-01");
  project.fill(FIRST, "CH-01");
  project.commit("closed");
  project.git("switch", "-q", "main");
  project.git("merge", "-q", "--ff-only", "uplink/ch-02-sign-in");
  project.git("switch", "-q", "-c", "uplink/later");
  project.write({ [TEST]: "# GM-01.1\nfalse\n" });
  assert.deepEqual(project.wf("doc:check").out.split("\n").filter((line) => /sentence/.test(line)), [`WARN ${fileOf("CH-01")}: the tests or the words of GM-01.1 changed since its sentence was written; run npx wf proof sentences --chunk CH-01, and read it again`]);
});

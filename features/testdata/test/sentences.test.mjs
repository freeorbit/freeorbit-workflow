import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { project } from "../../config/lib/config.mjs";
import { readProofFile, readSentences, withBypass, withPart, withSentences, withWalks } from "../../docs/lib/logs/proof.mjs";
import { clientChecker } from "../../docs/lib/plan.mjs";
import { gates } from "../gates.mjs";
import { runTestdataCommand } from "../lib/cli.mjs";
import { proofGaps } from "../lib/proofcheck.mjs";
import { sentenceProblem, stampFor } from "../lib/sentences.mjs";

// CI runs these tests on a pull request too, where the kit reads the base from the merge commit; each repository here is a computer's.
delete process.env.GITHUB_EVENT_NAME;

const ORDER = "docs/log/build-order.md";
const DONE = "docs/log/chunks-done.md";
const FILE = "docs/log/proof/CH-02.md";
const TEST = "tests/test_sign_in.py";
const HEAD = "| Chunk | Title | Who | Stories | Status |\n| --- | --- | --- | --- | --- |\n";
const row = (chunk, status) => `| ${chunk} | A chunk | developer | GM-01 | ${status} |\n`;
const STORY = (first) => `### GM-01. Sign in\n\nAs a user, I want it.\n\nAcceptance:\n\n- ${first}\n- Kept on restart\n- Looks right\n- Comes later\n`;
const CODE = "# GM-01.1\ndef test_a_code_works_once(world):\n    assert world.use() == 200\n    assert world.use() == 400\n\n\n# R-GM-01\ndef test_state_is_kept():\n    assert True\n";
const FIRST = "We used a code twice. The second time, it was refused.";
const SECOND = "We restarted the app, and it was still signed in.";

/** A project with CH-02 open, two lines a test proves, one by a rule's, one walked, and one left to CH-03; the client is shown sentences unless `board` says not. */
function repo({ board = { boardId: "42", proof: "steps" }, features = {}, testdata = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-sentences-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const read = (path) => readFileSync(join(root, path), "utf8");
  const write = (files) => {
    for (const [path, text] of Object.entries(files)) {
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
    ".workflow/config.json": JSON.stringify({ docs: { synced: [] }, features: { board: "on", testdata: "on", ...features }, areas: [{ id: "uplink", prefix: "GM", docs: "docs/uplink" }], stories: { files: ["docs/uplink/user-stories.md"] }, testdata, board }),
    "docs/uplink/user-stories.md": STORY("A code works once"),
    "docs/uplink/test-data/README.md": "# Test data\n",
    "docs/uplink/test-data/flow.md": "| Line | By |\n| --- | --- |\n| GM-01.2 | R-GM-01 |\n| GM-01.3 | walk |\n| GM-01.4 | CH-03 |\n\n| ID | Category | Rule | Stories | Accepted | By |\n| --- | --- | --- | --- | --- | --- |\n| R-GM-01 | State | Kept | GM-01 | 2026-11-14 | |\n",
    [ORDER]: `# Order\n\n${HEAD}${row("CH-02", "In progress")}${row("CH-03", "Not started")}`,
    [DONE]: `# Done\n\n${HEAD}`,
    [TEST]: CODE,
  });
  commit("main");
  git("switch", "-q", "-c", "testdata/ch-02");
  const run = (...args) => {
    const lines = [];
    const status = runTestdataCommand(root, args, (line) => lines.push(line));
    return { status, stdout: lines.join("\n") };
  };
  /** The sentence cells filled in by hand, as an agent does. */
  const fill = (sentences, path = FILE) => write({ [path]: Object.entries(sentences).reduce((text, [id, words]) => text.replace(new RegExp(`(\\| ${id.replace(".", "\\.")} \\|).*(\\| [0-9a-f]{8}-[0-9a-f]{8} \\|)`), (_, a, b) => `${a} ${words} ${b}`), read(path)) });
  const close = () => write({ [ORDER]: `# Order\n\n${HEAD}${row("CH-03", "Not started")}`, [DONE]: `# Done\n\n${HEAD}${row("CH-02", "Done")}` });
  return { root, git, read, write, commit, run, fill, close, gaps: () => proofGaps(project(root), { env: {} }) };
}

test("wf testdata sentences lists each line a test proves, with its tests, and is done once each has its sentence", () => {
  const { run, read, fill } = repo();
  const first = run("sentences", "--chunk", "CH-02");
  assert.equal(first.status, 1);
  assert.match(first.stdout, /0 of 2 sentences for the client written; 2 to go/);
  assert.match(first.stdout, /GM-01\.1 {2}A code works once\n {4}proven by "a code works once" in tests\/test_sign_in\.py:2\n {4}not written yet/);
  assert.match(first.stdout, /GM-01\.2 {2}Kept on restart\n {4}proven by "state is kept" in tests\/test_sign_in\.py:8, which cites R-GM-01: say only what it shows of this line/);
  assert.match(first.stdout, /stand-in/);
  assert.deepEqual([...readSentences(read(FILE)).keys()], ["GM-01.1", "GM-01.2"], "no row for a walked line, or one left to a later chunk");
  const blank = read(FILE);
  run("sentences", "--chunk", "CH-02");
  assert.equal(read(FILE), blank, "a rerun changes nothing");
  fill({ "GM-01.1": FIRST, "GM-01.2": "It calls useAuth." });
  const second = run("sentences", "--chunk", "CH-02");
  assert.equal(second.status, 1);
  assert.match(second.stdout, /1 of 2 .*; 1 to go/);
  assert.match(second.stdout, /holds "useAuth", which reads as code or contact details; say it in words the client knows/);
  fill({ "GM-01.2": SECOND });
  const third = run("sentences", "--chunk", "CH-02");
  assert.equal(third.status, 0, third.stdout);
  assert.match(third.stdout, /2 of 2 sentences for the client written; commit it with the chunk\./);
  assert.equal(run("sentences", "--chunk", "CH-99").status, 2);
  assert.equal(run("sentences").status, 2);
});

test("a sentence whose test, or whose line, changed is marked to be read again, until the mark is taken off", () => {
  const { run, read, write, fill } = repo();
  run("sentences", "--chunk", "CH-02");
  fill({ "GM-01.1": FIRST, "GM-01.2": SECOND });
  assert.equal(run("trace", "--chunk", "CH-02").status, 0);
  write({ [TEST]: `import x\n${CODE.replace("# GM-01.1", "# GM-01.1, GM-09.9").replace("    assert world.use() == 200", "    assert  world.use() == 200  ")}` });
  assert.equal(run("trace", "--chunk", "CH-02").status, 0, "a comment, a moved line, and white space change nothing");
  write({ [TEST]: CODE.replace("400", "429") });
  const held = run("trace", "--chunk", "CH-02");
  assert.equal(held.status, 1);
  assert.match(held.stdout, /held by the chunk end for its sentence for the client: 1 \(GM-01\.1\)/);
  assert.match(run("sentences", "--chunk", "CH-02").stdout, /its tests or its words changed: read them again/);
  assert.equal(readSentences(read(FILE)).get("GM-01.1").sentence, `REREAD: ${FIRST}`);
  run("sentences", "--chunk", "CH-02");
  assert.equal(readSentences(read(FILE)).get("GM-01.1").sentence, `REREAD: ${FIRST}`, "marked once");
  fill({ "GM-01.1": FIRST });
  assert.equal(run("sentences", "--chunk", "CH-02").status, 0);
  write({ "docs/uplink/user-stories.md": STORY("A code works once, for ten minutes") });
  assert.equal(run("trace", "--chunk", "CH-02").status, 1, "the line reworded, its ID the same");
});

test("a later chunk of the same story starts from the sentences the last one wrote, and a changed test is to be read again", () => {
  const { run, read, write, fill, close } = repo();
  run("sentences", "--chunk", "CH-02");
  fill({ "GM-01.1": FIRST, "GM-01.2": SECOND });
  close();
  write({ [TEST]: CODE.replace("400", "429") });
  assert.equal(run("sentences", "--chunk", "CH-03").status, 1);
  const rows = readSentences(read("docs/log/proof/CH-03.md"));
  assert.equal(rows.get("GM-01.1").sentence, `REREAD: ${FIRST}`);
  assert.equal(rows.get("GM-01.2").sentence, SECOND);
});

test("the chunk's trace holds sentences only while the client is shown them, and a follow-up to a chunk that had none is not held", () => {
  for (const options of [{ board: { boardId: "42", proof: "summary" } }, { board: { boardId: "42" } }, { features: { board: "off" } }]) {
    const found = repo(options).run("trace", "--chunk", "CH-02");
    assert.equal(found.status, 0, JSON.stringify(options));
    assert.doesNotMatch(found.stdout, /sentence/);
  }
  const { run, fill } = repo();
  assert.equal(run("trace", "--chunk", "CH-02").status, 1);
  const followUp = run("trace", "--chunk", "CH-02", "--follow-up");
  assert.equal(followUp.status, 0);
  assert.match(followUp.stdout, /no sentence for the client on 2 lines, from before the chunk had any, not held/);
  run("sentences", "--chunk", "CH-02");
  assert.equal(run("trace", "--chunk", "CH-02", "--follow-up").status, 0, "the rows it listed, still blank, hold nothing");
  fill({ "GM-01.1": FIRST });
  assert.equal(run("trace", "--chunk", "CH-02", "--follow-up").status, 1, "a chunk that has some keeps them right");
});

test("the chunk end's gate says which is wanting, what nothing proves or a sentence, and passes --follow-up on", () => {
  const [, check] = gates.checksProven;
  const said = (stdout, { mode = "fail", flags = [] } = {}) => {
    const ran = [];
    const result = check({ config: { testdata: { chunkChecks: mode }, areas: [{ docs: "docs/uplink" }] }, chunk: "CH-02", flags, read: () => "# Spec", wf: (args) => (ran.push(args.join(" ")), { status: 1, stdout }) });
    return { ...result, ran };
  };
  const sentence = "held by the chunk end for its sentence for the client: 1 (GM-01.1)";
  const unproven = "held by the chunk end and proven by nothing: 1";
  const alone = said(sentence);
  assert.equal(alone.status, "FAIL");
  assert.equal(alone.note, "`wf testdata sentences --chunk CH-02` lists sentences for the client still to write or read again");
  assert.match(said(unproven).note, /^`wf testdata trace --chunk CH-02` lists acceptance lines or rules proven by nothing: a test/);
  assert.match(said(`${unproven}\n${sentence}`).note, /proven by nothing; `wf testdata sentences/);
  assert.equal(said(sentence, { mode: "warn" }).status, "OK");
  assert.deepEqual(said(sentence, { flags: ["--follow-up"] }).ran, ["testdata trace --chunk CH-02 --follow-up"]);
});

/** CH-02 closed on main with both sentences, and a branch off it, named `later`. */
function closed(options) {
  const made = repo(options);
  made.run("sentences", "--chunk", "CH-02");
  made.fill({ "GM-01.1": FIRST, "GM-01.2": SECOND });
  made.run("proof", "--chunk", "CH-02");
  made.close();
  made.commit("CH-02 done");
  const branch = (from, to) => {
    made.git("switch", "-q", "main");
    made.git("merge", "-q", from);
    made.git("switch", "-q", "-c", to);
  };
  branch("testdata/ch-02", "later");
  return { ...made, branch };
}
const CHANGED = `${FILE}: the tests or the words of GM-01.1 changed since the client's sentence was written; run npx wf testdata sentences --chunk CH-02, and read it again`;

test("doc:check warns of a chunk the branch closes with a sentence still to write", () => {
  const { run, fill, close, gaps } = repo();
  run("sentences", "--chunk", "CH-02");
  fill({ "GM-01.1": FIRST });
  run("proof", "--chunk", "CH-02");
  close();
  assert.deepEqual(gaps(), { problems: [], warnings: [`${FILE}: the client reads no sentence on how GM-01.2 was checked; npx wf testdata sentences --chunk CH-02 says what each needs`] });
  fill({ "GM-01.2": SECOND });
  assert.deepEqual(gaps(), { problems: [], warnings: [] });
});

test("doc:check warns of a done chunk's sentence whose test or line this branch changed, until it is read again, and never on another branch", () => {
  for (const testdata of [{}, { chunkChecks: "warn" }]) {
    const { run, write, commit, branch, fill, gaps } = closed({ testdata });
    assert.deepEqual(gaps(), { problems: [], warnings: [] });
    write({ [TEST]: CODE.replace("400", "429") });
    assert.deepEqual(gaps().warnings, [CHANGED]);
    run("sentences", "--chunk", "CH-02");
    commit("marked to be read again");
    assert.deepEqual(gaps().warnings, [CHANGED], "the mark alone does not settle it");
    fill({ "GM-01.1": "We used a code twice. The second time, we were told to wait." });
    assert.deepEqual(gaps().warnings, []);
    commit("read again");
    branch("later", "other");
    write({ [TEST]: `${CODE.replace("400", "429")}\n\ndef test_other():\n    pass\n` });
    assert.deepEqual(gaps().warnings, []);
  }
  const reworded = closed();
  reworded.write({ "docs/uplink/user-stories.md": STORY("A code works once, for ten minutes") });
  assert.deepEqual(reworded.gaps().warnings, [CHANGED], "the line's words alone");
  const stale = closed();
  stale.write({ [TEST]: CODE.replace("400", "429") });
  stale.commit("the refusal's status");
  stale.branch("later", "other");
  stale.write({ "docs/other.md": "# Other\n" });
  assert.deepEqual(stale.gaps().warnings, [], "a branch that has nothing to do with it is not asked");
});

test("a test taken out, or its citation, leaves its sentence to be read again, kept but marked", () => {
  for (const code of [CODE.replace("# GM-01.1\n", ""), CODE.slice(CODE.indexOf("# R-GM-01"))]) {
    const { run, read, write, gaps } = closed();
    write({ [TEST]: code });
    assert.deepEqual(gaps().warnings, [CHANGED]);
    assert.match(run("sentences", "--chunk", "CH-02").stdout, /No test proves GM-01\.1 here any more/);
    assert.equal(readSentences(read(FILE)).get("GM-01.1").sentence, `REREAD: ${FIRST}`);
  }
});

test("a line left to a chunk of another story is asked about once the branch closes that chunk", () => {
  const { read, write, gaps } = closed();
  write({ [ORDER]: `# Order\n\n${HEAD}`, [DONE]: `${read(DONE)}${row("CH-03", "Done").replace("GM-01", "none")}` });
  assert.deepEqual(gaps().warnings, [`${FILE}: GM-01.4 was left to a chunk this branch closes; run npx wf testdata proof --chunk CH-02, so the client reads how it was checked`]);
  const lanes = closed();
  const laneRow = (lane, status) => row(lane, status).replace("GM-01", "none");
  lanes.write({ [ORDER]: `# Order\n\n${HEAD}${laneRow("CH-03-fe", "In progress")}`, [DONE]: `${lanes.read(DONE)}${laneRow("CH-03-be", "Done")}` });
  assert.deepEqual(lanes.gaps().warnings, [], "one lane of it still open");
  const same = closed();
  same.write({ [ORDER]: `# Order\n\n${HEAD}`, [DONE]: `${same.read(DONE)}${row("CH-03", "Done")}`, "docs/log/proof/CH-03.md": withPart("", "CH-03", "| Line | How it was proven | By |\n| --- | --- | --- |\n| GM-01.1 | walk | x |\n| GM-01.2 | walk | x |\n| GM-01.3 | walk | x |\n| GM-01.4 | walk | x |") });
  assert.deepEqual(same.gaps().warnings, [], "the later chunk's own file says how");
});

test("a chunk starts from the sentence written for the same tests, else from the last done chunk's; the command names the later chunk the board shows", () => {
  const { run, read, write } = repo();
  const proof = (chunk, sentences) => write({ [`docs/log/proof/${chunk}.md`]: withSentences(withPart("", chunk, "| Line | How it was proven | By |\n| --- | --- | --- |\n| GM-01.1 | test | x |\n| GM-01.2 | test | x |"), chunk, new Map(Object.entries(sentences))) });
  run("sentences", "--chunk", "CH-02");
  const { stamp } = readSentences(read(FILE)).get("GM-01.2");
  const old = "00000000-00000000";
  // Done in an order their names do not give: CH-09, CH-05, CH-07.
  proof("CH-09", { "GM-01.1": { sentence: "From nine.", stamp: old }, "GM-01.2": { sentence: SECOND, stamp } });
  proof("CH-05", { "GM-01.1": { sentence: "From five.", stamp: old } });
  proof("CH-07", { "GM-01.1": { sentence: "From seven.", stamp: old }, "GM-01.2": { sentence: "From seven.", stamp: old } });
  write({ [DONE]: `# Done\n\n${HEAD}${row("CH-09", "Done")}${row("CH-07", "Done")}${row("CH-05", "Done")}` });
  run("sentences", "--chunk", "CH-02");
  const rows = readSentences(read(FILE));
  assert.equal(rows.get("GM-01.1").sentence, "REREAD: From five.", "CH-05 was done last");
  assert.equal(rows.get("GM-01.2").sentence, SECOND, "CH-09's fits the tests as they are");
  assert.match(run("sentences", "--chunk", "CH-07").stdout, /CH-05 was done after CH-07 and has some of these lines, so the board shows its sentences for them/);
  assert.doesNotMatch(run("sentences", "--chunk", "CH-05").stdout, /was done after/);
});

test("what the command prints of a test's name cannot move the terminal", () => {
  const { run, write } = repo();
  write({ "web/a.test.ts": "// GM-01.1\nit(\"hides \u001b[2K the rest\", () => {\n});\n" });
  const { stdout } = run("sentences", "--chunk", "CH-02");
  assert.match(stdout, /hides \uFFFD\[2K the rest/);
});

test("a row typed with no stamp is taken as written for the tests as they are, and a merge conflict stops the command", () => {
  const { run, read, write } = repo();
  write({ [FILE]: `# Proof of CH-02\n\n## Client sentences\n\n| Line | Sentence | Stamp |\n| --- | --- | --- |\n| GM-01.1 | ${FIRST} | |\n| GM-01.2 | ${SECOND} |\n` });
  assert.match(run("trace", "--chunk", "CH-02").stdout, /for its sentence for the client: 2/);
  assert.equal(run("sentences", "--chunk", "CH-02").status, 0);
  assert.equal(run("trace", "--chunk", "CH-02").status, 0);
  const clash = read(FILE).replace(/(\| GM-01\.1 .*\n)/, "<<<<<<< HEAD\n$1=======\n| GM-01.1 | | |\n>>>>>>> main\n");
  write({ [FILE]: clash });
  const stopped = run("sentences", "--chunk", "CH-02");
  assert.equal(stopped.status, 1);
  assert.match(stopped.stdout, /merge conflict still in it/);
  assert.equal(read(FILE), clash, "nothing written");
});

test("the sentences, and a part this version does not know, survive every rewrite of the file", () => {
  const sentences = new Map([["GM-01.2", { sentence: SECOND, stamp: "0a1b2c3d-00000000" }], ["GM-01.1", { sentence: "Under 5 < 6 | said", stamp: "1a1b2c3d-00000000" }]]);
  const file = `${withSentences(withPart("", "CH-02", "front"), "CH-02", sentences)}\n## A newer part\n\nkept\n`;
  const walks = new Map([["GM-01.3", { chunk: "CH-02", verdict: "done", who: "Bo", date: "2026-12-20", note: "" }]]);
  for (const text of [withPart(file, "CH-02", "again"), withWalks(file, "CH-02", walks), withBypass(file, "CH-02", { who: "@bo", date: "2026-12-20", reason: "CI" })]) {
    assert.deepEqual([...readSentences(text)], [["GM-01.1", { sentence: "Under 5 &lt; 6 | said", stamp: "1a1b2c3d-00000000" }], ["GM-01.2", { sentence: SECOND, stamp: "0a1b2c3d-00000000" }]]);
    assert.match(text, /\n## A newer part\n\nkept\n$/);
  }
  assert.equal(readProofFile(file, "CH-02").sentences.size, 2);
  assert.equal(withSentences(file, "CH-02", readSentences(file)), withSentences(withSentences(file, "CH-02", readSentences(file)), "CH-02", readSentences(file)), "the same again changes nothing");
  const byHand = "## Client sentences\n\n| Line | Sentence | Stamp |\n| --- | --- | --- |\n| GM-01.1 | one | two | 0a1b2c3d-00000000 |  \n| GM-01.2 | no stamp, a | pipe |\n  | GM-01.3 | | 0a1b2c3d-00000000 |\n";
  assert.deepEqual([...readSentences(byHand).values()], [{ sentence: "one | two", stamp: "0a1b2c3d-00000000" }, { sentence: "no stamp, a | pipe", stamp: "" }, { sentence: "", stamp: "0a1b2c3d-00000000" }]);
  const twice = `${byHand}\n## Client sentences\n\n| Line | Sentence | Stamp |\n| --- | --- | --- |\n| GM-01.1 | | |\n| GM-01.3 | found | |\n`;
  assert.deepEqual([...readSentences(twice).values()].map((each) => each.sentence), ["one | two", "no stamp, a | pipe", "found"], "a blank row never hides one with its words, and a second part is read too");
  assert.deepEqual([...readSentences(withPart(twice, "CH-02", "again"))], [...readSentences(twice)], "and a rewrite of another part loses neither");
});

test("a sentence is refused by name for what the client must not read, and a stamp takes tests in any order", () => {
  const check = clientChecker(["GM"]);
  assert.equal(sentenceProblem(FIRST, check), null);
  assert.equal(sentenceProblem("", check), "not written yet");
  assert.match(sentenceProblem("x".repeat(301), check), /^301 characters, over 300/);
  assert.match(sentenceProblem("It proves GM-01.", check), /names story GM-01/);
  assert.match(sentenceProblem("See tests/a/b.py.", check), /holds a file path/);
  for (const [words, found] of [["Mail bo@example.test.", "bo@example.test."], ["We ran it as CH-12-fe left it.", "CH-12-fe"], ["We opened LoginForm twice.", "LoginForm"], ["We loaded fixtures/users.csv.", "users.csv"], ["We called auth.login twice.", "auth.login"], ["We rang 020.7946.0000.", "020.7946.0000"], ["We ran save() twice.", "save("], ["Pay at PayPal.me/sam.", "PayPal"], ["See x.com/acme now.", "x.com/a"]])
    assert.match(sentenceProblem(words, check) ?? "", new RegExp(found.replace(/[.()]/g, "\\$&")), words);
  for (const words of ["We opened it on an iPhone and paid with PayPal.", "We set the date to 2026-12-20, e.g. at 9 a.m.", "We added the file(s) twice, for 1,000,000 rows.", "Bo McKay's list was shown."]) assert.equal(sentenceProblem(words, check), null, words);
  assert.match(check("We used\u202e a code."), /a character that does not show/);
  assert.match(check("a".repeat(1e6)), /over 2000 characters/, "a cell of any size is refused before it is read");
  const [a, b] = [{ text: "one" }, { text: "two" }];
  assert.equal(stampFor("A line", [a, b]), stampFor("A  line ", [b, a]));
  assert.notEqual(stampFor("A line", [a, b]), stampFor("A line", [a]));
});

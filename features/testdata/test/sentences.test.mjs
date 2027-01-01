import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { project } from "../../config/lib/config.mjs";
import { liveStamp, readLive, readProofFile, readSentences, withBypass, withLive, withPart, withSentences, withWalks } from "../../docs/lib/logs/proof.mjs";
import { clientChecker } from "../../docs/lib/plan.mjs";
import { gates } from "../gates.mjs";
import { runTestdataCommand } from "../lib/cli.mjs";
import { proofGaps } from "../lib/proofcheck.mjs";
import { namesDay, recordLines, recordsFor } from "../../proof/lib/livechecks.mjs";
import { sentenceProblem, stampFor } from "../../proof/lib/sentences.mjs";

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
function repo({ board = { boardId: "42", proof: "steps" }, features = {}, testdata = {}, docs = {}, people = [] } = {}) {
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
    ".workflow/config.json": JSON.stringify({ docs: { synced: [], ...docs }, people, features: { board: "on", testdata: "on", ...features }, areas: [{ id: "uplink", prefix: "GM", docs: "docs/uplink" }], stories: { files: ["docs/uplink/user-stories.md"] }, testdata, board }),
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
  assert.match(second.stdout, /holds "useAuth", which reads as code or contact details; say it in plain words/);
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
  assert.equal(alone.note, "`wf proof sentences --chunk CH-02` lists sentences for the client still to write or read again, or live checks to put right");
  assert.match(said(unproven).note, /^`wf testdata trace --chunk CH-02` lists acceptance lines or rules proven by nothing: a test/);
  assert.match(said(`${unproven}\n${sentence}`).note, /proven by nothing; `wf proof sentences/);
  assert.equal(said(sentence, { mode: "warn" }).status, "OK");
  assert.deepEqual(said(sentence, { flags: ["--follow-up"] }).ran, ["testdata trace --chunk CH-02 --follow-up"]);
});

const RUNBOOK = "docs/runbooks/ch-02-sign-in.md";
// It says what should happen in one part, and what did in another, and never names its chunk but in its file's name.
const RUN = "# Sign-in\n\n## Check it\n\nA code should come within a minute.\n\n## Runs\n\n**31 December 2026, on dev.** A real code came, and signed in.\n\n### The log\n\nIt held no code.\n\n## After\n\nWritten 1 Jan 2025.\n";
const TRIED = "We asked for a code with a real email. It arrived, and signed us in.";
const liveRow = (more = {}) => ({ id: "GM-01.1", said: TRIED, where: "test", date: "2026-12-31", source: `${RUNBOOK}#runs`, stamp: "", ...more });
/** Live check rows typed at the end of the proof file, as an agent does. */
const typed = (rows) => `\n## Live checks\n\n| Line | What happened | Where | Date | Source | Stamp |\n| --- | --- | --- | --- | --- | --- |\n${rows.map((each) => `| ${each.id} | ${each.said} | ${each.where} | ${each.date} | ${each.source} | ${each.stamp} |`).join("\n")}\n`;

test("wf testdata sentences lists where a try may be written up: the runbook named after the chunk first, by heading and line, though the project holds no runbook to its rules", () => {
  const { run, write } = repo({ docs: { notHeld: ["docs/runbooks/**"] } });
  assert.match(run("sentences", "--chunk", "CH-02").stdout, /Live checks: no dated line names CH-02 or its stories \(GM-01\) in \d+ Markdown files?, leaving out the kit's own logs/);
  write({
    [RUNBOOK]: RUN,
    "docs/plan.md": "# Plan\n\n| Step | Status |\n| --- | --- |\n| Build GM-01 | Done 30 Dec |\n\n```\nGM-01 on 2026-12-01\n```\n",
    "docs/zz-build.md": "# Build\n\nIt touches GM-01.\n\n**2026-12-29.** We signed in on dev.\n\nNothing else, since 2026-12-20.\n\n**2026-12-28.** Again.\n\n**2026-12-27.** And again.\n",
    "docs/two.md": "# Two\n\nSee GM-01 by 2026-12-20.\n\nAnd GM-01 by 2026-12-21.\n",
    "docs/log/e2e-runs.md": "# Runs\n\n2026-12-20 GM-01\n",
    "docs/none.md": "# None\n\nGM-010 and W-GM-01 on 2026-12-20.\n",
    "docs/log/troubleshooting.md": "# Faults\n\nGM-01 broke on 2026-12-20.\n",
  });
  const { stdout } = run("sentences", "--chunk", "CH-02");
  const listed = stdout.split("\n").filter((line) => /^ {2}docs\//.test(line));
  assert.deepEqual(listed, [`  ${RUNBOOK}: Runs (9); After (17)`, "  docs/zz-build.md: Build (5, 9, 11)", "  docs/two.md: Two (3, 5)", "  docs/plan.md: Plan (5)"], "a run's own entry before a plan's row; no code block, no longer ID, none of the kit's logs");
  assert.match(stdout, /A step marked Done, or how it should work, is not one/);
});

test("a live check is stamped once its doc records its day under the heading it names, and refused by name else", () => {
  const { run, read, write, fill } = repo({ people: [{ name: "Sam Lee", handle: "sam", roles: ["owner"] }] });
  run("sentences", "--chunk", "CH-02");
  fill({ "GM-01.1": FIRST, "GM-01.2": SECOND });
  write({ [RUNBOOK]: RUN });
  const base = read(FILE);
  const ask = (more) => {
    write({ [FILE]: base + typed([liveRow(more)]) });
    const held = run("trace", "--chunk", "CH-02");
    const found = run("sentences", "--chunk", "CH-02");
    return { held, ...found, row: readLive(read(FILE))[0] };
  };
  const good = ask({});
  assert.equal(good.held.status, 1, "not held to its source yet");
  assert.match(good.held.stdout, /held by the chunk end for its sentence for the client: 1 live check \(GM-01\.1\)/);
  assert.equal(good.status, 0, good.stdout);
  assert.match(read(FILE), /\| \[docs\/runbooks\/ch-02-sign-in\.md#runs\]\(\.\.\/\.\.\/runbooks\/ch-02-sign-in\.md#runs\) \| [0-9a-f]{8}-[0-9a-f]{8} \|/, "its source a link, for the reviewer");
  const settled = read(FILE);
  run("sentences", "--chunk", "CH-02");
  assert.equal(read(FILE), settled, "a rerun changes nothing");
  assert.equal(run("trace", "--chunk", "CH-02").status, 0);
  for (const [more, why] of [
    [{ said: "Sam signed in." }, /holds "Sam"; name no person and no version/],
    [{ said: "It ran at 27ee3922." }, /holds "27ee3922"/],
    [{ said: "We called useAuth." }, /holds "useAuth"/],
    [{ said: "" }, /says nothing of what happened/],
    [{ said: "x".repeat(301) }, /has 301 characters, over 300/],
    [{ where: "dev" }, /has Where "dev", not live, test, or drill/],
    [{ date: "31 Dec" }, /has Date "31 Dec", not a day/],
    [{ date: "2999-01-01" }, /a day to come/],
    [{ date: "2026-12-30" }, /is dated 2026-12-30, a day .*#runs does not name/],
    [{ source: `${RUNBOOK}#check-it` }, /a day .*#check-it does not name/],
    [{ source: `${RUNBOOK}#nope` }, /a heading that doc does not have/],
    [{ source: RUNBOOK }, /and not the heading the run is under/],
    [{ source: "docs/gone.md#runs" }, /which is no doc of this project/],
    [{ source: "../outside.md" }, /which is no doc of this project/],
    [{ source: FILE }, /which is no doc of this project that could record it/],
    [{ source: "" }, /has no Source/],
    [{ id: "GM-09.1" }, /is on no line still promised/],
  ]) {
    const bad = ask(more);
    assert.equal(bad.status, 1, JSON.stringify(more));
    assert.match(bad.stdout, why);
    assert.equal(bad.row.stamp, "", JSON.stringify(more));
    assert.equal(run("sentences", "--chunk", "CH-02").status, 1, "refused again as it stands, never let through by being written back");
  }
  assert.equal(ask({ said: "We typed `login` and it came." }).status, 1);
  assert.equal(run("sentences", "--chunk", "CH-02").status, 1, "a backtick is refused as often as it is asked");
});

test("a row typed wrong is named and stays word for word, and a line beside the table is never dropped unsaid", () => {
  const { run, read, write, fill } = repo();
  run("sentences", "--chunk", "CH-02");
  fill({ "GM-01.1": FIRST, "GM-01.2": SECOND });
  const long = "We asked for a code with a real email, and after a short wait it arrived and signed us in.";
  const wrong = [`| GM-01.1 | ${long} | 2026-12-31 | ${RUNBOOK}#runs | |`, `GM-01.3 | ${long} | dev | 2026-12-31 | ${RUNBOOK}#runs |`, "A note of ours."];
  write({ [RUNBOOK]: RUN, [FILE]: `${read(FILE)}${typed([liveRow()])}${wrong.join("\n")}\n` });
  const { status, stdout } = run("sentences", "--chunk", "CH-02");
  assert.equal(status, 1);
  assert.match(stdout, /1 of 4 live checks held to their source; put right:/);
  assert.match(stdout, /GM-01\.1 {2}is not a row of 6 cells/);
  assert.match(stdout, /GM-01\.3 {2}has Where "dev"/);
  assert.match(stdout, /"A note of ours\." {2}is not a row of 6 cells/);
  for (const line of wrong) assert.ok(read(FILE).includes(`\n${line}\n`), line);
  assert.equal(run("trace", "--chunk", "CH-02").status, 1);
});

test("what a live check's row holds cannot move the terminal, nor link anywhere but its source", () => {
  const { run, read, write, gaps } = closed();
  write({ [RUNBOOK]: RUN, [FILE]: `${read(FILE)}${typed([liveRow({ id: "\u001b[2JDocs are in step." })])}` });
  const said = [run("trace", "--chunk", "CH-02").stdout, run("sentences", "--chunk", "CH-02").stdout, ...gaps().warnings].join("\n");
  assert.doesNotMatch(said, /\u001b/);
  assert.match(said, /\uFFFD/);
  const text = withLive("", "CH-02", [{ ...liveRow({ source: "docs/a (b).md#x)(https://evil.test/p", stamp: "0a1b2c3d-00000000" }), typed: null }], "docs/log/proof");
  assert.match(text, /\]\(\.\.\/\.\.\/a%20%28b%29\.md#x%29%28https:\/\/evil\.test\/p\) \|/);
});

test("a live check in a done chunk with no table of its proof says the board shows none yet", () => {
  const { run, read, write } = closed();
  write({ [RUNBOOK]: RUN, [FILE]: read(FILE) + typed([liveRow()]) });
  assert.doesNotMatch(run("sentences", "--chunk", "CH-02").stdout, /The board shows none/);
  write({ [FILE]: read(FILE).replace(/## CH-02\n[^]*?(?=## Client sentences)/, "") });
  assert.match(run("sentences", "--chunk", "CH-02").stdout, /The board and the chunk's page show none of docs\/log\/proof\/CH-02\.md until it says how each line was proven: run npx wf proof --chunk CH-02\./);
});

test("a long doc is read in one pass, and a heading of white space holds nothing up", () => {
  const all = { "docs/ch-02.md": `${"2026-12-31 tried\n".repeat(60000)}#${" ".repeat(100000)}\u2028\n` };
  const started = performance.now();
  assert.equal(recordsFor({ ...project(repo().root), tracked: Object.keys(all), files: (path) => all[path] }, "CH-02", []).files[0].spots[0].lines.length, 60000);
  assert.ok(performance.now() - started < 3000, "it took 15 s when each line copied the list");
});

test("a stamped live check outlives its doc, is held again when it is edited, and never stands for a reworded line", () => {
  const { root, run, read, write, fill } = repo();
  run("sentences", "--chunk", "CH-02");
  fill({ "GM-01.1": FIRST, "GM-01.2": SECOND });
  write({ [RUNBOOK]: RUN, [FILE]: read(FILE) + typed([liveRow()]) });
  run("sentences", "--chunk", "CH-02");
  rmSync(join(root, RUNBOOK));
  assert.equal(run("trace", "--chunk", "CH-02", "--follow-up").status, 0, "doc:check's links say the doc is gone, not the chunk's end");
  const kept = read(FILE);
  for (const [from, to] of [["| test |", "| live |"], ["| 2026-12-31 |", "| 2026-12-30 |"], ["It arrived,", "It came at once,"]]) {
    write({ [FILE]: kept.replace(from, to) });
    assert.notEqual(read(FILE), kept);
    assert.equal(run("trace", "--chunk", "CH-02").status, 1, `${from} changed since`);
  }
  write({ [RUNBOOK]: RUN });
  assert.equal(run("sentences", "--chunk", "CH-02").status, 0, "held to its source again, and stamped");
  write({ "docs/uplink/user-stories.md": STORY("A code works once, for ten minutes") });
  const reworded = run("sentences", "--chunk", "CH-02");
  assert.match(reworded.stdout, /GM-01\.1 {2}was written for its line as it read before/);
  assert.notEqual(readLive(read(FILE))[0].stamp, "", "never stamped again unread");
});

test("a chunk no test proves a line of still lists its records and holds its live checks, and a line may have several", () => {
  const { run, read, write } = repo();
  write({ [TEST]: "", [RUNBOOK]: RUN, [FILE]: typed([liveRow({ id: "GM-01.3" }), liveRow({ id: "GM-01.3", said: "We looked at it again." })]) });
  const found = run("sentences", "--chunk", "CH-02");
  assert.match(found.stdout, /no test shows an acceptance line/);
  assert.match(found.stdout, /2 of 2 live checks held to their source\./);
  assert.match(found.stdout, /ch-02-sign-in\.md: Runs \(9\)/);
  assert.equal(found.status, 0);
  assert.equal(readLive(read(FILE)).length, 2);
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
const CHANGED = `${FILE}: the tests or the words of GM-01.1 changed since its sentence was written; run npx wf proof sentences --chunk CH-02, and read it again`;

test("doc:check warns of a chunk the branch closes with a sentence still to write", () => {
  const { run, fill, close, gaps } = repo();
  run("sentences", "--chunk", "CH-02");
  fill({ "GM-01.1": FIRST });
  run("proof", "--chunk", "CH-02");
  close();
  assert.deepEqual(gaps(), { problems: [], warnings: [`${FILE}: the client reads no sentence on how GM-01.2 was checked; npx wf proof sentences --chunk CH-02 says what each needs, and copies in any another chunk wrote`] });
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

test("doc:check warns of a live check added to a done chunk and not held to its source, on the branch that adds it", () => {
  const { run, read, write, commit, branch, gaps } = closed();
  write({ [RUNBOOK]: RUN, [FILE]: read(FILE) + typed([liveRow()]) });
  assert.deepEqual(gaps(), { problems: [], warnings: [`${FILE}: the client reads no live check of GM-01.1 until it is put right; npx wf proof sentences --chunk CH-02 says what each needs`] });
  commit("typed and left");
  run("sentences", "--chunk", "CH-02");
  assert.deepEqual(gaps(), { problems: [], warnings: [] });
  write({ [FILE]: read(FILE).replace("It arrived,", "It came,") });
  commit("edited");
  run("sentences", "--chunk", "CH-02");
  commit("held again");
  branch("later", "words");
  write({ "docs/uplink/user-stories.md": STORY("A code works once, for ten minutes") });
  assert.ok(gaps().warnings.some((line) => line.includes("no live check of GM-01.1")), "its line reworded on this branch");
  commit("reworded");
  branch("words", "other");
  write({ "docs/other.md": "# Other\n" });
  assert.deepEqual(gaps().warnings, [], "another branch is not asked");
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
  assert.deepEqual(gaps().warnings, [`${FILE}: GM-01.4 was left to a chunk this branch closes; run npx wf proof --chunk CH-02, so the client reads how it was checked`]);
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
  const live = [liveRow({ stamp: liveStamp("x", liveRow()) })];
  const file = `${withLive(withSentences(withPart("", "CH-02", "front"), "CH-02", sentences), "CH-02", live, "docs/log/proof")}\n## A newer part\n\nkept\n`;
  const walks = new Map([["GM-01.3", { chunk: "CH-02", verdict: "done", who: "Bo", date: "2026-12-20", note: "" }]]);
  for (const text of [withPart(file, "CH-02", "again"), withWalks(file, "CH-02", walks), withBypass(file, "CH-02", { who: "@bo", date: "2026-12-20", reason: "CI" })]) {
    assert.deepEqual([...readSentences(text)], [["GM-01.1", { sentence: "Under 5 &lt; 6 | said", stamp: "1a1b2c3d-00000000" }], ["GM-01.2", { sentence: SECOND, stamp: "0a1b2c3d-00000000" }]]);
    assert.match(text, /\n## A newer part\n\nkept\n$/);
    assert.deepEqual(readLive(text).map(({ typed: _, ...each }) => each), live);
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

test("a live check's row is read with a pipe in its words, its source as a path, a link, or code, and its stamp left out", () => {
  const row = (cells) => readLive(`## Live checks\n\n| Line | What happened | Where | Date | Source | Stamp |\n| --- | --- | --- | --- | --- | --- |\n  | ${cells} |\n`).map(({ typed: _, ...each }) => each)[0];
  const whole = { id: "GM-01.1", said: "one | two", where: "test", date: "2026-12-31", source: "docs/a.md#runs", stamp: "" };
  assert.deepEqual(row("GM-01.1 | one | two | test | 2026-12-31 | docs/a.md#runs |"), whole);
  assert.deepEqual(row("GM-01.1 | one | two | test | 2026-12-31 | docs/a.md#runs"), whole);
  assert.deepEqual(row("GM-01.1 | one | two | test | 2026-12-31 | `docs/a.md#runs` | "), whole);
  assert.deepEqual(row("GM-01.1 | one | two | test | 2026-12-31 | [docs/a.md#runs](../../a.md#runs) | 0a1b2c3d-00000000"), { ...whole, stamp: "0a1b2c3d-00000000" });
  assert.deepEqual(row("GM-01.1 | one | two | test | 2026-12-31 | docs/a.md#runs | -"), whole, "a dash for no stamp");
  assert.deepEqual(row("nonsense"), { id: "nonsense", said: null, where: "", date: "", source: "", stamp: "" }, "kept, for the command to name");
});

test("a day is found as a record writes it, and never inside another or in another year", () => {
  for (const text of ["on 2026-12-31.", "31 Dec", "31st December, 2026", "Dec 31: ran", "2026-12-31T10:20Z", "**31 December 2026, by us**"]) assert.ok(namesDay(text, "2026-12-31"), text);
  for (const text of ["31 Dec 2025", "2026-12-30", "2026-12-31-a", "131 Dec", "31 Decades", "December 3"]) assert.ok(!namesDay(text, "2026-12-31"), text);
  assert.ok(!namesDay("31 Dec", "2026-12-01"));
  assert.ok(namesDay("1 Sept", "2026-09-01"));
});

test("a lane's records are its chunk's, a bare number is looked for as a chunk, and a long list says what it leaves out", () => {
  const files = { "docs/ch-07-run.md": "**2026-12-01.** Tried.\n", "docs/seven.md": "Chunk 7 on 2026-12-01.\n", "docs/size.md": "7 rows on 2026-12-01.\n" };
  const ctx = (all) => ({ ...project(repo().root), tracked: Object.keys(all), files: (path) => all[path] });
  assert.deepEqual(recordsFor(ctx(files), "CH-07-fe", []).files.map((each) => each.path), ["docs/ch-07-run.md"]);
  assert.deepEqual(recordsFor(ctx(files), "7", []).files.map((each) => each.path), ["docs/seven.md"]);
  const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`docs/n${i + 10}.md`, "GM-01 on 2026-12-01.\n"]));
  const lines = recordLines(recordsFor(ctx(many), "CH-02", ["GM-01"]), "CH-02", ["GM-01"]);
  assert.equal(lines.filter((line) => /^ {2}docs\//.test(line)).length, 10);
  assert.ok(lines.includes("  and, with fewer: docs/n20.md, docs/n21.md"));
});

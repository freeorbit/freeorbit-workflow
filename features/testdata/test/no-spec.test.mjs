import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { project } from "../../config/lib/config.mjs";
import { readProof, withPart, withWalks } from "../../docs/lib/logs/proof.mjs";
import { evidence } from "../evidence.mjs";
import { runTestdataCommand } from "../lib/cli.mjs";
import { proofGaps } from "../lib/proofcheck.mjs";

const FILE = "docs/log/proof/CH-02.md";
const SPEC = "docs/uplink/test-data/README.md";
const HEAD = "| Chunk | Title | Who | Stories | Status |\n| --- | --- | --- | --- | --- |\n";

/** A project with test data on and no area with a spec: a line a shell test shows, one the owner signed off, and two nothing shows, one of them high-risk. */
function repo(files = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-no-spec-"));
  const write = (texts) => {
    for (const [path, text] of Object.entries(texts)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
  };
  write({
    ".workflow/config.json": JSON.stringify({ docs: { synced: [] }, features: { testdata: "on", board: "on" }, board: { boardId: "42", proof: "steps" }, areas: [{ id: "uplink", prefix: "GM", docs: "docs/uplink" }], stories: { files: ["docs/uplink/user-stories.md"] } }),
    "docs/uplink/user-stories.md": "### GM-01. Sign in\n\nAs a user, I want it.\n\nAcceptance:\n\n- A code works once\n- Kept on restart\n- Looks right\n- Money is safe. Risk: high (money)\n\n### GM-02. Sign out\n\nAs a user, I want it.\n",
    "docs/log/build-order.md": `# Order\n\n${HEAD}| CH-02 | Sign in | developer | GM-01 | In progress |\n| CH-03 | Sign out | developer | GM-02 | Not started |\n`,
    "tests/sign-in.sh": "# GM-01.1\n",
    [FILE]: withWalks("", "CH-02", new Map([["GM-01.3", { chunk: "CH-02", verdict: "done", who: "Sam, owner", date: "2026-12-20", note: "" }]])),
    ...files,
  });
  execFileSync("git", ["init", "-q"], { cwd: root });
  const run = (...args) => {
    const lines = [];
    const status = runTestdataCommand(root, args, (line) => lines.push(line));
    return { status, stdout: lines.join("\n") };
  };
  return { root, run, write, read: (path) => readFileSync(join(root, path), "utf8") };
}

test("with no spec in any area, wf testdata trace and proof go by the plain rules, and agree with each other", () => {
  const { run, read } = repo();
  const traced = run("trace", "--chunk", "CH-02");
  assert.match(traced.stdout, /shown by a test: 1\n {2}signed off by hand: GM-01\.3 \(in CH-02\)\n {2}shown by nothing: 2\n {4}GM-01\.2 {2}Kept on restart\n {4}GM-01\.4 {2}Money is safe\.\n/);
  assert.equal(traced.status, 0, "nothing holds the chunk, so nothing fails");
  assert.doesNotMatch(traced.stdout, /sentence/, "wf done chunk waits on none there");
  assert.deepEqual(run("proof", "--chunk", "CH-02"), { status: 0, stdout: `${FILE}: wrote CH-02's proof; commit it with the chunk.` });
  assert.deepEqual([...readProof(read(FILE), "CH-02")].map(([id, { how }]) => `${id} ${how}`), ["GM-01.1 test", "GM-01.2 not proven", "GM-01.3 walked", "GM-01.4 not proven"]);
  assert.match(run("sentences", "--chunk", "CH-02").stdout, /GM-01\.1 {2}A code works once\n {4}proven by the test file tests\/sign-in\.sh\n/, "the line the proof says a test shows can have its sentence");
  assert.deepEqual(run("proof", "--chunk", "CH-03"), { status: 0, stdout: "CH-03: its stories have no acceptance line, so there is no proof to write." });
  assert.equal(run("proof", "--chunk", "CH-77").status, 2);
  assert.equal(run("trace", "--chunk", "CH-77").status, 2);
});

test("once an area has a spec, the same project is judged by it", () => {
  const { run, write, read } = repo({ [SPEC]: "# Test data\n" });
  const traced = run("trace", "--chunk", "CH-02");
  assert.match(traced.stdout, /held by the chunk end and proven by nothing: 1\n {4}GM-01\.4 /);
  assert.equal(traced.status, 1);
  run("proof", "--chunk", "CH-02");
  assert.match(read(FILE), /\| GM-01\.1 \| not checked \| low risk, below testdata\.chunkScope \|/, "a shell test does not count by a spec");
  write({ [SPEC]: "" });
  assert.equal(run("trace", "--chunk", "CH-02").status, 0, "an empty file is no spec");
});

test("with no spec, the client's sentences and live checks are never waited on, though the board shows each line's proof", () => {
  const { root, run, write, read } = repo();
  run("proof", "--chunk", "CH-02");
  assert.match(run("sentences", "--chunk", "CH-02").stdout, /Then run this again\. wf done chunk waits on none of them while no area has a test-data spec\.$/m);
  write({
    [FILE]: `${read(FILE)}\n## Live checks\n\n| Line | What happened | Where | Date | Source | Stamp |\n| --- | --- | --- | --- | --- | --- |\n| GM-01.1 | It ran | nowhere | soon | docs/none.md | |\n`,
    "docs/log/build-order.md": `# Order\n\n${HEAD}`,
    "docs/log/chunks-done.md": `# Done\n\n${HEAD}| CH-02 | Sign in | developer | GM-01 | Done |\n`,
  });
  assert.equal(run("trace", "--chunk", "CH-02").status, 0);
  assert.equal(run("sentences", "--chunk", "CH-02").status, 1, "the command itself still says what each needs");
  const context = project(root);
  assert.deepEqual(proofGaps(context, { env: {} }), { problems: [], warnings: [] });
  assert.deepEqual(evidence({ ...context, chunk: "CH-02", closed: true, read: (path) => (context.tracked.includes(path) ? read(path) : ""), proofFile: FILE }), { todo: [] });
});

for (const [what, files] of [["no spec", {}], ["a spec", { [SPEC]: "# Test data\n", "docs/uplink/test-data/flow.md": "| Line | By |\n| --- | --- |\n| GM-01.2 | CH-99 |\n" }]]) test(`with ${what}, the trace prints a line's words and its By with nothing that moves the terminal`, () => {
  const { run, read, write } = repo(files);
  write({
    "docs/uplink/user-stories.md": read("docs/uplink/user-stories.md").replace("Kept on restart", "Kept \u001b[1A on restart"),
    [FILE]: `${read(FILE)}\n## Lines no test shows\n\n| Line | By |\n| --- | --- |\n| GM-01.2 | \u001b[2J \u001b]0;pwn\u0007 \u001b[32mall proven |\n`,
  });
  const { stdout } = run("trace", "--chunk", "CH-02");
  assert.match(stdout, /^ {4}GM-01\.2 {2}Kept \[1A on restart/m, "its own indent stays");
  assert.doesNotMatch(stdout, /[\u0000-\u0009\u000b-\u001f]/);
});

test("with the spec gone, wf testdata proof leaves a done chunk's line as a rule's test or a person showed it", () => {
  const rows = "### Story GM-01\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n| GM-01.2 | test of R-GM-01 | t |\n| GM-01.4 | walked | walked CH-01 |";
  const { run, read } = repo({ "docs/log/build-order.md": `# Order\n\n${HEAD}`, "docs/log/chunks-done.md": `# Done\n\n${HEAD}| CH-02 | Sign in | developer | GM-01 | Done |\n`, "tests/test_k.py": "# R-GM-01\ndef test_state_is_kept():\n    pass\n", [FILE]: withPart("", "CH-02", rows) });
  assert.equal(run("proof", "--chunk", "CH-02").status, 0);
  assert.deepEqual([...readProof(read(FILE), "CH-02")].map(([id, { how }]) => `${id} ${how}`), ["GM-01.1 test", "GM-01.2 test of R-GM-01", "GM-01.3 not proven", "GM-01.4 walked"]);
});

// A project with test data on and an area's spec, in a real git repository, and what wf says at each step of a chunk's end
// there: for with-spec.test.mjs, which holds it to what was said before the proof moved to features/proof.

import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { lf } from "../../config/lib/config.mjs";

const PROOF = "docs/log/proof/CH-02.md";
const HEAD = "| Chunk | Title | Who | Stories | Status | For the client |\n| --- | --- | --- | --- | --- | --- |\n";
const row = (chunk, status) => `| ${chunk} | Sign in | developer | GM-01 | ${status} | You can sign in. |\n`;
const walks = (...rows) => `## Walks\n\n| Line | Chunk | Verdict | Who | Date | Note |\n| --- | --- | --- | --- | --- | --- |\n${rows.map(([id, chunk, date]) => `| ${id} | ${chunk} | done | Sam, owner | ${date} | It works |\n`).join("")}`;
const INDEXED = ["log/build-order.md", "log/chunks-done.md", "uplink/user-stories.md", "uplink/test-data/README.md", "uplink/test-data/flow.md"];

/** Each project: the rows its proof table has beside the same three, and its testdata settings. */
export const PROJECTS = {
  gap: {},
  none: { rows: "| GM-01.5 | walk |\n| GM-01.7 | walk |\n" },
  "all-warn": { testdata: { chunkScope: "all", chunkChecks: "warn" } },
};

// Of wf done and the evidence page, only what they say of the lines, so a word changed in another gate or part is not held here.
const OF_LINES = { done: /acceptance line|testdata's record|walk checks|^exit/, evidence: /^Checks:|^- |^Still|^Nothing|^exit/ };

/**
 * What `bin`, a kit's wf.mjs, says in that project: the trace, the chunk end and the proof file it leaves, the evidence
 * page's top, and doc:check, with the row open and then done, and last wf testdata proof. A line of each kind is there,
 * and what the plain rules would count and a spec does not: two walks signed off with no row in the proof table, one of
 * them in another chunk's file, and a shell test that cites a line.
 */
export function saidIn(bin, name) {
  const { rows = "", testdata = {} } = PROJECTS[name];
  const root = mkdtempSync(join(tmpdir(), "wf-with-spec-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8" });
  const write = (files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
  };
  git("init", "-q", "-b", "main");
  write({
    ".gitignore": ".cache/\n",
    ".workflow/config.json": JSON.stringify({ docs: { synced: [] }, features: { board: "off", testdata: "on", review: "off", screens: "off" }, areas: [{ id: "uplink", prefix: "GM", docs: "docs/uplink" }], stories: { files: ["docs/uplink/user-stories.md"] }, tracks: { fullCheck: "true" }, testdata }),
    "docs/README.md": `# Docs\n\n| Doc | What |\n| --- | --- |\n${INDEXED.map((path) => `| [${path}](${path}) | A doc |\n`).join("")}`,
    "docs/uplink/user-stories.md": "### GM-01. Sign in\n\nAs a user, I want it.\n\nAcceptance:\n\n- A code works once. Risk: high (money)\n- Kept on restart\n- Looks right\n- Comes later\n- The shell shows it. Risk: high (money)\n- Signed off in CH-01\n- Signed off with no row. Risk: high (money)\n- Two lines that cannot both hold\n- Removed (2026-11-14).\n",
    "docs/uplink/test-data/README.md": "# Test data\n",
    "docs/uplink/test-data/flow.md": `| Line | By |\n| --- | --- |\n| GM-01.2 | R-GM-01 |\n| GM-01.3 | walk |\n| GM-01.4 | CH-03 |\n${rows}\n| ID | Category | Rule | Stories | Accepted | By |\n| --- | --- | --- | --- | --- | --- |\n| R-GM-01 | State | Kept | GM-01 | 2026-11-14 | |\n| R-GM-02 | Data markers | Fake | GM-01 | 2026-11-14 | |\n\n| ID | Check | Stories | Rules | By |\n| --- | --- | --- | --- | --- |\n| C-GM-01 | An old one | GM-01 | | |\n\n| ID | Kind | Question |\n| --- | --- | --- |\n| G-GM-01 | dispute | GM-01.8 cannot hold |\n`,
    "docs/log/build-order.md": `# Order\n\n### In progress\n\n${HEAD}${row("CH-02", "In progress")}\n### Not started\n\n${HEAD}${row("CH-03", "Not started")}`,
    "docs/log/chunks-done.md": `# Done\n\n${HEAD}${row("CH-01", "Done")}`,
    "docs/log/proof/CH-01.md": `# Proof of CH-01\n\n${walks(["GM-01.6", "CH-01", "2026-12-19"])}`,
    [PROOF]: `# Proof of CH-02\n\n${walks(["GM-01.3", "CH-02", "2026-12-20"], ["GM-01.7", "CH-02", "2026-12-20"])}`,
    "tests/test_sign_in.py": "# GM-01.1\ndef test_a_code_works_once(world):\n    assert world.use() == 200\n\n\n# R-GM-01\ndef test_state_is_kept():\n    assert True\n",
    "tests/sign-in.sh": "#!/bin/sh\n# GM-01.5\ntrue\n",
  });
  git("add", "-A");
  git("commit", "-q", "-m", "start");
  git("switch", "-q", "-c", "uplink/ch-02-sign-in");
  // In CI, the run's own pull request and repository are not this project's.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GITHUB_")));
  let out = "";
  const wf = (...args) => {
    const run = spawnSync(process.execPath, [bin, ...args], { cwd: root, encoding: "utf8", env });
    const lines = `${lf(run.stdout)}${lf(run.stderr)}exit ${run.status}`.split("\n");
    out += `$ wf ${args.join(" ")}\n${lines.filter((line) => OF_LINES[args[0]]?.test(line) ?? true).join("\n")}\n\n`;
  };
  const showProof = () => {
    out += `--- ${PROOF}\n${readFileSync(join(root, PROOF), "utf8").replace(/^On \d{4}-\d{2}-\d{2}, by/m, "On <today>, by")}\n`;
  };
  const chunkEnd = () => {
    wf("testdata", "trace", "--chunk", "CH-02", "--all");
    wf("done", "chunk", "CH-02");
    showProof();
    wf("evidence", "--chunk", "CH-02");
    wf("doc:check");
  };
  chunkEnd();
  write({ "docs/log/build-order.md": `# Order\n\n### Not started\n\n${HEAD}${row("CH-03", "Not started")}`, "docs/log/chunks-done.md": `# Done\n\n${HEAD}${row("CH-01", "Done")}${row("CH-02", "Done")}` });
  chunkEnd();
  wf("testdata", "proof", "--chunk", "CH-02");
  showProof();
  return out;
}

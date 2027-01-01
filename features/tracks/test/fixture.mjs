// A project in a real git repository, for the tests of the plan, the chunk end, and the evidence page: one area, a chunk open and
// one done, and a test that shows each line of its story, so a test about another part finds none wanting. No
// sentence is asked for, but in the tests that are about them.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { project } from "../../config/lib/config.mjs";

export const ORDER = "docs/log/build-order.md";
export const DONE = "docs/log/chunks-done.md";
export const NOTES = "docs/log/build-order/uplink.md";
const HEAD = "| Chunk | Title | Who | Stories | Area | Status | Detail | For the client |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n";
export const row = (chunk, { stories = "GM-01", status = "In progress", detail = "", client = "" } = {}) => `| ${chunk} | Sign in | developer | ${stories} | uplink | ${status} | ${detail} | ${client} |\n`;
export const order = (...rows) => `# Order\n\n### In progress\n\n${HEAD}${rows.join("")}`;
export const done = (...rows) => `# Done\n\n${HEAD}${rows.join("")}`;
/** A plan's text: its title, and each step's Status. */
export const plan = (title, ...statuses) => `# ${title}: plan\n\n## Phase 1. Try it\n\nFind out early.\n\n| ID | Step | Who | Status | Leaves behind | Unblocks |\n| --- | --- | --- | --- | --- | --- |\n${statuses.map((status, i) => `| W-GM-0${i + 1} | 1.${i + 1} Try part ${i + 1} | Sam | ${status} | A note | |\n`).join("")}`;
export const RUNS = "\n## Runs\n\n| Date | Where | Tried | What happened | Differed |\n| --- | --- | --- | --- | --- |\n";

/** The project, with `files` over its own, on a branch for CH-02. */
export function repo({ files = {}, config = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-evidence-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] }).trim();
  const write = (texts) => {
    for (const [path, text] of Object.entries(texts)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
  };
  const commit = (subject, body = "") => {
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "--allow-empty", "-m", subject, ...(body ? ["-m", body] : []));
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  write({
    ".gitignore": ".cache/\n",
    ".workflow/config.json": JSON.stringify({ docs: { synced: [] }, features: { board: "off", testdata: "off", review: "off", screens: "off" }, areas: [{ id: "uplink", prefix: "GM", docs: "docs/uplink" }], stories: { files: ["docs/uplink/user-stories.md"] }, tracks: { sentences: "off" }, ...config }),
    "docs/uplink/user-stories.md": "### GM-01. Sign in\n\nAs a user, I want it.\n\nAcceptance:\n\n- A code works once\n- Kept on restart\n- Looks right\n",
    "tests/sign-in.sh": "# GM-01.1 GM-01.2 GM-01.3\n",
    [ORDER]: order(row("CH-02"), row("CH-03", { stories: "None", status: "Not started" })),
    [DONE]: done(row("CH-01", { status: "Done" })),
    [NOTES]: "# uplink\n\n## Chunk notes\n",
    ...files,
  });
  commit("start");
  git("switch", "-q", "-c", "uplink/ch-02-sign-in");
  return { root, git, write, commit, read: (path) => readFileSync(join(root, path), "utf8"), project: () => project(root) };
}

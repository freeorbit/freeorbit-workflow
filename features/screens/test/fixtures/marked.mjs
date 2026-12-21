// A repository with two accepted screens, for the screen tests that run `wf screens` on a real record.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { merge } from "../../../config/lib/config.mjs";
import { DEFAULTS } from "../../../config/lib/defaults.mjs";
import { screens } from "../../lib/run.mjs";
import { recordDir, statePath, writeState } from "../../lib/state.mjs";

/** A repository with screens a and b, both accepted at its one commit. */
export function markedRepo(scope = "export const lists = () => ({ light: new Map(), deep: new Map() });\n") {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "wf-marked-")));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], screens: { scope: "scope.mjs" } });
  git("init", "-q", "-b", "main");
  mkdirSync(join(root, "docs/app/design"), { recursive: true });
  const file = join(root, "docs/app/design/screens.md");
  writeFileSync(file, `| Screen | Stories | Reach | Shows |\n| --- | --- | --- | --- |\n${["a", "b"].map((name) => `| \`${name}\` | X-1 | \`s › go #/\` | it |\n`).join("")}`);
  writeFileSync(join(root, "scope.mjs"), scope);
  writeFileSync(join(root, ".gitignore"), ".cache/\n");
  git("add", ".");
  git("commit", "-qm", "one");
  const head = git("rev-parse", "HEAD");
  const record = recordDir(root);
  mkdirSync(record, { recursive: true });
  writeFileSync(join(record, "accepted.json"), JSON.stringify({ a: { "wide-default": "a1" }, b: { "wide-default": "b1" } }));
  writeState({ version: 2, marks: { a: { "wide-default": head }, b: { "wide-default": head } }, last: null, deferred: { count: 0, at: null } }, statePath(root));
  const say = async (...args) => {
    const lines = [];
    const log = console.log;
    console.log = (line) => lines.push(String(line));
    try {
      await screens(root, config, args);
    } finally {
      console.log = log;
    }
    return lines.join("\n");
  };
  const accept = async (hashes) => {
    const latest = join(root, ".cache/screens/latest");
    mkdirSync(latest, { recursive: true });
    writeFileSync(join(latest, "hashes.json"), JSON.stringify(hashes));
    writeFileSync(join(latest, "run.json"), JSON.stringify({ mode: null, shots: ["wide-default"], at: git("rev-parse", "HEAD"), failed: 0, unreached: [] }));
    await say("--accept");
  };
  return { root, git, file, head, record, say, accept };
}

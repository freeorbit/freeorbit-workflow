#!/usr/bin/env node
// Times the git hooks' path on this computer, as git runs it: a new Node process for `wf hooks pre-commit` on every
// commit and `wf hooks pre-push` on every push, each against Node's own start. docs/design/hot-paths.md holds the budget
// these numbers are judged against.
//
//   node scripts/hooks-timing.mjs              40 runs of each, interleaved, as a markdown table
//   node scripts/hooks-timing.mjs --runs 200   more runs, for steadier tails
//
// It works in a throwaway repository on a branch the hooks allow, with a made-up config.

import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const WF = fileURLToPath(new URL("../bin/wf.mjs", import.meta.url));
const runs = Number(process.argv[process.argv.indexOf("--runs") + 1]) || 40;

const root = mkdtempSync(join(tmpdir(), "wf-hooks-timing-"));
try {
  execFileSync("git", ["init", "-q", "-b", "app/timing"], { cwd: root });
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow", "config.json"), JSON.stringify({ project: "demo", scopes: ["app"] }));
  const cases = { "Node's start (`node -e \"\"`)": ["-e", ""], "`wf hooks pre-commit`": [WF, "hooks", "pre-commit"], "`wf hooks pre-push`, nothing pushed": [WF, "hooks", "pre-push"] };
  const times = Object.fromEntries(Object.keys(cases).map((name) => [name, []]));
  for (let i = 0; i < runs; i++) {
    for (const [name, args] of Object.entries(cases)) {
      const started = process.hrtime.bigint();
      const run = spawnSync(process.execPath, args, { cwd: root, input: "", encoding: "utf8" });
      if (run.status !== 0) throw new Error(`${name} exited ${run.status}: ${run.stderr}`);
      times[name].push(Number(process.hrtime.bigint() - started) / 1e6);
    }
  }
  const at = (list, share) => [...list].sort((a, b) => a - b)[Math.floor(share * (list.length - 1))];
  const [node] = Object.values(times).map((list) => at(list, 0.5));
  console.log(`${runs} runs of each, interleaved.\n\n| Case | Median ms | p95 ms | Median above Node's start |\n| --- | --- | --- | --- |`);
  for (const [name, list] of Object.entries(times)) console.log(`| ${name} | ${at(list, 0.5).toFixed(1)} | ${at(list, 0.95).toFixed(1)} | ${name.startsWith("Node") ? "" : (at(list, 0.5) - node).toFixed(1)} |`);
} finally {
  rmSync(root, { recursive: true, force: true });
}

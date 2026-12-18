#!/usr/bin/env node
// Times the blind agents' guard hook on this computer, as Claude Code runs it: a new Node process per tool call,
// for the main session's call, a guarded agent's Read, a guarded agent's Grep over a folder, and a large Write, each against
// Node's own start. docs/design/hot-paths.md holds the budgets these numbers are judged against.
//
//   node scripts/guard-timing.mjs              40 runs of each, interleaved, as a markdown table
//   node scripts/guard-timing.mjs --runs 200   more runs, for steadier tails
//
// It works in a throwaway project with a made-up config and a few hundred files, so git ls-files has a folder to list.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const KIT = fileURLToPath(new URL("../", import.meta.url));
const GUARD = join(KIT, "features", "guard", "guard.mjs");

/** A made-up project's config, about the size of one wf init writes, with two areas. */
const CONFIG = {
  areas: [
    { id: "app", prefix: "APP", docs: "docs/app" },
    { id: "jobs", prefix: "JOB", docs: "docs/jobs" },
  ],
  e2e: { reads: ["docs/app/app-testing.md"] },
  testdata: { reads: ["docs/app/personas.md"] },
  review: { threatModel: "docs/app/threat-model.md", hotPaths: "docs/app/hot-paths.md" },
};

/** A throwaway git project with a config and `files` source files under src/, whose path is returned. */
export function project(files = 300) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "wf-guard-timing-")));
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow", "config.json"), `${JSON.stringify(CONFIG, null, 2)}\n`);
  for (let i = 0; i < files; i += 1) {
    const dir = join(root, "src", `m${i % 20}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `f${i}.mjs`), `export const x${i} = ${i};\n`);
  }
  spawnSync("git", ["init", "-q"], { cwd: root });
  spawnSync("git", ["add", "-A"], { cwd: root });
  return root;
}

/** Each case: a name, and the node arguments and stdin of one run. */
export function cases(root) {
  const hook = (input) => ({ args: [GUARD], input: JSON.stringify({ cwd: root, ...input }) });
  return [
    { name: "Node's start", args: ["-e", ""], input: "" },
    { name: "unguarded call", ...hook({ tool_name: "Read", tool_input: { file_path: join(root, "src/m0/f0.mjs") } }) },
    { name: "guarded Read", ...hook({ agent_type: "wf:code-reviewer", tool_name: "Read", tool_input: { file_path: join(root, "src/m0/f0.mjs") } }) },
    { name: "guarded Grep over a folder", ...hook({ agent_type: "wf:code-reviewer", tool_name: "Grep", tool_input: { pattern: "x", path: join(root, "src"), glob: "*.mjs" } }) },
    // The unguarded branch parses the whole input, so a large Write costs it more.
    { name: "unguarded Write of 1 MB", ...hook({ tool_name: "Write", tool_input: { file_path: join(root, "src/big.txt"), content: "x".repeat(1_000_000) } }) },
  ];
}

/** One run's wall time in milliseconds, spawn to exit; throws when the hook fails, so a broken guard is never timed. */
function once(root, { args, input }) {
  const start = process.hrtime.bigint();
  const run = spawnSync(process.execPath, args, { input, encoding: "utf8", cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  if (run.status !== 0) throw new Error(`${args.join(" ")} exited ${run.status}: ${run.stderr}`);
  return ms;
}

/** The value at quantile q of sorted numbers, by nearest rank. */
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];

/**
 * Each case's median and p95 over `runs` runs, after `warm` untimed ones. The cases run in turn, round after round,
 * so a slow spell on the computer lands on all of them alike.
 */
export function measure(root, { runs = 40, warm = 3 } = {}) {
  const all = cases(root);
  const times = all.map(() => []);
  for (let round = 0; round < warm + runs; round += 1) {
    all.forEach((each, i) => {
      const ms = once(root, each);
      if (round >= warm) times[i].push(ms);
    });
  }
  return all.map((each, i) => {
    const sorted = times[i].sort((a, b) => a - b);
    return { name: each.name, median: quantile(sorted, 0.5), p95: quantile(sorted, 0.95) };
  });
}

/** What the guarded branch reads besides the hook's own code: the project's config, and each feature's guard.json. */
export function reads(root) {
  const features = join(KIT, "features");
  const entries = readdirSync(features, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  const policies = entries.map((entry) => join(features, entry.name, "guard.json")).filter((file) => statSync(file, { throwIfNoEntry: false }));
  const bytes = (files) => files.reduce((sum, file) => sum + statSync(file).size, 0);
  return { config: bytes([join(root, ".workflow", "config.json")]), folders: entries.length, policies: policies.length, policyBytes: bytes(policies) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const at = process.argv.indexOf("--runs");
  const runs = at > 0 ? Number(process.argv[at + 1]) : 40;
  if (!Number.isInteger(runs) || runs < 1) throw new Error("--runs takes a whole number of runs, such as 200");
  const root = project();
  try {
    const rows = measure(root, { runs });
    const base = rows[0];
    const fmt = (ms) => ms.toFixed(1);
    console.log(`Node ${process.version} on ${process.platform}-${process.arch}, ${runs} runs of each, interleaved, after 3 untimed.\n`);
    console.log("| Case | Median ms | p95 ms | Median above Node's start | p95 above Node's start |");
    console.log("| --- | --- | --- | --- | --- |");
    for (const row of rows) console.log(`| ${row.name} | ${fmt(row.median)} | ${fmt(row.p95)} | ${row === base ? "" : fmt(row.median - base.median)} | ${row === base ? "" : fmt(row.p95 - base.p95)} |`);
    const read = reads(root);
    console.log(`\nThe guarded branch reads a ${read.config}-byte config, lists ${read.folders} feature folders, and reads ${read.policies} guard.json files of ${read.policyBytes} bytes in all.`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

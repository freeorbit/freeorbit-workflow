import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { merge } from "../lib/config/config.mjs";
import { DEFAULTS } from "../lib/config/defaults.mjs";
import { report, runTools, toolRows } from "../lib/setup/tools.mjs";

const TABLE = [
  "| Tool | What it is for | Need | Runs on | Without it |",
  "| --- | --- | --- | --- | --- |",
  "| `cargo` | Builds it. | required | all | Nothing builds. |",
  "| `gh` | Pull requests. | optional | all | Use the website. |",
  "| `Xvfb` | A hidden display. | optional | linux | The window shows. |",
  "",
  "| Tool | What it is for | Need | Runs on | Without it |",
  "| --- | --- | --- | --- | --- |",
  "| `gh` | Again. | optional | all | Use the website. |",
].join("\n");

test("every table's tools are read once, and only a required tool fails", () => {
  const rows = toolRows(TABLE);
  assert.deepEqual(rows.map((row) => row.name), ["cargo", "gh", "Xvfb"]);
  assert.equal(report(rows, (name) => name === "cargo", "linux").failed, false);
  assert.equal(report(rows, () => false, "linux").failed, true);
  assert.deepEqual(report(rows, (name) => name !== "Xvfb", "darwin").lines, []);
});

test("wf tools fails with no list, and with a list that yields no tools", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-tools-"));
  const out = [];
  assert.equal(runTools(root, merge(DEFAULTS, {}), (l) => out.push(l)), 1);
  assert.match(out[0], /tools.md is missing/);
  mkdirSync(join(root, "docs/workflow"), { recursive: true });
  writeFileSync(join(root, "docs/workflow/tools.md"), "# Tools\n\n| Tool | Use |\n| --- | --- |\n| node | x |\n");
  assert.equal(runTools(root, merge(DEFAULTS, {}), (l) => out.push(l)), 1);
  assert.match(out.at(-1), /no tools found/);
});

test("a command that deletes or writes files refuses an argument it does not take, and does nothing", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-stray-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify({ project: "P", ai: { tools: ["claude"] }, disk: { leftovers: ["junk"] } }));
  mkdirSync(join(root, "junk"));
  const wf = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL("../bin/wf.mjs", import.meta.url)), ...args], { cwd: root, encoding: "utf8" });
  for (const args of [["disk", "--help"], ["disk", "--dry"], ["docs", "sync", "--check"], ["ai:sync", "--help"], ["ai:check", "-v"]]) {
    const result = wf(...args);
    assert.equal(result.status, 2, args.join(" "));
    assert.match(result.stdout, /is not something this command takes\.\nUsage: wf /, args.join(" "));
  }
  assert.ok(statSync(join(root, "junk")).isDirectory(), "wf disk --help removed nothing");
  assert.match(wf("ai:sync").stdout, /OpenCode is not in ai\.tools/, "a Claude-only project is not told of OpenCode files");
});

test("wf loads only the config statically, and each command imports its own modules when it runs (P-7)", () => {
  const source = readFileSync(new URL("../bin/wf.mjs", import.meta.url), "utf8");
  const statics = [...source.matchAll(/^import .* from "(\.\.\/lib\/[^"]+)";$/gm)].map((m) => m[1]);
  assert.deepEqual(statics, ["../lib/config/config.mjs"]);
});

test("wf tools finds the browser as the kit runs it: Chrome under another name, or design.browser", async () => {
  const { toolFinder } = await import("../lib/setup/tools.mjs");
  const plain = merge(DEFAULTS, {});
  // Linux's names; windows.test.mjs has Windows' lookups.
  assert.equal(toolFinder(plain, (name) => name === "google-chrome", "linux")("chromium"), true, "Chrome counts");
  assert.equal(toolFinder(plain, (name) => name === "chromium-browser", "linux")("chromium"), true, "Ubuntu's name counts");
  assert.equal(toolFinder(merge(DEFAULTS, { design: { browser: process.execPath } }), () => false)("chromium"), true, "the browser the config names, where it is");
  assert.equal(toolFinder(merge(DEFAULTS, { design: { browser: "/opt/no-such/brave" } }), () => false)("chromium"), false, "a path that is not there is not a browser");
  assert.equal(toolFinder(merge(DEFAULTS, { design: { browser: "brave" } }), (name) => name === "brave", "linux")("chromium"), true, "a program on the PATH");
  assert.equal(toolFinder(plain, () => false, "linux")("magick"), false, "any other tool is its own name");
});

test("init keeps a project's own prepare and runs the kit's hooks install after it", async () => {
  const { withPackage } = await import("../lib/setup/init.mjs");
  const config = { project: "Demo" };
  assert.equal(JSON.parse(withPackage("", config, "v1.0.0")).scripts.prepare, "wf hooks install");
  assert.equal(JSON.parse(withPackage('{"scripts":{"prepare":"husky"}}', config, "v1.0.0")).scripts.prepare, "husky && wf hooks install");
  assert.equal(JSON.parse(withPackage('{"scripts":{"prepare":"husky && wf hooks install"}}', config, "v1.0.0")).scripts.prepare, "husky && wf hooks install");
});


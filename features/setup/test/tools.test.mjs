import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";
import { pathExtensions, report, runTools, toolFinder, toolRows } from "../lib/tools.mjs";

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

test("wf tools finds the browser as the kit runs it: Chrome under another name, or design.browser", async () => {
  const plain = merge(DEFAULTS, {});
  // Linux's names; windows.test.mjs has Windows' lookups.
  assert.equal(toolFinder(plain, (name) => name === "google-chrome", "linux")("chromium"), true, "Chrome counts");
  assert.equal(toolFinder(plain, (name) => name === "chromium-browser", "linux")("chromium"), true, "Ubuntu's name counts");
  assert.equal(toolFinder(merge(DEFAULTS, { design: { browser: process.execPath } }), () => false)("chromium"), true, "the browser the config names, where it is");
  assert.equal(toolFinder(merge(DEFAULTS, { design: { browser: "/opt/no-such/brave" } }), () => false)("chromium"), false, "a path that is not there is not a browser");
  assert.equal(toolFinder(merge(DEFAULTS, { design: { browser: "brave" } }), (name) => name === "brave", "linux")("chromium"), true, "a program on the PATH");
  assert.equal(toolFinder(plain, () => false, "linux")("magick"), false, "any other tool is its own name");
});

test("on Windows a tool is found by its PATHEXT ending, python3 by the py launcher, and a unix-only tool is not asked for", () => {
  assert.deepEqual(pathExtensions("linux", {}), [""]);
  assert.deepEqual(pathExtensions("win32", { PATHEXT: ".EXE;.CMD" }), ["", ".EXE", ".CMD"]);
  const found = toolFinder({}, (name) => name === "py", "win32");
  assert.equal(found("python3"), true);
  assert.equal(toolFinder({}, () => false, "linux")("python3"), false);
  const rows = [{ name: "chromium", use: "Frames.", need: "required", runsOn: "unix" }, { name: "git", use: "The repo.", need: "required", runsOn: "all" }];
  assert.deepEqual(report(rows, () => false, "win32").lines, ["missing required: git. The repo."]);
  assert.equal(report(rows, () => false, "darwin").lines.length, 2);
});

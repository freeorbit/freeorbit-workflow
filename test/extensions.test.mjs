import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { extensionFile, loadExtensions } from "../lib/extensions.mjs";

test("a project's extension modules load from inside it, in the order listed", async () => {
  const root = mkdtempSync(join(tmpdir(), "wf-ext-"));
  mkdirSync(join(root, "tools"));
  writeFileSync(join(root, "tools", "a.mjs"), "export const checks = () => ['a'];\n");
  writeFileSync(join(root, "tools", "b.mjs"), "export const status = () => ['b'];\n");
  const [a, b] = await loadExtensions({ root, config: { extensions: ["tools/a.mjs", "./tools/b.mjs"] } });
  assert.deepEqual([a.checks(), b.status()], [["a"], ["b"]]);
});

test("an extension whose name only starts with two dots is inside the project, and loads", async () => {
  const root = mkdtempSync(join(tmpdir(), "wf-ext-"));
  mkdirSync(join(root, "..tools"));
  writeFileSync(join(root, "..checks.mjs"), "export const checks = () => ['dots'];\n");
  writeFileSync(join(root, "..tools", "c.mjs"), "export const checks = () => ['folder'];\n");
  const [a, b] = await loadExtensions({ root, config: { extensions: ["..checks.mjs", "..tools/c.mjs"] } });
  assert.deepEqual([a.checks(), b.checks()], [["dots"], ["folder"]]);
});

test("an extension path that climbs out, names the root or a folder, is missing, or is absolute is refused, never run", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-ext-"));
  const away = mkdtempSync(join(tmpdir(), "wf-ext-away-"));
  writeFileSync(join(away, "x.mjs"), "export {};\n");
  for (const path of [`../${away.split(/[\\/]/).pop()}/x.mjs`, ".", "", "tools"]) {
    if (path === "tools") mkdirSync(join(root, "tools"));
    assert.throws(() => extensionFile(root, path), /extensions names .*not a file inside the project/, JSON.stringify(path));
  }
  assert.throws(() => extensionFile(root, "missing.mjs"), /missing\.mjs, which is not there/);
  // An absolute entry is refused even when it points inside, and is told to be written from the root.
  writeFileSync(join(root, "tools", "a.mjs"), "export {};\n");
  for (const path of [join(root, "tools", "a.mjs"), join(away, "x.mjs")]) assert.throws(() => extensionFile(root, path), /an absolute path; write it as a path from the project root/, path);
});

test("an extension reached through a link that leads out of the project is refused, never run", async () => {
  const root = mkdtempSync(join(tmpdir(), "wf-ext-"));
  const away = mkdtempSync(join(tmpdir(), "wf-ext-away-"));
  writeFileSync(join(away, "x.mjs"), "throw new Error('ran');\n");
  // A folder link: a junction on Windows, which needs no rights, and a symbolic link elsewhere.
  symlinkSync(away, join(root, "out"), process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => extensionFile(root, "out/x.mjs"), /not a file inside the project/);
  await assert.rejects(loadExtensions({ root, config: { extensions: ["out/x.mjs"] } }), /not a file inside the project/);
  // A link whose target is not there yet is refused, so an import can never follow it once the target appears.
  symlinkSync(join(away, "later"), join(root, "later"), process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => extensionFile(root, "later/x.mjs"), /which is not there/);
});


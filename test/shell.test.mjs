import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { gitProgram as guardGit } from "../plugins/core/hooks/guard.mjs";
import { gitProgram, gitSh, onWindowsPath, program, python, shell, spawnProgram } from "../shared/shell.mjs";
import { pathExtensions, report, toolFinder } from "../lib/setup/tools.mjs";
import { codeFolders } from "./fixtures/kit.mjs";

test("the shell is sh on Linux and macOS, and Git for Windows' own on Windows, found from git's exec path", () => {
  assert.equal(shell({ platform: "linux", env: {} }), "sh");
  assert.equal(shell({ platform: "darwin", env: {} }), "sh");
  assert.equal(shell({ platform: "linux", env: { WF_SH: "/opt/bin/dash" } }), "/opt/bin/dash");
  const install = "C:\\Program Files\\Git";
  const has = (files) => (file) => files.includes(file);
  const exec = "C:/Program Files/Git/mingw64/libexec/git-core\n";
  assert.equal(shell({ platform: "win32", env: {}, execPath: exec, exists: has([`${install}\\bin\\sh.exe`]) }), `${install}\\bin\\sh.exe`);
  assert.equal(gitSh(exec, has([`${install}\\usr\\bin\\sh.exe`])), `${install}\\usr\\bin\\sh.exe`);
  // An exec path that is not Git for Windows', such as MSYS2's, would resolve to the drive's root, so it is not used.
  assert.equal(gitSh("/usr/lib/git-core", () => true), null);
  assert.equal(gitSh("C:/tools/git-core", () => true), null);
  // No Git for Windows: an sh on PATH, by its full path, never the project folder; none at all stops.
  assert.equal(shell({ platform: "win32", env: { PATH: ".;C:\\msys\\usr\\bin", PATHEXT: ".EXE" }, execPath: "", exists: has(["C:\\msys\\usr\\bin\\sh.EXE", "sh.EXE"]) }), "C:\\msys\\usr\\bin\\sh.EXE");
  assert.throws(() => shell({ platform: "win32", env: { PATH: "." }, execPath: "", exists: has(["sh.exe"]) }), /no sh found/);
});

test("Python 3 is python3, or the py launcher's -3 on Windows, found on PATH alone, unless WF_PYTHON names one", () => {
  assert.deepEqual(python({ platform: "linux", env: {} }), ["python3", []]);
  const env = { PATH: ".;C:\\Windows", PATHEXT: ".EXE" };
  assert.deepEqual(python({ platform: "win32", env, exists: (file) => file === "C:\\Windows\\py.EXE" }), ["C:\\Windows\\py.EXE", ["-3"]]);
  // A py.exe in the project folder is never the launcher.
  assert.throws(() => python({ platform: "win32", env: { PATH: ".", PATHEXT: ".EXE" }, exists: () => true }), /no py launcher/);
  assert.deepEqual(python({ platform: "win32", env: { WF_PYTHON: "C:\\Python312\\python.exe" } }), ["C:\\Python312\\python.exe", []]);
  assert.equal(onWindowsPath("git", { PATH: "relative;C:\\Git\\cmd", PATHEXT: ".EXE" }, (file) => file.endsWith("git.EXE")), "C:\\Git\\cmd\\git.EXE");
});

test("git is git on Linux and macOS, and on Windows the git on PATH by its full path, never one in the project's folder", () => {
  for (const find of [gitProgram, guardGit]) {
    assert.equal(find({ platform: "linux", env: {} }), "git");
    assert.equal(find({ platform: "darwin", env: {} }), "git");
    // A git.com or git.exe in the project folder is there too, and Windows would run it before PATH's.
    const env = { PATH: ".;relative\\bin;C:\\Program Files\\Git\\cmd", PATHEXT: ".COM;.EXE" };
    const exists = (file) => ["git.COM", "git.EXE", "relative\\bin\\git.EXE", "C:\\Program Files\\Git\\cmd\\git.EXE"].includes(file);
    assert.equal(find({ platform: "win32", env, exists }), "C:\\Program Files\\Git\\cmd\\git.EXE");
    // Only the project's own: it stops rather than run the bare name.
    assert.throws(() => find({ platform: "win32", env: { PATH: ".", PATHEXT: ".EXE" }, exists: () => true }), /no git found on PATH/);
  }
});

test("gh, which the kit can do without, is found as git is, and none on Windows is none, never the bare name", () => {
  assert.equal(program("gh", { platform: "linux", env: {} }), "gh");
  const env = { PATH: ".;C:\\Program Files\\GitHub CLI", PATHEXT: ".COM;.EXE" };
  const exists = (file) => ["gh.EXE", "C:\\Program Files\\GitHub CLI\\gh.EXE"].includes(file);
  assert.equal(program("gh", { platform: "win32", env, exists }), "C:\\Program Files\\GitHub CLI\\gh.EXE");
  assert.equal(program("gh", { platform: "win32", env: { PATH: ".", PATHEXT: ".EXE" }, exists: () => true }), null);
  // A program that is not there reads as not installed, on every platform, as spawnSync says it.
  const missing = spawnProgram("wf-no-such-program", ["--version"], { encoding: "utf8" });
  assert.equal(missing.status, null);
  assert.equal(missing.error?.code, "ENOENT");
});

test("no kit code runs git or gh by its bare name, which Windows would look for in the project's folder first", () => {
  const kit = fileURLToPath(new URL("..", import.meta.url));
  const files = execFileSync("git", ["ls-files", ...codeFolders()], { cwd: kit, encoding: "utf8" }).split("\n");
  // Node's spawns, and a Python script's argument list; the Python tests make their own fixture repos.
  const bare = { ".mjs": /\b(?:spawn|spawnSync|execFile|execFileSync|sh)\(\s*["'`](?:git|gh)["'`]/, ".py": /\[\s*["'](?:git|gh)["']/ };
  // Tests make their own fixture repos, wherever they sit: test/, shared/test/, or features/<id>/test/.
  const runsBare = (f) => Object.entries(bare).some(([ending, pattern]) => f.endsWith(ending) && !f.endsWith("_test.py") && !/(^|\/)test\//.test(f) && pattern.test(readFileSync(new URL(`../${f}`, import.meta.url), "utf8")));
  assert.deepEqual(files.filter(runsBare), [], "Node finds them through program, and Python git through scanlib's git, from WF_GIT");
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

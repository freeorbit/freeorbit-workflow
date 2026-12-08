import assert from "node:assert/strict";
import { test } from "node:test";

import { gitSh, onWindowsPath, python, shell } from "../lib/shell.mjs";
import { pathExtensions, report, toolFinder } from "../lib/setup/tools.mjs";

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

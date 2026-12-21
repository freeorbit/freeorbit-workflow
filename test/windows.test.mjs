// The kit on Windows (docs/platforms/windows.md): the lookups and the runner's
// bookkeeping run everywhere with stand-ins for Windows' own programs; the
// real process trees, taskkill, and ImageMagick's install folder run on the
// CI's windows job only.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";

import { agentBase, appSettings } from "../features/app/lib/appsettings.mjs";
import { processRunner, runnerKind, windowsRunner } from "../features/app/lib/units/runner.mjs";
import { after } from "../features/app/lib/units/supervisor.mjs";
import { claudePaths } from "../features/ask/lib/claudetheme.mjs";
import { merge } from "../features/config/lib/config.mjs";
import { DEFAULTS } from "../features/config/lib/defaults.mjs";
import { browserFor, fontFor, magickProgram, registryDefault } from "../shared/platform.mjs";
import { launch, launchable } from "../shared/shell.mjs";
import { openWay } from "../features/ask/lib/view/harness.mjs";
import { csvFields, imageOf, imageRunning, killTree, powershellText, runs, system32, treeMb } from "../shared/windows.mjs";

const WINDOWS = process.platform === "win32";
const config = (extra = {}) => merge(DEFAULTS, extra);
const has = (files) => (file) => files.includes(file);
const ENV = { SystemRoot: "C:\\Windows", ProgramFiles: "C:\\Program Files", "ProgramFiles(x86)": "C:\\Program Files (x86)", LOCALAPPDATA: "C:\\Users\\ana\\AppData\\Local", PATH: "C:\\Windows\\System32", PATHEXT: ".EXE;.CMD" };
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

test("Windows' own programs run from System32 by their full path, and SystemRoot counts only as a drive's folder", () => {
  assert.equal(system32("tasklist.exe", { SystemRoot: "D:\\Win" }), "D:\\Win\\System32\\tasklist.exe");
  assert.equal(system32("tasklist.exe", { SystemRoot: "relative" }), "C:\\Windows\\System32\\tasklist.exe");
  assert.equal(system32("tasklist.exe", {}), "C:\\Windows\\System32\\tasklist.exe");
});

test("tasklist's rows name a pid's program, and a pid another program now has is not the unit's", () => {
  assert.deepEqual(csvFields('"sh.exe","1234","Console","1","5,000 K"'), ["sh.exe", "1234", "Console", "1", "5,000 K"]);
  assert.deepEqual(csvFields('"a ""quoted"" name.exe","7"'), ['a "quoted" name.exe', "7"]);
  const calls = [];
  const tasklist = (stdout, status = 0) => (file, args) => (calls.push([file, args]), { status, stdout });
  const options = (stdout, status) => ({ run: tasklist(stdout, status), env: ENV });
  assert.equal(imageOf(1234, options('"sh.exe","1234","Console","1","5,000 K"\r\n')), "sh.exe");
  assert.deepEqual(calls[0], ["C:\\Windows\\System32\\tasklist.exe", ["/FI", "PID eq 1234", "/FO", "CSV", "/NH"]]);
  assert.equal(imageOf(1234, options("INFO: No tasks are running which match the specified criteria.\r\n")), null);
  assert.equal(imageOf(1234, options('"sh.exe","12345"')), null, "another pid's row is not this one's");
  assert.equal(imageOf(1234, options("", 1)), null);
  for (const pid of [0, 4, -1, 1.5, NaN]) assert.equal(imageOf(pid, options('"x.exe","0"')), null, String(pid));
  assert.equal(runs(1234, "SH.EXE", options('"sh.exe","1234"')), true, "Windows names match case aside");
  assert.equal(runs(1234, "chrome.exe", options('"sh.exe","1234"')), false);
  assert.equal(runs(1234, "", options('"sh.exe","1234"')), false);
  assert.equal(imageRunning("cargo.exe", options('"cargo.exe","88","Console","1","1 K"')), true);
  assert.equal(imageRunning("cargo.exe", options("INFO: No tasks are running which match the specified criteria.")), false);
});

test("taskkill stops a tree by its root, and never pid 0 or 4, Windows' own", () => {
  const calls = [];
  const run = (file, args) => (calls.push([file, args]), { status: 0 });
  assert.equal(killTree(77, { run, env: ENV }), true);
  assert.deepEqual(calls, [["C:\\Windows\\System32\\taskkill.exe", ["/PID", "77", "/T", "/F"]]]);
  assert.equal(killTree(4, { run, env: ENV }), false);
  assert.equal(calls.length, 1);
});

test("a tree's memory is its root's and every process under it, whatever order the table is in", () => {
  const MB = 1048576;
  const rows = [[30, 20, 3 * MB], [10, 1, 1 * MB], [20, 10, 2 * MB], [40, 1, 50 * MB], [0, 0, 9 * MB]];
  assert.equal(treeMb(rows, 10), 6);
  assert.equal(treeMb(rows, 20), 5);
  assert.equal(treeMb(rows, 99), 0);
});

test("text for PowerShell is a single-quoted string, with every kind of single quote doubled", () => {
  assert.equal(powershellText("plain"), "'plain'");
  assert.equal(powershellText("it's ‘a’ ‚b‛ $(x) `y`"), "'it''s ‘‘a’’ ‚‚b‛‛ $(x) `y`'");
});

test("a project's program runs as it is, but on Windows anything not named by its full .exe path runs in the kit's sh, its arguments in its environment", () => {
  const sh = () => "C:\\Git\\bin\\sh.exe";
  assert.deepEqual(launch(["npm", "run", "dev"], { platform: "linux", sh }), { args: ["npm", "run", "dev"], env: {} });
  const npm = launch(["npm", "run", "dev"], { platform: "win32", sh });
  assert.deepEqual(npm.args.slice(0, 2), ["C:\\Git\\bin\\sh.exe", "-c"]);
  assert.equal(npm.env.WF_LAUNCH_ARGS, "npm\u001frun\u001fdev");
  assert.equal(npm.env.MSYS_NO_PATHCONV, "1");
  assert.deepEqual(launch([CHROME, "--headless"], { platform: "win32", sh }), { args: [CHROME, "--headless"], env: {} });
  assert.equal(launch(["C:/tools/npm.cmd"], { platform: "win32", sh }).args[0], "C:\\Git\\bin\\sh.exe", "a .cmd is never spawned directly");
  assert.throws(() => launch(["node", "a\u001fb"], { platform: "win32", sh }), /control character/);
});

test("the script sh runs reads each argument as written: no globbing, no splitting at spaces, quotes kept", { skip: WINDOWS && "the Windows job runs it through Git for Windows' sh below" }, () => {
  const { args, env } = launch(["printf", "[%s]\\n", "it's", "*.mjs", "a b", "/api", 'say "hi"'], { platform: "win32", sh: () => "sh" });
  const out = spawnSync("sh", args.slice(1), { cwd: process.cwd(), env: { ...process.env, ...env }, encoding: "utf8" }).stdout;
  assert.equal(out, "[it's]\n[*.mjs]\n[a b]\n[/api]\n[say \"hi\"]\n");
});

test("on Windows the browser is design.browser, else Chrome, Chromium, or Edge on the PATH, where installers put them, or in the registry", () => {
  const find = (files, extra = {}, registry = () => null) => browserFor(config(extra), { platform: "win32", env: ENV, exists: has(files), registry });
  assert.equal(find([], { design: { browser: "D:\\Chrome\\chrome.exe" } }), "D:\\Chrome\\chrome.exe");
  // A bare name is found on the PATH alone, by its full path, never in the project's folder.
  assert.equal(find(["C:\\Windows\\System32\\brave.EXE"], { design: { browser: "brave" } }), "C:\\Windows\\System32\\brave.EXE");
  assert.throws(() => find(["brave.EXE"], { design: { browser: "brave" } }), /design.browser is brave, which is not on the PATH/);
  assert.equal(find(["C:\\Windows\\System32\\msedge.EXE", CHROME]), "C:\\Windows\\System32\\msedge.EXE", "the PATH first");
  assert.equal(find([CHROME, EDGE]), CHROME, "Chrome before Edge");
  assert.equal(find([EDGE]), EDGE);
  assert.equal(find(["C:\\Users\\ana\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe"]), "C:\\Users\\ana\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe");
  const keys = [];
  const registry = (key) => (keys.push(key), key.startsWith("HKLM") && key.endsWith("msedge.exe") ? "E:\\Edge\\msedge.exe" : null);
  assert.equal(find(["E:\\Edge\\msedge.exe"], {}, registry), "E:\\Edge\\msedge.exe");
  assert.match(keys[0], /^HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome\.exe$/);
  // A registry value that is not a drive's .exe, or is not there, is not run.
  assert.throws(() => find(["relative\\msedge.exe"], {}, () => "relative\\msedge.exe"), /no Chrome, Chromium, or Edge found/);
  assert.throws(() => find([], {}, () => "C:\\gone\\chrome.exe"), /no Chrome, Chromium, or Edge found/);
  // An install folder an environment variable names counts only as a drive's folder.
  assert.throws(() => browserFor(config(), { platform: "win32", env: { ProgramFiles: "Program Files" }, exists: () => true, registry: () => null }), /no Chrome/);
});

test("reg.exe's answer gives a key's default, its variables filled in", () => {
  const reg = (stdout, status = 0) => ({ env: { ...ENV, ProgramFiles: "C:\\PF" }, run: () => ({ status, stdout }) });
  const out = "\r\nHKEY_LOCAL_MACHINE\\...\\chrome.exe\r\n    (Default)    REG_SZ    C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe\r\n\r\n";
  assert.equal(registryDefault("HKLM\\x", reg(out)), CHROME);
  assert.equal(registryDefault("HKLM\\x", reg('    (Default)    REG_EXPAND_SZ    "%ProgramFiles%\\Edge\\msedge.exe"\r\n')), "C:\\PF\\Edge\\msedge.exe");
  assert.equal(registryDefault("HKLM\\x", reg("", 1)), null);
  assert.equal(registryDefault("HKLM\\x", reg("    (Default)    REG_SZ    \r\n")), null);
});

test("ImageMagick on Windows is the magick.exe on the PATH, else the newest under Program Files, never convert", () => {
  assert.equal(magickProgram({ platform: "linux" }), "magick");
  const pf = "C:\\Program Files";
  const env = { PATH: "C:\\Windows\\System32;C:\\IM", PATHEXT: ".COM;.EXE;.BAT;.CMD", ProgramFiles: pf };
  assert.equal(magickProgram({ platform: "win32", env, exists: has(["C:\\IM\\magick.EXE"]), list: () => [] }), "C:\\IM\\magick.EXE");
  // A magick.cmd on the PATH is not a program Node can run directly, so it is not taken.
  const folders = ["ImageMagick-7.1.1-Q16-HDRI", "ImageMagick-7.1.10-Q16", "ImageMagick-6.9.12-Q16", "Other"];
  const installed = folders.map((name) => `${pf}\\${name}\\magick.exe`);
  assert.equal(magickProgram({ platform: "win32", env, exists: has(["C:\\IM\\magick.cmd", ...installed]), list: () => folders }), `${pf}\\ImageMagick-7.1.10-Q16\\magick.exe`);
  assert.throws(() => magickProgram({ platform: "win32", env, exists: () => false, list: () => folders }), /no ImageMagick found/);
  assert.throws(() => magickProgram({ platform: "win32", env: { PATH: "", ProgramFiles: "relative" }, exists: () => true, list: () => folders }), /no ImageMagick found/);
});

test("a sheet's font on Windows is one of Windows' own, never a path on the drive's root", () => {
  const env = { SystemRoot: "C:\\Windows" };
  assert.equal(fontFor(config(), has(["C:\\Windows\\Fonts\\arialbd.ttf"]), { platform: "win32", env }), "C:\\Windows\\Fonts\\arialbd.ttf");
  assert.equal(fontFor(config(), has(["/usr/share/fonts/TTF/DejaVuSans-Bold.ttf"]), { platform: "win32", env }), "");
});

test("the driver's state folder is /tmp's elsewhere and the user's own temporary folder's on Windows", () => {
  assert.equal(agentBase("demo", "linux"), "/tmp/demo-agent");
  assert.equal(agentBase("demo", "darwin"), "/tmp/demo-agent");
  assert.equal(agentBase("demo", "win32", { temp: join(homedir(), "Temp"), home: homedir() }), join(homedir(), "Temp", "demo-agent"));
});

test("on Windows a tauri app is refused with what to do, and so is app.runner systemd", () => {
  const tauri = config({ app: { name: "demo", binary: "target/debug/demo", bundleId: "org.demo.app" } });
  assert.throws(() => appSettings("C:\\p", tauri, {}, "win32"), /tauri app is not run on Windows yet/);
  const web = appSettings(tmpdir(), config({ app: { kind: "web", name: "site", web: { url: "http://127.0.0.1:5173/" } } }), {}, "win32");
  assert.equal(web.state, agentBase("site", "win32"));
  assert.throws(() => runnerKind(config({ app: { runner: "systemd" } }), () => true, "win32"), /runs on Linux only/);
  assert.equal(runnerKind(config(), () => false, "win32"), "process");
});

test("the Windows runner stops a unit only through a live supervisor that is the kit's Node and the unit's parent", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-winrunner-"));
  mkdirSync(join(dir, "units"));
  const killed = [];
  const node = basename(process.execPath);
  const programs = new Map([[500, node], [501, "sh.exe"], [700, "chrome.exe"]]);
  let asked = 0;
  let booted = 0;
  const w = {
    alive: (pid) => programs.has(pid),
    runs: (pid, image) => (asked++, programs.get(pid)?.toLowerCase() === image.toLowerCase()),
    killTree: (pid) => (killed.push(pid), programs.delete(pid), programs.delete(501)),
    processTable: () => [[500, 1, 30 * 1048576], [501, 500, 2 * 1048576], [502, 501, 3 * 1048576], [700, 1, 1048576]],
    bootedAt: () => booted,
  };
  const runner = windowsRunner(dir, w);
  const pidFile = join(dir, "units", "x.pid");
  // Not a supervisor of the kit's, not the unit's parent, not two pids, or Windows' own.
  for (const text of ["700 501", "500 700", "500", "abc 501", "4 501", "error no such program"]) {
    writeFileSync(pidFile, text);
    runner.stop("x");
    assert.equal(existsSync(pidFile), false, text);
  }
  assert.deepEqual(killed, []);
  writeFileSync(pidFile, "500 501");
  booted = Date.now() + 60_000;
  assert.equal(runner.active("x"), false, "a pid file from before the computer started is stale");
  booted = 0;
  assert.equal(runner.active("x"), true);
  const before = asked;
  assert.equal(runner.active("x"), true);
  assert.equal(asked, before, "a supervisor tasklist confirmed is then checked without it");
  assert.equal(runner.memoryMb("x"), 5, "the unit and what it started, not its supervisor");
  runner.stop("x");
  assert.deepEqual(killed, [500], "the supervisor's tree");
  assert.equal(runner.active("x"), false);
});

test("the supervisor waits a time limit longer than Node's longest delay in steps", () => {
  const waits = [];
  let done = false;
  const wait = (fn, ms) => (waits.push(ms), fn());
  after(2_147_483_647 * 2 + 5, () => (done = true), wait);
  assert.deepEqual(waits, [2_147_483_647, 2_147_483_647, 5]);
  assert.ok(done);
});

test("on Windows the state folder is under the user's own profile, even when TEMP is not", () => {
  const home = "C:\\Users\\ana";
  if (!WINDOWS) return;
  assert.equal(agentBase("demo", "win32", { temp: `${home}\\AppData\\Local\\Temp`, home }), `${home}\\AppData\\Local\\Temp\\demo-agent`);
  assert.equal(agentBase("demo", "win32", { temp: "C:\\Windows\\Temp", home }), `${home}\\AppData\\Local\\Temp\\demo-agent`);
});

test("sh finds a program as Git for Windows' sh would: on PATH alone, as named or ending .exe", () => {
  const env = { PATH: "relative;C:\\nodejs", PATHEXT: ".COM;.EXE;.BAT;.CMD" };
  assert.equal(launchable("npm", "C:\\p", { env, exists: has(["C:\\nodejs\\npm", "C:\\nodejs\\npm.cmd"]) }), true, "npm's own sh script");
  assert.equal(launchable("node", "C:\\p", { env, exists: has(["C:\\nodejs\\node.exe"]) }), true);
  assert.equal(launchable("tool", "C:\\p", { env, exists: has(["C:\\nodejs\\tool.cmd"]) }), false, "sh does not run a .cmd alone");
  assert.equal(launchable("node", "C:\\p", { env, exists: has(["relative\\node.exe", "C:\\p\\node.exe"]) }), false, "never the project's folder");
  assert.equal(launchable("./bin/serve", "C:\\p", { env, exists: has(["C:\\p\\bin\\serve"]) }), true);
});

test("the system opener on Windows is rundll32's URL handler, from System32", () => {
  const { way, run } = openWay("system", { name: "terminal" }, { platform: "win32", env: { SystemRoot: "C:\\Windows" } });
  assert.equal(way, "system");
  assert.deepEqual(run("http://127.0.0.1:8765/x"), ["C:\\Windows\\System32\\rundll32.exe", ["url.dll,FileProtocolHandler", "http://127.0.0.1:8765/x"]]);
});

test("Claude Desktop's theme on Windows is read from its newest version's resources, and its config from APPDATA", () => {
  const env = { LOCALAPPDATA: "C:\\Users\\ana\\AppData\\Local", APPDATA: "C:\\Users\\ana\\AppData\\Roaming" };
  const looked = [];
  const list = (dir) => (looked.push(dir), ["app-1.0.9", "app-1.0.10", "packages", "Update.exe"]);
  const { config: folder } = claudePaths(env, "win32", list);
  assert.equal(folder, "C:\\Users\\ana\\AppData\\Roaming\\Claude");
  assert.deepEqual(looked, ["C:\\Users\\ana\\AppData\\Local\\AnthropicClaude"]);
});

// The real thing, on Windows only: a tree started through the kit's sh, its memory, its stop, and the time limit.

/** A script that starts a child that waits, writes the child's pid, then waits too. */
function treeScript(dir) {
  const script = join(dir, "tree.mjs");
  writeFileSync(
    script,
    [
      'import { spawn, spawnSync } from "node:child_process";',
      'import { writeFileSync } from "node:fs";',
      'const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });',
      "writeFileSync(process.argv[2], String(child.pid));",
      'console.log("started");',
      "setTimeout(() => {}, 60000);",
    ].join("\n"),
  );
  return script;
}

const waitFor = async (check, ms = 15000) => {
  for (const began = Date.now(); Date.now() - began < ms; await new Promise((r) => setTimeout(r, 100))) if (check()) return true;
  return false;
};
const gone = (pid) => {
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
};

test("on Windows the runner starts a tree in the kit's sh, reads its memory, and stops all of it", { skip: !WINDOWS && "Windows only" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-winrunner-"));
  const runner = processRunner(join(dir, "state"));
  const childPid = join(dir, "child.pid");
  // node by its bare name, as a project's command names it: found by the kit's sh on the PATH.
  runner.run("demo", ["node", treeScript(dir), childPid], { cwd: dir, limits: ["-p", "RuntimeMaxSec=120"] });
  assert.ok(await waitFor(() => existsSync(childPid) && runner.log("demo") === "started"), `the tree did not start: ${runner.log("demo")}`);
  const child = Number(readFileSync(childPid, "utf8"));
  assert.equal(runner.active("demo"), true);
  assert.ok(runner.memoryMb("demo") > 10, "the tree's memory, Node's twice");
  const [supervisor, unit] = readFileSync(join(dir, "state", "units", "demo.pid"), "utf8").split(" ").map(Number);
  runner.stop("demo");
  assert.equal(runner.active("demo"), false);
  assert.ok(await waitFor(() => gone(child) && gone(unit) && gone(supervisor)), "the unit, the child it started, and its supervisor are stopped");
  assert.equal(existsSync(join(dir, "state", "units", "demo.pid")), false);
});

test("on Windows the supervisor stops a tree once its time is up, and forgets it", { skip: !WINDOWS && "Windows only" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-winrunner-"));
  const runner = processRunner(join(dir, "state"));
  const childPid = join(dir, "child.pid");
  runner.run("demo", [process.execPath, treeScript(dir), childPid], { cwd: dir, limits: ["-p", "RuntimeMaxSec=3"] });
  assert.ok(await waitFor(() => existsSync(childPid)));
  const child = Number(readFileSync(childPid, "utf8"));
  assert.ok(await waitFor(() => !runner.active("demo") && gone(child), 20000), "the time limit stopped the tree");
  assert.ok(await waitFor(() => !existsSync(join(dir, "state", "units", "demo.pid"))), "the supervisor removed its pid file");
});

test("on Windows a stop never reaches a Node that is not the unit's supervisor", { skip: !WINDOWS && "Windows only" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-winrunner-"));
  mkdirSync(join(dir, "units"), { recursive: true });
  const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: "ignore" });
  try {
    // A Node, as a supervisor is, but not this test's parent: never stopped.
    writeFileSync(join(dir, "units", "x.pid"), `${other.pid} ${process.pid}`);
    const runner = processRunner(dir);
    runner.stop("x");
    process.kill(other.pid, 0);
  } finally {
    other.kill();
  }
});

test("on Windows a unit's arguments reach it as written, through the kit's sh", { skip: !WINDOWS && "Windows only" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-winrunner-"));
  writeFileSync(join(dir, "a.ts"), "");
  const script = join(dir, "args.mjs");
  writeFileSync(script, "console.log(JSON.stringify(process.argv.slice(2))); setTimeout(() => {}, 60000);");
  const runner = processRunner(join(dir, "state"));
  const args = ["it's", "*.ts", "a b", "/api", 'say "hi"'];
  runner.run("args", ["node", script, ...args], { cwd: dir });
  try {
    assert.ok(await waitFor(() => runner.log("args").startsWith("[")), runner.log("args"));
    assert.deepEqual(JSON.parse(runner.log("args")), args);
  } finally {
    runner.stop("args");
  }
});

test("on Windows ImageMagick is found by its install folder when it is not on the PATH", { skip: !(WINDOWS && process.env.CI) && "the CI's Windows job, which installs ImageMagick" }, () => {
  const found = magickProgram({ env: { ...process.env, PATH: "C:\\Windows\\System32" } });
  assert.match(found, /ImageMagick-[^\\]+\\magick\.exe$/i);
});

test("on Windows the browser is found where its installer put it", { skip: !(WINDOWS && process.env.CI) && "the CI's Windows job, which has Chrome and Edge" }, () => {
  assert.match(browserFor(config(), { env: { ...process.env, PATH: "C:\\Windows\\System32" } }), /\\(chrome|msedge)\.exe$/i);
});

test("design.browser named with its .exe, and a .cmd on the PATH that is not a browser Node can start", () => {
  const env = { ...ENV, PATH: "C:\\Edge;C:\\shims", PATHEXT: ".COM;.EXE;.BAT;.CMD" };
  const find = (files, extra = {}) => browserFor(config(extra), { platform: "win32", env, exists: has(files), registry: () => null });
  assert.equal(find(["C:\\Edge\\msedge.EXE"], { design: { browser: "msedge.exe" } }), "C:\\Edge\\msedge.EXE");
  assert.equal(find(["C:\\shims\\chrome.CMD", EDGE]), EDGE, "a chrome.cmd shim is passed over");
});

test("every instance keeps the process runner's pid files in one folder, so a shared server is found by the first instance's stop", () => {
  const web = (instance) => appSettings(tmpdir(), config({ app: { kind: "web", name: "site", web: { url: "http://127.0.0.1:5173/" } } }), { WF_APP_INSTANCE: String(instance) });
  assert.equal(web(3).runnerDir, web(0).runnerDir);
  assert.equal(web(0).runnerDir, web(0).state);
  assert.notEqual(web(3).state, web(0).state);
});

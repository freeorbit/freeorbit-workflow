// `wf app`'s commands that need no page: stop, status, mem, logs, db, reset,
// and the usage errors each page command gives before it reaches for a page.
// The runner is a stand-in, so nothing is started; the state folder is this
// test's own under /tmp.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { agentBase, appSettings } from "../lib/appsettings.mjs";
import { driver, exceptionMessage } from "../lib/driver.mjs";
import { merge } from "../../../lib/config/config.mjs";
import { ownFolder } from "../../../shared/process.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";

const NAME = `wf-driver-test-${process.pid}`;
after(() => rmSync(agentBase(NAME), { recursive: true, force: true }));

/** A runner that starts nothing, says which units it was asked about, and holds a log a unit. */
function standIn(running = new Set()) {
  const calls = [];
  return {
    calls,
    kind: "systemd",
    active: (unit) => running.has(unit),
    stop: (unit) => calls.push(`stop ${unit}`),
    run: (unit) => calls.push(`run ${unit}`),
    log: (unit, lines) => `${unit}: last ${lines} lines`,
    memoryMb: () => 42,
  };
}

/** The driver for a web or a Tauri app, its runner, and what it printed. */
function drive(app, hooks = {}, running) {
  const config = merge(DEFAULTS, { app: { name: NAME, ...app } });
  const s = appSettings("/tmp", config, {});
  const runner = standIn(running);
  return { s, runner, commands: driver(s, hooks, runner) };
}

async function said(run) {
  const lines = [];
  const was = console.log;
  console.log = (...args) => lines.push(args.join(" "));
  try {
    await run();
  } finally {
    console.log = was;
  }
  return lines;
}

const WEB = { kind: "web", web: { url: "http://127.0.0.1:9/", servers: [{ name: "api", command: "x", url: "http://127.0.0.1:9/api" }] } };
const TAURI = { kind: "tauri", binary: "target/debug/app", bundleId: "io.example.app" };

test("stop ends the app and the first instance's servers, then the project's stop hook", async () => {
  let stopped = null;
  const { runner, commands } = drive(WEB, { stop: async (ctx) => { stopped = ctx; } });
  assert.deepEqual(await said(() => commands.stop()), ["stopped"]);
  assert.deepEqual(runner.calls, [`stop ${NAME}-agent-app`, `stop ${NAME}-agent-api`]);
  assert.ok(stopped, "the hook ran");
});

test("status lists each unit, whether the app answers, its memory against the cap, and the state", async () => {
  const { commands } = drive(WEB, {}, new Set([`${NAME}-agent-api`]));
  const lines = await said(() => commands.status());
  assert.deepEqual(lines.slice(0, 2), ["app: stopped", "server:api: running"]);
  assert.equal(lines[2], "app reachable at http://127.0.0.1:9/: false");
  assert.match(lines[3], /web process memory: 42 MB \(cap \d+[MG]?\)/);
  assert.equal(await said(() => commands.mem()).then((out) => out.length), 1);
});

test("logs reads each server's for a web app, and the app's for a Tauri one", { skip: process.platform === "win32" && "a tauri app is not run on Windows" }, async () => {
  assert.deepEqual(await said(() => drive(WEB).commands.logs(["5"])), [`--- api\n${NAME}-agent-api: last 5 lines`]);
  assert.deepEqual(await said(() => drive(TAURI).commands.logs([])), [`${NAME}-agent-app: last 60 lines`]);
});

test("db reads only the database the config names, and a Tauri app's only in its throwaway data", { skip: process.platform === "win32" && "a tauri app is not run on Windows" }, async () => {
  await assert.rejects(drive(WEB).commands.db([]), /app\.databases names no database/);
  await assert.rejects(drive({ ...WEB, databases: { main: "postgres://localhost/x" } }).commands.db(["other"]), /no database named other/);
  const tauri = drive({ ...TAURI, databases: { app: "app.db" } });
  await assert.rejects(tauri.commands.db([]), /only reads the throwaway data folder/);
  ownFolder(tauri.s.state);
  // A state that names another folder than the throwaway one is not one a start wrote.
  writeFileSync(join(tauri.s.state, "state.json"), JSON.stringify({ dataHome: mkdtempSync(join(tmpdir(), "wf-elsewhere-")) }));
  await assert.rejects(tauri.commands.db([]), /only reads the throwaway data folder/);
  const home = tauri.s.data;
  mkdirSync(join(home, "io.example.app"), { recursive: true });
  writeFileSync(join(tauri.s.state, "state.json"), JSON.stringify({ dataHome: home }));
  await assert.rejects(tauri.commands.db([]), /no database at/);
});

const SQLITE = spawnSync("sqlite3", ["-version"]).status === 0;

test("db reads a Tauri app's database in its throwaway data with sqlite3", { skip: (!SQLITE && "needs sqlite3") || (process.platform === "win32" && "a tauri app is not run on Windows") }, async () => {
  const tauri = drive({ ...TAURI, databases: { app: "app.db" } });
  ownFolder(tauri.s.state);
  mkdirSync(join(tauri.s.data, "io.example.app"), { recursive: true });
  execFileSync("sqlite3", [join(tauri.s.data, "io.example.app", "app.db"), "CREATE TABLE account (id INTEGER PRIMARY KEY);"]);
  writeFileSync(join(tauri.s.state, "state.json"), JSON.stringify({ dataHome: tauri.s.data }));
  assert.match((await said(() => tauri.commands.db([]))).join("\n"), /account/);
});

test("a state folder that is a link is refused before its state is read", { skip: process.platform === "win32" && "a tauri app is not run on Windows" }, async () => {
  const tauri = drive({ ...TAURI, databases: { app: "app.db" } });
  rmSync(tauri.s.state, { recursive: true, force: true });
  const elsewhere = mkdtempSync(join(tmpdir(), "wf-planted-"));
  writeFileSync(join(elsewhere, "state.json"), JSON.stringify({ dataHome: tauri.s.data }));
  symlinkSync(elsewhere, tauri.s.state);
  try {
    await assert.rejects(tauri.commands.db([]), /is a link or a file, not a folder/);
  } finally {
    rmSync(tauri.s.state, { force: true });
  }
});

test("reset stops the app and removes its throwaway profile or data", { skip: process.platform === "win32" && "a tauri app is not run on Windows" }, async () => {
  const web = drive(WEB);
  ownFolder(web.s.state);
  mkdirSync(web.s.profile, { recursive: true });
  const out = await said(() => web.commands.reset());
  assert.ok(!existsSync(web.s.profile));
  assert.deepEqual(web.runner.calls, [`stop ${NAME}-agent-app`]);
  assert.match(out[0], /removed .*chromium/);
  const tauri = drive(TAURI);
  mkdirSync(tauri.s.data, { recursive: true });
  await said(() => tauri.commands.reset());
  assert.ok(!existsSync(tauri.s.data));
});

test("a page command without what it needs says its usage, and reaches for no page", async () => {
  const { commands } = drive(WEB);
  await assert.rejects(commands.go([]), /usage: go/);
  await assert.rejects(commands.click([]), /usage: click/);
  await assert.rejects(commands.type(["Only a label"]), /usage: type/);
  await assert.rejects(commands.eval([]), /usage: eval/);
  await assert.rejects(commands.run([]), /^Error: usage: run/);
});

test("vite is refused for a web app, whose servers start with it", async () => {
  const { commands } = drive({ kind: "web", web: { url: "http://127.0.0.1:5173/" } });
  await assert.rejects(commands.vite(), /web app's servers are app.web.servers/);
});

test("a page's exception reads as a console line: an Error with its stack, a bare value, and where it was thrown", () => {
  assert.deepEqual(exceptionMessage({ text: "Uncaught", exception: { description: "Error: boom\n    at x.js:4:9" }, url: "http://127.0.0.1:5173/x.js", lineNumber: 3 }), {
    level: "error",
    text: "Uncaught Error: boom\n    at x.js:4:9",
    url: "http://127.0.0.1:5173/x.js",
    line: 4,
  });
  assert.equal(exceptionMessage({ text: "Uncaught (in promise)", exception: { type: "string", value: "nope" } }).text, "Uncaught (in promise) nope");
  assert.equal(exceptionMessage({ text: "Uncaught", exception: { type: "undefined" }, lineNumber: 0 }).line, undefined);
  assert.equal(exceptionMessage({ text: "Uncaught" }).text, "Uncaught");
});

test("wf app stop finds a unit's pid file in the folder every instance shares, not the instance's own", async () => {
  const shared = mkdtempSync(join(tmpdir(), "wf-shared-units-"));
  const s = { ...appSettings(tmpdir(), merge(DEFAULTS, { app: { kind: "web", name: "wf-shared-test", runner: "process", web: { url: "http://127.0.0.1:9/" } } }), { WF_APP_INSTANCE: "2" }), runnerDir: shared };
  mkdirSync(join(shared, "units"), { recursive: true });
  writeFileSync(join(shared, "units", `${s.units.app}.pid`), "not a pid");
  await driver(s).stop();
  assert.equal(readdirSync(join(shared, "units")).includes(`${s.units.app}.pid`), false, "the shared folder's pid file was the one read");
});

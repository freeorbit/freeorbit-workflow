// `wf app`: drives the project's app for an agent. It starts the app safely,
// reads and acts on the page, then stops it. On Linux with a user systemd it
// runs each part as a user unit under a memory cap and a time limit; elsewhere,
// such as macOS, the process runner (runner.mjs) runs it as a process group,
// or on Windows a process tree, with the time limit and no memory cap. `app.kind` picks how:
//
//   tauri  the debug binary and Vite; the page through WebKit's remote inspector
//   web    the project's servers, then Chromium; the page through its debugging protocol
//
// What the app is comes from `app` in the project's config; what a project
// adds before a start, such as building a test-data scenario, comes from its
// hooks module (`app.hooks`):
//
//   export async function prepare(ctx)  -> { env?, state?, note? }   before the app starts
//   export async function stop(ctx)                                  after the app stops
//
// ctx is { root, args, fresh, real, instance, dataHome, appData, seenData,
// lockSeenData, sh, env }. `appData(base)` is the app's own folder under a
// data home, `seenData` the first instance's data path, and `lockSeenData()`
// holds that path while a second instance builds data there.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { askServer, ownFolder, reachable, sh, sleep } from "../../../shared/process.mjs";
import { program } from "../../../shared/shell.mjs";
import { appSettings, databasePath, PROFILE_GONE, psqlCall, shotPath } from "./appsettings.mjs";
import { clickTarget } from "./page/clickTarget.mjs";
import { goBack, pages } from "./page/inspector.mjs";
import { pressClick, pressType } from "./page/input.mjs";
import { pressKeys } from "./page/keys.mjs";
import { PAGE_TEXT } from "./page/page.mjs";
import { runnerFor } from "./units/runner.mjs";
import { starter } from "./units/start.mjs";
import { runSteps, USAGE } from "./page/steps.mjs";

/**
 * A page's exception, from Chromium's Runtime.exceptionThrown, as a console
 * line: "Uncaught" or "Uncaught (in promise)", then the error with its stack,
 * or the value thrown when it is no Error.
 */
export function exceptionMessage(details) {
  const thrown = details.exception;
  const what = thrown?.description ?? (thrown && "value" in thrown ? String(thrown.value) : "");
  return { level: "error", text: what ? `${details.text} ${what}` : details.text, url: details.url, line: details.url && details.lineNumber !== undefined ? details.lineNumber + 1 : undefined };
}

/** The console's lines, with where each came from when the page says; a network entry has a URL and no line. */
function printMessages(messages) {
  if (messages.length === 0) console.log("no console messages");
  for (const m of messages) console.log(`[${m.level}] ${m.text}${m.url ? `  (${m.url}${m.line === undefined ? "" : `:${m.line}`})` : ""}`);
}

/** The state file in the instance's state folder: what a start saved, for later calls to read. */
function stateFile(s) {
  const saveState = (state) => {
    // The state folder sits in /tmp, so it is made this user's alone first.
    ownFolder(s.state);
    writeFileSync(join(s.state, "state.json"), JSON.stringify(state, null, 2));
  };
  const loadState = () => {
    // Read only from a folder that is this user's: another account could make it in /tmp first, with a state that names its own paths.
    if (!existsSync(s.state)) return {};
    ownFolder(s.state);
    const file = join(s.state, "state.json");
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  };
  return { saveState, loadState };
}

/** The runner's units for this app: running, stopping, and reading them, with the caps a start puts on the app. */
function unitTools(s, runner) {
  const unitActive = (unit) => runner.active(unit);
  const stopUnit = (unit) => runner.stop(unit);
  const runUnit = (unit, args, { env = {}, cwd = s.root, limits = [], shown = false } = {}) => runner.run(unit, args, { env, cwd, limits, shown });
  const journal = (unit, lines = 40) => runner.log(unit, lines);
  const webProcessRssMb = () => {
    // The web kind's browser is the unit's own processes; another Chromium on the machine is not ours.
    if (s.web || runner.kind === "process") return runner.memoryMb(s.units.app);
    const out = sh("ps", ["-C", "WebKitWebProcess", "-o", "rss="]).out;
    return Math.round(out.split(/\s+/).filter(Boolean).reduce((sum, n) => sum + Number(n), 0) / 1024);
  };
  const caps = ["-p", `MemoryMax=${s.app.memoryMax}`, "-p", "MemorySwapMax=0", "-p", `RuntimeMaxSec=${s.app.runtimeMaxSec}`];
  const serverUnits = () => Object.entries(s.units).filter(([name]) => name.startsWith("server:")).map(([, unit]) => unit);
  return { runUnit, stopUnit, unitActive, journal, webProcessRssMb, caps, serverUnits };
}

/** The memory line `status` and `mem` print: the web process's size, and its cap when there is one. */
const memoryLine = ({ s, runner, webProcessRssMb }) => `web process memory: ${webProcessRssMb()} MB (${runner.kind === "process" ? "no cap without systemd" : `cap ${s.app.memoryMax}`})`;

/** The commands that start, report on, and stop the app's units. */
function unitCommands(d, { vite, startWeb, startTauri, context }) {
  const { s, hooks, stopUnit, unitActive, journal, loadState, serverUnits } = d;
  return {
    /** Start the shared Vite if it is not up, so parallel instances do not each start it. A web app has none. */
    async vite() {
      if (s.web) throw new Error("vite is for a tauri app's shared Vite; a web app's servers are app.web.servers, which start starts");
      return vite();
    },

    async start(args) {
      return s.web ? startWeb(args) : startTauri(args);
    },

    async stop() {
      stopUnit(s.units.app);
      // Other instances may still use Vite and the servers, so only the first one stops them.
      if (!s.instance) for (const unit of s.web ? serverUnits() : [s.units.vite]) stopUnit(unit);
      if (hooks.stop) await hooks.stop(context({ env: process.env }));
      console.log("stopped");
    },

    async status() {
      for (const [name, unit] of Object.entries(s.units)) console.log(`${name}: ${unitActive(unit) ? "running" : "stopped"}`);
      if (s.web) console.log(`app reachable at ${s.app.web.url}: ${await reachable(s.app.web.url)}`);
      else console.log(`vite reachable: ${(await askServer(s.viteUrl, { ok: true })) === "up"}`);
      console.log(memoryLine(d));
      console.log(`state: ${JSON.stringify(loadState())}`);
    },

    async mem() {
      console.log(memoryLine(d));
    },

    async logs([lines = "60"]) {
      if (s.web) {
        for (const server of s.app.web.servers) console.log(`--- ${server.name}\n${journal(s.units[`server:${server.name}`], Number(lines)) || "no output"}`);
        return;
      }
      console.log(journal(s.units.app, Number(lines)) || "no app output");
    },

    async reset() {
      stopUnit(s.units.app);
      if (s.web) {
        rmSync(s.profile, PROFILE_GONE);
        console.log(`removed ${s.profile}; the project's prepare hook resets the app's own data on start --fresh`);
        return;
      }
      rmSync(s.data, { recursive: true, force: true });
      console.log(`removed ${s.data}; start again to get a fresh install`);
    },
  };
}

/** Collects a web page's console for half a second: its console calls, log entries, and exceptions nobody caught. */
async function webConsole(p) {
  const messages = [];
  p.on((msg) => {
    if (msg.method === "Runtime.consoleAPICalled") messages.push({ level: msg.params.type, text: msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ") });
    if (msg.method === "Log.entryAdded") messages.push({ level: msg.params.entry.level, text: msg.params.entry.text, url: msg.params.entry.url, line: msg.params.entry.lineNumber });
    // A throw nobody caught and a rejection nobody handled come only as exceptions, never as console calls.
    if (msg.method === "Runtime.exceptionThrown") messages.push({ ...exceptionMessage(msg.params.exceptionDetails), exceptionId: msg.params.exceptionDetails.exceptionId });
    // A rejection the page handled after all is taken back, as DevTools takes it off its list.
    if (msg.method === "Runtime.exceptionRevoked") {
      const at = messages.findIndex((m) => m.exceptionId === msg.params.exceptionId);
      if (at >= 0) messages.splice(at, 1);
    }
  });
  await p.call("Runtime.enable");
  await p.call("Log.enable");
  await sleep(500);
  return messages;
}

/** Collects a WebKit page's console for half a second, as its Console domain sends it. */
async function webkitConsole(p) {
  const messages = [];
  p.on((msg) => {
    if (msg.method === "Console.messageAdded") messages.push(msg.params.message);
  });
  await p.call("Console.enable");
  await sleep(500);
  return messages;
}

/** The commands that read and act on the app's page, each on its own connection, then print what the page shows. */
function pageCommands(d) {
  const { s, withPage, capture, settle, navigate, printPage } = d;
  /** Acts on the page, waits for it to settle, and prints it. */
  const actThenPrint = (act) => withPage(async (p) => {
    await act(p);
    return settle(p);
  }).then(printPage);
  return {
    async text() {
      printPage(await withPage((p) => p.evaluate(PAGE_TEXT).then(JSON.parse)));
    },

    async go([hash]) {
      if (!hash) throw new Error('usage: go "#/catalog"');
      await actThenPrint((p) => navigate(p, hash));
    },

    async back() {
      printPage(await withPage((p) => goBack(p, settle)));
    },

    async click(args) {
      const { label, within } = clickTarget(args);
      if (!label) throw new Error('usage: click "Continue to the catalog" [in <group>]');
      await actThenPrint((p) => pressClick(p, label, within, s.web));
    },

    async type([label, value]) {
      if (!label || value === undefined) throw new Error('usage: type "New address" "me@example.com"');
      await actThenPrint((p) => pressType(p, label, value, s.web));
    },

    async press([keys]) {
      if (!keys) throw new Error("usage: press Enter, press Shift+Tab, or press Control+A");
      await actThenPrint((p) => pressKeys(p, keys, s.web));
    },

    // Several steps in one call, on one connection. Each step is one argument:
    //   run 'go #/catalog' 'click "Install"' 'expect Installed' 'shot /tmp/a.png'
    // It prints one line per step and stops at the first failure, with the page
    // text for context. Nothing else is printed unless a step asks for it.
    async run(steps) {
      if (steps.length === 0) throw new Error(USAGE);
      await withPage((p) => runSteps(p, steps, d));
    },

    async eval([expression]) {
      if (!expression) throw new Error('usage: eval "document.title"');
      const value = await withPage((p) => p.evaluate(expression));
      console.log(typeof value === "string" ? value : JSON.stringify(value, null, 2));
    },

    async console() {
      await withPage(async (p) => printMessages(await (s.web ? webConsole(p) : webkitConsole(p))));
    },

    async screenshot([path = join(s.state, "screenshot.png")]) {
      const out = shotPath(s, path);
      await withPage(async (p) => {
        const size = await p.evaluate("JSON.stringify([innerWidth, innerHeight])").then(JSON.parse);
        writeFileSync(out, await capture(p, size[0], size[1]));
        console.log(`saved ${out} (${size[0]}x${size[1]})`);
      });
    },
  };
}

/** `db [name] [sql]`: a query on the app's database, a server's through psql for the web kind, the throwaway SQLite file for tauri. */
function dbCommand(s, loadState) {
  return async ([which, sql]) => {
    if (s.web) {
      // A web app's database is a server: each app.databases value is a connection address psql reads.
      const names = Object.keys(s.app.databases);
      if (!names.length) throw new Error("app.databases names no database");
      const url = s.app.databases[which ?? names[0]];
      if (!url) throw new Error(`no database named ${which} in app.databases (${names.join(", ")})`);
      const call = psqlCall(url, sql);
      // Found on PATH by its full path on Windows, never in the project's folder.
      const psql = program("psql");
      if (!psql) throw new Error("psql is not installed, or not on the PATH");
      console.log(execFileSync(psql, call.args, { encoding: "utf8", env: { ...process.env, ...call.env } }).trim());
      return;
    }
    const { dataHome } = loadState();
    // The only data a start writes is the throwaway folder; a state that names another is not one this driver wrote.
    if (dataHome !== s.data) throw new Error("db only reads the throwaway data folder; start without --real");
    const file = databasePath(s.app.databases, s.appData(dataHome), which);
    if (!existsSync(file)) throw new Error(`no database at ${file}`);
    const query = sql ?? "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name";
    console.log(execFileSync(program("sqlite3") ?? "sqlite3", ["-header", "-column", file, query], { encoding: "utf8" }).trim() || "(no rows)");
  };
}

/**
 * The driver's commands for one app and instance. This wires the runner and
 * its units, the state file, the page tools (inspector.mjs), the starts
 * (start.mjs), and the run interpreter (steps.mjs) together, then the
 * commands of each group, in the order the usage line lists them.
 */
export function driver(s, hooks = {}, runner = runnerFor({ app: s.app }, s.runnerDir ?? s.state)) {
  const { saveState, loadState } = stateFile(s);
  const { connect, withPage, capture, settle, navigate } = pages(s, loadState);
  const printPage = (page) => console.log(`url: ${page.url}\n---\n${page.text}`);
  const d = { s, hooks, runner, ...unitTools(s, runner), saveState, loadState, connect, withPage, capture, settle, navigate, printPage };
  const { vite, start, stop, status, mem, logs, reset } = unitCommands(d, starter(d));
  return { vite, start, stop, status, ...pageCommands(d), mem, logs, db: dbCommand(s, loadState), reset };
}

/** `wf app <command> [args]`; resolves to the exit code. */
export async function runApp(root, config, [name, ...rest]) {
  const s = appSettings(root, config);
  const hooks = config.app.hooks ? await import(pathToFileURL(join(root, config.app.hooks)).href) : {};
  const commands = driver(s, hooks);
  if (!name || !commands[name]) {
    // A usage error exits 2, as every other command's does.
    console.log(`${name ? `${name} is not a wf app command. ` : ""}Usage: wf app <${Object.keys(commands).join("|")}> [args]`);
    return 2;
  }
  try {
    await commands[name](rest);
    return process.exitCode ?? 0;
  } catch (err) {
    console.error(`error: ${err.message}`);
    return 1;
  }
}

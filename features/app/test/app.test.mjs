import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createServer } from "node:net";

import { agentBase, appPage, appSettings, chromiumArgs, databasePath, headlessFor, projectSh, psqlCall, reducedFor, shotPath, viewport } from "../lib/appsettings.mjs";
import { REDUCED_MOTION } from "../../../shared/browser/flags.mjs";
import { BACK_SCRIPT, goBack, goScript } from "../lib/page/inspector.mjs";
import { acquireLock, starter, startShared, withLock } from "../lib/units/start.mjs";
import { clickTarget, groupName } from "../lib/page/clickTarget.mjs";
import { evalSource, words } from "../lib/page/page.mjs";
import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";

const WINDOWS = process.platform === "win32";
// A browser named by its path, which Windows takes as it is, as Linux and macOS take any name.
const BROWSER = WINDOWS ? "C:\\stand-in\\chromium.exe" : "chromium";
const config = (app = {}) => merge(DEFAULTS, { app: { name: "demo", binary: "target/debug/demo", bundleId: "org.demo.app", ...app } });

test("a click can name the group its element sits in", () => {
  assert.deepEqual(clickTarget(["Sage"]), { label: "Sage", within: null });
  assert.deepEqual(clickTarget(["Sage", "in", "Scheme"]), { label: "Sage", within: "Scheme" });
  assert.deepEqual(clickTarget(["Log in"]), { label: "Log in", within: null }, "a label that holds the word in");
  assert.equal(groupName("Scheme: "), "scheme");
});

test("a step splits into words, keeping quoted words together", () => {
  assert.deepEqual(words(`click "I added it" in Forward`), ["click", "I added it", "in", "Forward"]);
  assert.deepEqual(words(`type 'App password' "say \\"hi\\""`), ["type", "App password", 'say "hi"']);
});

test("an eval step keeps its script as written, quotes and all", () => {
  const clock = `fetch("/api/dev/clock", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ seconds: 900 }) }).then((r) => r.json())`;
  assert.equal(evalSource(`eval ${clock}`), clock);
  assert.equal(evalSource(`eval document.querySelector('h1').textContent`), "document.querySelector('h1').textContent");
  assert.equal(evalSource(`eval "document.title"`), "document.title", "one wholly quoted script is unwrapped, as before");
  assert.equal(evalSource(`eval 'a' + "b"`), `'a' + "b"`);
  assert.equal(evalSource("eval   1 + 1"), "1 + 1");
});

test("the first instance and a second get their own state, unit, and port, and share the seen data path", { skip: process.platform === "win32" && "a tauri app is not run on Windows" }, () => {
  const first = appSettings("/p", config(), {});
  assert.equal(first.state, "/tmp/demo-agent");
  assert.equal(first.binary, "/p/target/debug/demo");
  assert.equal(first.inspector, "127.0.0.1:9333");
  assert.deepEqual(first.units, { vite: "demo-agent-vite", app: "demo-agent-app" });
  assert.deepEqual(first.mount, []);
  assert.equal(first.appData("/x"), "/x/org.demo.app");
  const third = appSettings("/p", config({ instanceEnv: "DEMO_INSTANCE" }), { DEMO_INSTANCE: "3" });
  assert.equal(third.state, "/tmp/demo-agent-3");
  assert.equal(third.inspector, "127.0.0.1:9336");
  assert.equal(third.units.app, "demo-agent-app-3");
  assert.equal(third.seenData, "/tmp/demo-agent/data");
  assert.deepEqual(third.mount, ["-p", "PrivateUsers=yes", "-p", "BindPaths=/tmp/demo-agent-3/data:/tmp/demo-agent/data"]);
});

test("the driver names what is missing or wrong in its settings", () => {
  assert.throws(() => appSettings("/p", merge(DEFAULTS, {}), {}), /app\.name is not set/);
  assert.throws(() => appSettings("/p", config(), { WF_APP_INSTANCE: "x" }), /a number from 0 to 32/);
  assert.throws(() => appSettings("/p", config(), { WF_APP_INSTANCE: "33" }), /a number from 0 to 32/);
});

test("db reads a named database, the first by default, and * stands for the name", () => {
  const databases = { app: "app.sqlite", "*": "plugins/*/plugin.sqlite" };
  assert.equal(databasePath(databases, "/d", undefined), join("/d", "app.sqlite"));
  assert.equal(databasePath(databases, "/d", "uplink"), join("/d", "plugins/uplink/plugin.sqlite"));
  assert.throws(() => databasePath({ app: "a.sqlite" }, "/d", "other"), /no database named other/);
  assert.throws(() => databasePath({}, "/d"), /names no database/);
});

test("the web kind needs a name and an address, and gives each server and instance its own unit and port", () => {
  const web = (app = {}) => merge(DEFAULTS, { app: { kind: "web", name: "atlas", web: { url: "http://127.0.0.1:5173/", servers: [{ name: "api", command: ["pnpm", "api"] }, { name: "web", command: ["pnpm", "dev"] }] }, ...app } });
  const first = appSettings("/p", web(), {});
  assert.equal(first.web, true);
  assert.deepEqual(first.units, { app: "atlas-agent-app", "server:api": "atlas-agent-api", "server:web": "atlas-agent-web" });
  assert.equal(first.debugPort, 9444);
  assert.equal(first.profile, join(agentBase("atlas"), "chromium"));
  const second = appSettings("/p", web(), { WF_APP_INSTANCE: "2" });
  assert.equal(second.debugPort, 9446);
  assert.equal(second.units.app, "atlas-agent-app-2");
  assert.equal(second.units["server:api"], "atlas-agent-api");
  assert.throws(() => appSettings("/p", merge(DEFAULTS, { app: { kind: "web", name: "atlas" } }), {}), /app\.web\.url is not set/);
  if (!WINDOWS) assert.equal(appSettings("/p", config(), {}).units.vite, "demo-agent-vite");
});

test("Chromium starts headless on a throwaway profile at the window size, and go takes a hash or a path", () => {
  const s = appSettings("/p", merge(DEFAULTS, { design: { browser: BROWSER }, app: { kind: "web", name: "atlas", web: { url: "http://127.0.0.1:5173/" } } }), {});
  const args = chromiumArgs(s, [1280, 800]);
  assert.equal(args[0], BROWSER);
  assert.ok(!args.includes("--no-sandbox"));
  assert.ok(chromiumArgs({ ...s, app: { ...s.app, web: { ...s.app.web, sandbox: false } } }, [1280, 800]).includes("--no-sandbox"));
  assert.ok(args.includes("--headless"));
  assert.ok(args.includes(`--user-data-dir=${join(agentBase("atlas"), "chromium")}`));
  assert.ok(args.includes("--remote-debugging-port=9444"));
  assert.ok(args.includes("--window-size=1280,800"));
  assert.equal(args.at(-1), "http://127.0.0.1:5173/");
  assert.ok(!chromiumArgs({ ...s, app: { ...s.app, web: { ...s.app.web, headless: false } } }, [800, 560]).includes("--headless"));
  assert.equal(goScript("#/reviews"), 'location.hash = "#/reviews"');
  assert.equal(goScript("/reviews/1"), 'location.assign("/reviews/1")');
  assert.throws(() => goScript("reviews"), /go takes/);
});

test("reduced motion: off for a person trying the app, on for one start or by app.web.reducedMotion", () => {
  const app = (reducedMotion) => merge(DEFAULTS, { app: { kind: "web", web: { reducedMotion } } }).app;
  assert.equal(DEFAULTS.app.web.reducedMotion, false);
  assert.equal(DEFAULTS.screens.reducedMotion, true);
  assert.equal(reducedFor(app(false)), false);
  assert.equal(reducedFor(app(true), ["--fresh"]), true);
  assert.equal(reducedFor(app(false), ["--reduced-motion"]), true);
  assert.equal(reducedFor(app(true), ["--motion"]), false);
  assert.throws(() => reducedFor(app(true), ["--motion", "--reduced-motion"]), /not both/);
  const s = appSettings("/p", merge(DEFAULTS, { design: { browser: BROWSER }, app: { kind: "web", name: "atlas", web: { url: "http://127.0.0.1:5173/" } } }), {});
  assert.ok(!chromiumArgs(s, [800, 560]).includes(REDUCED_MOTION));
  const args = chromiumArgs(s, [800, 560], true, true);
  assert.ok(args.includes(REDUCED_MOTION));
  assert.equal(args.at(-1), "http://127.0.0.1:5173/", "the address stays last");
});

test("one start can run headed or headless over app.web.headless", () => {
  const app = (headless) => merge(DEFAULTS, { app: { kind: "web", web: { headless } } }).app;
  assert.equal(headlessFor(app(true)), true);
  assert.equal(headlessFor(app(false), ["--fresh"]), false);
  assert.equal(headlessFor(app(true), ["--headed"]), false);
  assert.equal(headlessFor(app(false), ["--headless"]), true);
  assert.throws(() => headlessFor(app(true), ["--headed", "--headless"]), /not both/);
  const s = appSettings("/p", merge(DEFAULTS, { design: { browser: BROWSER }, app: { kind: "web", name: "atlas", web: { url: "http://127.0.0.1:5173/" } } }), {});
  assert.ok(!chromiumArgs(s, [800, 560], false).includes("--headless"), "a headed start over a headless default");
});

test("back goes one page back in the window's history and waits for the page", async () => {
  const fakePage = (urls, { throws = null } = {}) => {
    const ran = [];
    let at = 0;
    return {
      ran,
      evaluate: async (js) => {
        ran.push(js);
        if (js === "location.href") return urls[0];
        if (js === BACK_SCRIPT) {
          at = 1;
          if (throws) throw new Error(throws);
        }
      },
      settled: () => ({ url: urls[at], text: `page ${at}` }),
    };
  };
  const settle = async (p) => p.settled();
  const pause = async () => {};
  const page = fakePage(["http://a/#/flights/7", "http://a/#/flights"]);
  assert.deepEqual(await goBack(page, settle, pause), { url: "http://a/#/flights", text: "page 1" });
  assert.deepEqual(page.ran, ["location.href", "history.back()"]);
  // A back to another document drops the evaluation's reply; it still goes back.
  assert.equal((await goBack(fakePage(["http://a/b", "http://a/"], { throws: "Runtime.evaluate timed out" }), settle, pause)).url, "http://a/");
  await assert.rejects(goBack(fakePage(["http://a/", "http://a/"]), settle, pause), /nothing earlier/);
  await assert.rejects(goBack(fakePage(["http://a/", "http://b/"], { throws: "page threw: x" }), settle, pause), /page threw/);
});

test("a website opens at the frame size unless set, and a viewport is a name or WxH", () => {
  const web = (extra = {}) => merge(DEFAULTS, { design: { size: [1440, 960] }, app: { kind: "web", name: "atlas", web: { url: "http://127.0.0.1:5173/", ...extra } } });
  assert.deepEqual(appSettings("/p", web(), {}).size, [1440, 960]);
  assert.deepEqual(appSettings("/p", web({ size: [1366, 768] }), {}).size, [1366, 768]);
  const app = web({ sizes: { ...DEFAULTS.app.web.sizes, phone: [360, 780] } }).app;
  assert.deepEqual(viewport(app, "mobile"), [390, 844]);
  assert.deepEqual(viewport(app, "phone"), [360, 780]);
  assert.deepEqual(viewport(app, "800x560"), [800, 560]);
  assert.throws(() => viewport(app, "big"), /a size is WxH or one of desktop, tablet, mobile, phone/);
});

test("the app's page is the one on exactly its origin, never a lookalike or another site", () => {
  const targets = [
    { type: "background_page", url: "chrome-extension://abc/background.html" },
    { type: "page", url: "http://localhost:51730/other" },
    { type: "page", url: "https://example.com/" },
    { type: "page", url: "http://localhost:5173/reviews" },
  ];
  assert.equal(appPage(targets, "http://localhost:5173/").url, "http://localhost:5173/reviews");
  assert.equal(appPage(targets.slice(0, 3), "http://localhost:5173/"), null);
});

test("db runs SQL read-only, refuses psql's backslash commands, and keeps the address out of argv", () => {
  const call = psqlCall("postgresql://atlas:secret@127.0.0.1/atlas", "SELECT 1");
  assert.ok(!call.args.join(" ").includes("secret"));
  assert.equal(call.env.PGDATABASE, "postgresql://atlas:secret@127.0.0.1/atlas");
  assert.match(call.env.PGOPTIONS, /default_transaction_read_only=on/);
  assert.ok(call.args.includes("-X"));
  assert.throws(() => psqlCall("x", "\\! id"), /SQL only/);
  assert.throws(() => psqlCall("x", "SELECT 1;\n  \\! id"), /SQL only/);
  assert.match(psqlCall("x").args.at(-1), /information_schema\.tables/);
});

test("Chromium's debugging port listens on loopback only", () => {
  const s = appSettings("/p", merge(DEFAULTS, { app: { kind: "web", name: "atlas", web: { url: "http://127.0.0.1:5173/" } } }), {});
  assert.ok(chromiumArgs(s, [1280, 800]).includes("--remote-debugging-address=127.0.0.1"));
});

test("startShared: a server another instance started a moment before counts as started", () => {
  const active = new Set();
  const runner = { active: (unit) => active.has(unit) };
  const started = [];
  const start = (unit) => () => {
    if (active.has(unit)) throw new Error(`could not start ${unit}: Unit ${unit}.service was already loaded`);
    active.add(unit);
    started.push(unit);
  };
  startShared(runner, "atlas-agent-mock", start("atlas-agent-mock"));
  // A second instance that checked before the first started, then lost the race.
  const late = { active: () => false };
  let checks = 0;
  const racing = { active: (unit) => (checks++ === 0 ? late.active(unit) : runner.active(unit)) };
  startShared(racing, "atlas-agent-mock", start("atlas-agent-mock"));
  // One already active is not started again.
  startShared(runner, "atlas-agent-mock", start("atlas-agent-mock"));
  assert.deepEqual(started, ["atlas-agent-mock"]);
});

test("startShared: a start that fails with nothing running still fails", () => {
  const runner = { active: () => false };
  assert.throws(() => startShared(runner, "atlas-agent-web", () => { throw new Error("no pnpm"); }), /no pnpm/);
});

test("withLock: starts that run at once take turns, so a shared server is started once", async () => {
  const dir = join(mkdtempSync(join(tmpdir(), "wf-lock-")), "locks", "atlas-agent-mock");
  let running = false;
  let up = false;
  const starts = [];
  const startOnce = (who) => withLock(dir, async () => {
    assert.equal(running, false, "two holders at once");
    running = true;
    if (!up) {
      starts.push(who);
      await new Promise((r) => setTimeout(r, 30));
      up = true;
    }
    running = false;
  }, { pause: (ms) => new Promise((r) => setTimeout(r, ms / 10)) });
  await Promise.all([1, 2, 3, 4, 5].map(startOnce));
  assert.equal(starts.length, 1);
});

test("withLock: a lock left by a killed run is taken over once stale, and one held too long fails", async () => {
  const dir = join(mkdtempSync(join(tmpdir(), "wf-lock-")), "atlas-agent-web");
  mkdirSync(dir);
  const old = new Date(Date.now() - 10_000);
  utimesSync(dir, old, old);
  assert.equal(await withLock(dir, async () => "ran", { staleMs: 5_000 }), "ran");
  mkdirSync(dir);
  await assert.rejects(withLock(dir, async () => "ran", { waitMs: 0, pause: async () => {} }), /held by another start/);
});

test("lockSeenData takes the shared data path's lock through acquireLock, making its folder first (MOD-159)", async () => {
  const base = join(mkdtempSync(join(tmpdir(), "wf-seen-")), "not-yet", "data");
  const { lockSeenData } = starter({ s: { seenData: base } });
  const release = await lockSeenData();
  assert.ok(existsSync(`${base}.lock`), "the lock is held");
  release();
  assert.ok(!existsSync(`${base}.lock`), "the release frees it");
});

test("acquireLock: an error other than a held lock, such as no permission, fails at once (MOD-159)", { skip: (process.getuid?.() === 0 && "root may write anywhere") || (WINDOWS && "Windows has no POSIX modes to take a permission away with") }, async () => {
  const parent = join(mkdtempSync(join(tmpdir(), "wf-lock-")), "shut");
  mkdirSync(parent);
  chmodSync(parent, 0o500);
  try {
    const began = Date.now();
    await assert.rejects(acquireLock(join(parent, "lock"), { waitMs: 60_000 }), { code: "EACCES" });
    assert.ok(Date.now() - began < 1000, "no waiting out a lock that can never be taken");
  } finally {
    chmodSync(parent, 0o700);
  }
});

test("a shot, a page, or a screenshot is a .png in the run's state folder or a .cache picture folder, never through a link (SEC-079)", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "wf-shot-")));
  const state = join(root, "state");
  mkdirSync(join(root, ".cache/e2e/run"), { recursive: true });
  mkdirSync(state);
  const s = { root, state };
  assert.equal(shotPath(s, join(state, "a.png")), join(state, "a.png"));
  assert.equal(shotPath(s, ".cache/e2e/run/a.png"), join(root, ".cache/e2e/run/a.png"));
  assert.equal(shotPath(s, join(root, ".cache/e2e/b.png")), join(root, ".cache/e2e/b.png"));
  assert.equal(shotPath(s, ".cache/screens/latest/home-wide.png"), join(root, ".cache/screens/latest/home-wide.png"));
  writeFileSync(join(root, "target.png"), "");
  symlinkSync(join(root, "target.png"), join(state, "link.png"));
  symlinkSync(root, join(root, ".cache/e2e/up"));
  for (const out of ["/home/u/.bashrc", "/home/u/a.png", join(root, "src/a.png"), join(state, "state.json"), join(state, "data/app.db"), join(state, "../x.png"), ".cache/e2e/../a.png", join(state, "link.png"), ".cache/e2e/up/a.png", ""]) {
    assert.throws(() => shotPath(s, out), /\.png|link|state folder/, out);
  }
});

test("a shot is never written through a .cache that is itself a link out of the project, or a link that leads nowhere", { skip: process.platform === "win32" && "Windows makes no symbolic link without the right to" }, () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "wf-shot-")));
  const root = join(base, "p");
  const away = join(base, "away");
  mkdirSync(join(away, "e2e"), { recursive: true });
  mkdirSync(root);
  symlinkSync(away, join(root, ".cache"));
  const s = { root, state: join(root, "state") };
  for (const out of [".cache/e2e/a.png", ".cache/screens/latest/a.png"]) assert.throws(() => shotPath(s, out), /leads through a link out of the project/, out);
  const other = join(base, "q");
  mkdirSync(join(other, ".cache"), { recursive: true });
  symlinkSync(join(other, "gone"), join(other, ".cache", "e2e"));
  assert.throws(() => shotPath({ root: other, state: join(other, "state") }, ".cache/e2e/a.png"), /leads through a link out/);
});

test("acquireLock: a holder taken over does not release the next one's lock", async () => {
  const lock = join(mkdtempSync(join(tmpdir(), "wf-lock-")), "data.lock");
  const first = await acquireLock(lock);
  const old = new Date(Date.now() - 300_000);
  // Left as a holder that died has it: its pid, this test's, is gone.
  for (const name of readdirSync(lock)) {
    writeFileSync(join(lock, name), "");
    utimesSync(join(lock, name), old, old);
  }
  utimesSync(lock, old, old);
  const second = await acquireLock(lock);
  first();
  assert.ok(existsSync(lock), "the next holder still has it");
  second();
  assert.ok(!existsSync(lock), "and lets go of it");
});

test("the app's lock folders are the user's own: a link in a parent's place is refused", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-lock-"));
  const elsewhere = join(dir, "elsewhere");
  mkdirSync(elsewhere);
  symlinkSync(elsewhere, join(dir, "base"));
  await assert.rejects(async () => starter({ s: { seenData: join(dir, "base", "data") } }).lockSeenData(), /base is a link or a file/);
  const s = { instance: 1, debugPort: 9, units: { app: "wf-test-app" }, state: join(dir, "state"), profile: join(dir, "state", "chromium"), locks: join(dir, "base"), app: { web: { servers: [] } } };
  await assert.rejects(starter({ s, hooks: {}, stopUnit: () => {}, runUnit: () => assert.fail("nothing starts") }).startWeb([]), /base is a link or a file/);
  assert.deepEqual(readdirSync(elsewhere), [], "nothing written there");
});

test("acquireLock: a lock dated ahead of the clock is waited for, as before", async () => {
  const lock = join(mkdtempSync(join(tmpdir(), "wf-lock-")), "data.lock");
  mkdirSync(lock);
  const later = new Date(Date.now() + 600_000);
  utimesSync(lock, later, later);
  await assert.rejects(acquireLock(lock, { waitMs: 0 }), /held by another start/);
});

test("wf app with no command, or one it does not know, is a usage error, as every other command's is", async () => {
  const { runApp } = await import("../lib/driver.mjs");
  const { merge } = await import("../../config/lib/config.mjs");
  const { DEFAULTS } = await import("../../config/lib/defaults.mjs");
  const config = merge(DEFAULTS, { app: { kind: "web", name: "t", web: { url: "http://127.0.0.1:5173" } } });
  const said = console.log;
  console.log = () => {};
  try {
    assert.equal(await runApp("/tmp", config, []), 2);
    assert.equal(await runApp("/tmp", config, ["nope"]), 2);
  } finally {
    console.log = said;
  }
});

test("a project hook's sh on Linux and macOS takes the env it is given as the whole environment, as before", () => {
  if (process.platform === "win32") return;
  const ran = projectSh("sh", ["-c", 'printf "%s|%s" "$WF_X" "$HOME"'], { env: { WF_X: "given", PATH: process.env.PATH } }, "linux");
  assert.equal(ran.out, "given|");
});

test("wf app start --reduced-motion starts Chromium with reduced motion, and a plain start keeps motion", { timeout: 10_000 }, async () => {
  const free = await new Promise((ok) => {
    const probe = createServer();
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => ok(port));
    });
  });
  const chromium = async (args) => {
    const dir = mkdtempSync(join(tmpdir(), "wf-web-"));
    let command = null;
    const s = { root: dir, instance: 0, debugPort: free, browser: "chromium", state: join(dir, "state"), profile: join(dir, "state", "chromium"), locks: join(dir, "locks"), units: { app: "wf-test-app" }, app: { web: { servers: [], headless: true, sandbox: true, reducedMotion: false, url: "http://127.0.0.1:1/" } }, size: [100, 100] };
    const runUnit = (unit, cmd) => {
      command = cmd;
      throw new Error(`ran ${unit}`);
    };
    const wiring = { s, hooks: {}, runner: { active: () => false }, stopUnit: () => {}, runUnit, journal: () => "", answerMs: 300, caps: [] };
    await starter(wiring).startWeb(args).catch(() => {});
    return command;
  };
  assert.ok((await chromium(["--reduced-motion"])).includes(REDUCED_MOTION));
  assert.ok(!(await chromium([])).includes(REDUCED_MOTION));
});
